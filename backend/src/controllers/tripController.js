const db = require('../db');
const repository = require('../db/repository');
const { authorizeTripAccess } = require('../middleware/auth');
const dispatchService = require('../services/dispatchService');
const routingService = require('../services/routingService');

const VALID_STATUSES = [
  'REQUESTED',
  'SEARCHING',
  'OFFER_SENT',
  'ASSIGNED',
  'ACCEPTED',
  'EN_ROUTE_PICKUP',
  'EN_ROUTE_TO_PICKUP',
  'ARRIVED_AT_PICKUP',
  'PICKUP_CONFIRMED',
  'PATIENT_ONBOARD',
  'HOSPITAL_SELECTION',
  'EN_ROUTE_HOSPITAL',
  'EN_ROUTE_TO_HOSPITAL',
  'ARRIVED_HOSPITAL',
  'COMPLETED',
  'CANCELLED'
];

function normalizeTripStateForSql(status) {
  const map = {
    REQUESTED: 'REQUEST_CREATED',
    SEARCHING: 'SEARCHING_FOR_AMBULANCE',
    OFFER_SENT: 'REQUEST_SENT',
    ASSIGNED: 'ACCEPTED',
    EN_ROUTE_PICKUP: 'EN_ROUTE_TO_PICKUP',
    ARRIVED_AT_PICKUP: 'EN_ROUTE_TO_PICKUP',
    PATIENT_ONBOARD: 'PICKUP_CONFIRMED',
    EN_ROUTE_HOSPITAL: 'EN_ROUTE_TO_HOSPITAL',
    ARRIVED_HOSPITAL: 'COMPLETED'
  };
  return map[status] || status;
}

async function computeCanonicalPickupRoute(ambulance, trip) {
  const ambLat = Number(ambulance.latest_lat ?? ambulance.latitude);
  const ambLng = Number(ambulance.latest_lng ?? ambulance.longitude);
  const pLat = Number(trip.pickupLatitude ?? trip.pickup_lat);
  const pLng = Number(trip.pickupLongitude ?? trip.pickup_lng);
  const intersections = await repository.findIntersections();

  try {
    const route = await routingService.computeRoadRoute(
      { lat: ambLat, lng: ambLng },
      { lat: pLat, lng: pLng }
    );
    const nodes = routingService.buildCorridorNodesForRoute(
      trip.id,
      route.waypoints,
      1,
      trip.pickup_address || 'Patient Pickup',
      intersections
    );
    return { route, nodes, routeError: null };
  } catch (err) {
    return {
      route: { waypoints: [], distanceMeters: null, durationSeconds: null, provider: 'UNAVAILABLE' },
      nodes: [],
      routeError: err.message
    };
  }
}

function emitCorridorJunctionAlerts(io, { tripId, ambulanceId, stage, nodes = [], heading = 0, speedKmh = 0 }) {
  if (!io || !tripId) return;
  io.to('v2i:corridor-feed').emit('v2i:junction-alerts', {
    tripId,
    ambulance_id: ambulanceId,
    stage: stage || 'PICKUP_STAGE',
    heading: Number.isFinite(Number(heading)) ? Math.round(Number(heading)) : 0,
    speedKmh: Number(speedKmh || 0),
    gpsTimestamp: new Date().toISOString(),
    junctions: (nodes || []).map((n) => ({
      id: n.id,
      node_key: n.node_key,
      name: n.name,
      status: n.status || 'UPCOMING',
      distance_m: Number.isFinite(Number(n.distanceMeters)) ? Math.round(Number(n.distanceMeters)) : null,
      approachBearing: n.approachBearing,
      linkedDeviceId: n.linkedDeviceId,
      linkedIntersectionId: n.linkedIntersectionId
    }))
  });
}

async function clearActiveAlertsForTrip(io, tripId) {
  const existing = db.alert_events.find((a) => a.trip_id === tripId && a.state === 'ACTIVE');
  const clearedAt = new Date().toISOString();
  for (const alert of existing) {
    await repository.updateAlertEvent(alert.id, { state: 'CLEARED', cleared_at: clearedAt });
    if (io) {
      if (alert.alert_type === 'V2V') {
        io.to(`v2v:${alert.target_device_id}`).emit('v2v:cleared', {
          deviceId: alert.target_device_id,
          tripId,
          ambulanceId: alert.ambulance_id,
          clearedAt
        });
      } else if (alert.alert_type === 'V2I') {
        io.to(`v2i:${alert.target_device_id}`).emit('v2i:cleared', {
          deviceId: alert.target_device_id,
          tripId,
          ambulanceId: alert.ambulance_id,
          state: 'CLEARED',
          clearedAt
        });
      }
    }
  }
  if (io) {
    io.to('v2i:corridor-feed').emit('v2i:junction-alerts', {
      tripId,
      cleared: true,
      junctions: []
    });
  }
}

