const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const initSqlJs = require('sql.js');
const { initSchema } = require('../src/config/schema');
const { generateTokens } = require('../src/config/jwt');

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
  db.prepare('INSERT INTO users (id,name,phone,password_hash,role) VALUES (?,?,?,?,?)')
    .run('rider-id', 'Fixture Rider', '+6797000002', 'unused', 'rider');
  const app = express();
  app.locals.db = db;
  app.use(express.json());
  app.use('/api/app-theme', require('../src/routes/app-theme')(db));
  const themeEvents = [];
  const io = { emit: (event, payload) => themeEvents.push({ event, payload }) };
  app.use('/api/admin', require('../src/routes/admin')(db, null, io));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => { server.close(); raw.close(); });
  return {
    base: `http://127.0.0.1:${server.address().port}/api`,
    admin: generateTokens('admin-id', 'admin').accessToken,
    rider: generateTokens('rider-id', 'rider').accessToken,
    themeEvents,
  };
}

async function request(base, path, { method = 'GET', body, token } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

test('admin can save a validated app theme and apps can read the selected palette', async (t) => {
  const { base, admin, rider, themeEvents } = await createApp(t);

  const initial = await request(base, '/app-theme');
  assert.equal(initial.status, 200);
  assert.equal(initial.body.themeId, 'ocean');
  assert.equal(initial.body.colors.deep, '#111C2B');
  assert.equal(initial.body.decoration, '🌊 · ☀️');
  assert.equal(initial.body.greeting, '');
  assert.equal(initial.body.stickerId, '');

  assert.equal((await request(base, '/admin/app-theme')).status, 401);
  assert.equal((await request(base, '/admin/app-theme', { token: rider })).status, 403);
  const options = await request(base, '/admin/app-theme', { token: admin });
  const christmas = options.body.themes.find((theme) => theme.id === 'christmas');
  assert.equal(christmas.greeting, 'Merry Christmas, bula!');
  assert.equal(christmas.stickerId, 'christmas');
  assert.ok(christmas.decoration.includes('🎁'));
  assert.ok(options.body.themes.some((theme) => theme.id === 'wetSeason'));
  assert.ok(options.body.themes.some((theme) => theme.id === 'drySeason'));

  const saved = await request(base, '/admin/app-theme', {
    method: 'PUT',
    body: { themeId: 'christmas' },
    token: admin,
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.activeTheme, 'christmas');
  assert.deepEqual(themeEvents, [{ event: 'app-theme-updated', payload: { themeId: 'christmas' } }]);

  const invalid = await request(base, '/admin/app-theme', {
    method: 'PUT',
    body: { themeId: 'toString' },
    token: admin,
  });
  assert.equal(invalid.status, 400);

  const current = await request(base, '/app-theme');
  assert.equal(current.body.themeId, 'christmas');
  assert.equal(current.body.colors.deep, '#14271F');
  assert.equal(current.body.decoration, '🎅 · 🎄 · 🌺 · 🎁 · ✨');
  assert.equal(current.body.greeting, 'Merry Christmas, bula!');
  assert.equal(current.body.stickerId, 'christmas');
});
