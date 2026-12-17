const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');
const { initSchema } = require('../src/config/schema');
const { generateTokens } = require('../src/config/jwt');

test('admin-created accounts allow one active rider or driver session across devices', async (t) => {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  raw.exec(`
    CREATE TABLE account_devices (
      user_id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      bound_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO account_devices (user_id, device_id) VALUES ('stale-driver', 'native:old-driver-device');
  `);
  const db = {
    exec: (sql) => raw.exec(sql),
    prepare(sql) {
      return {
        run: (...args) => raw.run(sql, args),
        all: (...args) => {
          const stmt = raw.prepare(sql);
          try {
            stmt.bind(args);
            const rows = [];
            while (stmt.step()) rows.push(stmt.getAsObject());
            return rows;
          } finally { stmt.free(); }
        },
        get: (...args) => {
          const stmt = raw.prepare(sql);
          try {
            stmt.bind(args);
            return stmt.step() ? stmt.getAsObject() : undefined;
          } finally { stmt.free(); }
        },
      };
    },
  };
  initSchema(db);
  db.prepare('INSERT INTO users (id,name,phone,password_hash,role) VALUES (?,?,?,?,?)')
    .run('rider-id', 'Existing Rider', '+6797111111', 'unused', 'rider');
  const devicePrimaryKey = db.prepare('PRAGMA table_info(account_devices)').all()
    .filter((column) => column.pk > 0)
    .sort((a, b) => a.pk - b.pk)
    .map((column) => column.name);
  assert.deepEqual(devicePrimaryKey, ['user_id', 'device_id']);
  assert.equal(
    db.prepare('SELECT device_id FROM account_devices WHERE user_id=?').get('stale-driver').device_id,
    'native:old-driver-device'
  );
  const app = express();
  app.locals.db = db;
  app.use(express.json());
  app.use('/api/admin', require('../src/routes/admin')(db, {}));
  app.use('/api/auth', require('../src/routes/auth')(db));
  const { requireAuth } = require('../src/middleware/auth');
  app.get('/api/private', requireAuth, (req, res) => res.json({ role: req.user.role }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => { server.close(); raw.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const admin = generateTokens('admin-id', 'admin').accessToken;
  const rider = generateTokens('rider-id', 'rider').accessToken;
  async function post(path, body, token) {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  async function get(path, token) {
    const response = await fetch(base + path, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { status: response.status, body: await response.json() };
  }
  const input = { name: '  Test Rider ', phone: ' +6791234567 ', password: 'a secure password', role: 'admin' };
  assert.equal((await post('/admin/users', input)).status, 401);
  assert.equal((await post('/admin/users', input, rider)).status, 403);
  assert.equal((await post('/admin/users', { ...input, password: 'short' }, admin)).status, 400);
  const created = await post('/admin/users', input, admin);
  assert.equal(created.status, 201);
  assert.equal(created.body.user.role, 'rider');
  assert.equal(created.body.user.phone, '+6791234567');
  assert.equal(created.body.user.password_hash, undefined);
  const saved = db.prepare('SELECT * FROM users WHERE id=?').get(created.body.user.id);
  assert.equal(await bcrypt.compare(input.password, saved.password_hash), true);
  assert.equal(saved.email, null);
  assert.equal((await post('/admin/users', input, admin)).status, 409);
  assert.equal((await post(`/admin/users/${encodeURIComponent(saved.id)}/reset-device`, {}, rider)).status, 403);
  assert.equal((await post('/auth/login', { phone: saved.phone, password: 'wrong' })).status, 401);
  const legacyDeviceId = 'native:legacy-device-1234';
  db.prepare('INSERT INTO account_devices (user_id,device_id) VALUES (?,?)').run(saved.id, legacyDeviceId);
  const firstLogin = await post('/auth/login', { phone: saved.phone, password: input.password });
  assert.equal(firstLogin.status, 200);
  assert.equal(firstLogin.body.user.id, saved.id);
  assert.equal(firstLogin.body.user.role, 'rider');
  assert.equal((await get('/private', firstLogin.body.accessToken)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM account_devices WHERE user_id=?').get(saved.id).count, 1);

  const secondLogin = await post('/auth/login', { phone: saved.phone, password: input.password });
  assert.equal(secondLogin.status, 200);
  const replacedAccess = await get('/private', firstLogin.body.accessToken);
  assert.equal(replacedAccess.status, 401);
  assert.equal(replacedAccess.body.code, 'SESSION_RESET');
  const replacedRefresh = await post('/auth/refresh', { refreshToken: firstLogin.body.refreshToken });
  assert.equal(replacedRefresh.status, 401);
  assert.equal(replacedRefresh.body.code, 'SESSION_RESET');
  assert.equal((await post('/auth/refresh', { refreshToken: secondLogin.body.refreshToken })).status, 200);

  const signedOut = await post('/auth/logout', {}, secondLogin.body.accessToken);
  assert.equal(signedOut.status, 200);
  assert.equal((await get('/private', secondLogin.body.accessToken)).body.code, 'SESSION_RESET');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM account_devices WHERE user_id=?').get(saved.id).count, 1);

  const driverPassword = 'another secure password';
  const driverHash = await bcrypt.hash(driverPassword, 10);
  db.prepare('INSERT INTO users (id,name,phone,password_hash,role) VALUES (?,?,?,?,?)')
    .run('stale-driver', 'Test Driver', '+6797000000', driverHash, 'driver');
  const driverLoginA = await post('/auth/login', { phone: '+6797000000', password: driverPassword });
  assert.equal(driverLoginA.status, 200);
  const driverLoginB = await post('/auth/login', { phone: '+6797000000', password: driverPassword });
  assert.equal(driverLoginB.status, 200);
  assert.equal((await get('/private', driverLoginA.body.accessToken)).body.code, 'SESSION_RESET');
  assert.equal((await get('/private', driverLoginB.body.accessToken)).status, 200);

  db.prepare(`
    INSERT INTO drivers (id, user_id, full_name, phone, vehicle_type, vehicle_model, license_plate)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('driver-record', 'stale-driver', 'Test Driver', '+6797000000', 'Taxi', 'Car', 'TEST123');
  db.prepare(`
    INSERT INTO rides (
      id, rider_id, driver_id, pickup_place, dropoff_place, pickup_lat, pickup_lng,
      dropoff_lat, dropoff_lng, fare, status, distance_km, duration_min
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'active-driver-ride', saved.id, 'driver-record', 'Pickup', 'Dropoff',
    -17.7, 177.4, -17.8, 177.5, 10, 'in_progress', 2, 5
  );
  const activeReset = await post('/admin/users/stale-driver/reset-device', {}, admin);
  assert.equal(activeReset.status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM account_devices WHERE user_id=?').get('stale-driver').count, 1);
  assert.equal((await get('/private', driverLoginB.body.accessToken)).status, 200);

  db.prepare('DELETE FROM rides WHERE id=?').run('active-driver-ride');
  const reset = await post('/admin/users/stale-driver/reset-device', {}, admin);
  assert.equal(reset.status, 200);
  assert.equal(reset.body.devicesReset, 1);
  assert.equal((await get('/private', driverLoginB.body.accessToken)).status, 401);
  assert.equal(
    (await post('/auth/refresh', { refreshToken: driverLoginB.body.refreshToken })).body.code,
    'SESSION_RESET'
  );
  const recoveredLogin = await post(
    '/auth/login',
    { phone: '+6797000000', password: driverPassword }
  );
  assert.equal(recoveredLogin.status, 200);
  assert.equal((await get('/private', recoveredLogin.body.accessToken)).status, 200);
});
