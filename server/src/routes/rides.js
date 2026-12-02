const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { requireAuth, requireRole } = require('../middleware/auth');
const { haversine, calculateFare, computeRoutePath } = require('../rides/fare');
const { getRoadRoute } = require('../rides/routing');
const { loadRide, rideEnvelope, rideForDriver } = require('../rides/ride-utils');
const { cancellationFee } = require('../rides/matching');
const { sendPush } = require('../push');
const { mailConfigured, sendMail } = require('../verify');

const AVG_SPEED_KMH = 30;
// Demo/testing builds may reveal a ride's pickup code to its assigned driver.
const DEMO_MODE = process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true';
const router = express.Router();

function resolvePlace(db, body, prefix) {
  const id = body[`${prefix}_place_id`] || body[`${prefix}PlaceId`];
  if (id) {
    const p = db.prepare('SELECT * FROM places WHERE id=?').get(id);
    if (p) return p;
  }
  const lat = Number(body[`${prefix}_lat`]);
  const lng = Number(body[`${prefix}_lng`]);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const name = body[`${prefix}_name`] || (prefix === 'pickup' ? 'Pickup point' : 'Drop-off point');
    return { id: null, name, short_name: name, type: 'custom', lat, lng, region: 'Custom' };
  }
  return null;
}