exports.requestTrip = async (req, res) => {
  try {
    const {
      patient_name = '',
      contact,
      emergency_type,
      pickup_address,
      pickup_lat,
      pickup_lng,
      victim_count = 1,
      notes = ''
    } = req.body;

    const effectiveContact = (contact || req.auth?.contactNumber || '').trim();
    const parsedLat = parseFloat(pickup_lat);
    const parsedLng = parseFloat(pickup_lng);
    const parsedVictims = parseInt(victim_count, 10) || 1;

    if (!effectiveContact || !emergency_type || parsedVictims < 1) {
      return res.status(400).json({
        success: false,
        message: 'Verified contact number, emergency category, and valid victim count are required.'
      });
    }

    if (!routingService.isValidCoord(parsedLat, parsedLng)) {
      return res.status(400).json({
        success: false,
        message: 'Valid pickup latitude and longitude coordinates are required.'
      });
    }

    const suffix = `${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 100)}`;
    const requestId = `REQ-CX-${suffix}`;
    const tripId = `TRIP-CX-${suffix}`;
    const resolvedAddress = pickup_address || `Coordinates (${parsedLat.toFixed(4)}, ${parsedLng.toFixed(4)})`;

    const reqRecord = {
      id: requestId,
      guest_session_id: req.auth.guestSessionId,
      requester_user_id: null,
      contact_number: effectiveContact,
      patient_name: patient_name ? patient_name.trim() : null,
      emergency_type,
      victim_count: parsedVictims,
      pickup_lat: parsedLat,
      pickup_lng: parsedLng,
      pickup_address: resolvedAddress,
      status: 'SEARCHING_FOR_AMBULANCE'
    };

    const newTrip = {
      id: tripId,
      request_id: requestId,
      guest_session_id: req.auth.guestSessionId,
      customerId: req.auth.id,
      ambulanceId: null,
      ambulance_id: null,
      driver_id: null,
      hospitalId: null,
      hospital_id: null,
      emergencyType: emergency_type,
      emergency_type,
      victim_count: parsedVictims,
      patient_name: patient_name ? patient_name.trim() : null,
      contact: effectiveContact,
      pickup_address: resolvedAddress,
      pickup_lat: parsedLat,
      pickup_lng: parsedLng,
      pickupLatitude: parsedLat,
      pickupLongitude: parsedLng,
      destinationLatitude: null,
      destinationLongitude: null,
      ambulance_lat: null,
      ambulance_lng: null,
      ambulance_heading: 0,
      ambulance_speed_kmh: 0,
      gps_timestamp: null,
      gps_accuracy: null,
      tripStage: 'PICKUP_STAGE',
      status: 'SEARCHING',
      state: 'SEARCHING_FOR_AMBULANCE',
      pickupRouteWaypoints: [],
      hospitalRouteWaypoints: [],
      activeRouteWaypoints: [],
      nodes: [],
      distanceMeters: null,
      etaSeconds: null,
      startedAt: new Date().toISOString(),
      acceptedAt: null,
      arrivedPickupAt: null,
      arrivedHospitalAt: null,
      completedAt: null,
      notes
    };

    await repository.createEmergencyRequestAndTrip(reqRecord, newTrip);
    db.recordTripTransition(tripId, 'NONE', 'SEARCHING', { emergency_type, victimCount: parsedVictims });
    await repository.logAudit('trip', tripId, 'TRIP_REQUESTED', req.auth.role, req.auth.id, {
      emergency_type,
      victimCount: parsedVictims
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`trip:${tripId}`).emit('trip:created', { trip: newTrip });
    }

    // Trigger real backend capability-mapped dispatch with 20s response timer
    const dispatchResult = await dispatchService.offerNextAmbulance({
      io,
      trip: newTrip,
      request: reqRecord
    });

    const latestTrip = await repository.findTripById(tripId);

    return res.status(201).json({
      success: true,
      message: dispatchResult.offered
        ? `Emergency request submitted. Waiting for driver (${dispatchResult.candidate.id}) confirmation.`
        : 'Emergency request created, but no suitable online ambulance is currently available.',
      trip: latestTrip,
      dispatched: dispatchResult.offered,
      offer: dispatchResult.offer
    });
  } catch (err) {
    console.error('[Trip Request Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to create emergency request.' });
  }
};

