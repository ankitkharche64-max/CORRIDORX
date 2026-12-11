const repository = require('../db/repository');
const routingService = require('../services/routingService');

exports.getDeviceCatalog = async (req, res) => {
  try {
    const [intersections, simulatedVehicles] = await Promise.all([
      repository.findIntersections(),
      repository.findSimulatedVehicles()
    ]);

    return res.status(200).json({
      success: true,
      intersections,
      simulatedVehicles
    });
  } catch (err) {
    console.error('[Device Catalog Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve device catalog.' });
  }
};

exports.getV2IAlerts = async (req, res) => {
  try {
    const { deviceId } = req.params;
    if (req.auth.deviceId !== deviceId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: V2I device cannot view alerts for another intersection device.'
      });
    }

    const intersection = await repository.findIntersectionByDeviceId(deviceId);
    if (!intersection) {
      return res.status(404).json({ success: false, message: 'Intersection device not found.' });
    }

    let alerts = await repository.findAlertsForDevice(deviceId);
    const activeTrips = await repository.findActiveTripsList();
    for (const trip of activeTrips) {
      const aLat = Number(trip.ambulance_lat);
      const aLng = Number(trip.ambulance_lng);
      const aHeading = Number(trip.ambulance_heading ?? 0);
      const ambId = trip.ambulance_id || trip.ambulanceId;
      if (!ambId || !routingService.isValidCoord(aLat, aLng)) continue;

      const dist = routingService.haversineDistanceMeters(
        aLat,
        aLng,
        Number(intersection.latitude),
        Number(intersection.longitude)
      );
      const bearingToInter = routingService.calculateBearing(
        aLat,
        aLng,
        Number(intersection.latitude),
        Number(intersection.longitude)
      );
      const aligned = routingService.angularDifference(aHeading, bearingToInter) <= 45;
      if (dist <= 200 && dist > 55 && aligned) {
        const alreadyHas = alerts.some((a) => a.trip_id === trip.id && a.state === 'ACTIVE');
        if (!alreadyHas) {
          alerts = [
            {
              id: `LIVE-V2I-${trip.id}-${deviceId}`,
              alert_type: 'V2I',
              trip_id: trip.id,
              ambulance_id: ambId,
              target_device_id: deviceId,
              intersection_id: intersection.id,
              approach_direction: `Heading ${Math.round(aHeading)}° (${intersection.approach_label || 'Along Corridor'})`,
              distance_m: dist,
              state: 'ACTIVE',
              triggered_at: trip.gps_timestamp || new Date().toISOString()
            },
            ...alerts
          ];
        }
      }
    }

    const { device_secret_hash, ...safeIntersection } = intersection;
    const allIntersections = (await repository.findIntersections()).map(({ device_secret_hash: _, ...rest }) => rest);

    const corridorJunctions = [];
    for (const trip of activeTrips) {
      const ambId = trip.ambulance_id || trip.ambulanceId;
      if (!ambId || !Array.isArray(trip.nodes)) continue;
      const aLat = Number(trip.ambulance_lat);
      const aLng = Number(trip.ambulance_lng);
      for (const n of trip.nodes) {
        const computedDist =
          Number.isFinite(Number(n.distanceMeters))
            ? Math.round(Number(n.distanceMeters))
            : (routingService.isValidCoord(aLat, aLng) && routingService.isValidCoord(Number(n.latitude), Number(n.longitude))
                ? routingService.haversineDistanceMeters(aLat, aLng, Number(n.latitude), Number(n.longitude))
                : null);
        corridorJunctions.push({
          tripId: trip.id,
          ambulance_id: ambId,
          heading: Number.isFinite(Number(trip.ambulance_heading)) ? Math.round(Number(trip.ambulance_heading)) : null,
          speedKmh: Number(trip.ambulance_speed_kmh ?? 0),
          id: n.id,
          node_key: n.node_key,
          name: n.name,
          status: n.status,
          distance_m: computedDist,
          approachBearing: n.approachBearing,
          linkedDeviceId: n.linkedDeviceId,
          linkedIntersectionId: n.linkedIntersectionId
        });
      }
    }

    return res.status(200).json({
      success: true,
      intersection: safeIntersection,
      allIntersections,
      alerts,
      corridorJunctions
    });
  } catch (err) {
    console.error('[V2I Alerts Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve V2I device alerts.' });
  }
};

exports.getV2VStatus = async (req, res) => {
  try {
    const { deviceId } = req.params;
    if (req.auth.deviceId !== deviceId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: V2V device cannot access another vehicle device.'
      });
    }

    const vehicle = await repository.findSimulatedVehicleByDeviceId(deviceId);
    if (!vehicle) {
      return res.status(404).json({ success: false, message: 'Simulated vehicle device not found.' });
    }

    let alerts = await repository.findAlertsForDevice(deviceId);
    const activeTrips = await repository.findActiveTripsList();
    for (const trip of activeTrips) {
      const aLat = Number(trip.ambulance_lat);
      const aLng = Number(trip.ambulance_lng);
      const ambId = trip.ambulance_id || trip.ambulanceId;
      if (!ambId || !routingService.isValidCoord(aLat, aLng)) continue;

      const evalRes = routingService.evaluateV2VApproach({
        vehicle,
        ambulance: {
          latitude: aLat,
          longitude: aLng,
          heading: Number(trip.ambulance_heading ?? 0),
          gpsTimestamp: trip.gps_timestamp || Date.now()
        },
        maxRadiusMeters: 300
      });
      if (evalRes.relevant) {
        const alreadyHas = alerts.some((a) => (a.trip_id === trip.id || a.tripId === trip.id) && a.state === 'ACTIVE');
        if (!alreadyHas) {
          alerts = [
            {
              id: `LIVE-V2V-${trip.id}-${deviceId}`,
              alert_type: 'V2V',
              deviceId,
              trip_id: trip.id,
              tripId: trip.id,
              ambulance_id: ambId,
              ambulanceLat: aLat,
              ambulanceLng: aLng,
              ambulanceHeading: Number(trip.ambulance_heading ?? 0),
              ambulanceSpeed: Number(trip.ambulance_speed_kmh ?? 0),
              gpsTimestamp: trip.gps_timestamp || new Date().toISOString(),
              distance_m: evalRes.distanceMeters,
              approach_direction: evalRes.relativeSide,
              isCrossApproach: evalRes.isCrossApproach,
              headline: evalRes.headline,
              routeCoords: Array.isArray(trip.activeRouteWaypoints) ? trip.activeRouteWaypoints : [],
              state: 'ACTIVE',
              triggered_at: trip.gps_timestamp || new Date().toISOString()
            },
            ...alerts
          ];
        }
      }
    }

    const { device_secret_hash, ...safeVehicle } = vehicle;

    return res.status(200).json({
      success: true,
      vehicle: safeVehicle,
      alerts
    });
  } catch (err) {
    console.error('[V2V Status Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve V2V device status.' });
  }
};
