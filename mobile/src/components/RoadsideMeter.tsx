import React, { useEffect, useRef, useState } from "react";
import { AppState, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "../api";
import { startMeterGps } from "../meterGps";
import { setMeterSnapshot } from "../meterActivity";
import { chargeableWaitingSeconds, isMeterGpsFresh } from "../meterTiming";
import { colors, typography } from "../theme";

const TRIP_KEY = "pb-active-trip";

// Fiji FCCC regulated rates.
const FIJI_TARIFFS = {
  VITI_LEVU: {
    day: { base: 2.0, perKm: 1.4, perMin: 0.18 },
    night: { base: 3.0, perKm: 1.4, perMin: 0.18 },
  },
  VANUA_LEVU_OUTER: {
    day: { base: 2.3, perKm: 1.4, perMin: 0.18 },
    night: { base: 3.3, perKm: 1.4, perMin: 0.18 },
  },
  NADI_AIRPORT: {
    allTimes: { base: 5.0, perKm: 2.1, perMin: 0.18 },
  },
  OTHER_AIRPORT: {
    allTimes: { base: 7.1, perKm: 1.4, perMin: 0.18 },
  },
} as const;
type Region = keyof typeof FIJI_TARIFFS;
type Period = "day" | "night";
type Rate = { base: number; perKm: number; perMin: number };

const REGIONS: Array<{ key: Region; label: string }> = [
  { key: "VITI_LEVU", label: "VITI LEVU" },
  { key: "VANUA_LEVU_OUTER", label: "VANUA LEVU / OUTER" },
  { key: "NADI_AIRPORT", label: "NADI AIRPORT" },
  { key: "OTHER_AIRPORT", label: "OTHER AIRPORT" },
];

function getRate(region: Region, period: Period): Rate {
  const t = FIJI_TARIFFS[region] as any;
  return t.allTimes || t[period];
}
const isAirport = (r: Region) => r === "NADI_AIRPORT" || r === "OTHER_AIRPORT";

// Below this speed the meter charges waiting time; above it, distance.
const WAIT_SPEED_KMH = 15;
const MAX_ACCURACY_M = 50;

function autoPeriod(): Period {
  const h = new Date().getHours();
  return h >= 22 || h < 5 ? "night" : "day";
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const formatTime = (s: number) =>
  `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

export default function RoadsideMeter({ driverId, retiring = false, onRetiredTripFinished }: {
  driverId?: string;
  retiring?: boolean;
  onRetiredTripFinished?: () => void;
}) {
  const [region, setRegion] = useState<Region>("VITI_LEVU");
  const [period, setPeriod] = useState<Period>(autoPeriod);
  const [isRunning, setIsRunning] = useState(false);
  const [fare, setFare] = useState<number>(getRate("VITI_LEVU", autoPeriod()).base);
  const [distance, setDistance] = useState(0);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [gpsAcc, setGpsAcc] = useState<number | null>(null);
  const accRef = useRef<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [saved, setSaved] = useState<string | null>(null);
  const [gpsWarning, setGpsWarning] = useState<string | null>(null);
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const sub = useRef<(() => void) | null>(null);
  const lastFixAt = useRef(0);
  const gpsReadyAt = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const last = useRef<{ lat: number; lng: number; t: number } | null>(null);
  const speedRef = useRef(0);
  const fareRef = useRef<number>(getRate("VITI_LEVU", autoPeriod()).base);
  const distRef = useRef(0);
  const secRef = useRef(0);
  const tripId = useRef<number | null>(null);
  const wakeLock = useRef<any>(null);
  const runningRef = useRef(false);
  const startReq = useRef<Promise<number | null>>(Promise.resolve(null));
  const regionRef = useRef<Region>("VITI_LEVU");
  const periodRef = useRef<Period>(autoPeriod());
  const lastTick = useRef(0);
  const tickRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      if (runningRef.current) persist();
      if (timer.current) clearInterval(timer.current);
      sub.current?.();
      releaseWake();
    },
    []
  );

  async function holdWake() {
    try {
      const nav: any = typeof navigator !== "undefined" ? navigator : null;
      if (nav?.wakeLock) wakeLock.current = await nav.wakeLock.request("screen");
    } catch {}
  }

  function releaseWake() {
    try { wakeLock.current?.release?.(); } catch {}
    wakeLock.current = null;
  }

  // The screen lock is dropped when the page is hidden; take it again on return.
  useEffect(() => {
    if (!isRunning || typeof document === "undefined") return;
    const onVis = () => { if (document.visibilityState === "visible") holdWake(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [isRunning]);

  useEffect(() => {
    const appState = AppState.addEventListener("change", (state) => {
      if (!runningRef.current) return;
      if (state === "active") tickRef.current?.();
      persist();
    });
    return () => appState.remove();
  }, []);

  // Only refs change on each GPS fix or tick; the screen redraws once a second.
  function addFare(amount: number) {
    fareRef.current += amount;
  }
  const tickCount = useRef(0);

  function publishMeterSnapshot() {
    setMeterSnapshot({
      role: "Driver",
      fare: fareRef.current,
      distanceKm: distRef.current,
      elapsedSeconds: secRef.current,
    });
  }

  function pick(nextRegion: Region, nextPeriod: Period) {
    setRegion(nextRegion);
    setPeriod(nextPeriod);
    fareRef.current = getRate(nextRegion, nextPeriod).base;
    setFare(fareRef.current);
  }

  async function startMeter() {
    if (runningRef.current) return;
    regionRef.current = region;
    periodRef.current = period;
    const rates = getRate(region, period);
    const tariffKey = isAirport(region) ? region : `${region}_${period}`;
    fareRef.current = rates.base;
    distRef.current = 0;
    secRef.current = 0;
    speedRef.current = 0;
    last.current = null;
    tripId.current = null;
    setFare(rates.base);
    setDistance(0);
    setSeconds(0);
    setLastTotal(null);
    setSaved("You are now offline. Switch Online on the Home tab when the trip is done.");
    setGpsWarning(null);
    setIsRunning(true);
    // The meter starts instantly; the server is told in the background.
    startReq.current = api("/drivers/roadside/start", { method: "POST", body: { tariff_type: tariffKey } })
      .then((r: any) => { tripId.current = r?.trip_id ?? null; return tripId.current; })
      .catch(() => null);
    try {
      await runLoop(rates);
    } catch {
      setSaved("Location needed: allow location access in the browser or phone settings so the meter can measure distance.");
    }
  }
  async function runLoop(rates: Rate) {
    runningRef.current = true;
    publishMeterSnapshot();
    holdWake();
    lastTick.current = Date.now();
    const tick = () => {
      if (!runningRef.current) return;
      const now = Date.now();
      const tickStartedAt = lastTick.current;
      const dt = Math.max(0, (now - lastTick.current) / 1000);
      lastTick.current = now;
      secRef.current += dt;
      if (!isMeterGpsFresh(lastFixAt.current, now)) speedRef.current = 0;
      const waitingSeconds = chargeableWaitingSeconds(
        tickStartedAt, gpsReadyAt.current, lastFixAt.current, now, speedRef.current, WAIT_SPEED_KMH
      );
      addFare((rates.perMin / 60) * waitingSeconds);
      setSeconds(Math.floor(secRef.current));
      setFare(fareRef.current);
      setDistance(distRef.current);
      setSpeedKmh(speedRef.current);
      setGpsAcc(isMeterGpsFresh(lastFixAt.current, now) ? accRef.current : null);
      publishMeterSnapshot();
      if (++tickCount.current % 5 === 0) persist();
    };
    tickRef.current = tick;
    timer.current = setInterval(tick, 1000);

    const onFix = (f: { latitude: number; longitude: number; accuracy: number | null; speed: number | null; time?: number | null }) => {
      if (!runningRef.current) return;
      const { latitude, longitude, speed } = f;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
      const now = Date.now();
      const stamp = f.time && Math.abs(now - f.time) < 60000 ? f.time : now;
      if (now - stamp > 10000) return;
      const acc = f.accuracy;
      accRef.current = acc ?? null;
      if (acc == null || acc <= 0 || acc > MAX_ACCURACY_M) {
        lastFixAt.current = 0;
        speedRef.current = 0;
        setGpsWarning("GPS accuracy is too weak. Distance and waiting charges are paused until it improves.");
        return;
      }
      setGpsWarning(null);
      if (!isMeterGpsFresh(lastFixAt.current, now)) gpsReadyAt.current = now;
      lastFixAt.current = now;
      const prev = last.current;
      if (prev && stamp <= prev.t) return;
      last.current = { lat: latitude, lng: longitude, t: stamp };
      if (!prev) return;
      const dt = (stamp - prev.t) / 1000;
      const dKm = haversineKm(prev.lat, prev.lng, latitude, longitude);
      const hasSpeed = speed != null && speed >= 0;
      // Prefer the chip's Doppler speed: it is not affected by GPS jitter.
      const kmh = hasSpeed ? (speed as number) * 3.6 : dt > 0 ? (dKm / dt) * 3600 : 0;
      if (kmh >= 200 || dt <= 0 || dt >= 30) return;
      speedRef.current = kmh;
      let add = 0;
      if (hasSpeed) {
        if ((speed as number) > 0.8) add = ((speed as number) * dt) / 1000;
      } else if (dKm > Math.max(0.004, (acc / 1000) * 0.8)) add = dKm;
      else last.current = prev;
      if (add > 0) {
        distRef.current += add;
        addFare(add * rates.perKm);
      }
    };
    lastFixAt.current = 0;
    gpsReadyAt.current = 0;
    const stopGps = startMeterGps(
      (f) => onFix({ latitude: f.latitude, longitude: f.longitude, accuracy: f.accuracy, speed: f.speed, time: f.time }),
      (kind) => {
        lastFixAt.current = 0;
        speedRef.current = 0;
        setGpsWarning(
          kind === "denied"
            ? "Location permission isn't granted. Trip time continues, but distance and waiting charges are paused until location returns."
            : "GPS is unavailable. Trip time continues, but distance and waiting charges are paused until location returns."
        );
      }
    );
    if (runningRef.current) sub.current = stopGps;
    else stopGps();
  }

  function persist() {
    if (!runningRef.current) return;
    AsyncStorage.setItem(
      TRIP_KEY,
      JSON.stringify({
        tripId: tripId.current, region: regionRef.current, period: periodRef.current,
        fare: fareRef.current, dist: distRef.current, sec: secRef.current, at: Date.now(),
      })
    ).catch(() => {});
  }

  // Bring a running trip back after the page reloads or the screen remounts.
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(TRIP_KEY);
        if (!raw || timer.current || runningRef.current) return;
        const s = JSON.parse(raw);
        if (!s || (!retiring && Date.now() - s.at > 6 * 3600 * 1000)) { await AsyncStorage.removeItem(TRIP_KEY); onRetiredTripFinished?.(); return; }
        tripId.current = s.tripId ?? null;
        regionRef.current = s.region; periodRef.current = s.period;
        setRegion(s.region); setPeriod(s.period);
        const rates = getRate(s.region, s.period);
        fareRef.current = s.fare;
        distRef.current = s.dist;
        secRef.current = s.sec + (Date.now() - s.at) / 1000;
        speedRef.current = 0;
        last.current = null;
        lastFixAt.current = 0;
        setFare(s.fare); setDistance(s.dist); setSeconds(Math.floor(secRef.current));
        setSaved("You are now offline. Switch Online on the Home tab when the trip is done.");
        setGpsWarning(null);
        setIsRunning(true);
        await runLoop(rates);
      } catch {
        setSaved("Could not restore the unfinished trip. Please restart the app and try again.");
      }
    })();
  }, []);
  async function stopMeter() {
    if (retiring) {
      if (saving) return;
      runningRef.current = false;
      if (timer.current) clearInterval(timer.current);
      sub.current?.();
      releaseWake();
      setSaving(true);
      setSaved("Saving your trip...");
      try {
        const tariff = isAirport(regionRef.current) ? regionRef.current : `${regionRef.current}_${periodRef.current}`;
        let id = tripId.current ?? await startReq.current;
        if (id == null) {
          const started = await api<{ trip_id?: number }>("/drivers/roadside/start", { method: "POST", body: { tariff_type: tariff } });
          if (typeof started.trip_id !== "number") throw new Error("The server did not return a meter trip ID");
          id = started.trip_id;
          tripId.current = id;
        }
        await AsyncStorage.setItem(TRIP_KEY, JSON.stringify({
          tripId: id, region: regionRef.current, period: periodRef.current,
          fare: fareRef.current, dist: distRef.current, sec: secRef.current, at: Date.now(),
        }));
        await api("/drivers/roadside", { method: "POST", body: {
          trip_id: id,
          tariff_type: tariff,
          total_fare: Number(fareRef.current.toFixed(2)),
          trip_duration_seconds: Math.round(secRef.current),
          trip_distance_km: Number(distRef.current.toFixed(2)),
        } });
        await AsyncStorage.removeItem(TRIP_KEY);
        setMeterSnapshot(null);
        onRetiredTripFinished?.();
      } catch {
        setSaved("Could not save your trip. Check your connection and tap End Trip to retry.");
      } finally {
        setSaving(false);
      }
      return;
    }
    runningRef.current = false;
    setMeterSnapshot(null);
    setIsRunning(false);
    setGpsWarning(null);
    if (timer.current) clearInterval(timer.current);
    sub.current?.();
    releaseWake();
    timer.current = null;
    sub.current = null;
    AsyncStorage.removeItem(TRIP_KEY).catch(() => {});
    const total = Number(fareRef.current.toFixed(2));
    const body = {
      trip_id: tripId.current,
      tariff_type: isAirport(region) ? region : `${region}_${period}`,
      total_fare: total,
      trip_duration_seconds: Math.round(secRef.current),
      trip_distance_km: Number(distRef.current.toFixed(2)),
    };
    const tariff = body.tariff_type;
    const snapshot = { ...body };
    tripId.current = null;
    setLastTotal(total);
    setSaved(null);
    // Back to the starting rate for the next trip.
    const base = getRate(region, period).base;
    fareRef.current = base;
    distRef.current = 0;
    secRef.current = 0;
    setFare(base);
    setDistance(0);
    setSeconds(0);
    // Saving happens in the background so End Trip responds instantly.
    startReq.current.then(async (id) => {
      try { await api("/drivers/roadside", { method: "POST", body: { ...snapshot, trip_id: snapshot.trip_id ?? id, tariff_type: tariff } }); } catch {}
    });
  }
  const rateNow = getRate(region, period);
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Roadside Meter</Text>

      <View style={[(isRunning || retiring) && { opacity: 0.5 }]} pointerEvents={isRunning || retiring ? "none" : "auto"}>
        <View style={styles.row}>
          {REGIONS.slice(0, 2).map((x) => (
            <TouchableOpacity key={x.key} style={[styles.tariffBtn, region === x.key && styles.activeBtn]} onPress={() => pick(x.key, period)}>
              <Text style={[styles.btnText, region === x.key && styles.activeText]}>{x.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.row}>
          {REGIONS.slice(2).map((x) => (
            <TouchableOpacity key={x.key} style={[styles.tariffBtn, region === x.key && styles.activeBtn]} onPress={() => pick(x.key, period)}>
              <Text style={[styles.btnText, region === x.key && styles.activeText]}>{x.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {!isAirport(region) ? (
          <View style={styles.row}>
            {(["day", "night"] as Period[]).map((p) => (
              <TouchableOpacity key={p} style={[styles.tariffBtn, period === p && styles.activeBtn]} onPress={() => pick(region, p)}>
                <Text style={[styles.btnText, period === p && styles.activeText]}>{p === "day" ? "☀️ DAY" : "🌙 NIGHT"}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>

      <View style={styles.displayCard}>
        <Text style={styles.currency}>FJ$ {fare.toFixed(2)}</Text>
        <Text style={styles.label}>Running total</Text>
      </View>

      <View style={styles.statsContainer}>
        <View style={styles.statBox}>
          <Text style={styles.statVal}>{distance.toFixed(2)}</Text>
          <Text style={styles.label}>Distance (km)</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statVal}>{formatTime(seconds)}</Text>
          <Text style={styles.label}>Time</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statVal}>{speedKmh.toFixed(0)}</Text>
          <Text style={styles.label}>{gpsAcc != null ? `km/h · GPS ±${Math.round(gpsAcc)}m${gpsAcc > MAX_ACCURACY_M ? " (too weak)" : ""}` : isRunning ? "km/h · searching GPS…" : "km/h"}</Text>
        </View>
      </View>

      <TouchableOpacity
        style={[styles.actionButton, isRunning ? styles.stopBg : styles.startBg]}
        onPress={isRunning || retiring ? stopMeter : startMeter}
        disabled={saving || (retiring && !isRunning)}
      >
        <Text style={styles.actionText}>{saving ? "SAVING..." : isRunning || retiring ? "END TRIP" : "START TRIP"}</Text>
      </TouchableOpacity>

      {lastTotal !== null && !isRunning ? (
        <View style={styles.totalCard}>
          <Text style={styles.label}>Total fare for the trip just ended</Text>
          <Text style={styles.totalVal}>FJ$ {lastTotal.toFixed(2)}</Text>
        </View>
      ) : null}
      {gpsWarning ? <Text style={styles.gpsWarning}>{gpsWarning}</Text> : null}
      {saved ? <Text style={styles.saved}>{saved}</Text> : null}
      <Text style={styles.note}>
        Starts at FJ${rateNow.base.toFixed(2)}, then FJ${rateNow.perKm.toFixed(2)} per km and FJ$0.18 per minute waiting. Android uses a foreground GPS service for active trips; iOS needs Always location permission for background updates. Keep location on; if GPS is lost, the trip clock continues but distance and waiting charges pause until it returns. Force-stopping or force-quitting can't be overridden; keep a browser page open. Your car is hidden from riders.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, backgroundColor: "#121212", borderRadius: 16 },
  title: { fontSize: 20, fontWeight: "bold", color: "#ffcc00", textAlign: "center", marginBottom: 15 },
  row: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  tariffBtn: { flex: 1, padding: 12, backgroundColor: "#222", marginHorizontal: 4, borderRadius: 8, alignItems: "center" },
  activeBtn: { backgroundColor: "#332a00", borderColor: "#ffcc00", borderWidth: 1 },
  btnText: { color: "#aaa", fontWeight: "bold", fontSize: 11, textAlign: "center" },
  activeText: { color: "#ffcc00" },
  displayCard: { backgroundColor: "#1e1e1e", padding: 25, borderRadius: 12, alignItems: "center", marginBottom: 15 },
  currency: {
    fontSize: 38,
    fontWeight: "bold",
    color: "#fff",
    fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
  },
  label: { fontSize: 11, color: "#888", textTransform: "uppercase", marginTop: 4 },
  statsContainer: { flexDirection: "row", backgroundColor: "#181818", padding: 15, borderRadius: 10, marginBottom: 20 },
  statBox: { flex: 1, alignItems: "center" },
  statVal: { fontSize: 18, fontWeight: "bold", color: "#fff" },
  actionButton: { padding: 16, borderRadius: 12, alignItems: "center" },
  startBg: { backgroundColor: "#03dac6" },
  stopBg: { backgroundColor: "#cf6679" },
  actionText: { fontSize: 16, fontWeight: "bold", color: "#fff" },
  totalCard: { backgroundColor: "#0f3d2a", padding: 16, borderRadius: 12, alignItems: "center", marginTop: 14 },
  totalVal: { fontSize: 30, fontWeight: "bold", color: colors.green, marginTop: 4 },
  saved: { color: colors.green, textAlign: "center", marginTop: 12, fontSize: typography.small },
  gpsWarning: { color: "#ffcc00", textAlign: "center", marginTop: 12, fontSize: typography.small },
  note: { color: "#666", textAlign: "center", marginTop: 12, fontSize: 11 },
});
