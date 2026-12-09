export const METER_GPS_FRESH_MS = 6000;

export function isMeterGpsFresh(lastFixAt: number, now: number) {
  return lastFixAt > 0 && now >= lastFixAt && now - lastFixAt <= METER_GPS_FRESH_MS;
}

export function chargeableWaitingSeconds(
  tickStartedAt: number,
  gpsReadyAt: number,
  lastFixAt: number,
  now: number,
  speed: number,
  threshold: number
) {
  if (!isMeterGpsFresh(lastFixAt, now) || speed > threshold) return 0;
  const chargeStartedAt = Math.max(tickStartedAt, gpsReadyAt);
  return Math.max(0, (now - chargeStartedAt) / 1000);
}
