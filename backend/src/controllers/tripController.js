const db = require('../db');
const repository = require('../db/repository');
const { authorizeTripAccess } = require('../middleware/auth');

// Valid trip lifecycle statuses
const VALID_STATUSES = [
  'REQUESTED',
  'SEARCHING',
  'ASSIGNED',
  'ACCEPTED',
  'EN_ROUTE_PICKUP',
  'PATIENT_ONBOARD',
  'EN_ROUTE_HOSPITAL',
  'ARRIVED_HOSPITAL',
  'COMPLETED',
  'CANCELLED'
];

exports.requestTrip = async (req, res) => {
  try {
    const {
      patient_name,
      contact,
      emergency_type,
      pickup_address,
      pickup_lat,
      pickup_lng,
      destination_lat,
      destination_lng,
      notes = ''
    } = req.body;

    const effectiveContact = contact || (req.auth && req.auth.contactNumber);
    if (!patient_name || !effectiveContact || !emergency_type) {
      return res.status(400).json({
        success: false,
        message: 'Patient name, contact number, and emergency type are required.'
      });
    }

    if (!pickup_lat || !pickup_lng) {
      return res.status(400).json({
        success: false,
        message: 'Pickup latitude and longitude are required.'
      });
    }

    const requestId = `REQ-CX-${Date.now().toString().slice(-6)}`;
    const tripId = `TRIP-CX-${Date.now().toString().slice(-4)}`;
    const victimCount = Number(req.body.victim_count) || 1;
    const reqRecord = {
      id: requestId,
      guest_session_id: req.auth.guestSessionId,
      requester_user_id: null,
      contact_number: effectiveContact,
      patient_name,
      emergency_type,
      victim_count: victimCount,
      pickup_lat: parseFloat(pickup_lat),
      pickup_lng: parseFloat(pickup_lng),
      pickup_address: pickup_address || `Coordinates (${parseFloat(pickup_lat).toFixed(4)}, ${parseFloat(pickup_lng).toFixed(4)})`,
      status: 'REQUEST_CREATED'
    };

    const newTrip = {
      id: tripId,
      request_id: requestId,
      guest_session_id: req.auth.guestSessionId,
      customerId: req.auth.id,
      ambulanceId: null,
      ambulance_id: null,
      hospitalId: null,
      hospital_id: null,
      emergencyType: emergency_type,
      emergency_type,
      victim_count: victimCount,
      patient_name,
      contact: effectiveContact,
      pickup_address: reqRecord.pickup_address,
      pickupLatitude: parseFloat(pickup_lat),
      pickupLongitude: parseFloat(pickup_lng),
      destinationLatitude: destination_lat ? parseFloat(destination_lat) : null,
      destinationLongitude: destination_lng ? parseFloat(destination_lng) : null,
      status: 'REQUESTED',
      state: 'REQUEST_CREATED',
      routePolyline: null,
      distanceMeters: 3500,
      etaSeconds: 360,
      startedAt: new Date().toISOString(),
      acceptedAt: null,
      arrivedPickupAt: null,
      arrivedHospitalAt: null,
      completedAt: null,
      notes
    };

    await repository.createEmergencyRequestAndTrip(reqRecord, newTrip);
    db.recordTripTransition(tripId, 'NONE', 'REQUESTED', { patient_name, emergency_type });
    await repository.logAudit('trip', tripId, 'TRIP_REQUESTED', req.auth.role, req.auth.id, { emergency_type, victimCount });

    // Notify scoped trip room only (no unauthenticated global PII broadcast)
    const io = req.app.get('io');
    if (io) {
      io.to(`trip:${tripId}`).emit('trip:created', { trip: newTrip });
    }

    return res.status(201).json({
      success: true,
      message: 'Emergency request created successfully.',
      trip: newTrip
    });
  } catch (err) {
    console.error('[Trip Request Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to create emergency request.' });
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

    const oldStatus = trip.status || trip.state;
    const acceptedAt = new Date().toISOString();
    const updatedTrip = await repository.updateTrip(id, {
      ambulanceId: ambulance.id,
      ambulance_id: ambulance.id,
      status: 'ASSIGNED',
      state: 'AMBULANCE_ASSIGNED',
      acceptedAt,
      accepted_at: acceptedAt
    });

    await repository.updateAmbulance(ambulance.id, {
      status: 'DISPATCHED',
      availability_state: 'EN_ROUTE_PICKUP'
    });
    db.recordTripTransition(id, oldStatus, 'ASSIGNED', { ambulance_id: ambulance.id });
    await repository.logAudit('trip', id, 'AMBULANCE_ASSIGNED', req.auth.role, req.auth.id, { ambulance_id: ambulance.id });

    const io = req.app.get('io');
    if (io) {
      io.to(`trip:${id}`).emit('trip:assigned', { tripId: id, ambulance });
      io.to(`ambulance:${ambulance.id}`).emit('trip:assigned', { trip: updatedTrip });
    }

    return res.status(200).json({
      success: true,
      message: `Ambulance ${ambulance.id} assigned to emergency trip.`,
      trip: updatedTrip,
      ambulance
    });
  } catch (err) {
    console.error('[Select Ambulance Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to assign ambulance.' });
  }
};

