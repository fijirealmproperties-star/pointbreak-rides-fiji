const EARTH_RADIUS_M = 6371e3;
const MAX_INFERRED_HEADING_ACCURACY_M = 50;
const MAX_GAP_ACCURACY_M = 50;
const MIN_GAP_SECONDS = 6;
const MAX_GAP_SECONDS = 30;
const MAX_PLAUSIBLE_SPEED_MPS = 56;
const MIN_DISTANCE_M = 4;

export type MeterPosition = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading?: number | null;
  bearing?: number | null;
};

function distanceM(lat1: number, lon1: number, lat2: number, lon2: number) {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function fixBearing(position: MeterPosition): number | null {
  const value = position.bearing ?? position.heading;
  return value != null && Number.isFinite(value) && value >= 0 && value < 360 ? value : null;
}

function inferredBearing(from: MeterPosition, to: MeterPosition): number | null {
  if (
    from.accuracy == null || from.accuracy <= 0 || from.accuracy > MAX_INFERRED_HEADING_ACCURACY_M ||
    to.accuracy == null || to.accuracy <= 0 || to.accuracy > MAX_INFERRED_HEADING_ACCURACY_M
  ) return null;

  const p1 = (from.latitude * Math.PI) / 180;
  const p2 = (to.latitude * Math.PI) / 180;
  const dl = ((to.longitude - from.longitude) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  if (x === 0 && y === 0) return null;
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

export function projectForward(position: MeterPosition, bearing: number, distance = 1.5): { latitude: number; longitude: number } {
  const angularDistance = distance / EARTH_RADIUS_M;
  const bearingRadians = (bearing * Math.PI) / 180;
  const latitude = (position.latitude * Math.PI) / 180;
  const longitude = (position.longitude * Math.PI) / 180;
  const projectedLatitude = Math.asin(
    Math.sin(latitude) * Math.cos(angularDistance) +
    Math.cos(latitude) * Math.sin(angularDistance) * Math.cos(bearingRadians)
  );
  const projectedLongitude = longitude + Math.atan2(
    Math.sin(bearingRadians) * Math.sin(angularDistance) * Math.cos(latitude),
    Math.cos(angularDistance) - Math.sin(latitude) * Math.sin(projectedLatitude)
  );
  return {
    latitude: (projectedLatitude * 180) / Math.PI,
    longitude: (projectedLongitude * 180) / Math.PI,
  };
}

export function distanceWithForwardOffset(from: MeterPosition, to: MeterPosition): number {
  const inferred = inferredBearing(from, to);
  const toBearing = fixBearing(to) ?? inferred;
  if (toBearing == null) return distanceM(from.latitude, from.longitude, to.latitude, to.longitude);
  const fromBearing = fixBearing(from) ?? inferred ?? toBearing;
  const projectedFrom = projectForward(from, fromBearing);
  const projectedTo = projectForward(to, toBearing);
  return distanceM(projectedFrom.latitude, projectedFrom.longitude, projectedTo.latitude, projectedTo.longitude);
}

export function estimateMissedDistance(from: MeterPosition, to: MeterPosition, elapsedSeconds: number): number | null {
  if (
    !Number.isFinite(elapsedSeconds) || elapsedSeconds <= MIN_GAP_SECONDS || elapsedSeconds > MAX_GAP_SECONDS ||
    from.accuracy == null || from.accuracy <= 0 || from.accuracy > MAX_GAP_ACCURACY_M ||
    to.accuracy == null || to.accuracy <= 0 || to.accuracy > MAX_GAP_ACCURACY_M
  ) return null;

  const distance = distanceWithForwardOffset(from, to);
  const noiseFloor = Math.max(MIN_DISTANCE_M, Math.max(from.accuracy, to.accuracy) * 0.8);
  if (distance <= noiseFloor || distance / elapsedSeconds > MAX_PLAUSIBLE_SPEED_MPS) return null;
  return distance;
}