async function estimateFor(db, pickup, dropoff) {
  const routed = await getRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);

  let distanceKm;
  let durationMin;
  let path;
  if (routed) {
    // Real road distance/duration from the routing engine.
    distanceKm = routed.distance_km;
    durationMin = routed.duration_min;
    path = routed.path;
  } else {
    // Fallback: straight-line approximation (routing service unavailable).
    distanceKm = haversine(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
    durationMin = (distanceKm / AVG_SPEED_KMH) * 60;
    path = computeRoutePath(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
  }

  // Quote assumes ~15% of the trip is spent waiting in traffic.
  const fare = calculateFare(distanceKm, durationMin * 0.15, { pickupLat: pickup.lat, pickupLng: pickup.lng });
  return {
    distance_km: fare.distanceKm,
    duration_min: Math.round(durationMin * 100) / 100,
    fare: fare.fare,
    currency: fare.currency,
    base_fare: fare.baseFare,
    per_km: fare.perKmRate,
    per_minute: fare.perMinRate,
    surge_multiplier: 1,
    driver_payout: Math.round(fare.fare * 0.75 * 100) / 100,
    routed: !!routed,
    pickup,
    dropoff,
    path,
  };
}

module.exports = (db, io, matchingEngine) => {
  router.use(requireAuth);

  router.post('/estimate', async (req, res) => {
    try {
      const body = req.body || {};
      const pickup = resolvePlace(db, body, 'pickup');
      const dropoff = resolvePlace(db, body, 'dropoff');
      if (!pickup || !dropoff) {
        return res.status(400).json({ error: 'pickup and dropoff are required' });
      }
      res.json(await estimateFor(db, pickup, dropoff));
    } catch (err) {
      res.status(500).json({ error: 'Estimate failed' });
    }
  });

  router.post('/', async (req, res) => {
    try {
      const body = req.body || {};
      const pickup = resolvePlace(db, body, 'pickup');
      const dropoff = resolvePlace(db, body, 'dropoff');
      if (!pickup || !dropoff) {
        return res.status(400).json({ error: 'pickup and dropoff are required' });
      }

      const est = await estimateFor(db, pickup, dropoff);
      const passengers = Math.min(15, Math.max(1, Math.floor(Number(body.passengers)) || 1));
      const id = uuidv4();
      const pickupCode = String(Math.floor(1000 + Math.random() * 9000));

      let scheduledAt = null;
      if (body.scheduled_at) {
        const t = Date.parse(body.scheduled_at);
        if (!Number.isFinite(t)) return res.status(400).json({ error: 'Invalid booking date/time' });
        if (t < Date.now() + 10 * 60 * 1000) {
          return res.status(400).json({ error: 'Book at least 10 minutes ahead' });
        }
        if (t > Date.now() + 30 * 24 * 3600 * 1000) {
          return res.status(400).json({ error: 'You can book up to 30 days ahead' });
        }
        scheduledAt = new Date(t).toISOString().slice(0, 19).replace('T', ' ');
      }

      db.prepare('INSERT INTO rides (id, rider_id, pickup_place, dropoff_place, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, fare, currency, status, distance_km, duration_min, path_json, pickup_code, quoted_fare, meter_distance_km, meter_fare, scheduled_at, passengers) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(
          id,
          req.user.userId,
          pickup.name,
          dropoff.name,
          pickup.lat,
          pickup.lng,
          dropoff.lat,
          dropoff.lng,
          est.fare,
          'FJD',
          scheduledAt ? 'scheduled' : 'requested',
          est.distance_km,
          est.duration_min,
          JSON.stringify(est.path),
          pickupCode,
          est.fare,
          0,
          0,
          scheduledAt,
          passengers
        );

      const ride = loadRide(db, id);
      if (!scheduledAt) matchingEngine.matchRide(id, pickup.lat, pickup.lng);
      res.json(ride);
    } catch (err) {
      res.status(500).json({ error: 'Failed to request ride' });
    }
  });

  router.get('/', (req, res) => {
    try {
      if (req.user.role === 'driver') {
        const driver = db.prepare('SELECT * FROM drivers WHERE user_id=?').get(req.user.userId);
        if (!driver) return res.status(403).json({ error: 'Driver record not found' });
        const rides = db.prepare(`
          SELECT r.*, d.full_name AS driver_name, u.name AS rider_name, u.phone AS rider_phone
          FROM rides r
          LEFT JOIN drivers d ON d.id = r.driver_id
          LEFT JOIN users u ON u.id = r.rider_id
          WHERE r.driver_id=?
          ORDER BY r.requested_at DESC
        `).all(driver.id);
        return res.json({ rides: rides.map(rideForDriver) });
      }

      const rides = db.prepare(`
        SELECT r.*, d.full_name AS driver_name, d.phone AS driver_phone, d.vehicle_type, d.vehicle_icon, d.vehicle_model,
               d.license_plate, d.rating AS driver_rating, d.trips AS driver_trips, u.name AS rider_name
        FROM rides r
        LEFT JOIN drivers d ON d.id = r.driver_id
        LEFT JOIN users u ON u.id = r.rider_id
        WHERE r.rider_id=?
        ORDER BY r.requested_at DESC
      `).all(req.user.userId);
      res.json({ rides });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load rides' });
    }
  });

  router.get('/:id', (req, res) => {
    try {
      const ride = loadRide(db, req.params.id);
      if (!ride) return res.status(404).json({ error: 'Ride not found' });

      const isRider = ride.rider_id === req.user.userId;
      let isDriver = false;
      if (req.user.role === 'driver') {
        const driver = db.prepare('SELECT * FROM drivers WHERE user_id=?').get(req.user.userId);
        isDriver = driver && ride.driver_id === driver.id;
      }
      if (!isRider && !isDriver) {
        return res.status(403).json({ error: 'Not authorized to view this ride' });
      }
      res.json(isDriver && !isRider ? rideForDriver(ride) : ride);
    } catch (err) {
      res.status(500).json({ error: 'Failed to load ride' });
    }
  });

  router.post('/:id/accept', requireRole('driver'), (req, res) => {
    try {
      const driver = db.prepare('SELECT * FROM drivers WHERE user_id=?').get(req.user.userId);
      if (!driver) return res.status(403).json({ error: 'Driver record not found' });

      const ride = matchingEngine.acceptRide(driver.id, req.params.id);
      if (!ride) {
        const existing = loadRide(db, req.params.id);
        return res.json(existing ? rideForDriver(existing) : { error: 'Ride not found' });
      }
      res.json(rideForDriver(ride));
    } catch (err) {
      res.status(500).json({ error: 'Failed to accept ride' });
    }
  });

  router.post('/:id/status', requireRole('driver'), (req, res) => {
    try {
      const driver = db.prepare('SELECT * FROM drivers WHERE user_id=?').get(req.user.userId);
      if (!driver) return res.status(403).json({ error: 'Driver record not found' });

      const { status, code } = req.body || {};
      if (!['arrived', 'in_progress', 'completed'].includes(status)) {
        return res.status(400).json({ error: 'status must be arrived, in_progress or completed' });
      }
      if (status === 'in_progress' && !code) {
        return res.status(400).json({ error: 'Enter the rider\u2019s pickup code to start the trip' });
      }

      const ride = matchingEngine.transitionRide(driver.id, req.params.id, status, { code });
      if (ride && ride.error) {
        const message =
          ride.error === 'invalid_code'
            ? 'Incorrect pickup code \u2014 ask your rider for their code'
            : 'Enter the rider\u2019s pickup code to start the trip';
        return res.status(400).json({ error: message });
      }
      if (!ride) return res.status(400).json({ error: 'Ride cannot transition to that status' });
      res.json(rideForDriver(ride));
    } catch (err) {
      res.status(500).json({ error: 'Failed to update ride' });
    }
  });

  router.post('/:id/emergency', requireRole('driver'), async (req, res) => {
    try {
      const driver = db.prepare('SELECT * FROM drivers WHERE user_id=?').get(req.user.userId);
      if (!driver) return res.status(403).json({ error: 'Driver record not found' });

      const ride = loadRide(db, req.params.id);
      if (!ride) return res.status(404).json({ error: 'Ride not found' });
      if (ride.driver_id !== driver.id) return res.status(403).json({ error: 'Not your ride' });
      if (!['accepted', 'arrived', 'in_progress'].includes(ride.status)) {
        return res.status(400).json({ error: 'Emergency alerts are only available for active rides' });
      }

      const id = uuidv4();
      const result = db.prepare(`
        INSERT OR IGNORE INTO emergency_alerts
          (id, ride_id, driver_id, driver_name, driver_phone, vehicle_model, license_plate,
           rider_id, rider_name, rider_phone, pickup_place, dropoff_place, ride_status, driver_lat, driver_lng)
        SELECT ?, r.id, d.id, d.full_name, d.phone, d.vehicle_model, d.license_plate,
               r.rider_id, COALESCE(rider.name, 'Unknown rider'), COALESCE(rider.phone, 'Unavailable'),
               r.pickup_place, r.dropoff_place, r.status, COALESCE(r.driver_lat, d.lat), COALESCE(r.driver_lng, d.lng)
        FROM rides r
        JOIN drivers d ON d.id=r.driver_id
        LEFT JOIN users rider ON rider.id=r.rider_id
        WHERE r.id=? AND d.user_id=? AND r.status IN ('accepted', 'arrived', 'in_progress')
      `).run(id, req.params.id, req.user.userId);
      const saved = db.prepare('SELECT id FROM emergency_alerts WHERE ride_id=?').get(req.params.id);
      if (!saved) return res.status(409).json({ error: 'This ride is no longer active' });
      if (!result || result.changes !== 1) {
        return res.json({ ok: true, id: saved.id, alreadySent: true });
      }

      const alert = db.prepare('SELECT * FROM emergency_alerts WHERE id=?').get(id);
      const pushBody = `Driver ${alert.driver_name} (${alert.driver_phone}); rider ${alert.rider_name} (${alert.rider_phone}); ${alert.pickup_place} to ${alert.dropoff_place}.`;
      const adminUsers = db.prepare("SELECT id FROM users WHERE role='admin'").all();
      const adminEmails = mailConfigured()
        ? db.prepare(`
            SELECT email FROM users WHERE role='admin' AND email IS NOT NULL AND TRIM(email)!=''
            UNION
            SELECT email FROM website_admins WHERE email IS NOT NULL AND TRIM(email)!=''
          `).all().map((row) => row.email)
        : [];
      const emailText = [
        'A driver has sent an emergency alert.',
        '',
        `Driver: ${alert.driver_name} (${alert.driver_phone})`,
        `Vehicle: ${alert.vehicle_model || 'Unavailable'} · ${alert.license_plate || 'No plate recorded'}`,
        `Rider: ${alert.rider_name} (${alert.rider_phone})`,
        `Ride: ${alert.ride_id} · ${alert.ride_status}`,
        `Pickup: ${alert.pickup_place}`,
        `Destination: ${alert.dropoff_place}`,
        `Driver location: ${alert.driver_lat == null || alert.driver_lng == null ? 'Unavailable' : `${alert.driver_lat}, ${alert.driver_lng}`}`,
        `Reported at: ${alert.created_at} UTC`,
      ].join('\n');
      const notifications = [
        ...adminUsers.map(({ id: adminId }) =>
          Promise.resolve().then(() => sendPush(db, adminId, {
            title: '🚨 Driver emergency alert',
            body: pushBody.slice(0, 350),
            tag: `emergency-${id}`,
            rideId: alert.ride_id,
          })).catch((error) => console.error('[emergency] push failed:', error.message))
        ),
        ...adminEmails.map((email) =>
          Promise.resolve().then(() => sendMail(email, `Emergency alert · Ride ${alert.ride_id}`, emailText))
            .then((sent) => { if (!sent) console.error('[emergency] email was not accepted by the provider'); })
            .catch((error) => console.error('[emergency] email failed:', error.message))
        ),
      ];
      void Promise.all(notifications).catch((error) => console.error('[emergency] notifications failed:', error.message));

      res.status(201).json({ ok: true, id });
    } catch (err) {
      console.error('[emergency] alert could not be recorded:', err.message);
      res.status(500).json({ error: 'Could not send the emergency alert. Please try again.' });
    }
  });

  router.get('/:id/pickup-code', requireRole('driver'), (req, res) => {
    if (!DEMO_MODE) return res.status(404).json({ error: 'Not found' });
    try {
      const driver = db.prepare('SELECT * FROM drivers WHERE user_id=?').get(req.user.userId);
      if (!driver) return res.status(403).json({ error: 'Driver record not found' });
      const ride = loadRide(db, req.params.id);
      if (!ride) return res.status(404).json({ error: 'Ride not found' });
      if (ride.driver_id !== driver.id) {
        return res.status(403).json({ error: 'Not your ride' });
      }
      res.json({ pickup_code: ride.pickup_code });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load code' });
    }
  });

  router.post('/:id/cancel', (req, res) => {
    try {
      if (req.user.role !== 'rider') {
        return res.status(403).json({ error: 'Only riders can cancel rides' });
      }

      const ride = db.prepare('SELECT * FROM rides WHERE id=?').get(req.params.id);
      if (!ride) return res.status(404).json({ error: 'Ride not found' });
      if (ride.rider_id !== req.user.userId) {
        return res.status(403).json({ error: 'Not authorized to cancel this ride' });
      }

      const fee = cancellationFee(ride);
      if (fee > 0 && !(req.body && req.body.confirm_fee)) {
        return res.status(409).json({
          error: `Cancelling now costs FJ$${fee.toFixed(2)}, paid to your driver for their time.`,
          fee_required: true,
          fee,
        });
      }

      const cancelled = matchingEngine.cancelRide(req.params.id, { by: 'rider' });
      if (!cancelled) return res.status(400).json({ error: 'Ride cannot be cancelled' });
      res.json(cancelled);
    } catch (err) {
      res.status(500).json({ error: 'Failed to cancel ride' });
    }
  });

  // Fresh road route from the driver's current position to the current target,
  // so directions keep adapting as the driver turns off the planned path.
  router.post('/:id/reroute', requireRole('driver'), async (req, res) => {
    try {
      const driver = db.prepare('SELECT * FROM drivers WHERE user_id=?').get(req.user.userId);
      const ride = db.prepare('SELECT * FROM rides WHERE id=?').get(req.params.id);
      if (!driver || !ride || ride.driver_id !== driver.id) {
        return res.status(403).json({ error: 'Not your ride' });
      }
      if (!['accepted', 'arrived', 'in_progress'].includes(ride.status)) {
        return res.status(400).json({ error: 'Ride is not active' });
      }
      const lat = Number(req.body && req.body.lat);
      const lng = Number(req.body && req.body.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return res.status(400).json({ error: 'lat and lng are required' });
      }
      const toDrop = ride.status === 'in_progress';
      const tLat = toDrop ? ride.dropoff_lat : ride.pickup_lat;
      const tLng = toDrop ? ride.dropoff_lng : ride.pickup_lng;
      const routed = await getRoadRoute(lat, lng, tLat, tLng);
      if (!routed) return res.json({ routed: false });
      const payload = {
        ride_id: ride.id,
        target: toDrop ? 'dropoff' : 'pickup',
        path: routed.path,
        distance_km: routed.distance_km,
        duration_min: routed.duration_min,
      };
      matchingEngine._emitToUser(ride.rider_id, 'ride_route_update', payload);
      res.json({ routed: true, ...payload });
    } catch (err) {
      res.status(500).json({ error: 'Reroute failed' });
    }
  });

  router.post('/:id/rate', (req, res) => {
    try {
      const rating = Number(req.body && req.body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'rating must be an integer from 1 to 5' });
      }

      const ride = db.prepare('SELECT * FROM rides WHERE id=?').get(req.params.id);
      if (!ride) return res.status(404).json({ error: 'Ride not found' });
      if (ride.rider_id !== req.user.userId) {
        return res.status(403).json({ error: 'Only the rider can rate this ride' });
      }
      if (ride.status !== 'completed') {
        return res.status(400).json({ error: 'Only completed rides can be rated' });
      }

      db.prepare('UPDATE rides SET rating=? WHERE id=?').run(rating, req.params.id);
      if (ride.driver_id) {
        const stats = db.prepare('SELECT AVG(rating) AS avg FROM rides WHERE driver_id=? AND rating IS NOT NULL').get(ride.driver_id);
        const avg = stats && stats.avg ? Math.round(stats.avg * 10) / 10 : 5.0;
        db.prepare('UPDATE drivers SET rating=? WHERE id=?').run(avg, ride.driver_id);
      }

      const updatedRide = loadRide(db, req.params.id);
      if (ride.driver_id) {
        matchingEngine._emitToDriver(
          ride.driver_id,
          'ride_status',
          rideEnvelope(rideForDriver(updatedRide))
        );
      }
      res.json(updatedRide);
    } catch (err) {
      res.status(500).json({ error: 'Failed to rate ride' });
    }
  });

  return router;
};