import { isAndroidApp, nativePlugin } from "./nativeBridge";

type Listener = (active: boolean) => void;

let active = false;
const listeners = new Set<Listener>();
let nativeSync: Promise<unknown> = Promise.resolve();
let nativeSyncWarningShown = false;

export type MeterSnapshot = {
  role: "Rider" | "Driver";
  fare: number;
  distanceKm: number;
  elapsedSeconds: number;
  status?: string;
};

export function isMeterActive() {
  return active;
}

export function setMeterActive(next: boolean) {
  if (active === next) return;
  active = next;
  listeners.forEach((listener) => listener(active));
}

export function subscribeMeterActivity(listener: Listener) {
  listeners.add(listener);
  listener(active);
  return () => {
    listeners.delete(listener);
  };
}

export function setMeterSnapshot(snapshot: MeterSnapshot | null) {
  const wasActive = active;
  setMeterActive(snapshot !== null);

  if (!isAndroidApp()) return;
  const plugin = nativePlugin("RideMeter");
  if (!plugin) {
    if (!nativeSyncWarningShown) {
      console.warn("The Android ride-meter plugin is unavailable in this app build.");
      nativeSyncWarningShown = true;
    }
    return;
  }

  const options = snapshot
    ? {
        role: snapshot.role,
        fare: snapshot.fare,
        distanceKm: snapshot.distanceKm,
        elapsedSeconds: snapshot.elapsedSeconds,
        status: snapshot.status ?? "Trip in progress",
      }
    : null;
  const operation = options
    ? () => wasActive ? plugin.update(options) : plugin.start(options)
    : wasActive ? () => plugin.stop() : null;
  if (!operation) return;

  nativeSync = nativeSync
    .then(operation)
    .then(() => {
      nativeSyncWarningShown = false;
    })
    .catch((error: unknown) => {
      if (!nativeSyncWarningShown) {
        console.warn("Could not update the Android ride-meter notification or widget.", error);
        nativeSyncWarningShown = true;
      }
    });
}
