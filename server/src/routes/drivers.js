const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { requireAuth, requireRole } = require('../middleware/auth');
const { rideForDriver } = require('../rides/ride-utils');
const { updateLiveMeter } = require('../rides/live-meter');
const { sendPush } = require('../push');
const { normEmail, validEmail, mailConfigured, sendMail } = require('../verify');

const router = express.Router();

// Committed trip states. 'requested' is a pending offer only.
const ACTIVE_STATUSES = ['accepted', 'arrived', 'in_progress'];

module.exports = (db, matchingEngine) => {
  router.use(requireAuth, requireRole('driver'));

  const driverFor = (userId) => db.prepare('SELECT * FROM drivers WHERE user_id=?').get(userId);

  // A committed trip. 'requested' is only a pending offer, so it must not
  // lock the driver into a busy state or bounce them into a dead ride screen.
  const activeRideFor = (driverId) => {
    const placeholders = ACTIVE_STATUSES.map(() => '?').join(',');
    return db.prepare(
      `SELECT * FROM rides WHERE driver_id=? AND status IN (${placeholders}) ORDER BY requested_at DESC`
    ).get(...[driverId, ...ACTIVE_STATUSES]);
  };

  router.get('/status', (req, res) => {
    const driver = driverFor(req.user.userId);
    if (!driver) return res.status(404).json({ error: 'Driver record not found' });

    const active = activeRideFor(driver.id);
    res.json({ status: driver.status, active_ride_id: active ? active.id : null, driver });
  });

  router.post('/status', (req, res) => {
    try {
      const driver = driverFor(req.user.userId);
      if (!driver) return res.status(404).json({ error: 'Driver record not found' });

      const body = req.body || {};
      let status;
      if (typeof body.online === 'boolean') status = body.online ? 'online' : 'offline';
      else if (body.status === 'online' || body.status === 'offline') status = body.status;
      else return res.status(400).json({ error: 'Pass { online: true/false } or { status: "online"|"offline" }' });

      db.prepare('UPDATE drivers SET status=? WHERE id=?').run(status, driver.id);

      if (status === 'online') {
        const socketId = matchingEngine.socketIdFor(req.user.userId);
        if (socketId) {
          matchingEngine.registerDriver(socketId, req.user.userId, driver.id, driver.lat, driver.lng);
        }
      } else {
        matchingEngine.unregisterDriverById(driver.id);
      }
      matchingEngine.broadcastDrivers();

      const active = activeRideFor(driver.id);
      const fresh = db.prepare('SELECT * FROM drivers WHERE id=?').get(driver.id);
      res.json({
        status: fresh.status,
        active_ride_id: active ? active.id : null,
        driver: fresh,
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to update driver status' });
    }
  });

  router.post('/sos', (req, res) => {
    try {
      const driver = driverFor(req.user.userId);
      if (!driver) return res.status(404).json({ error: 'Driver record not found' });

      const activeRide = db.prepare(`
        SELECT r.*, u.name AS rider_name, u.phone AS rider_phone
        FROM rides r
        LEFT JOIN users u ON u.id=r.rider_id
        WHERE r.driver_id=? AND r.status IN (${ACTIVE_STATUSES.map(() => '?').join(',')})
        ORDER BY r.requested_at DESC
      `).get(driver.id, ...ACTIVE_STATUSES);
      const lat = Number(req.body && req.body.lat);
      const lng = Number(req.body && req.body.lng);
      const hasReportedLocation =
        Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
        Number.isFinite(lng) && lng >= -180 && lng <= 180;
      const id = uuidv4();
      const result = db.prepare(`
        INSERT INTO driver_sos_alerts
          (id, driver_id, driver_name, driver_phone, vehicle_model, license_plate,
           ride_id, rider_id, rider_name, rider_phone, pickup_place, dropoff_place,
           ride_status, driver_lat, driver_lng)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        driver.id,
        driver.full_name || 'Unknown driver',
        driver.phone || 'Unavailable',
        driver.vehicle_model,
        driver.license_plate,
        activeRide ? activeRide.id : null,
        activeRide ? activeRide.rider_id : null,
        activeRide ? activeRide.rider_name || 'Unknown rider' : null,
        activeRide ? activeRide.rider_phone || 'Unavailable' : null,
        activeRide ? activeRide.pickup_place : null,
        activeRide ? activeRide.dropoff_place : null,
        activeRide ? activeRide.status : null,
        hasReportedLocation ? lat : activeRide && activeRide.driver_lat != null ? activeRide.driver_lat : driver.lat,
        hasReportedLocation ? lng : activeRide && activeRide.driver_lng != null ? activeRide.driver_lng : driver.lng
      );
      if (!result || result.changes !== 1) {
        return res.status(500).json({ error: 'Could not save the SOS alert' });
      }

      const alert = db.prepare('SELECT * FROM driver_sos_alerts WHERE id=?').get(id);
      const rideSummary = alert.ride_id
        ? `Ride ${alert.ride_id}; rider ${alert.rider_name} (${alert.rider_phone}); ${alert.pickup_place} to ${alert.dropoff_place}.`
        : 'No active ride.';
      const adminUsers = db.prepare("SELECT id FROM users WHERE role='admin'").all();
      const adminEmails = mailConfigured()
        ? db.prepare(`
            SELECT email FROM users WHERE role='admin' AND email IS NOT NULL AND TRIM(email)!=''
            UNION
            SELECT email FROM website_admins WHERE email IS NOT NULL AND TRIM(email)!=''
          `).all().map((row) => row.email)
        : [];
      const emailText = [
        'A driver has sent an SOS alert.',
        '',
        `Driver: ${alert.driver_name} (${alert.driver_phone})`,
        `Vehicle: ${alert.vehicle_model || 'Unavailable'} · ${alert.license_plate || 'No plate recorded'}`,
        `Ride: ${alert.ride_id || 'No active ride'}`,
        `Rider: ${alert.rider_name ? `${alert.rider_name} (${alert.rider_phone})` : 'No active rider'}`,
        `Pickup: ${alert.pickup_place || 'Unavailable'}`,
        `Destination: ${alert.dropoff_place || 'Unavailable'}`,
        `Driver location: ${alert.driver_lat == null || alert.driver_lng == null ? 'Unavailable' : `${alert.driver_lat}, ${alert.driver_lng}`}`,
        `Reported at: ${alert.created_at} UTC`,
      ].join('\n');
      const notifications = [
        ...adminUsers.map(({ id: adminId }) =>
          Promise.resolve().then(() => sendPush(db, adminId, {
            title: '🚨 Driver SOS',
            body: `SOS from ${alert.driver_name} (${alert.driver_phone}). ${rideSummary}`.slice(0, 350),
            tag: `driver-sos-${id}`,
          })).catch((error) => console.error('[driver-sos] push failed:', error.message))
        ),
        ...adminEmails.map((email) =>
          Promise.resolve().then(() => sendMail(email, `Driver SOS · ${alert.driver_name}`, emailText))
            .then((sent) => { if (!sent) console.error('[driver-sos] email was not accepted by the provider'); })
            .catch((error) => console.error('[driver-sos] email failed:', error.message))
        ),
      ];
      void Promise.all(notifications).catch((error) => console.error('[driver-sos] notifications failed:', error.message));

      res.status(201).json({ ok: true, id });
    } catch (error) {
      console.error('[driver-sos] alert could not be recorded:', error.message);
      res.status(500).json({ error: 'Could not send the SOS alert. Please try again.' });
    }
  });

  router.get('/active', (req, res) => {
    const driver = driverFor(req.user.userId);
    if (!driver) return res.status(404).json({ error: 'Driver record not found' });

    const ride = activeRideFor(driver.id);
    res.json({ ride: ride ? rideForDriver(ride) : null });
  });

  router.get('/rides', (req, res) => {
    try {
      const driver = driverFor(req.user.userId);
      if (!driver) return res.status(404).json({ error: 'Driver record not found' });

      const rides = db.prepare(`
        SELECT r.*, d.full_name AS driver_name, u.name AS rider_name, u.phone AS rider_phone
        FROM rides r
        LEFT JOIN drivers d ON d.id = r.driver_id
        LEFT JOIN users u ON u.id = r.rider_id
        WHERE r.driver_id=?
        ORDER BY r.requested_at DESC
      `).all(driver.id);
      res.json({ rides: rides.map(rideForDriver) });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load rides' });
    }
  });

  router.get('/stats', (req, res) => {
    try {
      const driver = driverFor(req.user.userId);
      if (!driver) return res.status(404).json({ error: 'Driver record not found' });

      const all = db.prepare('SELECT COUNT(*) AS c FROM rides WHERE driver_id=?').get(driver.id) || { c: 0 };
      const completed = db.prepare("SELECT * FROM rides WHERE driver_id=? AND status='completed'").all(driver.id);
      const cancelled = db.prepare("SELECT COUNT(*) AS c FROM rides WHERE driver_id=? AND status='cancelled'").get(driver.id) || { c: 0 };

      const rated = completed.filter((r) => r.rating != null);
      const average_rating = rated.length
        ? Math.round((rated.reduce((sum, r) => sum + Number(r.rating), 0) / rated.length) * 10) / 10
        : null;
      const total_earnings = Math.round(completed.reduce((sum, r) => sum + (Number(r.fare) || 0), 0) * 100) / 100;
      const recentRideEarnings = db.prepare(`
        SELECT COALESCE(SUM(fare), 0) AS total
        FROM rides
        WHERE driver_id=? AND status='completed'
          AND COALESCE(completed_at, requested_at) >= datetime('now', '-7 days')
      `).get(driver.id);
      const recentMeterEarnings = db.prepare(`
        SELECT COALESCE(SUM(total_fare), 0) AS total
        FROM roadside_trips
        WHERE driver_id=? AND status='finished'
          AND COALESCE(ended_at, created_at) >= datetime('now', '-7 days')
      `).get(driver.id);
      const weekly_earnings = Math.round(
        ((Number(recentRideEarnings && recentRideEarnings.total) || 0) +
          (Number(recentMeterEarnings && recentMeterEarnings.total) || 0)) * 100
      ) / 100;

      res.json({
        total_trips: all.c,
        completed_trips: completed.length,
        average_rating,
        total_earnings,
        weekly_earnings,
        cancelled_trips: cancelled.c,
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load stats' });
    }
  });

  router.post('/location', (req, res) => {
    const lat = Number(req.body && req.body.lat);
    const lng = Number(req.body && req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'lat and lng must be numbers' });
    }

    const driver = driverFor(req.user.userId);
    if (!driver) return res.status(404).json({ error: 'Driver record not found' });

    // A driver running a roadside trip stays hidden from riders and admin.
    const onRoadside = db.prepare("SELECT 1 FROM roadside_trips WHERE driver_id=? AND status='running' AND created_at >= datetime('now','-6 hours')").get(driver.id);
    if (onRoadside) return res.json({ ok: true, hidden: true });
    matchingEngine.updateLocation(driver.id, lat, lng);
    db.prepare('UPDATE drivers SET lat=?, lng=? WHERE id=?').run(lat, lng, driver.id);

    let rideLocationUpdate = null;
    const rideId = typeof req.body.ride_id === 'string' ? req.body.ride_id : '';
    if (rideId) {
      const ride = db.prepare("SELECT * FROM rides WHERE id=? AND driver_id=? AND status='in_progress'")
        .get(rideId, driver.id);
      if (ride) {
        const meter = updateLiveMeter(db, ride, {
          lat,
          lng,
          accuracy: req.body.accuracy,
          speed: req.body.speed,
        });
        rideLocationUpdate = {
          ride_id: ride.id,
          driver_lat: lat,
          driver_lng: lng,
          ...meter,
        };
        if (typeof matchingEngine._emitToUser === 'function') {
          matchingEngine._emitToUser(ride.rider_id, 'ride_location_update', rideLocationUpdate);
        }
      }
    }

    res.json({ ok: true, lat, lng, ...(rideLocationUpdate ? { ride_location_update: rideLocationUpdate } : {}) });
  });

  router.post('/roadside/start', (req, res) => {
    const { tariff_type } = req.body || {};
    if (!/^[A-Z_a-z]{3,40}$/.test(String(tariff_type || ''))) return res.status(400).json({ error: 'Invalid tariff' });
    const driver = driverFor(req.user.userId);
    if (!driver) return res.status(404).json({ error: 'Driver record not found' });
    if (activeRideFor(driver.id)) return res.status(409).json({ error: 'Finish your current ride first' });
    db.prepare("UPDATE roadside_trips SET status='finished', ended_at=datetime('now') WHERE driver_id=? AND status='running'").run(driver.id);
    const info = db.prepare("INSERT INTO roadside_trips (driver_id, tariff_type, total_fare, status) VALUES (?, ?, 0, 'running')")
      .run(driver.id, tariff_type);
    if (!info.changes || !info.lastInsertRowid) return res.status(500).json({ error: 'Could not start meter trip' });
    db.prepare("UPDATE drivers SET status='offline' WHERE id=?").run(driver.id);
    matchingEngine.unregisterDriverById(driver.id);
    matchingEngine.broadcastDrivers();
    res.json({ ok: true, trip_id: info.lastInsertRowid, status: 'offline' });
  });

  router.post('/roadside', (req, res) => {
    const { trip_id, tariff_type, total_fare, trip_duration_seconds, trip_distance_km } = req.body || {};
    const fare = Number(total_fare);
    if (!/^[A-Z_a-z]{3,40}$/.test(String(tariff_type || '')) || !Number.isFinite(fare) || fare < 0 || fare > 100000) {
      return res.status(400).json({ error: 'Invalid roadside trip' });
    }
    const driver = driverFor(req.user.userId);
    const driverId = driver ? driver.id : req.user.userId;
    const secs = Math.max(0, Math.round(Number(trip_duration_seconds) || 0));
    const km = Math.max(0, Number(trip_distance_km) || 0);
    if (trip_id && db.prepare("SELECT id FROM roadside_trips WHERE id=? AND driver_id=? AND status='finished'").get(trip_id, driverId)) {
      return res.json({ ok: true });
    }
    const open = trip_id
      ? db.prepare("SELECT id FROM roadside_trips WHERE id=? AND driver_id=? AND status='running'").get(trip_id, driverId)
      : null;
    let savedTripId;
    if (open) {
      db.prepare("UPDATE roadside_trips SET tariff_type=?, total_fare=?, trip_duration_seconds=?, trip_distance_km=?, status='finished', ended_at=datetime('now') WHERE id=?")
        .run(tariff_type, fare, secs, km, open.id);
      savedTripId = open.id;
    } else {
      const info = db.prepare("INSERT INTO roadside_trips (driver_id, tariff_type, total_fare, trip_duration_seconds, trip_distance_km, status, ended_at) VALUES (?, ?, ?, ?, ?, 'finished', datetime('now'))")
        .run(driverId, tariff_type, fare, secs, km);
      savedTripId = info.lastInsertRowid;
    }
    res.json({ ok: true, trip_id: savedTripId });
  });

  router.post('/roadside-trips/:id/receipt', async (req, res) => {
    const driver = driverFor(req.user.userId);
    if (!driver) return res.status(404).json({ error: 'Driver record not found' });
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ error: 'Meter trip not found' });

    const trip = db.prepare(`
      SELECT t.*, d.full_name AS driver_name
      FROM roadside_trips t
      LEFT JOIN drivers d ON d.id=t.driver_id
      WHERE t.id=? AND t.driver_id=? AND t.tariff_type IN ('SURFS_UP_day', 'SURFS_UP_night')
    `).get(id, driver.id);
    if (!trip || trip.status !== 'finished') {
      return res.status(404).json({ error: 'Finished Surfs Up Meter trip not found' });
    }
    if (trip.receipt_status === 'sent') {
      return res.status(409).json({ error: 'A receipt has already been sent for this trip' });
    }
    if (trip.receipt_status === 'sending') {
      return res.status(409).json({ error: 'The receipt is already being sent' });
    }

    const email = normEmail(req.body && req.body.email);
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid passenger email address' });
    if (!mailConfigured()) {
      return res.status(503).json({ error: 'Receipt email is not configured. Set RESEND_API_KEY to enable sending.' });
    }

    const claimed = db.prepare(`
      UPDATE roadside_trips SET receipt_email=?, receipt_status='sending'
      WHERE id=? AND driver_id=? AND status='finished' AND receipt_status IN ('not_sent', 'failed')
    `).run(email, id, driver.id);
    if (!claimed || claimed.changes !== 1) {
      return res.status(409).json({ error: 'The receipt is already being sent or has already been sent' });
    }

    const subject = `Your Surfs Up Meter receipt · Trip #${id}`;
    const text = [
      `Hello,`,
      '',
      `Here is your Surfs Up Meter receipt from Vitify Rides.`,
      `Trip: #${id}`,
      `Driver: ${trip.driver_name || 'Vitify driver'}`,
      `Date: ${trip.ended_at || trip.created_at}`,
      `Tariff: ${trip.tariff_type === 'SURFS_UP_night' ? 'Night' : 'Day'}`,
      `Distance: ${Number(trip.trip_distance_km || 0).toFixed(2)} km`,
      `Duration: ${Math.floor(Number(trip.trip_duration_seconds || 0) / 60)} min`,
      `Total fare: FJ$ ${Number(trip.total_fare || 0).toFixed(2)}`,
      '',
      `Thank you for riding with Vitify Rides.`,
    ].join('\n');

    if (!await sendMail(email, subject, text)) {
      db.prepare("UPDATE roadside_trips SET receipt_status='failed' WHERE id=? AND driver_id=? AND receipt_status='sending'")
        .run(id, driver.id);
      return res.status(502).json({ error: 'Could not send the receipt email. Please try again.' });
    }

    db.prepare(`
      UPDATE roadside_trips SET receipt_status='sent', receipt_sent_at=datetime('now')
      WHERE id=? AND driver_id=? AND receipt_status='sending'
    `).run(id, driver.id);
    res.json({ ok: true, email });
  });

  router.get('/roadside-trips', (req, res) => {
    const driver = driverFor(req.user.userId);
    const id = driver ? driver.id : req.user.userId;
    const trips = db.prepare("SELECT id, tariff_type, total_fare, trip_distance_km, trip_duration_seconds, created_at, ended_at FROM roadside_trips WHERE driver_id=? AND status='finished' ORDER BY id DESC LIMIT 200").all(id);
    res.json({ trips });
  });
  return router;
};