exports.respondToOffer = async (req, res) => {
  try {
    const tripId = req.params.id;
    const { decision, reason = '' } = req.body;
    const ambulanceId = req.auth?.ambulanceId;

    if (!ambulanceId) {
      return res.status(403).json({ success: false, message: 'Authenticated driver ambulance profile required.' });
    }
    if (!['ACCEPT', 'REJECT'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'decision must be ACCEPT or REJECT.' });
    }

    const trip = await repository.findTripById(tripId);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    const request = trip.request_id ? await repository.findRequestById(trip.request_id) : null;
    const pendingOffer = await repository.findPendingOfferForAmbulance(ambulanceId);
    const matchesOffer =
      pendingOffer &&
      (pendingOffer.trip_id === tripId || (request && pendingOffer.request_id === request.id));

    if (!matchesOffer && trip.offered_ambulance_id !== ambulanceId) {
      return res.status(403).json({
        success: false,
        message: 'No active dispatch offer exists for this ambulance on this trip.'
      });
    }

    const io = req.app.get('io');

    if (decision === 'REJECT') {
      if (pendingOffer) {
        dispatchService.clearOfferTimer(pendingOffer.id);
        await repository.updateDispatchOffer(pendingOffer.id, {
          offer_status: 'REJECTED',
          rejection_reason: reason || 'Declined by driver',
          responded_at: new Date().toISOString()
        });
      }
      await repository.logAudit('trip', tripId, 'OFFER_REJECTED', req.auth.role, req.auth.id, {
        ambulanceId,
        reason: reason || 'Declined by driver'
      });
      if (io) {
        io.to(`ambulance:${ambulanceId}`).emit('dispatch:offerCleared', { tripId, reason: 'REJECTED' });
      }
      if (request) {
        await dispatchService.offerNextAmbulance({ io, trip, request });
      }
      return res.status(200).json({ success: true, message: 'Dispatch offer rejected; routing to next available ambulance.' });
    }

    // ACCEPT path — atomic single-winner lock prevents dual-driver acceptances
    if (dispatchService.acceptLocks.has(tripId) || (trip.ambulance_id && trip.ambulance_id !== ambulanceId)) {
      return res.status(409).json({
        success: false,
        message: 'This emergency has already been accepted by another ambulance.'
      });
    }

    dispatchService.acceptLocks.add(tripId);
    try {
      const latestTrip = await repository.findTripById(tripId);
      if (['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(latestTrip.status || latestTrip.state)) {
        return res.status(409).json({
          success: false,
          message: `Trip is already ${latestTrip.status || latestTrip.state}.`
        });
      }
      if (latestTrip.ambulance_id && latestTrip.ambulance_id !== ambulanceId) {
        return res.status(409).json({
          success: false,
          message: 'Trip was already claimed by another driver.'
        });
      }

      if (pendingOffer) {
        dispatchService.clearOfferTimer(pendingOffer.id);
        await repository.updateDispatchOffer(pendingOffer.id, {
          offer_status: 'ACCEPTED',
          responded_at: new Date().toISOString()
        });
      }

      const ambulance = await repository.findAmbulanceById(ambulanceId);
      const { route, nodes, routeError } = await computeCanonicalPickupRoute(ambulance, latestTrip);
      const acceptedAt = new Date().toISOString();

      await repository.updateAmbulance(ambulanceId, {
        status: 'BUSY',
        availability_state: 'BUSY'
      });

      if (request) {
        await repository.updateEmergencyRequest(request.id, { status: 'ACCEPTED' });
      }

      const ambLat = Number(ambulance.latest_lat ?? ambulance.latitude);
      const ambLng = Number(ambulance.latest_lng ?? ambulance.longitude);

      const updatedTrip = await repository.updateTrip(tripId, {
        ambulance_id: ambulanceId,
        ambulanceId,
        driver_id: req.auth.id,
        status: 'EN_ROUTE_TO_PICKUP',
        state: 'EN_ROUTE_TO_PICKUP',
        tripStage: 'PICKUP_STAGE',
        acceptedAt,
        accepted_at: acceptedAt,
        ambulance_lat: ambLat,
        ambulance_lng: ambLng,
        ambulance_heading: Number(ambulance.gps_heading ?? ambulance.heading ?? 0),
        ambulance_speed_kmh: Number(ambulance.gps_speed_kmh ?? ambulance.speed_kmh ?? 0),
        gps_timestamp: ambulance.gps_timestamp || acceptedAt,
        pickupRouteWaypoints: route.waypoints,
        activeRouteWaypoints: route.waypoints,
        nodes,
        distanceMeters: route.distanceMeters,
        etaSeconds: route.durationSeconds,
        routeError
      });

      await repository.upsertCorridorNodesForTrip(tripId, nodes);
      db.recordTripTransition(tripId, latestTrip.status || 'OFFER_SENT', 'EN_ROUTE_TO_PICKUP', {
        ambulance_id: ambulanceId,
        driver_id: req.auth.id
      });
      await repository.logAudit('trip', tripId, 'DISPATCH_ACCEPTED', req.auth.role, req.auth.id, {
        ambulanceId,
        distanceMeters: route.distanceMeters
      });

      const refreshedAmbulance = await repository.findAmbulanceById(ambulanceId);
      const syncPayload = {
        trip: { ...updatedTrip, nodes },
        ambulance: refreshedAmbulance,
        hospital: null,
        nodes
      };

      if (io) {
        io.to(`trip:${tripId}`).emit('trip:assigned', syncPayload);
        io.to(`trip:${tripId}`).emit('trip:synced', syncPayload);
        io.to(`ambulance:${ambulanceId}`).emit('trip:assigned', syncPayload);
        io.to(`ambulance:${ambulanceId}`).emit('trip:synced', syncPayload);
        emitCorridorJunctionAlerts(io, {
          tripId,
          ambulanceId,
          stage: 'PICKUP_STAGE',
          nodes,
          heading: updatedTrip.ambulance_heading,
          speedKmh: updatedTrip.ambulance_speed_kmh
        });
      }

      return res.status(200).json({
        success: true,
        message: `Dispatch accepted. Canonical pickup route active for ${ambulanceId}.`,
        ...syncPayload
      });
    } finally {
      dispatchService.acceptLocks.delete(tripId);
    }
  } catch (err) {
    console.error('[Respond To Offer Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to process dispatch offer response.' });
  }
};

