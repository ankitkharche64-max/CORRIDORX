const repository = require('../db/repository');
const { haversineDistanceMeters, isValidCoord } = require('./routingService');

const OFFER_TIMEOUT_MS = parseInt(process.env.DISPATCH_OFFER_TIMEOUT_MS || '20000', 10);

/**
 * Approved Emergency-Category -> Ambulance-Capability Mapping Table (REQ-04).
 * Explicit and configurable so unsuitable vehicles are never auto-assigned.
 */
const CATEGORY_CAPABILITY_MAP = {
  CARDIAC: ['ALS'],
  STROKE: ['ALS'],
  TRAUMA: ['TRAUMA', 'ALS'],
  BURN: ['TRAUMA', 'ALS'],
  RESPIRATORY: ['ALS', 'TRAUMA', 'BLS'],
  PEDIATRIC: ['ALS', 'TRAUMA', 'BLS'],
  OTHER: ['ALS', 'TRAUMA', 'BLS']
};

function resolveEmergencyKey(emergencyType = '') {
  const s = String(emergencyType).toLowerCase();
  if (s.includes('cardiac') || s.includes('chest') || s.includes('heart') || s.includes('stemi')) return 'CARDIAC';
  if (s.includes('stroke') || s.includes('paralysis') || s.includes('neuro')) return 'STROKE';
  if (s.includes('trauma') || s.includes('accident') || s.includes('bleeding') || s.includes('fracture')) return 'TRAUMA';
  if (s.includes('burn')) return 'BURN';
  if (s.includes('breath') || s.includes('asthma') || s.includes('respirat') || s.includes('oxygen')) return 'RESPIRATORY';
  if (s.includes('pediatric') || s.includes('child')) return 'PEDIATRIC';
  return 'OTHER';
}

function getRequiredCapabilities(emergencyType = '') {
  const key = resolveEmergencyKey(emergencyType);
  return CATEGORY_CAPABILITY_MAP[key] || CATEGORY_CAPABILITY_MAP.OTHER;
}

function resolveAmbulanceCategory(ambulance) {
  if (ambulance.category) return String(ambulance.category).toUpperCase();
  const t = String(ambulance.type || '').toUpperCase();
  if (t.includes('ALS') || t.includes('CARDIAC') || t.includes('ICU')) return 'ALS';
  if (t.includes('TRAUMA')) return 'TRAUMA';
  return 'BLS';
}

// Track active 20-second offer timers and atomic acceptance locks
const activeTimers = new Map(); // offerId -> Timeout
const acceptLocks = new Set(); // tripId

function clearOfferTimer(offerId) {
  const t = activeTimers.get(offerId);
  if (t) {
    clearTimeout(t);
    activeTimers.delete(offerId);
  }
}

async function findEligibleAmbulances(pickupLat, pickupLng, emergencyType, excludedAmbulanceIds = []) {
  const all = await repository.findAllAmbulances();
  const allowedCategories = getRequiredCapabilities(emergencyType);
  const excluded = new Set(excludedAmbulanceIds);

  return all
    .filter((amb) => {
      if (excluded.has(amb.id)) return false;
      const state = amb.availability_state || amb.status;
      if (state !== 'AVAILABLE' && state !== 'ONLINE') return false;
      const ambLat = Number(amb.latest_lat ?? amb.latitude);
      const ambLng = Number(amb.latest_lng ?? amb.longitude);
      if (!isValidCoord(ambLat, ambLng)) return false;
      const cat = resolveAmbulanceCategory(amb);
      return allowedCategories.includes(cat);
    })
    .map((amb) => {
      const ambLat = Number(amb.latest_lat ?? amb.latitude);
      const ambLng = Number(amb.latest_lng ?? amb.longitude);
      const distanceMeters = haversineDistanceMeters(pickupLat, pickupLng, ambLat, ambLng);
      const cat = resolveAmbulanceCategory(amb);
      const prefRank = allowedCategories.indexOf(cat);
      return {
        ...amb,
        category: cat,
        latitude: ambLat,
        longitude: ambLng,
        distanceMeters,
        distanceKm: +(distanceMeters / 1000).toFixed(2),
        etaMinutes: Math.max(2, Math.ceil((distanceMeters / 1000) / 35 * 60)),
        prefRank
      };
    })
    .sort((a, b) => {
      if (a.distanceMeters !== b.distanceMeters) return a.distanceMeters - b.distanceMeters;
      return a.prefRank - b.prefRank;
    });
}

/**
 * Send offer to the next suitable ONLINE/AVAILABLE ambulance with a 20s timer.
 */
