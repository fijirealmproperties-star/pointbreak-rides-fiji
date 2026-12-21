const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const initSqlJs = require('sql.js');
const { generateTokens } = require('../src/config/jwt');
const createDriverRouter = require('../src/routes/drivers');

test('driver location HTTP fallback updates and broadcasts the active ride meter', async (t) => {
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  sqlite.run(`
    CREATE TABLE users (id TEXT PRIMARY KEY, auth_version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE account_devices (user_id TEXT PRIMARY KEY, device_id TEXT NOT NULL);
    CREATE TABLE drivers (id TEXT PRIMARY KEY, user_id TEXT, lat REAL, lng REAL);
    CREATE TABLE roadside_trips (driver_id TEXT, status TEXT, created_at TEXT);
    CREATE TABLE rides (
      id TEXT PRIMARY KEY,
      driver_id TEXT,
      rider_id TEXT,
      status TEXT,
      meter_distance_km REAL,
      meter_fare REAL,
      meter_wait_min REAL,
      meter_started_at TEXT,
      pickup_at TEXT,
      meter_last_at TEXT,
      pickup_lat REAL,
      pickup_lng REAL,
      driver_lat REAL,
      driver_lng REAL
    );
    INSERT INTO drivers VALUES ('driver-1', 'user-1', -18.1416, 178.4419);
    INSERT INTO rides VALUES (
      'active-ride', 'driver-1', 'rider-1', 'in_progress', 0, 2, 0,
      datetime('now'), datetime('now'), datetime('now', '-10 seconds'),
      -18.1416, 178.4419, -18.1416, 178.4419
    );
  `);
  sqlite.run("INSERT INTO users (id) VALUES ('user-1')");

  const db = {
    prepare(sql) {
      return {
        run(...params) {
          sqlite.run(sql, params);
          return { changes: sqlite.getRowsModified() };
        },
        get(...params) {
          const statement = sqlite.prepare(sql);
          try {
            statement.bind(params);
            return statement.step() ? statement.getAsObject() : undefined;
          } finally {
            statement.free();
          }
        },
      };
    },
  };
  const emitted = [];
  const app = express();
  const matchingEngine = {
    updateLocation() {},
    _emitToUser(userId, event, payload) { emitted.push({ userId, event, payload }); },
  };
  app.locals.db = db;
  app.use(express.json());
  app.use('/api/drivers', createDriverRouter(db, matchingEngine));

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    sqlite.close();
  });

  const token = generateTokens('user-1', 'driver').accessToken;
  const updateLocation = async (lat, speed = 0) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/drivers/location`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ride_id: 'active-ride',
        lat,
        lng: 178.4419,
        accuracy: 5,
        speed,
      }),
    });
    return { status: response.status, body: await response.json() };
  };

  const first = await updateLocation(-18.1416);
  assert.equal(first.status, 200);
  assert.ok(first.body.ride_location_update.meter_wait_min > 0);

  const moved = await updateLocation(-18.1407, 4);
  assert.equal(moved.status, 200);
  assert.ok(moved.body.ride_location_update.meter_distance_km > 0.09);
  assert.equal(moved.body.ride_location_update.speed_kmh, 14.4);
  assert.equal(emitted.length, 2);
  assert.equal(emitted[1].userId, 'rider-1');
  assert.equal(emitted[1].event, 'ride_location_update');
});