exports.cancelTrip = async (req, res) => {
  try {
    const tripId = req.params.id;
    const { reason = 'Cancelled by requester before pickup' } = req.body;
    const trip = await repository.findTripById(tripId);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }
    if (!authorizeTripAccess(trip, req.auth)) {
      return res.status(403).json({ success: false, message: 'Access denied: you cannot cancel another user\'s trip.' });
    }

    const currentState = trip.status || trip.state;
    if (['PICKUP_CONFIRMED', 'PATIENT_ONBOARD', 'HOSPITAL_SELECTION', 'EN_ROUTE_TO_HOSPITAL', 'EN_ROUTE_HOSPITAL', 'COMPLETED'].includes(currentState)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel emergency after patient pickup has been confirmed.'
      });
    }
    if (currentState === 'CANCELLED') {
      return res.status(200).json({ success: true, trip });
    }

    const cancelledAt = new Date().toISOString();
    if (trip.current_offer_id) {
      dispatchService.clearOfferTimer(trip.current_offer_id);
      await repository.updateDispatchOffer(trip.current_offer_id, {
        offer_status: 'EXPIRED',
        rejection_reason: reason,
        responded_at: cancelledAt
      });
    }
    if (trip.request_id) {
      await repository.updateEmergencyRequest(trip.request_id, {
        status: 'CANCELLED',
        cancellation_reason: reason,
        cancelled_at: cancelledAt
      });
    }

    const assignedAmbId = trip.ambulance_id || trip.ambulanceId;
    if (assignedAmbId) {
      await repository.updateAmbulance(assignedAmbId, {
        status: 'AVAILABLE',
        availability_state: 'AVAILABLE'
      });
    }

    const updatedTrip = await repository.updateTrip(tripId, {
      status: 'CANCELLED',
      state: 'CANCELLED',
      cancellation_reason: reason,
      cancelled_at: cancelledAt
    });

    const io = req.app.get('io');
    await clearActiveAlertsForTrip(io, tripId);
    db.recordTripTransition(tripId, currentState, 'CANCELLED', { actorId: req.auth.id, reason });
    await repository.logAudit('trip', tripId, 'TRIP_CANCELLED', req.auth.role, req.auth.id, { reason });

    if (io) {
      const payload = { tripId, status: 'CANCELLED', reason, cancelledAt, trip: updatedTrip };
      io.to(`trip:${tripId}`).emit('trip:cancelled', payload);
      io.to(`trip:${tripId}`).emit('trip:statusChanged', payload);
      if (assignedAmbId) {
        io.to(`ambulance:${assignedAmbId}`).emit('trip:cancelled', payload);
      }
      if (trip.offered_ambulance_id && trip.offered_ambulance_id !== assignedAmbId) {
        io.to(`ambulance:${trip.offered_ambulance_id}`).emit('dispatch:offerCleared', { tripId, reason: 'CANCELLED' });
      }
    }

    return res.status(200).json({ success: true, trip: updatedTrip });
  } catch (err) {
    console.error('[Cancel Trip Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to cancel emergency request.' });
  }
};

