const test = require('node:test');
const assert = require('node:assert/strict');
const createRideRouter = require('../src/routes/rides');

test('a submitted rider rating updates the active driver ride without exposing the pickup code', () => {
  const ride = {
    id: 'ride-1',
    rider_id: 'rider-1',
    driver_id: 'driver-1',
    status: 'completed',
    rating: null,
    pickup_code: '1234',
  };
  const db = {
    prepare(sql) {
      if (sql.includes('SELECT * FROM rides WHERE id=?')) {
        return { get: () => ({ ...ride }) };
      }
      if (sql.includes('UPDATE rides SET rating=?')) {
        return { run: (rating) => { ride.rating = rating; } };
      }
      if (sql.includes('SELECT AVG(rating) AS avg')) {
        return { get: () => ({ avg: ride.rating }) };
      }
      if (sql.includes('UPDATE drivers SET rating=?')) {
        return { run: () => {} };
      }
      if (sql.includes('SELECT r.*')) {
        return { get: () => ({ ...ride }) };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  const events = [];
  const matchingEngine = {
    _emitToDriver: (...args) => events.push(args),
  };
  const router = createRideRouter(db, {}, matchingEngine);
  const rateRoute = router.stack.find((layer) => layer.route && layer.route.path === '/:id/rate');
  assert.ok(rateRoute);

  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  rateRoute.route.stack[0].handle(
    { body: { rating: 5 }, params: { id: ride.id }, user: { userId: ride.rider_id } },
    response
  );

  assert.equal(response.body.rating, 5);
  assert.equal(events.length, 1);
  assert.equal(events[0][0], ride.driver_id);
  assert.equal(events[0][1], 'ride_status');
  assert.equal(events[0][2].ride.rating, 5);
  assert.equal('pickup_code' in events[0][2].ride, false);
});
