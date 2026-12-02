const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('marking a driver arrived sends one audible push to the rider', () => {
  const matchingPath = require.resolve('../src/rides/matching');
  const originalMatching = require.cache[matchingPath];
  const originalLoad = Module._load;
  const pushes = [];
  delete require.cache[matchingPath];
  Module._load = function (request, parent, isMain) {
    if (request === '../push' && parent && parent.filename === matchingPath) {
      return {
        sendPush: (...args) => {
          pushes.push(args);
          return Promise.resolve(1);
        },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  let MatchingEngine;
  try {
    MatchingEngine = require(matchingPath);
  } finally {
    Module._load = originalLoad;
    if (originalMatching) require.cache[matchingPath] = originalMatching;
    else delete require.cache[matchingPath];
  }

  const ride = {
    id: 'ride-1',
    rider_id: 'rider-1',
    driver_id: 'driver-1',
    status: 'accepted',
  };
  const db = {
    prepare(sql) {
      if (sql.includes('SELECT * FROM rides WHERE id=?')) {
        return { get: () => ({ ...ride }) };
      }
      if (sql.includes("UPDATE rides SET status='arrived'")) {
        return { run: () => { ride.status = 'arrived'; } };
      }
      if (sql.includes('SELECT r.*')) {
        return { get: () => ({ ...ride }) };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  const io = { to: () => ({ emit() {} }) };
  const matching = new MatchingEngine(io, db);

  assert.equal(matching.transitionRide('driver-1', 'ride-1', 'arrived').status, 'arrived');
  matching.transitionRide('driver-1', 'ride-1', 'arrived');

  assert.equal(pushes.length, 1);
  assert.equal(pushes[0][1], 'rider-1');
  assert.deepEqual(pushes[0][2], {
    title: '🚗 Your driver has arrived',
    body: 'Your driver is waiting at pickup. Please head outside.',
    tag: 'ride-ride-1',
    rideId: 'ride-1',
    sound: 'default',
  });
});
