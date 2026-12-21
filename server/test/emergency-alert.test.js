const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const initSqlJs = require('sql.js');
const Module = require('node:module');
const { initSchema } = require('../src/config/schema');
const { generateTokens } = require('../src/config/jwt');

const ridesPath = require.resolve('../src/routes/rides');
const driversPath = require.resolve('../src/routes/drivers');
const originalLoad = Module._load;
const pushes = [];
const emails = [];
delete require.cache[ridesPath];
delete require.cache[driversPath];
Module._load = function (request, parent, isMain) {
  if (parent && [ridesPath, driversPath].includes(parent.filename) && request === '../push') {
    return {
      sendPush: (...args) => {
        pushes.push(args);
        return Promise.resolve(1);
      },
    };
  }
  if (parent && [ridesPath, driversPath].includes(parent.filename) && request === '../verify') {
    return {
      mailConfigured: () => true,
      sendMail: async (...args) => {
        emails.push(args);
        return true;
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const createRideRouter = require(ridesPath);
const createDriverRouter = require(driversPath);
Module._load = originalLoad;

async function createApp(t) {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  const db = {
    exec: (sql) => raw.exec(sql),
    prepare(sql) {
      return {
        run: (...args) => {
          raw.run(sql, args);
          return { changes: raw.getRowsModified() };
        },
        all: (...args) => {
          const stmt = raw.prepare(sql);
          try {
            stmt.bind(args);
            const rows = [];
            while (stmt.step()) rows.push(stmt.getAsObject());
            return rows;
          } finally {
            stmt.free();
          }
        },
        get: (...args) => {
          const stmt = raw.prepare(sql);
          try {
            stmt.bind(args);
            return stmt.step() ? stmt.getAsObject() : undefined;
          } finally {
            stmt.free();
          }
        },
      };
    },
  };
  initSchema(db);
  db.prepare('INSERT INTO users (id, name, phone, role, email) VALUES (?, ?, ?, ?, ?)')
    .run('admin-user', 'Admin', '+6799000000', 'admin', 'admin@example.com');
  db.prepare('INSERT INTO users (id, name, phone, role) VALUES (?, ?, ?, ?)')
    .run('driver-user', 'Driver User', '+6799000001', 'driver');
  db.prepare('INSERT INTO users (id, name, phone, role) VALUES (?, ?, ?, ?)')
    .run('rider-user', 'Rider Name', '+6799000002', 'rider');
  db.prepare(`
    INSERT INTO drivers
      (id, user_id, full_name, phone, vehicle_type, vehicle_model, license_plate, status, lat, lng)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('driver-1', 'driver-user', 'Taxi Driver', '+6799000001', 'Taxi', 'Toyota Prius', 'FJ123', 'online', -18.14, 178.44);
  db.prepare(`
    INSERT INTO rides
      (id, rider_id, driver_id, pickup_place, dropoff_place, pickup_lat, pickup_lng,
       dropoff_lat, dropoff_lng, fare, currency, status, distance_km, duration_min, driver_lat, driver_lng)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('ride-active', 'rider-user', 'driver-1', 'Suva', 'Nadi', -18.14, 178.44, -17.78, 177.45, 50, 'FJD', 'in_progress', 180, 240, -18.13, 178.45);
  db.prepare(`
    INSERT INTO rides
      (id, rider_id, driver_id, pickup_place, dropoff_place, pickup_lat, pickup_lng,
       dropoff_lat, dropoff_lng, fare, currency, status, distance_km, duration_min)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('ride-finished', 'rider-user', 'driver-1', 'Suva', 'Nadi', -18.14, 178.44, -17.78, 177.45, 50, 'FJD', 'completed', 180, 240);

  const app = express();
  app.locals.db = db;
  app.use(express.json());
  app.use('/api/rides', createRideRouter(db, {}, {}));
  app.use('/api/drivers', createDriverRouter(db, {}));
  app.use('/api/admin', require('../src/routes/admin')(db, {}, {}));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => { server.close(); raw.close(); });
  return {
    base: `http://127.0.0.1:${server.address().port}/api`,
    admin: generateTokens('admin-user', 'admin').accessToken,
    driver: generateTokens('driver-user', 'driver').accessToken,
    rider: generateTokens('rider-user', 'rider').accessToken,
    db,
  };
}

async function request(base, path, { method = 'GET', token, body } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('active driver emergency alerts notify admins with private driver and rider details', async (t) => {
  pushes.length = 0;
  emails.length = 0;
  const { base, admin, driver, rider, db } = await createApp(t);

  assert.equal((await request(base, '/rides/ride-active/emergency', { method: 'POST' })).status, 401);
  assert.equal((await request(base, '/rides/ride-active/emergency', { method: 'POST', token: rider })).status, 403);
  assert.equal((await request(base, '/rides/ride-finished/emergency', { method: 'POST', token: driver })).status, 400);

  const created = await request(base, '/rides/ride-active/emergency', { method: 'POST', token: driver });
  assert.equal(created.status, 201);
  assert.equal(created.body.ok, true);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(pushes.length, 1);
  assert.equal(pushes[0][1], 'admin-user');
  assert.match(pushes[0][2].body, /Taxi Driver \(\+6799000001\)/);
  assert.match(pushes[0][2].body, /Rider Name \(\+6799000002\)/);
  assert.equal(emails.length, 1);
  assert.equal(emails[0][0], 'admin@example.com');
  assert.match(emails[0][2], /Vehicle: Toyota Prius · FJ123/);
  assert.match(emails[0][2], /Rider: Rider Name \(\+6799000002\)/);

  const repeated = await request(base, '/rides/ride-active/emergency', { method: 'POST', token: driver });
  assert.equal(repeated.status, 200);
  assert.equal(repeated.body.alreadySent, true);
  assert.equal(pushes.length, 1);
  assert.equal(emails.length, 1);

  assert.equal((await request(base, '/admin/emergency-alerts', { token: rider })).status, 403);
  const alerts = await request(base, '/admin/emergency-alerts', { token: admin });
  assert.equal(alerts.status, 200);
  assert.equal(alerts.body.alerts.length, 1);
  assert.equal(alerts.body.alerts[0].driver_name, 'Taxi Driver');
  assert.equal(alerts.body.alerts[0].rider_phone, '+6799000002');
  assert.equal(alerts.body.alerts[0].driver_lat, -18.13);

  db.prepare('UPDATE rides SET status=? WHERE id=?').run('completed', 'ride-active');
  pushes.length = 0;
  emails.length = 0;

  assert.equal((await request(base, '/drivers/sos', { method: 'POST' })).status, 401);
  assert.equal((await request(base, '/drivers/sos', { method: 'POST', token: rider })).status, 403);

  const response = await request(base, '/drivers/sos', {
    method: 'POST',
    token: driver,
    body: { lat: -18.12, lng: 178.46 },
  });
  assert.equal(response.status, 201);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(pushes.length, 1);
  assert.equal(pushes[0][1], 'admin-user');
  assert.equal(pushes[0][2].title, '🚨 Driver SOS');
  assert.match(pushes[0][2].body, /Taxi Driver \(\+6799000001\)/);
  assert.match(pushes[0][2].body, /No active ride/);
  assert.equal(emails.length, 1);
  assert.match(emails[0][2], /Rider: No active rider/);

  const allAlerts = await request(base, '/admin/emergency-alerts', { token: admin });
  assert.equal(allAlerts.status, 200);
  assert.equal(allAlerts.body.alerts.length, 2);
  const sosAlert = allAlerts.body.alerts.find((alert) => alert.alert_type === 'sos');
  assert.ok(sosAlert);
  assert.equal(sosAlert.ride_id, null);
  assert.equal(sosAlert.rider_name, null);
  assert.equal(sosAlert.driver_lat, -18.12);
  assert.equal(sosAlert.driver_lng, 178.46);

  assert.equal((await request(base, '/admin/emergency-alerts/clear', { method: 'POST', token: rider })).status, 403);
  const cleared = await request(base, '/admin/emergency-alerts/clear', { method: 'POST', token: admin });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.cleared, 2);
  const activeAlerts = await request(base, '/admin/emergency-alerts', { token: admin });
  assert.equal(activeAlerts.body.alerts.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM emergency_alerts WHERE cleared_at IS NOT NULL').get().count, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM driver_sos_alerts WHERE cleared_at IS NOT NULL').get().count, 1);
});