exports.selectHospital = async (req, res) => {
  try {
    const { id } = req.params;
    const { hospital_id } = req.body;

    if (!hospital_id) {
      return res.status(400).json({ success: false, message: 'hospital_id is required.' });
    }

    const hospitals = await repository.findHospitals();
    const hospital = hospitals.find((h) => h.id === hospital_id);
    if (!hospital) {
      return res.status(404).json({ success: false, message: 'Hospital not found.' });
    }

    const trip = await repository.findTripById(id);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    if (!authorizeTripAccess(trip, req.auth)) {
      return res.status(403).json({ success: false, message: 'Access denied: you are not authorized for this trip.' });
    }

    const oldStatus = trip.status || trip.state;
    const updatedTrip = await repository.updateTrip(id, {
      hospitalId: hospital.id,
      hospital_id: hospital.id,
      destinationLatitude: hospital.latitude,
      destinationLongitude: hospital.longitude,
      status: 'EN_ROUTE_HOSPITAL',
      state: 'EN_ROUTE_HOSPITAL'
    });

    db.recordTripTransition(id, oldStatus, 'EN_ROUTE_HOSPITAL', { hospital_id: hospital.id });
    await repository.logAudit('trip', id, 'HOSPITAL_SELECTED', req.auth.role, req.auth.id, { hospital_id: hospital.id });

    // Initialize corridor nodes for this trip
    const existingNodes = db.corridor_nodes.find(n => n.trip_id === id);
    if (existingNodes.length === 0) {
      const templateNodes = db.corridor_nodes.find(n => n.trip_id === 'TRIP-CX-8841');
      templateNodes.forEach((node, idx) => {
        db.corridor_nodes.insert({
          ...node,
          id: `NODE-${id.slice(-4)}-${idx + 1}`,
          trip_id: id,
          status: idx === 0 ? 'ACTIVE' : (idx === 1 ? 'PREPARING' : 'STANDBY')
        });
      });
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`trip:${id}`).emit('trip:statusChanged', { tripId: id, status: 'EN_ROUTE_HOSPITAL', hospital });
    }

    return res.status(200).json({
      success: true,
      message: `Hospital ${hospital.name} locked as destination. Corridor activated.`,
      trip: updatedTrip,
      hospital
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

    const nodes = db.corridor_nodes.find(n => n.trip_id === trip.id);
    const boards = [];
    const ambId = trip.ambulanceId || trip.ambulance_id;
    const hospId = trip.hospitalId || trip.hospital_id;
    const ambulance = ambId ? await repository.findAmbulanceById(ambId) : null;
    const hospitals = hospId ? await repository.findHospitals() : [];
    const hospital = hospId ? hospitals.find((h) => h.id === hospId) || null : null;

    return res.status(200).json({
      success: true,
      trip,
      ambulance,
      hospital,
      nodes,
      boards
    });
  } catch (err) {
    console.error('[Corridor Fetch Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve corridor status.' });
  }
};