async function offerNextAmbulance({ io, trip, request }) {
  const existingOffers = await repository.findOffersByRequestId(request.id);
  const excludedIds = existingOffers.map((o) => o.ambulance_id);
  const eligible = await findEligibleAmbulances(
    Number(request.pickup_lat),
    Number(request.pickup_lng),
    request.emergency_type,
    excludedIds
  );

  if (eligible.length === 0) {
    await repository.updateEmergencyRequest(request.id, { status: 'EXPIRED' });
    await repository.updateTrip(trip.id, { status: 'NO_AMBULANCE_AVAILABLE', state: 'SEARCHING_FOR_AMBULANCE' });
    await repository.logAudit('dispatch', trip.id, 'NO_SUITABLE_AMBULANCE', 'SYSTEM', 'DISPATCH', {
      emergency_type: request.emergency_type,
      requiredCapabilities: getRequiredCapabilities(request.emergency_type)
    });
    if (io) {
      io.to(`trip:${trip.id}`).emit('dispatch:unavailable', {
        tripId: trip.id,
        requestId: request.id,
        message: 'No suitable online ambulance is currently available for this emergency category.'
      });
    }
    return { offered: false, offer: null };
  }

  const candidate = eligible[0];
  const offeredAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + OFFER_TIMEOUT_MS).toISOString();
  const offer = await repository.createDispatchOffer({
    id: `OFFER-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    request_id: request.id,
    trip_id: trip.id,
    ambulance_id: candidate.id,
    offer_status: 'SENT',
    offered_at: offeredAt,
    expires_at: expiresAt
  });

  await repository.updateEmergencyRequest(request.id, { status: 'REQUEST_SENT' });
  await repository.updateTrip(trip.id, {
    status: 'OFFER_SENT',
    state: 'REQUEST_SENT',
    current_offer_id: offer.id,
    offered_ambulance_id: candidate.id
  });

  await repository.logAudit('dispatch_offer', offer.id, 'OFFER_SENT', 'SYSTEM', 'DISPATCH', {
    tripId: trip.id,
    ambulanceId: candidate.id,
    timeoutMs: OFFER_TIMEOUT_MS
  });

  if (io) {
    io.to(`ambulance:${candidate.id}`).emit('dispatch:offer', {
      offerId: offer.id,
      tripId: trip.id,
      trip_id: trip.id,
      requestId: request.id,
      request_id: request.id,
      ambulanceId: candidate.id,
      ambulance_id: candidate.id,
      emergencyType: request.emergency_type,
      emergency_type: request.emergency_type,
      victimCount: request.victim_count,
      victim_count: request.victim_count,
      patientName: request.patient_name || 'Emergency Patient',
      contactNumber: request.contact_number,
      pickupLatitude: Number(request.pickup_lat),
      pickupLongitude: Number(request.pickup_lng),
      pickupAddress: request.pickup_address,
      pickup_address: request.pickup_address,
      distanceKm: candidate.distanceKm,
      etaMinutes: candidate.etaMinutes,
      offeredAt,
      expiresAt,
      timeoutSeconds: Math.round(OFFER_TIMEOUT_MS / 1000)
    });

    io.to(`trip:${trip.id}`).emit('dispatch:searching', {
      tripId: trip.id,
      offerId: offer.id,
      candidateAmbulanceId: candidate.id,
      expiresAt,
      message: `Contacting nearest eligible unit (${candidate.id})...`
    });
  }

  // Schedule 20-second expiration timeout
  const timer = setTimeout(async () => {
    activeTimers.delete(offer.id);
    try {
      const currentOffer = await repository.findDispatchOfferById(offer.id);
      const currentTrip = await repository.findTripById(trip.id);
      if (!currentOffer || currentOffer.offer_status !== 'SENT') return;
      if (!currentTrip || ['ACCEPTED', 'CANCELLED', 'COMPLETED'].includes(currentTrip.status || currentTrip.state)) return;

      await repository.updateDispatchOffer(offer.id, {
        offer_status: 'EXPIRED',
        responded_at: new Date().toISOString()
      });
      await repository.logAudit('dispatch_offer', offer.id, 'OFFER_EXPIRED', 'SYSTEM', 'DISPATCH', {
        tripId: trip.id,
        ambulanceId: candidate.id
      });
      if (io) {
        io.to(`ambulance:${candidate.id}`).emit('dispatch:offerExpired', {
          offerId: offer.id,
          tripId: trip.id
        });
      }
      await offerNextAmbulance({ io, trip: currentTrip, request });
    } catch (err) {
      console.error('[Dispatch Timer Error]', err);
    }
  }, OFFER_TIMEOUT_MS);

  activeTimers.set(offer.id, timer);
  return { offered: true, offer, candidate };
}

module.exports = {
  OFFER_TIMEOUT_MS,
  CATEGORY_CAPABILITY_MAP,
  resolveEmergencyKey,
  getRequiredCapabilities,
  resolveAmbulanceCategory,
  findEligibleAmbulances,
  offerNextAmbulance,
  clearOfferTimer,
  acceptLocks
};
