const { haversine, meterFareFor } = require('./fare');

const stopSince = new Map();
const anchors = new Map();

function meterWaitingIncrement(sinceLast, speedKmh) {
  if (!Number.isFinite(sinceLast) || sinceLast <= 0 || sinceLast >= 15 / 60) return 0;
  if (!Number.isFinite(speedKmh) || speedKmh >= 10) return 0;
  return Math.min(sinceLast, 10 / 60);
}

function advanceMeterAnchor(anchor, position, nowMs) {
  const { lat, lng } = position;
  const acc = Number(position.accuracy);
  const thresholdMeters = Number.isFinite(acc) && acc > 0 ? acc * 0.3 : 2;
  const thresholdKm = Math.max(0.0015, Math.min(0.006, thresholdMeters / 1000));
  const reportedSpeed = position.speed == null ? NaN : Number(position.speed);
  const reportedSpeedKmh = Number.isFinite(reportedSpeed) && reportedSpeed >= 0 && reportedSpeed <= 55
    ? reportedSpeed * 3.6
    : null;

  // Some devices report zero speed while moving, so distance is derived from GPS coordinates.
  if (!anchor) {
    return { anchor: { lat, lng, t: nowMs, speed: reportedSpeedKmh == null ? 0 : reportedSpeedKmh }, distanceKm: 0 };
  }

  const distanceKm = haversine(anchor.lat, anchor.lng, lat, lng);
  if (distanceKm > 2) {
    return { anchor: { lat, lng, t: nowMs, speed: reportedSpeedKmh == null ? 0 : reportedSpeedKmh }, distanceKm: 0 };
  }

  const hours = Math.max((nowMs - anchor.t) / 3600000, 1 / 3600);
  const derivedSpeed = distanceKm / hours;
  const speed = reportedSpeedKmh == null
    ? derivedSpeed
    : reportedSpeedKmh > 0 || distanceKm < thresholdKm
      ? reportedSpeedKmh
      : derivedSpeed;
  const nextAnchor = distanceKm >= thresholdKm
    ? { lat, lng, t: nowMs, speed: speed > 200 ? 0 : speed }
    : { ...anchor, speed: speed > 200 ? 0 : speed };
  return {
    anchor: nextAnchor,
    distanceKm: distanceKm >= thresholdKm ? distanceKm : 0,
  };
}

function updateLiveMeter(db, ride, position) {
  const rideId = ride.id;
  let meterDistanceKm = Number(ride.meter_distance_km) || 0;
  let meterWaitMin = Number(ride.meter_wait_min) || 0;
  const row = db.prepare(
    `SELECT (julianday('now') - julianday(COALESCE(meter_started_at, pickup_at))) * 24 * 60 AS elapsed,
            (julianday('now') - julianday(meter_last_at)) * 24 * 60 AS since_last
     FROM rides WHERE id=?`
  ).get(rideId);
  const sinceLast = row && row.since_last != null ? Number(row.since_last) : 0;

  const nowMs = Date.now();
  const result = advanceMeterAnchor(anchors.get(rideId), position, nowMs);
  anchors.set(rideId, result.anchor);
  meterDistanceKm += result.distanceKm;
  const speedKmh = result.anchor.speed;
  meterWaitMin += meterWaitingIncrement(sinceLast, speedKmh);

  let stoppedSec = 0;
  if (speedKmh < 10) {
    if (!stopSince.has(rideId)) stopSince.set(rideId, nowMs);
    stoppedSec = Math.round((nowMs - stopSince.get(rideId)) / 1000);
  } else {
    stopSince.delete(rideId);
  }

  const meterDurationMin = row && row.elapsed != null ? Math.max(0, Number(row.elapsed)) : 0;
  const calc = meterFareFor(ride, meterDistanceKm, meterWaitMin);
  db.prepare("UPDATE rides SET driver_lat=?, driver_lng=?, meter_distance_km=?, meter_fare=?, meter_wait_min=?, meter_last_at=datetime('now') WHERE id=? AND driver_id=?")
    .run(position.lat, position.lng, meterDistanceKm, calc.fare, meterWaitMin, rideId, ride.driver_id);

  return {
    meter_distance_km: meterDistanceKm,
    meter_fare: calc.fare,
    meter_duration_min: meterDurationMin,
    meter_wait_min: meterWaitMin,
    meter_flag_fall: calc.baseFare,
    speed_kmh: Math.round(speedKmh * 10) / 10,
    stopped_sec: stoppedSec,
  };
}

module.exports = { advanceMeterAnchor, meterWaitingIncrement, updateLiveMeter };