exports.createQRSession = async (req, res) => {
  try {
    const {
      qr_token,
      ambulance_id = 'AMB-102',
      patient_name = 'Guest QR Patient',
      phone = '+91 99999 88888',
      emergency_type = 'Emergency Trauma',
      hospital_id = 'HOSP-01'
    } = req.body;

    const ambulance = (qr_token ? db.ambulances.findOne(a => a.qr_token === qr_token) : null) || db.ambulances.findById(ambulance_id);
    const hospital = db.hospitals.findById(hospital_id) || db.hospitals.find()[0];

    const tripId = `TRIP-QR-${Date.now().toString().slice(-4)}`;
    const newTrip = {
      id: tripId,
      customerId: `GUEST-QR-${Date.now().toString().slice(-4)}`,
      ambulanceId: ambulance ? ambulance.id : 'AMB-102',
      hospitalId: hospital ? hospital.id : 'HOSP-01',
      patient_name,
      contact: phone,
      emergencyType: emergency_type,
      pickup_address: ambulance ? ambulance.address : 'Paud Road, Pune',
      pickupLatitude: ambulance ? ambulance.latitude : 18.5074,
      pickupLongitude: ambulance ? ambulance.longitude : 73.8065,
      destinationLatitude: hospital ? hospital.latitude : 18.5020,
      destinationLongitude: hospital ? hospital.longitude : 73.8290,
      status: 'EN_ROUTE_HOSPITAL',
      routePolyline: null,
      distanceMeters: 2800,
      etaSeconds: 300,
      startedAt: new Date().toISOString(),
      acceptedAt: new Date().toISOString(),
      arrivedPickupAt: new Date().toISOString(),
      arrivedHospitalAt: null,
      completedAt: null,
      notes: 'Instant passenger boarding via ambulance QR decal.'
    };

    db.trips.insert(newTrip);
    db.recordTripTransition(tripId, 'NONE', 'EN_ROUTE_HOSPITAL', { source: 'QR_STICKER_SCAN' });

    return res.status(201).json({
      success: true,
      message: 'Temporary emergency session created via QR scan.',
      session: {
        sessionId: `QR-SESS-${Date.now()}`,
        trip: newTrip,
        ambulance,
        hospital,
        whatsappHandoffUrl: `https://wa.me/919822014892?text=Emergency%20Trip%20Started%20${tripId}`
      }
    });
  } catch (err) {
    console.error('[QR Session Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to create QR emergency session.' });
  }
};

exports.getActiveTrips = async (req, res) => {
  try {
    const scopedTrips = await repository.findTripsForActor(req.auth);
    const activeTrips = scopedTrips.filter((t) => {
      const s = t.status || t.state;
      return s !== 'COMPLETED' && s !== 'CANCELLED';
    });
    const hospitals = await repository.findHospitals();
    const enriched = await Promise.all(activeTrips.map(async (trip) => {
      const ambId = trip.ambulanceId || trip.ambulance_id;
      const hospId = trip.hospitalId || trip.hospital_id;
      const ambulance = ambId ? await repository.findAmbulanceById(ambId) : null;
      const hospital = hospId ? hospitals.find((h) => h.id === hospId) || null : null;
      return {
        ...trip,
        ambulance,
        hospital
      };
    }));

    return res.status(200).json({
      success: true,
      count: enriched.length,
      trips: enriched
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
    const hospital = hospId ? hospitals.find((h) => h.id === hospId) || null : null;

    return res.status(200).json({ success: true, trip, ambulance, hospital });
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
    const updates = { status, state: status };

    if (status === 'ACCEPTED') {
      const ts = new Date().toISOString();
      updates.acceptedAt = ts;
      updates.accepted_at = ts;
    } else if (status === 'EN_ROUTE_PICKUP') {
      updates.startedAt = updates.startedAt || new Date().toISOString();
    } else if (status === 'PATIENT_ONBOARD') {
      const ts = new Date().toISOString();
      updates.arrivedPickupAt = ts;
      updates.pickup_confirmed_at = ts;
    } else if (status === 'ARRIVED_HOSPITAL' || status === 'ARRIVED') {
      updates.arrivedHospitalAt = new Date().toISOString();
      updates.distanceMeters = 0;
      updates.etaSeconds = 0;
    } else if (status === 'COMPLETED') {
      const ts = new Date().toISOString();
      updates.completedAt = ts;
      updates.completed_at = ts;
      updates.distanceMeters = 0;
      updates.etaSeconds = 0;
    }

    const updated = await repository.updateTrip(tripId, updates);
    db.recordTripTransition(tripId, oldStatus, status, { actorId: req.auth ? req.auth.id : 'SYSTEM' });
    await repository.logAudit('trip', tripId, 'TRIP_STATUS_UPDATED', req.auth.role, req.auth.id, { fromStatus: oldStatus, status });

    // Real-time notification over authorized Socket.IO rooms
    const io = req.app.get('io');
    if (io) {
      io.to(`trip:${tripId}`).emit('trip:statusChanged', { tripId, fromStatus: oldStatus, status });
      const ambId = updated.ambulanceId || updated.ambulance_id;
      if (ambId) {
        io.to(`ambulance:${ambId}`).emit('trip:statusChanged', { tripId, fromStatus: oldStatus, status });
      }
    }

    return res.status(200).json({ success: true, trip: updated });
  } catch (err) {
    console.error('[Update Trip Status Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to update trip status.' });
  }
};
