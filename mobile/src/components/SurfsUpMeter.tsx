import React, { useEffect, useRef, useState } from "react";
import { Alert, AppState, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { api } from "../api";
import { startMeterGps } from "../meterGps";
import { setMeterActive } from "../meterActivity";
import { distanceWithForwardOffset, estimateMissedDistance } from "../meterPosition";
import { chargeableWaitingSeconds, isMeterGpsFresh } from "../meterTiming";
import { colors, typography } from "../theme";

// FCCC Fiji taxi interim rates.
const DAY_FLAGFALL = 2.0; // 6:00 AM to 9:00 PM
const NIGHT_FLAGFALL = 3.0; // 9:00 PM to 6:00 AM
const DISTANCE_RATE = 0.14; // per 100 m
const WAITING_RATE = 0.18; // per minute
const SPEED_THRESHOLD_MPS = 1.11; // about 4 km/h: below this the meter charges waiting time
const MAX_ACCURACY_M = 50;
const STORE_KEY = "pb-surfs-trip";
const MAX_RESUME_MS = 8 * 3600 * 1000;

type Fix = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  speed: number | null;
  time?: number | null;
  heading?: number | null;
  bearing?: number | null;
};

const isNight = () => {
  const h = new Date().getHours();
  return h >= 21 || h < 6;
};

