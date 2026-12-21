const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const initSqlJs = require('sql.js');
const { generateTokens } = require('../src/config/jwt');
const createDriverRouter = require('../src/routes/drivers');
const { purgeExpiredTrips } = require('../src/rides/retention');

test('driver weekly income includes recent rides and meter trips and resets after retention purge', async (t) => {
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  sqlite.run(`
    CREATE TABLE users (id TEXT PRIMARY KEY, auth_version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE drivers (id TEXT PRIMARY KEY, user_id TEXT NOT NULL);
    CREATE TABLE rides (
      id TEXT PRIMARY KEY,
      driver_id TEXT,
      status TEXT NOT NULL,
      fare REAL NOT NULL,
      rating INTEGER,
      completed_at TEXT,
      cancelled_at TEXT,
      requested_at TEXT,
      scheduled_at TEXT
    );
    CREATE TABLE roadside_trips (
      id INTEGER PRIMARY KEY,
      driver_id TEXT NOT NULL,
      status TEXT NOT NULL,
      total_fare REAL NOT NULL,
      created_at TEXT,
      ended_at TEXT
    );
  `);
  sqlite.run("INSERT INTO users (id) VALUES ('user-1')");
  sqlite.run("INSERT INTO drivers VALUES ('driver-1', 'user-1')");
  sqlite.run("INSERT INTO rides VALUES ('recent-ride', 'driver-1', 'completed', 50, NULL, datetime('now','-2 days'), NULL, datetime('now','-2 days'), NULL)");
  sqlite.run("INSERT INTO rides VALUES ('old-ride', 'driver-1', 'completed', 100, NULL, datetime('now','-9 days'), NULL, datetime('now','-9 days'), NULL)");
  sqlite.run("INSERT INTO rides VALUES ('active-ride', 'driver-1', 'in_progress', 200, NULL, NULL, NULL, datetime('now','-1 days'), NULL)");
  sqlite.run("INSERT INTO roadside_trips VALUES (1, 'driver-1', 'finished', 12, datetime('now','-3 days'), datetime('now','-3 days'))");
  sqlite.run("INSERT INTO roadside_trips VALUES (2, 'driver-1', 'finished', 40, datetime('now','-9 days'), datetime('now','-9 days'))");

  const db = {
    prepare(sql) {
      return {
        run(...params) {
          sqlite.run(sql, params);
          return { changes: sqlite.getRowsModified() };
        },
        all(...params) {
          const statement = sqlite.prepare(sql);
          try {
            statement.bind(params);
            const rows = [];
            while (statement.step()) rows.push(statement.getAsObject());
            return rows;
          } finally {
            statement.free();
          }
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
  const app = express();
  sqlite.run('CREATE TABLE account_devices (user_id TEXT PRIMARY KEY, device_id TEXT NOT NULL)');
  app.locals.db = db;
  app.use('/api/drivers', createDriverRouter(db, {}));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    sqlite.close();
  });

  const token = generateTokens('user-1', 'driver').accessToken;
  const getStats = async () => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/drivers/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { status: response.status, body: await response.json() };
  };

  const beforePurge = await getStats();
  assert.equal(beforePurge.status, 200);
  assert.equal(beforePurge.body.total_earnings, 150);
  assert.equal(beforePurge.body.weekly_earnings, 62);

  sqlite.run("UPDATE rides SET completed_at=datetime('now','-8 days'), requested_at=datetime('now','-8 days') WHERE id='recent-ride'");
  sqlite.run("UPDATE roadside_trips SET ended_at=datetime('now','-8 days'), created_at=datetime('now','-8 days') WHERE id=1");
  assert.deepEqual(purgeExpiredTrips(db), { rides: 2, roadsideTrips: 2 });

  const afterPurge = await getStats();
  assert.equal(afterPurge.status, 200);
  assert.equal(afterPurge.body.total_earnings, 0);
  assert.equal(afterPurge.body.weekly_earnings, 0);
  assert.equal(afterPurge.body.total_trips, 1);
});
