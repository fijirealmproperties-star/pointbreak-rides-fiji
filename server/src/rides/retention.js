const RETENTION_WINDOW = '-7 days';
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const EXPIRED_RIDES = `
  (
    status IN ('completed', 'cancelled')
    AND COALESCE(completed_at, cancelled_at, requested_at) < datetime('now', ?)
  ) OR (
    status = 'scheduled'
    AND scheduled_at IS NOT NULL
    AND scheduled_at < datetime('now', ?)
  )
`;
const EXPIRED_ROADSIDE_TRIPS = `
  status = 'finished'
  AND COALESCE(ended_at, created_at) < datetime('now', ?)
`;

function purgeExpiredTrips(db) {
  const expiredRides = db.prepare(`SELECT COUNT(*) AS count FROM rides WHERE ${EXPIRED_RIDES}`)
    .get(RETENTION_WINDOW, RETENTION_WINDOW);
  const expiredRoadsideTrips = db.prepare(`SELECT COUNT(*) AS count FROM roadside_trips WHERE ${EXPIRED_ROADSIDE_TRIPS}`)
    .get(RETENTION_WINDOW);
  const rides = expiredRides && expiredRides.count > 0
    ? db.prepare(`DELETE FROM rides WHERE ${EXPIRED_RIDES}`).run(RETENTION_WINDOW, RETENTION_WINDOW).changes || 0
    : 0;
  const roadsideTrips = expiredRoadsideTrips && expiredRoadsideTrips.count > 0
    ? db.prepare(`DELETE FROM roadside_trips WHERE ${EXPIRED_ROADSIDE_TRIPS}`).run(RETENTION_WINDOW).changes || 0
    : 0;

  return { rides, roadsideTrips };
}

function startTripRetentionSweep(db) {
  const sweep = () => {
    try {
      const { rides, roadsideTrips } = purgeExpiredTrips(db);
      if (rides || roadsideTrips) {
        console.log(`Purged ${rides} expired ride(s) and ${roadsideTrips} expired meter trip(s).`);
      }
    } catch (error) {
      console.error('Trip retention sweep failed:', error.message);
    }
  };

  sweep();
  const timer = setInterval(sweep, SWEEP_INTERVAL_MS);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = { purgeExpiredTrips, startTripRetentionSweep };
