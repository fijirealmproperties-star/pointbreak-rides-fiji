const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');
const { initSchema } = require('../src/config/schema');
const { generateTokens } = require('../src/config/jwt');
const { setupSocket } = require('../src/realtime');
const { initVerify } = require('../src/verify');

async function createDatabase() {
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
  initVerify(db);
  return { db, raw };
}

function createSocketServer() {
  let onConnection;
  const sockets = new Set();
  const io = {
    on(event, callback) {
      if (event === 'connection') onConnection = callback;
    },
    to(room) {
      return {
        emit(event, payload) {
          for (const socket of sockets) {
            if (socket.rooms.has(room)) socket.emit(event, payload);
          }
        },
      };
    },
    in(room) {
      return {
        disconnectSockets() {
          for (const socket of sockets) {
            if (!socket.rooms.has(room)) continue;
            socket.disconnected = true;
            const disconnected = socket.handlers.get('disconnect');
            if (disconnected) disconnected();
          }
        },
      };
    },
    connect() {
      const socket = {
        id: `socket-${sockets.size + 1}`,
        handlers: new Map(),
        rooms: new Set(),
        emitted: [],
        disconnected: false,
        on(event, callback) {
          this.handlers.set(event, callback);
        },
        emit(event, payload) {
          this.emitted.push({ event, payload });
        },
        join(room) {
          this.rooms.add(room);
        },
      };
      sockets.add(socket);
      onConnection(socket);
      return socket;
    },
  };
  return io;
}

test('a new login replaces account sockets and admin password reset ends the current session', async (t) => {
  const { db, raw } = await createDatabase();
  const password = 'a secure password';
  db.prepare('INSERT INTO users (id,name,phone,password_hash,role,email_verified) VALUES (?,?,?,?,?,1)')
    .run('rider-1', 'Test Rider', '+6791234567', await bcrypt.hash(password, 4), 'rider');
  const io = createSocketServer();
  setupSocket(io, { setSocket() {}, getOnlineSnapshot: () => [], unregisterDriver() {} }, db);
  const app = express();
  app.locals.db = db;
  app.locals.io = io;
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/auth')(db));
  app.use('/api/admin', require('../src/routes/admin')(db, {}, io));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => {
    server.close();
    raw.close();
  });

  const base = `http://127.0.0.1:${server.address().port}/api`;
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

  const firstLogin = await post('/auth/login', { phone: '+6791234567', password });
  assert.equal(firstLogin.status, 200);
  const firstSocket = io.connect();
  firstSocket.handlers.get('identify')({ token: firstLogin.body.accessToken });
  assert.equal(firstSocket.emitted.find((event) => event.event === 'identified').payload.ok, true);

  const refreshed = await post('/auth/refresh', { refreshToken: firstLogin.body.refreshToken });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.body.accessToken.length > 0, true);
  assert.equal(firstSocket.disconnected, false);

  const secondLogin = await post('/auth/login', { phone: '+6791234567', password });
  assert.equal(secondLogin.status, 200);
  assert.equal(firstSocket.disconnected, true);
  assert.equal(firstSocket.emitted.find((event) => event.event === 'session_reset').payload.code, 'SESSION_RESET');
  assert.equal((await post('/auth/refresh', { refreshToken: refreshed.body.refreshToken })).body.code, 'SESSION_RESET');

  const secondSocket = io.connect();
  secondSocket.handlers.get('identify')({ token: secondLogin.body.accessToken });
  assert.equal(secondSocket.emitted.find((event) => event.event === 'identified').payload.ok, true);

  const admin = generateTokens('admin-id', 'admin').accessToken;
  const reset = await post('/admin/users/rider-1/reset-password', { password: 'new secure password' }, admin);
  assert.equal(reset.status, 200);
  assert.equal(secondSocket.disconnected, true);
  assert.equal(secondSocket.emitted.find((event) => event.event === 'session_reset').payload.code, 'SESSION_RESET');
  assert.equal((await post('/auth/refresh', { refreshToken: secondLogin.body.refreshToken })).body.code, 'SESSION_RESET');

  const finalLogin = await post('/auth/login', { phone: '+6791234567', password: 'new secure password' });
  assert.equal(finalLogin.status, 200);
  const finalSocket = io.connect();
  finalSocket.handlers.get('identify')({ token: finalLogin.body.accessToken });

  db.prepare('UPDATE users SET email=? WHERE id=?').run('rider@example.com', 'rider-1');
  db.prepare(`
    INSERT INTO email_codes (id,user_id,email,purpose,code_hash,expires_at)
    VALUES (?,?,?,?,?,?)
  `).run('password-reset-code', 'rider-1', 'rider@example.com', 'reset', await bcrypt.hash('123456', 4), Date.now() + 60000);
  const passwordReset = await post('/auth/reset-password', {
    phone: '+6791234567',
    email: 'rider@example.com',
    code: '123456',
    password: 'user-reset password',
  });
  assert.equal(passwordReset.status, 200);
  assert.equal(finalSocket.disconnected, true);
  assert.equal(finalSocket.emitted.find((event) => event.event === 'session_reset').payload.code, 'SESSION_RESET');
  assert.equal((await post('/auth/refresh', { refreshToken: finalLogin.body.refreshToken })).body.code, 'SESSION_RESET');
  assert.equal((await post('/auth/login', { phone: '+6791234567', password: 'user-reset password' })).status, 200);

  db.prepare('INSERT INTO users (id,name,phone,password_hash,role,email,email_verified) VALUES (?,?,?,?,?,?,0)')
    .run('verify-1', 'Pending Rider', '+6797654321', await bcrypt.hash(password, 4), 'rider', 'pending@example.com');
  db.prepare(`
    INSERT INTO email_codes (id,user_id,email,purpose,code_hash,expires_at)
    VALUES (?,?,?,?,?,?)
  `).run('verify-code', 'verify-1', 'pending@example.com', 'verify', await bcrypt.hash('654321', 4), Date.now() + 60000);
  const oldVerificationSocket = io.connect();
  oldVerificationSocket.handlers.get('identify')({ token: generateTokens('verify-1', 'rider').accessToken });
  const verified = await post('/auth/verify-email', { phone: '+6797654321', code: '654321' });
  assert.equal(verified.status, 200);
  assert.equal(oldVerificationSocket.disconnected, true);
  assert.equal(oldVerificationSocket.emitted.find((event) => event.event === 'session_reset').payload.code, 'SESSION_RESET');
});
