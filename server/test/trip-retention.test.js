const test = require('node:test');
const assert = require('node:assert/strict');
const initSqlJs = require('sql.js');
const { purgeExpiredTrips } = require('../src/rides/retention');

test('purges trips older than seven days without deleting active rides or future bookings', async () => {
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  sqlite.run(`
    CREATE TABLE rides (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      requested_at TEXT,
      completed_at TEXT,
      cancelled_at TEXT,
      scheduled_at TEXT
    );
    CREATE TABLE roadside_trips (
      id INTEGER PRIMARY KEY,
      status TEXT NOT NULL,
      created_at TEXT,
      ended_at TEXT
    );
  `);
  const db = {
    prepare(sql) {
      return {
        run(...params) {
          sqlite.run(sql, params);
          return { changes: sqlite.getRowsModified() };
        },
        get(...params) {
          const statement = sqlite.prepare(sql);
          statement.bind(params);
          if (!statement.step()) {
            statement.free();
            return undefined;
          }
          const columns = statement.getColumnNames();
          const values = statement.get();
          statement.free();
          return Object.fromEntries(columns.map((column, index) => [column, values[index]]));
        },
      };
    },
  };

  sqlite.run("INSERT INTO rides VALUES ('old-completed', 'completed', datetime('now','-9 days'), datetime('now','-8 days'), NULL, NULL)");
  sqlite.run("INSERT INTO rides VALUES ('old-cancelled', 'cancelled', datetime('now','-9 days'), NULL, datetime('now','-8 days'), NULL)");
  sqlite.run("INSERT INTO rides VALUES ('recent', 'completed', datetime('now','-6 days'), datetime('now','-6 days'), NULL, NULL)");
  sqlite.run("INSERT INTO rides VALUES ('old-booking', 'scheduled', datetime('now','-10 days'), NULL, NULL, datetime('now','-8 days'))");
  sqlite.run("INSERT INTO rides VALUES ('future-booking', 'scheduled', datetime('now','-1 days'), NULL, NULL, datetime('now','+2 days'))");
  sqlite.run("INSERT INTO rides VALUES ('active', 'in_progress', datetime('now','-9 days'), NULL, NULL, NULL)");

  sqlite.run("INSERT INTO roadside_trips VALUES (1, 'finished', datetime('now','-9 days'), datetime('now','-8 days'))");
  sqlite.run("INSERT INTO roadside_trips VALUES (2, 'finished', datetime('now','-6 days'), datetime('now','-6 days'))");
  sqlite.run("INSERT INTO roadside_trips VALUES (3, 'running', datetime('now','-9 days'), NULL)");

  assert.deepEqual(purgeExpiredTrips(db), { rides: 3, roadsideTrips: 1 });
  assert.equal(sqlite.exec('SELECT COUNT(*) FROM rides')[0].values[0][0], 3);
  assert.equal(sqlite.exec('SELECT COUNT(*) FROM roadside_trips')[0].values[0][0], 2);

  sqlite.close();
});
