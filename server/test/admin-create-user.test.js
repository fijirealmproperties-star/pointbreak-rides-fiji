const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');
const { initSchema } = require('../src/config/schema');
const { generateTokens } = require('../src/config/jwt');
const { setupSocket } = require('../src/realtime');

test('admin can create a rider who can log in with phone and password', async (t) => {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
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
  async function post(path, body, token, deviceId) {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(deviceId ? { 'X-Device-ID': deviceId } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  async function get(path, token, deviceId) {
    const response = await fetch(base + path, {
      headers: { Authorization: `Bearer ${token}`, ...(deviceId ? { 'X-Device-ID': deviceId } : {}) },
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
  assert.equal((await post('/auth/login', { phone: saved.phone, password: 'wrong' })).status, 401);
  const deviceA = 'native:device-one-1234';
  const deviceB = 'native:device-two-5678';
  const login = await post('/auth/login', { phone: saved.phone, password: input.password }, undefined, deviceA);
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, saved.id);
  assert.equal(login.body.user.role, 'rider');
  assert.equal((await post('/auth/login', { phone: saved.phone, password: input.password }, undefined, deviceA)).status, 200);

  const otherDeviceLogin = await post('/auth/login', { phone: saved.phone, password: input.password }, undefined, deviceB);
  assert.equal(otherDeviceLogin.status, 409);
  assert.equal(otherDeviceLogin.body.code, 'ACCOUNT_DEVICE_BOUND');

  assert.equal((await get('/private', login.body.accessToken, deviceA)).status, 200);
  const otherDeviceRequest = await get('/private', login.body.accessToken, deviceB);
  assert.equal(otherDeviceRequest.status, 403);
  assert.equal(otherDeviceRequest.body.code, 'ACCOUNT_DEVICE_BOUND');
  assert.equal((await get('/private', login.body.accessToken)).status, 403);

  const refreshed = await post('/auth/refresh', { refreshToken: login.body.refreshToken }, undefined, deviceA);
  assert.equal(refreshed.status, 200);
  const wrongDeviceRefresh = await post('/auth/refresh', { refreshToken: login.body.refreshToken }, undefined, deviceB);
  assert.equal(wrongDeviceRefresh.status, 409);
  assert.equal(wrongDeviceRefresh.body.code, 'ACCOUNT_DEVICE_BOUND');

  let onConnection;
  const io = { on: (event, callback) => { if (event === 'connection') onConnection = callback; } };
  const matchingEngine = { setSocket() {}, getOnlineSnapshot: () => [] };
  setupSocket(io, matchingEngine, db);
  function identify(deviceId) {
    const handlers = {};
    const emitted = [];
    const socket = {
      id: `socket-${deviceId}`,
      on: (event, callback) => { handlers[event] = callback; },
      emit: (event, body) => { emitted.push({ event, body }); },
      join() {},
    };
    onConnection(socket);
    handlers.identify({ token: login.body.accessToken, deviceId });
    return emitted.find((event) => event.event === 'identified').body;
  }
  assert.equal(identify(deviceA).ok, true);
  assert.equal(identify(deviceB).code, 'ACCOUNT_DEVICE_BOUND');

  const wrongDeviceLogout = await post('/auth/logout', {}, login.body.accessToken, deviceB);
  assert.equal(wrongDeviceLogout.status, 403);
  assert.equal(db.prepare('SELECT device_id FROM account_devices WHERE user_id=?').get(saved.id).device_id, deviceA);

  const signedOut = await post('/auth/logout', {}, login.body.accessToken, deviceA);
  assert.equal(signedOut.status, 200);
  assert.equal(db.prepare('SELECT device_id FROM account_devices WHERE user_id=?').get(saved.id), undefined);

  const nextDeviceLogin = await post('/auth/login', { phone: saved.phone, password: input.password }, undefined, deviceB);
  assert.equal(nextDeviceLogin.status, 200);
  assert.equal((await get('/private', login.body.accessToken, deviceA)).status, 403);
  assert.equal((await get('/private', nextDeviceLogin.body.accessToken, deviceB)).status, 200);

  db.prepare('INSERT INTO users (id,name,phone,password_hash,role) VALUES (?,?,?,?,?)')
    .run('legacy-id', 'Legacy Rider', '+6797654321', 'unused', 'rider');
  const legacyToken = generateTokens('legacy-id', 'rider').accessToken;
  assert.equal((await get('/private', legacyToken, 'native:legacy-device-1234')).status, 200);
  assert.equal((await get('/private', legacyToken)).status, 403);
});