exports.selectAmbulance = async (req, res) => {
  try {
    const { id } = req.params;
    const { ambulance_id } = req.body;

    if (!ambulance_id) {
      return res.status(400).json({ success: false, message: 'ambulance_id is required.' });
    }

    const ambulance = await repository.findAmbulanceById(ambulance_id);
    if (!ambulance) {
      return res.status(404).json({ success: false, message: 'Ambulance not found.' });
    }

    if (req.auth && req.auth.role === 'DRIVER' && req.auth.ambulanceId !== ambulance.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: driver can only assign their own ambulance.'
      });
    }

    const trip = await repository.findTripById(id);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    const { route, nodes, routeError } = await computeCanonicalPickupRoute(ambulance, trip);
    const oldStatus = trip.status || trip.state;
    const acceptedAt = new Date().toISOString();
    const updatedTrip = await repository.updateTrip(id, {
      ambulanceId: ambulance.id,
      ambulance_id: ambulance.id,
      status: 'EN_ROUTE_TO_PICKUP',
      state: 'ACCEPTED',
      tripStage: 'PICKUP_STAGE',
      acceptedAt,
      accepted_at: acceptedAt,
      pickupRouteWaypoints: route.waypoints,
      activeRouteWaypoints: route.waypoints,
      nodes,
      distanceMeters: route.distanceMeters,
      etaSeconds: route.durationSeconds,
      routeError
    });

    await repository.upsertCorridorNodesForTrip(id, nodes);
    await repository.updateAmbulance(ambulance.id, {
      status: 'BUSY',
      availability_state: 'BUSY'
    });
    db.recordTripTransition(id, oldStatus, 'ACCEPTED', { ambulance_id: ambulance.id });
    await repository.logAudit('trip', id, 'AMBULANCE_ASSIGNED', req.auth.role, req.auth.id, { ambulance_id: ambulance.id });

    const io = req.app.get('io');
    const payload = { tripId: id, trip: { ...updatedTrip, nodes }, ambulance, nodes };
    if (io) {
      io.to(`trip:${id}`).emit('trip:assigned', payload);
      io.to(`trip:${id}`).emit('trip:synced', payload);
      io.to(`ambulance:${ambulance.id}`).emit('trip:assigned', payload);
    }

    return res.status(200).json({
      success: true,
      message: `Ambulance ${ambulance.id} assigned to emergency trip.`,
      trip: updatedTrip,
      ambulance,
      nodes
    });
  } catch (err) {
    console.error('[Select Ambulance Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to assign ambulance.' });
  }
};

