import * as Location from "expo-location";
import { AppState } from "react-native";
import { nativePlugin, type PluginListener } from "./nativeBridge";
import { nativeGpsAvailable, startNativeWatch } from "./nativeGps";

export type MeterFix = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  speed: number | null;
  time: number | null;
  heading?: number | null;
  bearing?: number | null;
};

// The browser source restarts on silence; a started native foreground service is retained.
const SILENCE_MS = 10000;

// Keep native background tracking authoritative during temporary silence, and reattach
// on resume instead of silently replacing it with foreground-only browser GPS.
export function startMeterGps(
  onFix: (f: MeterFix) => void,
  onProblem: (kind: "denied" | "unavailable") => void
): () => void {
  let active = true;
  let stopSource: (() => void) | null = null;
  let appStateListener: PluginListener | null = null;
  let lastRaw = Date.now();
  let starting = false;
  let restartPending = false;
  let lastResumeRestartAt = Number.NEGATIVE_INFINITY;
  let usingNative = false;
  let forceWeb = false;
  let staleReported = false;
  let lastProblem: "denied" | "unavailable" | null = null;

  const reportProblem = (kind: "denied" | "unavailable") => {
    if (lastProblem === kind) return;
    lastProblem = kind;
    onProblem(kind);
  };

  const deliver = (f: MeterFix) => {
    if (!active) return;
    staleReported = false;
    lastProblem = null;
    lastRaw = Date.now();
    onFix(f);
  };

  async function attach() {
    if (!active || starting) return;
    starting = true;
    let fallbackAfterStartFailure = false;
    try {
      stopSource?.();
      stopSource = null;
      let stop: () => void;
      usingNative = nativeGpsAvailable() && !forceWeb;
      if (usingNative) {
        stop = await startNativeWatch(
          (f) => deliver({
            latitude: f.latitude,
            longitude: f.longitude,
            accuracy: f.accuracy,
            speed: f.speed,
            time: f.time,
            heading: f.heading,
            bearing: f.bearing,
          }),
          (code) => reportProblem(code === "NOT_AUTHORIZED" ? "denied" : "unavailable")
        );
      } else if (typeof navigator !== "undefined" && navigator.geolocation) {
        const id = navigator.geolocation.watchPosition(
          (p) => deliver({
            latitude: p.coords.latitude,
            longitude: p.coords.longitude,
            accuracy: p.coords.accuracy,
            speed: Number.isFinite(p.coords.speed as number) ? p.coords.speed : null,
            time: p.timestamp,
            heading: p.coords.heading,
            bearing: (p.coords as typeof p.coords & { bearing?: number | null }).bearing,
          }),
          (e) => reportProblem(e.code === 1 ? "denied" : "unavailable"),
          { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
        );
        stop = () => navigator.geolocation.clearWatch(id);
      } else {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== "granted") { onProblem("denied"); return; }
        const s = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
          (loc) => deliver({
            ...loc.coords,
            time: loc.timestamp,
            heading: loc.coords.heading,
            bearing: (loc.coords as typeof loc.coords & { bearing?: number | null }).bearing,
          })
        );
        stop = () => s.remove();
      }
      if (active) stopSource = stop;
      else stop();
      lastRaw = Date.now();
    } catch {
      if (usingNative) {
        forceWeb = true;
        fallbackAfterStartFailure = true;
      }
      reportProblem("unavailable");
      lastRaw = Date.now();
    } finally {
      starting = false;
      if (active && (fallbackAfterStartFailure || restartPending)) {
        restartPending = false;
        void attach();
      }
    }
  }

  const restartOnResume = () => {
    if (!active) return;
    const now = Date.now();
    if (now - lastResumeRestartAt < 1000) return;
    lastResumeRestartAt = now;
    if (starting) {
      restartPending = true;
      return;
    }
    void attach();
  };

  void attach();
  const watchdog = setInterval(() => {
    if (active && Date.now() - lastRaw > SILENCE_MS) {
      if (usingNative && !forceWeb) {
        if (!staleReported && !lastProblem) reportProblem("unavailable");
        staleReported = true;
        return;
      }
      lastRaw = Date.now();
      void attach();
    }
  }, 4000);
  const onVis = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      restartOnResume();
    }
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "active") restartOnResume();
  });
  const listenForCapacitorResume = async () => {
    const app = nativePlugin("App");
    if (!app) return;
    try {
      const listener = await app.addListener("appStateChange", ({ isActive }) => {
        if (isActive) restartOnResume();
      });
      if (active) appStateListener = listener;
      else await listener.remove();
    } catch (error) {
      console.warn("Could not listen for native app resume:", error);
    }
  };
  void listenForCapacitorResume();

  return () => {
    active = false;
    clearInterval(watchdog);
    appState.remove();
    if (appStateListener) {
      void appStateListener.remove().catch((error) => console.warn("Could not remove native app listener:", error));
      appStateListener = null;
    }
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
    stopSource?.();
    stopSource = null;
  };
}
