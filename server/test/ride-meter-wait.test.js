const test = require('node:test');
const assert = require('node:assert/strict');
const { meterWaitingIncrement } = require('../src/realtime');
const { advanceMeterAnchor } = require('../src/rides/live-meter');
const { calculateFare } = require('../src/rides/fare');

test('meter counts clear GPS movement even when the device reports zero speed', () => {
  const start = { lat: -18.1416, lng: 178.4419, t: 1000, speed: 0 };
  const result = advanceMeterAnchor(start, {
    lat: -18.1407,
    lng: 178.4419,
    accuracy: 5,
    speed: 0,
  }, 61000);

  assert.ok(result.distanceKm > 0.09);
  assert.ok(result.anchor.speed > 5);
});

test('meter converts GPS speed to km/h for waiting detection before a long movement segment', () => {
  const start = { lat: -18.1416, lng: 178.4419, t: 1000, speed: 0 };
  const moving = advanceMeterAnchor(start, {
    lat: -18.14159,
    lng: 178.4419,
    accuracy: 5,
    speed: 1,
  }, 3000);

  assert.equal(moving.distanceKm, 0);
  assert.equal(moving.anchor.speed, 3.6);
  assert.equal(meterWaitingIncrement(5 / 60, moving.anchor.speed), 5 / 60);
  assert.equal(meterWaitingIncrement(5 / 60, 3 * 3.6), 0);
});

test('meter accumulates movement until it clears the GPS accuracy threshold', () => {
  const start = { lat: -18.1416, lng: 178.4419, t: 1000, speed: 0 };
  const first = advanceMeterAnchor(start, {
    lat: -18.14159,
    lng: 178.4419,
    accuracy: 5,
    speed: 0,
  }, 3000);
  assert.equal(first.distanceKm, 0);
  assert.equal(first.anchor.lat, start.lat);
  assert.equal(first.anchor.t, start.t);

  const second = advanceMeterAnchor(first.anchor, {
    lat: -18.14157,
    lng: 178.4419,
    accuracy: 5,
    speed: 0,
  }, 5000);
  assert.ok(second.distanceKm > 0.003);
  assert.equal(second.anchor.lat, -18.14157);
});

test('meter switches from moving to waiting when GPS speed falls below 10 km/h', () => {
  const moving = { lat: -18.1416, lng: 178.4419, t: 1000, speed: 15 };
  const stopped = advanceMeterAnchor(moving, {
    lat: moving.lat,
    lng: moving.lng,
    accuracy: 5,
    speed: 0,
  }, 6000);

  assert.equal(stopped.anchor.speed, 0);
  assert.equal(meterWaitingIncrement(5 / 60, stopped.anchor.speed), 5 / 60);
});

test('meter adds GPS segments through turns and reverse direction', () => {
  let anchor = { lat: -18.1416, lng: 178.4419, t: 1000, speed: 0 };
  let distanceKm = 0;
  const positions = [
    { lat: -18.1416, lng: 178.44203 },
    { lat: -18.14149, lng: 178.44203 },
    { lat: -18.1416, lng: 178.44203 },
  ];

  positions.forEach((position, index) => {
    const result = advanceMeterAnchor(anchor, {
      ...position,
      accuracy: 3,
      speed: 2,
    }, 6000 + index * 5000);
    distanceKm += result.distanceKm;
    anchor = result.anchor;
  });

  assert.ok(distanceKm > 0.03);
});

test('waiting meter counts normal five-second stopped-location updates', () => {
  assert.equal(meterWaitingIncrement(5 / 60, 0), 5 / 60);
});

test('waiting meter caps delayed updates and ignores long gaps or movement', () => {
  assert.equal(meterWaitingIncrement(12 / 60, 0), 10 / 60);
  assert.equal(meterWaitingIncrement(15 / 60, 0), 0);
  assert.equal(meterWaitingIncrement(5 / 60, 10), 0);
  assert.equal(meterWaitingIncrement(5 / 60, 25), 0);
});

test('meter fare combines kilometres travelled and chargeable waiting time', () => {
  const fare = calculateFare(2, 5, { at: new Date('2026-03-05T00:00:00Z') });
  assert.equal(fare.distanceCharge, 2.8);
  assert.equal(fare.waitCharge, 0.9);
  assert.equal(fare.fare, 5.7);
});