exports.selectHospital = async (req, res) => {
  try {
    const { id } = req.params;
    const { hospital_id, custom_hospital } = req.body;

    if (!hospital_id && !custom_hospital) {
      return res.status(400).json({ success: false, message: 'hospital_id or custom_hospital is required.' });
    }

    const trip = await repository.findTripById(id);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    if (!authorizeTripAccess(trip, req.auth)) {
      return res.status(403).json({ success: false, message: 'Access denied: you are not authorized for this trip.' });
    }

    let hospital = null;
    if (hospital_id) {
      const hospitals = await repository.findHospitals();
      hospital = hospitals.find((h) => h.id === hospital_id) || null;
    } else if (custom_hospital && routingService.isValidCoord(Number(custom_hospital.latitude), Number(custom_hospital.longitude))) {
      hospital = {
        id: custom_hospital.id || `HOSP-CUSTOM-${Date.now().toString().slice(-4)}`,
        name: custom_hospital.name || 'Selected Custom Hospital',
        address: custom_hospital.address || 'Pune',
        latitude: Number(custom_hospital.latitude),
        longitude: Number(custom_hospital.longitude),
        helpline: custom_hospital.helpline || '+91 112',
        isCustom: true
      };
    }

    if (!hospital) {
      return res.status(404).json({ success: false, message: 'Selected hospital not found or invalid coordinates.' });
    }

    const amb = (trip.ambulance_id || trip.ambulanceId)
      ? await repository.findAmbulanceById(trip.ambulance_id || trip.ambulanceId)
      : null;

    const originLat = Number(amb?.latest_lat ?? amb?.latitude ?? trip.pickupLatitude ?? trip.pickup_lat);
    const originLng = Number(amb?.latest_lng ?? amb?.longitude ?? trip.pickupLongitude ?? trip.pickup_lng);
    const intersections = await repository.findIntersections();

    let route = { waypoints: [], distanceMeters: null, durationSeconds: null, provider: 'UNAVAILABLE' };
    let nodes = [];
    let routeError = null;
    try {
      route = await routingService.computeRoadRoute(
        { lat: originLat, lng: originLng },
        { lat: hospital.latitude, lng: hospital.longitude }
      );
      nodes = routingService.buildCorridorNodesForRoute(id, route.waypoints, 2, hospital.name, intersections);
    } catch (err) {
      routeError = err.message;
    }

    const oldStatus = trip.status || trip.state;
    const updatedTrip = await repository.updateTrip(id, {
      hospitalId: hospital.isCustom ? null : hospital.id,
      hospital_id: hospital.isCustom ? null : hospital.id,
      custom_hospital_name: hospital.isCustom ? hospital.name : null,
      custom_hospital_lat: hospital.isCustom ? hospital.latitude : null,
      custom_hospital_lng: hospital.isCustom ? hospital.longitude : null,
      hospital_name: hospital.name,
      destinationLatitude: hospital.latitude,
      destinationLongitude: hospital.longitude,
      hospitalRouteWaypoints: route.waypoints,
      activeRouteWaypoints: route.waypoints,
      nodes,
      distanceMeters: route.distanceMeters,
      etaSeconds: route.durationSeconds,
      routeError,
      tripStage: 'HOSPITAL_STAGE',
      status: 'EN_ROUTE_TO_HOSPITAL',
      state: 'EN_ROUTE_TO_HOSPITAL'
    });

    await repository.upsertCorridorNodesForTrip(id, nodes);
    db.recordTripTransition(id, oldStatus, 'EN_ROUTE_TO_HOSPITAL', { hospital_id: hospital.id, hospital_name: hospital.name });
    await repository.logAudit('trip', id, 'HOSPITAL_SELECTED', req.auth.role, req.auth.id, { hospital: hospital.name });

    const io = req.app.get('io');
    const syncPayload = {
      tripId: id,
      trip: { ...updatedTrip, nodes },
      ambulance: amb,
      hospital,
      nodes,
      status: 'EN_ROUTE_TO_HOSPITAL'
    };

    if (io) {
      io.to(`trip:${id}`).emit('trip:statusChanged', syncPayload);
      io.to(`trip:${id}`).emit('trip:synced', syncPayload);
      io.to(`trip:${id}`).emit('corridor:node-update', { tripId: id, ambulanceId: amb?.id, nodes, stage: 'HOSPITAL_STAGE' });
      if (amb?.id) {
        io.to(`ambulance:${amb.id}`).emit('trip:synced', syncPayload);
        io.to(`ambulance:${amb.id}`).emit('corridor:node-update', { tripId: id, ambulanceId: amb.id, nodes, stage: 'HOSPITAL_STAGE' });
      }
      emitCorridorJunctionAlerts(io, {
        tripId: id,
        ambulanceId: amb?.id,
        stage: 'HOSPITAL_STAGE',
        nodes,
        heading: updatedTrip.ambulance_heading,
        speedKmh: updatedTrip.ambulance_speed_kmh
      });
    }

    return res.status(200).json({
      success: true,
      message: `Hospital ${hospital.name} locked as destination for both driver and requester.`,
      ...syncPayload
    });
  } catch (err) {
    console.error('[Select Hospital Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to set hospital destination.' });
  }
};

exports.getTripCorridor = async (req, res) => {
  try {
    const { id } = req.params;
    const trip = await repository.findTripById(id);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    if (!authorizeTripAccess(trip, req.auth)) {
      return res.status(403).json({ success: false, message: 'Access denied: you are not authorized to view this trip.' });
    }

    const nodes = await repository.findCorridorNodesForTrip(trip.id);
    const ambId = trip.ambulanceId || trip.ambulance_id;
    const hospId = trip.hospitalId || trip.hospital_id;
    const ambulance = ambId ? await repository.findAmbulanceById(ambId) : null;
    const hospitals = hospId ? await repository.findHospitals() : [];
    const hospital = hospId
      ? hospitals.find((h) => h.id === hospId) || null
      : (trip.custom_hospital_name
          ? {
              id: 'CUSTOM',
              name: trip.custom_hospital_name,
              latitude: trip.custom_hospital_lat,
              longitude: trip.custom_hospital_lng
            }
          : null);

    return res.status(200).json({
      success: true,
      trip,
      ambulance,
      hospital,
      nodes,
      boards: []
    });
  } catch (err) {
    console.error('[Corridor Fetch Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve corridor status.' });
  }
};

