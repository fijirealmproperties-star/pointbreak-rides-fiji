const WAITING_RATE_PER_MIN = 0.18;
export const MAX_ESTIMATE_MS = 10000;
export const SEATBELT_NOTICE_MS = 10000;

export function shouldShowSeatbeltNotice(startedAt: number | null | undefined, now: number): boolean {
  if (typeof startedAt !== "number" || !Number.isFinite(startedAt)) return false;
  const elapsed = now - startedAt;
  return elapsed >= 0 && elapsed < SEATBELT_NOTICE_MS;
}

export function estimateRideMeter(
  waitMin: number | null | undefined,
  fare: number | null | undefined,
  speedKmh: number | null | undefined,
  receivedAt: number | null | undefined,
  now: number
): { waitMin: number | null | undefined; fare: number | null | undefined; estimated: boolean } {
  const age = receivedAt == null ? NaN : now - receivedAt;
  if (
    typeof waitMin !== "number" || !Number.isFinite(waitMin) || waitMin < 0 ||
    typeof fare !== "number" || !Number.isFinite(fare) || fare < 0 ||
    typeof speedKmh !== "number" || !Number.isFinite(speedKmh) || speedKmh < 0 || speedKmh >= 10 ||
    !Number.isFinite(age) || age < 0 || age > MAX_ESTIMATE_MS
  ) return { waitMin, fare, estimated: false };

  const extraMin = age / 60000;
  return { waitMin: waitMin + extraMin, fare: fare + extraMin * WAITING_RATE_PER_MIN, estimated: extraMin > 0 };
}