function distanceM(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const mmss = (s: number) =>
  `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

export default function SurfsUpMeter({ driverId }: { driverId?: string }) {
  const [running, setRunning] = useState(false);
  const [night, setNight] = useState(isNight);
  const [fare, setFare] = useState(isNight() ? NIGHT_FLAGFALL : DAY_FLAGFALL);
  const [distM, setDistM] = useState(0);
  const [waitSec, setWaitSec] = useState(0);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [gpsWarning, setGpsWarning] = useState<string | null>(null);
  const [receiptEmail, setReceiptEmail] = useState("");
  const [receiptStatus, setReceiptStatus] = useState("");
  const [receiptTripId, setReceiptTripId] = useState<number | null>(null);
  const [sendingReceipt, setSendingReceipt] = useState(false);
  const [receiptSent, setReceiptSent] = useState(false);

  const sub = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const wake = useRef<any>(null);
  const runningRef = useRef(false);
  const last = useRef<{
    lat: number;
    lng: number;
    t: number;
    accuracy: number;
    heading?: number | null;
    bearing?: number | null;
  } | null>(null);
  const speedRef = useRef(0);
  const accRef = useRef<number | null>(null);
  const baseRef = useRef(DAY_FLAGFALL);
  const distRef = useRef(0);
  const waitRef = useRef(0);
  const startedAt = useRef(0);
  const tickAt = useRef(0);
  const tripId = useRef<number | null>(null);
  const startReq = useRef<Promise<number | null>>(Promise.resolve(null));
  const tariffRef = useRef("SURFS_UP_day");
  const lastFixAt = useRef(0);
  const gpsReadyAt = useRef(0);
  const gpsInterrupted = useRef(false);
  const saveTick = useRef(0);

  const fareNow = () => baseRef.current + (distRef.current / 100) * DISTANCE_RATE + (waitRef.current / 60) * WAITING_RATE;

  useEffect(
    () => () => {
      if (runningRef.current) saveTrip();
      if (timer.current) clearInterval(timer.current);
      sub.current?.();
      releaseWake();
    },
    []
  );

  useEffect(() => {
    const appState = AppState.addEventListener("change", (state) => {
      if (!runningRef.current) return;
      if (state === "active") tick();
      saveTrip();
    });
    return () => appState.remove();
  }, []);

  function saveTrip() {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          startedAt: startedAt.current,
          base: baseRef.current,
          tariff: tariffRef.current,
          dist: distRef.current,
          wait: waitRef.current,
          tripId: tripId.current,
          savedAt: Date.now(),
        })
      );
    } catch {}
  }
  function clearTrip() {
    try { localStorage.removeItem(STORE_KEY); } catch {}
  }

  // A trip survives the app being killed or reloaded: restore and keep metering.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (!s || Date.now() - s.savedAt > MAX_RESUME_MS) { clearTrip(); return; }
      baseRef.current = s.base;
      tariffRef.current = s.tariff;
      distRef.current = s.dist || 0;
      waitRef.current = s.wait || 0;
      startedAt.current = s.startedAt;
      tripId.current = s.tripId ?? null;
      startReq.current = Promise.resolve(tripId.current);
      setNight(s.tariff === "SURFS_UP_night");
      setNote("Trip resumed. The clock kept running; distance and waiting charges pause whenever GPS is unavailable.");
      begin();
    } catch {}
  }, []);

  useEffect(() => {
    if (!running || typeof document === "undefined") return;
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [running]);

  async function holdWake() {
    try {
      const nav: any = typeof navigator !== "undefined" ? navigator : null;
      if (nav?.wakeLock) wake.current = await nav.wakeLock.request("screen");
    } catch {}
  }
  function releaseWake() {
    try { wake.current?.release?.(); } catch {}
    wake.current = null;
  }

  function paint() {
    setFare(fareNow());
    setDistM(distRef.current);
    setWaitSec(Math.floor(waitRef.current));
    setSpeedKmh(speedRef.current * 3.6);
    setAccuracy(accRef.current);
  }

  function tick() {
    const now = Date.now();
    const tickStartedAt = tickAt.current;
    const dt = Math.max(0, (now - tickAt.current) / 1000);
    tickAt.current = now;
    if (!isMeterGpsFresh(lastFixAt.current, now)) {
      speedRef.current = 0;
      accRef.current = null;
    }
    waitRef.current += chargeableWaitingSeconds(
      tickStartedAt, gpsReadyAt.current, lastFixAt.current, now, speedRef.current, SPEED_THRESHOLD_MPS
    );
    paint();
    if (++saveTick.current % 5 === 0) saveTrip();
  }

  function onFix(loc: Fix) {
    const { latitude, longitude, accuracy: acc, speed, heading, bearing } = loc;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    accRef.current = acc ?? null;
    const now = Date.now();
    const stamp = loc.time && Math.abs(now - loc.time) < 60000 ? loc.time : now;
    if (now - stamp > 10000) return;
    if (acc == null || acc <= 0 || acc > MAX_ACCURACY_M) {
      if (last.current) gpsInterrupted.current = true;
      lastFixAt.current = 0;
      speedRef.current = 0;
      setGpsWarning("GPS accuracy is too weak. Distance and waiting charges are paused until it improves.");
      return;
    }
    setGpsWarning(null);
    const wasInterrupted = gpsInterrupted.current ||
      (lastFixAt.current > 0 && !isMeterGpsFresh(lastFixAt.current, now));
    if (!isMeterGpsFresh(lastFixAt.current, now)) gpsReadyAt.current = now;
    lastFixAt.current = now;
    const prev = last.current;
    if (prev && stamp <= prev.t) return;
    last.current = { lat: latitude, lng: longitude, t: stamp, accuracy: acc, heading, bearing };
    gpsInterrupted.current = false;
    if (!runningRef.current || !prev) return;
    const dt = (stamp - prev.t) / 1000;
    if (dt <= 0) return;
    if (wasInterrupted) {
      const missedDistance = estimateMissedDistance(
        { latitude: prev.lat, longitude: prev.lng, accuracy: prev.accuracy, heading: prev.heading, bearing: prev.bearing },
        { latitude, longitude, accuracy: acc, heading, bearing },
        dt
      );
      if (missedDistance != null) {
        distRef.current += missedDistance;
        paint();
        saveTrip();
        setNote(`Estimated ${missedDistance.toFixed(0)} m added after GPS signal returned.`);
      }
      return;
    }
    if (dt > 30) return;
    const d = distanceM(prev.lat, prev.lng, latitude, longitude);
    const hasSpeed = speed != null && speed >= 0;
    const mps = hasSpeed ? (speed as number) : d / dt;
    if (mps > 56) return;
    speedRef.current = mps < SPEED_THRESHOLD_MPS ? 0 : mps;
    if (mps >= SPEED_THRESHOLD_MPS) {
      // Doppler speed is steadier than raw position jumps; fall back to displacement.
      const fallbackDistance = distanceWithForwardOffset(
        { latitude: prev.lat, longitude: prev.lng, accuracy: prev.accuracy, heading: prev.heading, bearing: prev.bearing },
        { latitude, longitude, accuracy: acc, heading, bearing }
      );
      const add = hasSpeed
        ? mps * dt
        : fallbackDistance > Math.max(4, (acc as number) * 0.8) && fallbackDistance < 150
          ? fallbackDistance
          : 0;
      if (!hasSpeed && add === 0) last.current = prev;
      distRef.current += add;
    }
  }

  async function hire() {
    if (runningRef.current) return;
    const n = isNight();
    setNight(n);
    baseRef.current = n ? NIGHT_FLAGFALL : DAY_FLAGFALL;
    tariffRef.current = n ? "SURFS_UP_night" : "SURFS_UP_day";
    distRef.current = 0;
    waitRef.current = 0;
    speedRef.current = 0;
    last.current = null;
    gpsInterrupted.current = false;
    tripId.current = null;
    setLastTotal(null);
    setReceiptEmail("");
    setReceiptStatus("");
    setReceiptTripId(null);
    setReceiptSent(false);
    setNote("You are now offline. Switch Online on the Home tab when the trip is done.");
    setGpsWarning(null);
    startedAt.current = Date.now();
    startReq.current = api("/drivers/roadside/start", { method: "POST", body: { tariff_type: tariffRef.current } })
      .then((r: any) => { tripId.current = r?.trip_id ?? null; saveTrip(); return tripId.current; })
      .catch(() => null);
    begin();
  }

  async function begin() {
    if (runningRef.current) return;
    runningRef.current = true;
    setMeterActive(true);
    tickAt.current = Date.now();
    lastFixAt.current = 0;
    gpsReadyAt.current = 0;
    last.current = null;
    gpsInterrupted.current = false;
    setRunning(true);
    paint();
    saveTrip();
    holdWake();
    // Real elapsed time keeps waiting charges right even if timers are throttled.
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(tick, 1000);
    const stopGps = startMeterGps(
      (f) => onFix({
        latitude: f.latitude,
        longitude: f.longitude,
        accuracy: f.accuracy,
        speed: f.speed,
        time: f.time,
        heading: f.heading,
        bearing: f.bearing,
      }),
      (kind) => {
        if (last.current) gpsInterrupted.current = true;
        lastFixAt.current = 0;
        speedRef.current = 0;
        accRef.current = null;
        setAccuracy(null);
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

  function endTrip() {
    if (!runningRef.current) return;
    runningRef.current = false;
    setMeterActive(false);
    setRunning(false);
    setGpsWarning(null);
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    sub.current?.();
    sub.current = null;
    releaseWake();
    clearTrip();
    const total = Number(fareNow().toFixed(2));
    const body = {
      trip_id: tripId.current,
      tariff_type: tariffRef.current,
      total_fare: total,
      trip_duration_seconds: Math.round((Date.now() - startedAt.current) / 1000),
      trip_distance_km: Number((distRef.current / 1000).toFixed(2)),
    };
    setLastTotal(total);
    setNote(null);
    setGpsWarning(null);
    setReceiptStatus("Saving trip before the receipt can be sent…");
    setReceiptTripId(null);
    startReq.current.then(async (id) => {
      try {
        const saved = await api<{ trip_id?: number }>("/drivers/roadside", {
          method: "POST",
          body: { ...body, trip_id: body.trip_id ?? id },
        });
        const savedId = body.trip_id ?? id ?? saved.trip_id;
        if (typeof savedId === "number") {
          setReceiptTripId(savedId);
          setReceiptStatus("");
        } else {
          setReceiptStatus("Trip saved, but its receipt is unavailable. Please contact support.");
        }
      } catch {
        setReceiptStatus("Could not save this trip to the server, so a receipt cannot be sent yet.");
      }
    });
  }

  async function sendReceipt() {
    if (!receiptTripId || sendingReceipt || receiptSent) return;
    const email = receiptEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) {
      setReceiptStatus("Enter the passenger's valid email address.");
      return;
    }
    setSendingReceipt(true);
    setReceiptStatus("");
    try {
      await api(`/drivers/roadside-trips/${receiptTripId}/receipt`, {
        method: "POST",
        body: { email },
      });
      setReceiptSent(true);
      setReceiptStatus(`Receipt sent to ${email}.`);
    } catch (error) {
      setReceiptStatus(error instanceof Error ? error.message : "Could not send the receipt. Please try again.");
    } finally {
      setSendingReceipt(false);
    }
  }

  function reset() {
    if (runningRef.current) return;
    const n = isNight();
    setNight(n);
    baseRef.current = n ? NIGHT_FLAGFALL : DAY_FLAGFALL;
    distRef.current = 0;
    waitRef.current = 0;
    speedRef.current = 0;
    accRef.current = null;
    setLastTotal(null);
    setReceiptEmail("");
    setReceiptStatus("");
    setReceiptTripId(null);
    setReceiptSent(false);
    setNote(null);
    paint();
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Surfs Up Meter</Text>
      <Text style={styles.tariff}>
        {night ? "Night Tariff ($3.00 Flagfall)" : "Day Tariff ($2.00 Flagfall)"}
      </Text>

      <View style={styles.fareBox}>
        <Text style={styles.cur}>FJD</Text>
        <Text style={styles.amount}>{fare.toFixed(2)}</Text>
      </View>

      <View style={styles.grid}>
        <Stat label="Distance" value={`${(distM / 1000).toFixed(2)} km`} />
        <Stat label="Waiting Time" value={mmss(waitSec)} />
        <Stat label="Speed" value={`${speedKmh.toFixed(1)} km/h`} />
        <Stat label="GPS Accuracy" value={accuracy != null ? `±${Math.round(accuracy)}m` : "--"} />
      </View>

      <TouchableOpacity style={[styles.btn, styles.start, running && styles.off]} disabled={running} onPress={hire}>
        <Text style={styles.btnText}>HIRE (Start Trip)</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.btn, styles.stop, !running && styles.off]} disabled={!running} onPress={endTrip}>
        <Text style={styles.btnText}>STOP (End Trip)</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.btn, styles.reset, running && styles.off]} disabled={running} onPress={reset}>
        <Text style={[styles.btnText, { color: "#fff" }]}>RESET</Text>
      </TouchableOpacity>

      {lastTotal !== null && !running ? (
        <View style={styles.totalCard}>
          <Text style={styles.label}>Total fare for the trip just ended</Text>
          <Text style={styles.totalVal}>FJ$ {lastTotal.toFixed(2)}</Text>
          <TextInput
            style={styles.receiptInput}
            placeholder="Passenger email for receipt"
            placeholderTextColor="#aaa"
            value={receiptEmail}
            onChangeText={setReceiptEmail}
            accessibilityLabel="Passenger email for receipt"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
          <TouchableOpacity
            style={[styles.btn, styles.receipt, (!receiptTripId || sendingReceipt || receiptSent) && styles.off]}
            disabled={!receiptTripId || sendingReceipt || receiptSent}
            onPress={sendReceipt}
          >
            <Text style={styles.btnText}>{sendingReceipt ? "SENDING RECEIPT…" : receiptSent ? "RECEIPT SENT" : "EMAIL RECEIPT"}</Text>
          </TouchableOpacity>
          {receiptStatus ? <Text accessibilityLiveRegion="polite" style={styles.receiptStatus}>{receiptStatus}</Text> : null}
        </View>
      ) : null}
      {gpsWarning ? <Text style={styles.gpsWarning}>{gpsWarning}</Text> : null}
      {note ? <Text style={styles.saved}>{note}</Text> : null}
      <Text style={styles.status}>
        FJ$0.14 per 100 m (FJ$1.40/km) while moving, FJ$0.18 per minute waiting under 4 km/h. For reliable background tracking, set Android location to Allow all the time, enable notifications, and set battery usage to Unrestricted; on iOS, allow Always location. If GPS is lost, charges pause; a reliable straight-line estimate may be added when it returns within 30 seconds. Force-stopping or force-quitting can't be overridden; keep a browser page open.
      </Text>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.statVal}>{value}</Text>
    </View>
  );
}

const mono = Platform.OS === "ios" ? "Courier" : "monospace";
const styles = StyleSheet.create({
  container: { padding: 20, backgroundColor: "#1e1e1e", borderRadius: 16 },
  title: { fontSize: 22, fontWeight: "bold", color: "#ffcc00", textAlign: "center", marginBottom: 12 },
  tariff: { textAlign: "center", fontSize: 13, fontWeight: "bold", backgroundColor: "#333", color: "#ffcc00", paddingVertical: 6, borderRadius: 20, marginBottom: 18, overflow: "hidden" },
  fareBox: { flexDirection: "row", justifyContent: "center", alignItems: "flex-start", marginBottom: 20 },
  cur: { fontSize: 24, color: "#ffcc00", marginTop: 6, marginRight: 6 },
  amount: { fontSize: 56, fontWeight: "bold", color: "#ffcc00", fontFamily: mono },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  stat: { width: "48%", backgroundColor: "#2a2a2a", padding: 12, borderRadius: 8, alignItems: "center", marginBottom: 12 },
  label: { fontSize: 11, color: "#aaa", textTransform: "uppercase", marginBottom: 4 },
  statVal: { fontSize: 18, fontWeight: "bold", color: "#fff", fontFamily: mono },
  btn: { padding: 16, borderRadius: 8, alignItems: "center", marginTop: 10 },
  start: { backgroundColor: "#03dac6" },
  stop: { backgroundColor: "#cf6679" },
  reset: { backgroundColor: "#444" },
  off: { opacity: 0.4 },
  btnText: { fontSize: 17, fontWeight: "bold", color: "#000" },
  totalCard: { backgroundColor: "#0f3d2a", padding: 16, borderRadius: 12, alignItems: "center", marginTop: 14 },
  totalVal: { fontSize: 30, fontWeight: "bold", color: colors.green, marginTop: 4 },
  receiptInput: { alignSelf: "stretch", backgroundColor: "#2a2a2a", borderRadius: 8, color: "#fff", paddingHorizontal: 12, paddingVertical: 11, marginTop: 14 },
  receipt: { backgroundColor: "#03dac6", alignSelf: "stretch" },
  receiptStatus: { color: "#cfd8dc", textAlign: "center", marginTop: 10, fontSize: 12 },
  saved: { color: colors.green, textAlign: "center", marginTop: 12, fontSize: typography.small },
  gpsWarning: { color: colors.coral, textAlign: "center", marginTop: 12, fontSize: typography.small },
  status: { color: "#777", textAlign: "center", marginTop: 12, fontSize: 11 },
});