exports.getActiveTrips = async (req, res) => {
  try {
    const scopedTrips = await repository.findTripsForActor(req.auth);
    const activeTrips = scopedTrips.filter((t) => {
      const s = t.status || t.state;
      return !['COMPLETED', 'TRIP_SUMMARY_GENERATED', 'CANCELLED', 'EXPIRED'].includes(s);
    });
    const hospitals = await repository.findHospitals();
    const enriched = await Promise.all(activeTrips.map(async (trip) => {
      const ambId = trip.ambulanceId || trip.ambulance_id;
      const hospId = trip.hospitalId || trip.hospital_id;
      const ambulance = ambId ? await repository.findAmbulanceById(ambId) : null;
      const hospital = hospId
        ? hospitals.find((h) => h.id === hospId) || null
        : (trip.custom_hospital_name
            ? {
                id: 'CUSTOM',
                name: trip.custom_hospital_name,
                latitude: trip.custom_hospital_lat,
                longitude: trip.custom_hospital_lng
              }
            : null);
      const nodes = await repository.findCorridorNodesForTrip(trip.id);
      return {
        ...trip,
        ambulance,
        hospital,
        nodes
      };
    }));

    // Include pending dispatch offer if authenticated driver has one awaiting acceptance
    let pendingOffer = null;
    if (req.auth?.role === 'DRIVER' && req.auth.ambulanceId) {
      const offer = await repository.findPendingOfferForAmbulance(req.auth.ambulanceId);
      if (offer && (!offer.expires_at || Date.parse(offer.expires_at) > Date.now())) {
        const offerTrip = offer.trip_id
          ? await repository.findTripById(offer.trip_id)
          : db.trips.findOne((t) => t.request_id === offer.request_id);
        const offerReq = await repository.findRequestById(offer.request_id);
        if (offerTrip && offerReq) {
          pendingOffer = {
            offerId: offer.id,
            tripId: offerTrip.id,
            requestId: offerReq.id,
            ambulanceId: req.auth.ambulanceId,
            emergencyType: offerReq.emergency_type,
            victimCount: offerReq.victim_count,
            patientName: offerReq.patient_name || 'Emergency Patient',
            contactNumber: offerReq.contact_number,
            pickupLatitude: Number(offerReq.pickup_lat),
            pickupLongitude: Number(offerReq.pickup_lng),
            pickupAddress: offerReq.pickup_address,
            offeredAt: offer.offered_at,
            expiresAt: offer.expires_at
          };
        }
      }
    }

    return res.status(200).json({
      success: true,
      count: enriched.length,
      trips: enriched,
      pendingOffer
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve active trips.' });
  }
};

exports.getTripById = async (req, res) => {
  try {
    const trip = await repository.findTripById(req.params.id);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    if (!authorizeTripAccess(trip, req.auth)) {
      return res.status(403).json({ success: false, message: 'Access denied: you cannot view another user\'s trip.' });
    }

    const ambId = trip.ambulanceId || trip.ambulance_id;
    const hospId = trip.hospitalId || trip.hospital_id;
    const ambulance = ambId ? await repository.findAmbulanceById(ambId) : null;
    const hospitals = hospId ? await repository.findHospitals() : [];
    const hospital = hospId
      ? hospitals.find((h) => h.id === hospId) || null
      : (trip.custom_hospital_name
          ? {
              id: 'CUSTOM',
              name: trip.custom_hospital_name,
              latitude: trip.custom_hospital_lat,
              longitude: trip.custom_hospital_lng
            }
          : null);
    const nodes = await repository.findCorridorNodesForTrip(trip.id);

    return res.status(200).json({ success: true, trip: { ...trip, nodes }, ambulance, hospital, nodes });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.updateTripStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const tripId = req.params.id;

    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status '${status}'. Must be one of: ${VALID_STATUSES.join(', ')}`
      });
    }

    const trip = await repository.findTripById(tripId);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    if (!authorizeTripAccess(trip, req.auth)) {
      return res.status(403).json({ success: false, message: 'Access denied: driver is not assigned to this trip.' });
    }

    const oldStatus = trip.status || trip.state;
    const updates = { status, state: normalizeTripStateForSql(status) };
    const ts = new Date().toISOString();

    if (status === 'ACCEPTED') {
      updates.acceptedAt = ts;
      updates.accepted_at = ts;
    } else if (status === 'EN_ROUTE_PICKUP' || status === 'EN_ROUTE_TO_PICKUP') {
      updates.tripStage = 'PICKUP_STAGE';
      updates.startedAt = trip.startedAt || ts;
    } else if (status === 'ARRIVED_AT_PICKUP') {
      updates.tripStage = 'PICKUP_STAGE';
      updates.distanceMeters = 0;
      updates.etaSeconds = 0;
    } else if (status === 'PATIENT_ONBOARD' || status === 'PICKUP_CONFIRMED' || status === 'HOSPITAL_SELECTION') {
      updates.arrivedPickupAt = ts;
      updates.pickup_confirmed_at = ts;
      updates.tripStage = 'HOSPITAL_STAGE';
      updates.distanceMeters = 0;
      updates.etaSeconds = 0;
    } else if (status === 'EN_ROUTE_TO_HOSPITAL' || status === 'EN_ROUTE_HOSPITAL') {
      updates.tripStage = 'HOSPITAL_STAGE';
    } else if (status === 'ARRIVED_HOSPITAL' || status === 'COMPLETED') {
      updates.arrivedHospitalAt = ts;
      updates.completedAt = ts;
      updates.completed_at = ts;
      updates.distanceMeters = 0;
      updates.etaSeconds = 0;
    }

    const updated = await repository.updateTrip(tripId, updates);
    const io = req.app.get('io');
    const ambId = updated.ambulanceId || updated.ambulance_id;

    let summary = null;
    if (status === 'COMPLETED') {
      if (ambId) {
        // Return registered unit to AVAILABLE so next patient request always finds a ready ambulance
        await repository.updateAmbulance(ambId, {
          status: 'AVAILABLE',
          availability_state: 'AVAILABLE'
        });
      }
      if (trip.request_id) {
        await repository.updateEmergencyRequest(trip.request_id, { status: 'COMPLETED' });
      }
      await clearActiveAlertsForTrip(io, tripId);

      const startMs = Date.parse(updated.startedAt || updated.created_at || ts);
      const endMs = Date.parse(ts);
      const durationSeconds = Number.isFinite(startMs) ? Math.max(0, Math.round((endMs - startMs) / 1000)) : 0;
      const nodes = await repository.findCorridorNodesForTrip(tripId);

      summary = {
        tripId,
        ambulanceId: ambId,
        hospitalName: updated.hospital_name || updated.custom_hospital_name || 'Receiving Hospital',
        emergencyType: updated.emergencyType || updated.emergency_type,
        startedAt: updated.startedAt || updated.created_at,
        acceptedAt: updated.acceptedAt || updated.accepted_at,
        pickupConfirmedAt: updated.arrivedPickupAt || updated.pickup_confirmed_at,
        completedAt: ts,
        durationSeconds,
        intersectionsPassedCount: nodes.filter((n) => n.status === 'PASSED' || n.status === 'ACTIVE').length
      };
      await repository.updateTrip(tripId, { summary });
    }

    db.recordTripTransition(tripId, oldStatus, status, { actorId: req.auth ? req.auth.id : 'SYSTEM' });
    await repository.logAudit('trip', tripId, 'TRIP_STATUS_UPDATED', req.auth.role, req.auth.id, {
      fromStatus: oldStatus,
      status
    });

    if (io) {
      const ambObj = ambId ? await repository.findAmbulanceById(ambId) : null;
      const hospId = updated.hospitalId || updated.hospital_id;
      const hospList = hospId ? await repository.findHospitals() : [];
      const hospObj = hospId
        ? (hospList.find((h) => h.id === hospId) || null)
        : (updated.custom_hospital_name
            ? {
                id: 'CUSTOM',
                name: updated.custom_hospital_name,
                latitude: updated.custom_hospital_lat,
                longitude: updated.custom_hospital_lng
              }
            : null);
      const latestNodes = await repository.findCorridorNodesForTrip(tripId);
      const payload = { tripId, fromStatus: oldStatus, status, trip: updated, ambulance: ambObj, hospital: hospObj, nodes: latestNodes, summary };
      io.to(`trip:${tripId}`).emit('trip:statusChanged', payload);
      io.to(`trip:${tripId}`).emit('trip:synced', payload);
      if (status === 'COMPLETED') {
        io.to(`trip:${tripId}`).emit('trip:completed', payload);
      }
      if (ambId) {
        io.to(`ambulance:${ambId}`).emit('trip:statusChanged', payload);
        io.to(`ambulance:${ambId}`).emit('trip:synced', payload);
        if (status === 'COMPLETED') {
          io.to(`ambulance:${ambId}`).emit('trip:completed', payload);
        }
      }
    }

    return res.status(200).json({ success: true, trip: updated, summary });
  } catch (err) {
    console.error('[Update Trip Status Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to update trip status.' });
  }
};
