import { useEffect, useRef } from "react";
import { Ride } from "./api";
import { nativePlugin } from "./nativeBridge";
import { estimateRideMeter } from "./rideMeterDisplay";
import { fmtDuration, fmtFare, fmtKm, fmtWaitTimer, parseServerDate } from "./theme";

export type RideMeterRole = "rider" | "driver";

export function rideMeterSnapshot(
  ride: Ride,
  role: RideMeterRole,
  now: number
): {
  role: RideMeterRole;
  status: string;
  fare: string;
  waiting: string;
  distance: string;
  elapsed: string;
} {
  const display = estimateRideMeter(
    ride.meter_wait_min,
    ride.meter_fare,
    ride.speed_kmh,
    ride.stopped_recv_at,
    now
  );
  const meterStartedAt = parseServerDate(ride.meter_started_at)?.getTime();
  const elapsedMin = meterStartedAt != null
    ? Math.max(0, (now - meterStartedAt) / 60000)
    : ride.meter_duration_min ?? ride.duration_min;

  return {
    role,
    status: "Trip in progress",
    fare: fmtFare(typeof display.fare === "number" ? display.fare : ride.fare),
    waiting: fmtWaitTimer(display.waitMin),
    distance: fmtKm(typeof ride.meter_distance_km === "number" ? ride.meter_distance_km : ride.distance_km),
    elapsed: fmtDuration(elapsedMin),
  };
}

export default function useRideMeterNotification(ride: Ride | null, role: RideMeterRole): void {
  const rideRef = useRef(ride);
  rideRef.current = ride;

  useEffect(() => {
    const meter = nativePlugin("RideMeter");
    if (!meter) return;

    let active = true;
    let cleared = false;
    let permissionRequest: Promise<void> | null = null;
    const clear = async () => {
      if (cleared) return;
      cleared = true;
      try {
        await meter.clearRideMeter();
      } catch (error) {
        console.warn("Could not clear the Android trip meter notification.", error);
      }
    };
    const publish = async () => {
      if (!active) return;
      const currentRide = rideRef.current;
      if (!currentRide || currentRide.status !== "in_progress") {
        if (currentRide) await clear();
        return;
      }
      cleared = false;

      try {
        if (!permissionRequest) {
          const notifications = nativePlugin("LocalNotifications");
          permissionRequest = notifications
            ? notifications.checkPermissions()
                .then((result) => result.display === "granted" ? result : notifications.requestPermissions())
                .then((result) => {
                  if (result.display !== "granted") {
                    console.warn("Android notifications are disabled; the trip meter will only appear in the home-screen widget.");
                  }
                })
                .catch((error) => {
                  console.warn("Could not check Android notification permission; updating the home-screen widget only.", error);
                })
            : Promise.resolve();
        }
        await permissionRequest;
        if (!active) return;
        const latestRide = rideRef.current;
        if (!latestRide || latestRide.id !== currentRide.id || latestRide.status !== "in_progress") {
          if (latestRide && latestRide.status !== "in_progress") await clear();
          return;
        }
        await meter.updateRideMeter(rideMeterSnapshot(latestRide, role, Date.now()));
      } catch (error) {
        console.warn("Could not update the Android trip meter notification.", error);
      }
    };

    void publish();
    const timer = ride ? setInterval(() => { void publish(); }, 5000) : null;

    return () => {
      active = false;
      if (timer) clearInterval(timer);
      if (rideRef.current && rideRef.current.status !== "in_progress") void clear();
    };
  }, [ride?.id, ride?.status, role]);
}
