import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Animated,
  Modal,
  PanResponder,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type AppearanceMode, colors, typography, fmtFare, fmtKm, fmtDuration, parseServerDate, statusColor } from "../theme";
import { api, getToken, Ride, parsePath } from "../api";
import { connectSocket, getSocket } from "../socket";
import { startArrivalAlert, stopArrivalAlert } from "../push";
import MapView, { MapMarker } from "../components/MapView";
import TaxiMeter from "../components/TaxiMeter";
import { SEATBELT_NOTICE_MS, shouldShowSeatbeltNotice } from "../rideMeterDisplay";
import { bearing, haversine } from "../geo";
import { confirmAsync } from "../confirm";
import useRideMeterNotification from "../rideMeterNotification";

const USE_NATIVE_ANIMATION_DRIVER = Platform.OS !== "web";
const METER_SHEET_PEEK_HEIGHT = 64;

type Props = {
  appearance: AppearanceMode;
  rideId: string;
  onClose: () => void;
};

function PulseDot({ color }: { color: string }) {
  const anim = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0.3, duration: 900, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);
  return (
    <View style={{ alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: color, opacity: anim }} />
      <View style={{ position: "absolute", width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <TouchableOpacity key={n} onPress={() => onChange(n)} hitSlop={8}>
          <Text style={{ fontSize: 40, color: n <= value ? colors.amber : colors.border }}>★</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

function CodeCard({ code, highlight }: { code: string; highlight?: boolean }) {
  return (
    <View style={[styles.codeCard, highlight && styles.codeCardHighlight]}>
      <Text style={styles.codeCardLabel}>Share this code with your driver</Text>
      <Text style={styles.codeCardValue}>{code}</Text>
      <Text style={styles.codeCardHint}>Your driver enters it to start the trip</Text>
    </View>
  );
}

function SeatbeltAnimation() {
  const leftBelt = useRef(new Animated.Value(-34)).current;
  const rightBelt = useRef(new Animated.Value(34)).current;
  const buckle = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const join = Animated.parallel([
      Animated.timing(leftBelt, { toValue: 0, duration: 350, useNativeDriver: USE_NATIVE_ANIMATION_DRIVER }),
      Animated.timing(rightBelt, { toValue: 0, duration: 350, useNativeDriver: USE_NATIVE_ANIMATION_DRIVER }),
    ]);
    const click = Animated.sequence([
      Animated.timing(buckle, { toValue: 1.18, duration: 110, useNativeDriver: USE_NATIVE_ANIMATION_DRIVER }),
      Animated.timing(buckle, { toValue: 1, duration: 130, useNativeDriver: USE_NATIVE_ANIMATION_DRIVER }),
    ]);
    const reset = Animated.parallel([
      Animated.timing(leftBelt, { toValue: -34, duration: 180, useNativeDriver: USE_NATIVE_ANIMATION_DRIVER }),
      Animated.timing(rightBelt, { toValue: 34, duration: 180, useNativeDriver: USE_NATIVE_ANIMATION_DRIVER }),
    ]);
    const animation = Animated.loop(
      Animated.sequence([join, click, Animated.delay(450), reset, Animated.delay(200)])
    );
    animation.start();
    return () => animation.stop();
  }, [buckle, leftBelt, rightBelt]);

  return (
    <View style={styles.seatbeltStage} accessibilityLabel="Animated seatbelt fastening">
      <Animated.View
        style={[
          styles.seatbeltStrap,
          styles.seatbeltLeftStrap,
          { transform: [{ translateX: leftBelt }] },
        ]}
      />
      <Animated.View
        style={[
          styles.seatbeltStrap,
          styles.seatbeltRightStrap,
          { transform: [{ translateX: rightBelt }] },
        ]}
      />
      <Animated.View style={[styles.seatbeltBuckle, { transform: [{ scale: buckle }] }]}>
        <View style={styles.seatbeltBuckleSlot} />
        <View style={styles.seatbeltBuckleTongue} />
      </Animated.View>
    </View>
  );
}

export default function RiderActiveRide({ appearance, rideId, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [ride, setRide] = useState<Ride | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [rating, setRating] = useState(0);
  const [rated, setRated] = useState(false);
  const [rateBusy, setRateBusy] = useState(false);
  const [noticeNow, setNoticeNow] = useState(() => Date.now());
  const [arrivalAlertVisible, setArrivalAlertVisible] = useState(false);
  const farePulse = useRef(new Animated.Value(0)).current;
  const meterSheetY = useRef(new Animated.Value(0)).current;
  const meterSheetHeight = useRef(0);
  const meterSheetCollapsedRef = useRef(false);
  const [meterSheetCollapsed, setMeterSheetCollapsed] = useState(false);
  const mountedRef = useRef(true);
  const slideMeterSheet = (collapsed: boolean) => {
    meterSheetCollapsedRef.current = collapsed;
    setMeterSheetCollapsed(collapsed);
    Animated.timing(meterSheetY, {
      toValue: collapsed ? Math.max(0, meterSheetHeight.current - METER_SHEET_PEEK_HEIGHT) : 0,
      duration: 220,
      useNativeDriver: false,
    }).start();
  };
  const meterSheetPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) =>
        Math.abs(gesture.dy) > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => {
        const max = Math.max(0, meterSheetHeight.current - METER_SHEET_PEEK_HEIGHT);
        const base = meterSheetCollapsedRef.current ? max : 0;
        meterSheetY.setValue(Math.min(max, Math.max(0, base + gesture.dy)));
      },
      onPanResponderRelease: (_, gesture) => {
        const max = Math.max(0, meterSheetHeight.current - METER_SHEET_PEEK_HEIGHT);
        const collapsed = gesture.dy > max / 3 || gesture.vy > 0.5
          ? true
          : gesture.dy < -max / 3 || gesture.vy < -0.5
            ? false
            : meterSheetCollapsedRef.current;
        slideMeterSheet(collapsed);
      },
    })
  ).current;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const d = await api<Ride>(`/rides/${rideId}`);
      if (mountedRef.current) {
        setRide((current) => {
          const meterReadAt = parseServerDate(d.meter_last_at)?.getTime();
          const receivedAt = d.meter_last_at !== current?.meter_last_at && meterReadAt != null
            ? meterReadAt
            : current?.stopped_recv_at ?? d.stopped_recv_at;
          return current ? {
            ...current,
            ...d,
            speed_kmh: current.speed_kmh ?? d.speed_kmh,
            stopped_sec: current.stopped_sec ?? d.stopped_sec,
            stopped_recv_at: receivedAt,
          } : { ...d, stopped_recv_at: meterReadAt ?? d.stopped_recv_at };
        });
        setError("");
      }
    } catch (e: any) {
      if (mountedRef.current) setError(e.message || "Could not load ride.");
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [rideId]);

  useEffect(() => {
    setLoading(true);
    refresh();
    (async () => {
      const token = await getToken();
      const socket = getSocket() || connectSocket(token || "");
      const onStatus = (ev: any) => {
        if (!ev || ev.ride_id !== rideId) return;
        if (!mountedRef.current) return;
        if (ev.ride && ev.ride.status) setRide(ev.ride);
        else if (ev.status) setRide((r) => (r ? { ...r, status: ev.status } : r));
      };
      const onLoc = (ev: any) => {
        if (!ev || ev.ride_id !== rideId) return;
        setRide((r) => {
          if (!r) return r;
          const next: Ride = { ...r };
          if (typeof ev.driver_lat === "number" && typeof ev.driver_lng === "number") {
            next.driver_lat = ev.driver_lat;
            next.driver_lng = ev.driver_lng;
          }
          if (typeof ev.meter_distance_km === "number") next.meter_distance_km = ev.meter_distance_km;
          if (typeof ev.meter_fare === "number") next.meter_fare = ev.meter_fare;
          if (typeof ev.meter_wait_min === "number") next.meter_wait_min = ev.meter_wait_min;
          if (typeof ev.meter_duration_min === "number") next.meter_duration_min = ev.meter_duration_min;
          if (typeof ev.speed_kmh === "number") {
            next.speed_kmh = ev.speed_kmh;
            next.stopped_sec = typeof ev.stopped_sec === "number" ? ev.stopped_sec : 0;
            next.stopped_recv_at = Date.now();
          }
          return next;
        });
      };
      socket.on("ride_status", onStatus);
      const onRoute = (ev: any) => {
        if (!ev || ev.ride_id !== rideId || !Array.isArray(ev.path) || ev.path.length < 2) return;
        setRide((r) => (r ? { ...r, path_json: JSON.stringify(ev.path) } : r));
      };
      socket.on("ride_route_update", onRoute);
      socket.on("ride_location_update", onLoc);
      socket.emit("ride_subscribe", { ride_id: rideId });
      return () => {
        socket.off("ride_status", onStatus);
        socket.off("ride_route_update", onRoute);
        socket.off("ride_location_update", onLoc);
      };
    })();
  }, [rideId, refresh]);

  const status = ride?.status || "requested";
  useRideMeterNotification(ride, "rider");

  useEffect(() => {
    if (status !== "in_progress") return;
    const timer = setInterval(() => {
      void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [status, refresh]);

  const meterStartedAt = parseServerDate(ride?.meter_started_at)?.getTime();
  useEffect(() => {
    if (status === "in_progress") return;
    meterSheetCollapsedRef.current = false;
    setMeterSheetCollapsed(false);
    meterSheetY.setValue(0);
  }, [status, meterSheetY]);

  function onMeterSheetLayout(height: number) {
    meterSheetHeight.current = height;
    if (meterSheetCollapsedRef.current) {
      meterSheetY.setValue(Math.max(0, height - METER_SHEET_PEEK_HEIGHT));
    }
  }

  useEffect(() => {
    if (status === "arrived") setArrivalAlertVisible(true);
  }, [rideId, status]);

  useEffect(() => {
    if (!arrivalAlertVisible) {
      stopArrivalAlert();
      return;
    }
    startArrivalAlert();
    return stopArrivalAlert;
  }, [arrivalAlertVisible]);

  useEffect(() => {
    if (status !== "completed") {
      farePulse.setValue(0);
      return;
    }

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(farePulse, {
          toValue: 0.7,
          duration: 80,
          useNativeDriver: USE_NATIVE_ANIMATION_DRIVER,
        }),
        Animated.delay(350),
        Animated.timing(farePulse, {
          toValue: 0,
          duration: 80,
          useNativeDriver: USE_NATIVE_ANIMATION_DRIVER,
        }),
        Animated.delay(350),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, [farePulse, status]);

  useEffect(() => {
    if (status !== "in_progress" || meterStartedAt == null) return;
    setNoticeNow(Date.now());
    const timer = setInterval(() => {
      const current = Date.now();
      setNoticeNow(current);
      if (current >= meterStartedAt + SEATBELT_NOTICE_MS) clearInterval(timer);
    }, 500);
    return () => clearInterval(timer);
  }, [status, meterStartedAt]);
  const showSeatbeltNotice =
    status === "in_progress" && shouldShowSeatbeltNotice(meterStartedAt, noticeNow);
  const path = useMemo(() => parsePath(ride?.path_json), [ride?.path_json]);

  const route = useMemo(() => {
    if (path.length >= 2) {
      return path;
    }
    if (!ride) return undefined;
    return [
      { lat: ride.pickup_lat, lng: ride.pickup_lng },
      {
        lat: ride.pickup_lat + (ride.dropoff_lat - ride.pickup_lat) * 0.4,
        lng: ride.pickup_lng + (ride.dropoff_lng - ride.pickup_lng) * 0.4,
      },
      {
        lat: ride.pickup_lat + (ride.dropoff_lat - ride.pickup_lat) * 0.75,
        lng: ride.pickup_lng + (ride.dropoff_lng - ride.pickup_lng) * 0.75,
      },
      { lat: ride.dropoff_lat, lng: ride.dropoff_lng },
    ];
  }, [path, ride]);

  const markers: MapMarker[] = useMemo(() => {
    if (!ride) return [];
    const out: MapMarker[] = [
      { id: "pickup", lat: ride.pickup_lat, lng: ride.pickup_lng, color: colors.green, label: "Pickup" },
      { id: "dropoff", lat: ride.dropoff_lat, lng: ride.dropoff_lng, color: colors.coral, label: "Dropoff" },
    ];
    return out;
  }, [ride]);

  const driverLat = ride?.driver_lat;
  const driverLng = ride?.driver_lng;
  const vehicleAngle = useMemo(() => {
    if (driverLat == null || driverLng == null || !ride) return 0;
    return bearing(driverLat, driverLng, ride.dropoff_lat, ride.dropoff_lng);
  }, [driverLat, driverLng, ride]);

  const mapCenter = useMemo(() => {
    if (driverLat != null && driverLng != null && ride) {
      const dx = (ride.dropoff_lat - driverLat) / 2 || 0;
      const dy = (ride.dropoff_lng - driverLng) / 2 || 0;
      return { lat: driverLat + dx, lng: driverLng + dy };
    }
    if (!ride) return { lat: -18.1416, lng: 178.4419 };
    return {
      lat: (ride.pickup_lat + ride.dropoff_lat) / 2,
      lng: (ride.pickup_lng + ride.dropoff_lng) / 2,
    };
  }, [driverLat, driverLng, ride]);

  const driverDistKm =
    driverLat != null && driverLng != null && status === "accepted" && ride
      ? haversine(driverLat, driverLng, ride.pickup_lat, ride.pickup_lng)
      : null;

  async function cancelRide() {
    setCancelBusy(true);
    try {
      try {
        await api(`/rides/${rideId}/cancel`, { method: "POST" });
      } catch (e: any) {
        if (!e || e.fee == null) throw e;
        const ok = await confirmAsync(
          "Cancellation fee",
          `${e.message}\n\nCancel the ride and pay FJ$${Number(e.fee).toFixed(2)}?`,
          "Cancel & pay",
          "Keep ride"
        );
        if (!ok) return;
        await api(`/rides/${rideId}/cancel`, { method: "POST", body: { confirm_fee: true } });
      }
      await refresh();
      setRide((r) => (r ? { ...r, status: "cancelled" } : r));
    } catch (e: any) {
      setError(e.message || "Could not cancel.");
    } finally {
      setCancelBusy(false);
    }
  }

  async function submitRating() {
    if (!rating) return;
    setRateBusy(true);
    try {
      await api(`/rides/${rideId}/rate`, { method: "POST", body: { rating } });
      setRated(true);
    } catch (e: any) {
      setError(e.message || "Could not submit rating.");
    } finally {
      setRateBusy(false);
    }
  }

  if (loading) {
    return (
      <View style={[styles.screen, { alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator size="large" color={colors.ocean} />
        <Text style={styles.loadingText}>Loading your ride…</Text>
      </View>
    );
  }

  if (!ride) {
    return (
      <View style={[styles.screen, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
        <Text style={styles.errorText}>{error || "Ride not found."}</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={onClose}>
          <Text style={styles.primaryBtnText}>Back to home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const sc = statusColor(status);

  return (
    <View style={[styles.screen, status !== "in_progress" && { paddingBottom: insets.bottom }]}>
      {status === "completed" ? null : (
        <>
          <MapView
            appearance={appearance}
            style={status === "in_progress" ? StyleSheet.absoluteFill : { flex: 1 }}
            center={mapCenter}
            zoom={0.04}
            markers={markers}
            route={route}
            vehicle={
              driverLat != null && driverLng != null
                ? { lat: driverLat, lng: driverLng, angle: vehicleAngle, color: colors.sunset, icon: ride.vehicle_icon || undefined }
                : undefined
            }
          />
          <View style={styles.mapAttribution}>
            <Text style={styles.mapAttributionText}>Ride {ride.id.slice(0, 6).toUpperCase()}</Text>
          </View>
        </>
      )}
      <Animated.View
        onLayout={(event) => {
          if (status === "in_progress") onMeterSheetLayout(event.nativeEvent.layout.height);
        }}
        style={[
          styles.card,
          status === "completed" && styles.completedCard,
          status === "in_progress" && styles.meterSheet,
          status === "in_progress" && { paddingBottom: insets.bottom + 14 },
          status === "in_progress" && { transform: [{ translateY: meterSheetY }] },
        ]}
      >
        {status === "in_progress" ? (
          <View style={styles.meterSheetGrabHit} {...meterSheetPan.panHandlers}>
            <TouchableOpacity
              style={styles.meterSheetGrabButton}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={meterSheetCollapsed ? "Show trip meter" : "Drag down to view the full map"}
              accessibilityHint="Swipe down to expand the map or swipe up to show trip details"
              onPress={() => slideMeterSheet(!meterSheetCollapsedRef.current)}
            >
              <View style={styles.meterSheetGrabber} />
              <Text style={styles.meterSheetHint}>
                {meterSheetCollapsed ? "Swipe up to view trip meter" : "Swipe down for full map"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {status === "requested" || status === "searching" ? (
          ride.driver_name ? (
            <View style={styles.statusBlock}>
              <PulseDot color={colors.green} />
              <Text style={[styles.statusTitle, { color: colors.green }]}>Driver assigned</Text>
              <Text style={styles.statusSub}>
                {ride.driver_name} · {ride.vehicle_model || ride.vehicle_type || "—"} · {ride.license_plate || ""}
                {"\n"}Waiting for your driver to confirm the booking.
              </Text>
            </View>
          ) : (
          <View style={styles.statusBlock}>
            <PulseDot color={colors.sky} />
            <Text style={[styles.statusTitle, { color: colors.sky }]}>Looking for a driver…</Text>
            <Text style={styles.statusSub}>
              A driver near {ride.pickup_place} will pick this up shortly.
            </Text>
          </View>
          )
        ) : status === "accepted" ? (
          <View style={styles.statusBlock}>
            <PulseDot color={colors.amber} />
            <Text style={[styles.statusTitle, { color: colors.amber }]}>Driver heading to pickup</Text>
            <Text style={styles.statusSub}>
              {ride.driver_name || "Your driver"} · {ride.vehicle_type || "—"} · {ride.license_plate || ""}
            </Text>
            {driverDistKm != null ? (
              <Text style={styles.eta}>
                Arriving in ~{fmtDuration(driverDistKm / 40 * 60)} · {driverDistKm.toFixed(1)} km away
              </Text>
            ) : null}
            {ride.pickup_code ? <CodeCard code={ride.pickup_code} /> : null}
          </View>
        ) : status === "arrived" ? (
          <View style={styles.statusBlock}>
            <PulseDot color={colors.green} />
            <Text style={[styles.statusTitle, { color: colors.green }]}>Driver has arrived!</Text>
            <Text style={styles.statusSub}>
              Your {ride.vehicle_type || "driver"} is waiting at {ride.pickup_place}. Hop in.
            </Text>
            <View style={styles.driverInfo}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{(ride.driver_name || "D")[0]}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.driverName}>{ride.driver_name || "Your driver"}</Text>
                <Text style={styles.driverDetail}>
                  {ride.vehicle_model || ride.vehicle_type || "Ride"} · {ride.license_plate || ""}
                </Text>
              </View>
              <Text style={styles.driverRating}>★ {ride.driver_rating != null ? Number(ride.driver_rating).toFixed(1) : "—"}</Text>
            </View>
            {ride.pickup_code ? <CodeCard code={ride.pickup_code} highlight /> : null}
            <TouchableOpacity style={[styles.primaryBtn, { marginTop: 14 }]}>
              <Text style={styles.primaryBtnText}>Call driver: {ride.driver_phone || "—"}</Text>
            </TouchableOpacity>
          </View>
        ) : status === "in_progress" ? (
          <View style={styles.statusBlock}>
            <PulseDot color={colors.ocean} />
            <Text style={[styles.statusTitle, { color: colors.sky }]}>
              On the way to {ride.dropoff_place}
            </Text>
            <Text style={styles.statusSub}>
              {ride.driver_name || "Your driver"} · {ride.vehicle_model || "—"}
            </Text>
            {showSeatbeltNotice ? (
              <View style={styles.seatbeltNotice} accessibilityRole="alert">
                <SeatbeltAnimation />
                <View style={styles.seatbeltNoticeCopy}>
                  <Text style={styles.seatbeltNoticeTitle}>BUCKLE UP</Text>
                  <Text style={styles.seatbeltNoticeText}>Your ride has started. Please buckle up.</Text>
                </View>
                <View style={styles.noSmokingNotice} accessibilityLabel="No smoking in the vehicle">
                  <Text style={styles.noSmokingIcon}>🚭</Text>
                  <Text style={styles.noSmokingTitle}>NO SMOKING</Text>
                </View>
              </View>
            ) : (
              <TaxiMeter ride={ride} showWaitingTimer={true} />
            )}
          </View>
        ) : status === "completed" ? (
          <View style={[styles.statusBlock, styles.completedStatusBlock]}>
            <Text style={styles.receiptThumbsUp} accessibilityLabel="Thumbs up">👍</Text>
            <Text style={styles.statusTitle}>Trip complete!</Text>
            <Text style={styles.statusSub}>Thank you for your business!</Text>
            <View style={styles.paymentNotice}>
              <Text style={styles.paymentNoticeText}>Please pay your driver.</Text>
            </View>
            <View style={styles.tripSummary}>
              <View style={styles.fareHighlight}>
                <Animated.View
                  pointerEvents="none"
                  style={[styles.farePulseOverlay, { opacity: farePulse }]}
                />
                <Text style={[styles.tripMetaLabel, styles.fareHighlightLabel]}>Fare</Text>
                <Text style={styles.fareHighlightValue}>
                  {fmtFare(ride.final_fare ?? ride.fare)}
                </Text>
              </View>
              <View style={styles.tripDetails}>
                <View style={styles.receiptMetric}>
                  <Text style={styles.tripMetaLabel}>Time</Text>
                  <Text style={styles.tripMetaValue}>
                    {fmtDuration(ride.final_duration_min ?? ride.duration_min)}
                  </Text>
                </View>
                <View style={styles.receiptMetric}>
                  <Text style={styles.tripMetaLabel}>Distance</Text>
                  <Text style={styles.tripMetaValue}>
                    {fmtKm(ride.final_distance_km ?? ride.distance_km)}
                  </Text>
                </View>
              </View>
            </View>
            <Text style={styles.receiptDetail}>
              {ride.pickup_place} → {ride.dropoff_place}
            </Text>
            <Text style={styles.ratingTitle}>
              {rated ? "Mahalo! You rated the ride." : `How was your ride with ${ride.driver_name || "the driver"}?`}
            </Text>
            <Stars value={rating} onChange={(n) => setRating(n)} />
            {rated ? (
              <TouchableOpacity style={[styles.primaryBtn, { marginTop: 16 }]} onPress={onClose}>
                <Text style={styles.primaryBtnText}>Done</Text>
              </TouchableOpacity>
            ) : (
              <>
                <Text style={styles.statusSub}>Tap a star to rate your {ride.vehicle_type || "ride"}, then confirm.</Text>
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: 14 }, !rating && styles.primaryBtnDisabled]}
                  disabled={!rating || rateBusy}
                  onPress={submitRating}
                >
                  <Text style={styles.primaryBtnText}>{rateBusy ? "Submitting…" : "Submit rating"}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        ) : (
          <View style={styles.statusBlock}>
            <Text style={[styles.statusTitle, { color: colors.coral }]}>Ride cancelled</Text>
            <Text style={styles.statusSub}>
              {ride.cancel_fee && ride.cancel_fee > 0
                ? `A cancellation fee of ${fmtFare(ride.cancel_fee)} applies to compensate your driver.`
                : "Your ride request was cancelled. Hang loose and try again."}
            </Text>
            <TouchableOpacity style={[styles.primaryBtn, { marginTop: 14 }]} onPress={onClose}>
              <Text style={styles.primaryBtnText}>Back to home</Text>
            </TouchableOpacity>
          </View>
        )}

        {(status === "requested" || status === "accepted" || status === "arrived") ? (
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={cancelRide}
            disabled={cancelBusy}
          >
            <Text style={styles.cancelBtnText}>{cancelBusy ? "Cancelling…" : "Cancel ride"}</Text>
          </TouchableOpacity>
        ) : null}
      </Animated.View>
      <Modal
        visible={arrivalAlertVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setArrivalAlertVisible(false)}
      >
        <View style={styles.arrivalModalBackdrop}>
          <View style={styles.arrivalModalCard}>
            <Text style={styles.arrivalModalIcon}>🚗</Text>
            <Text style={styles.arrivalModalTitle}>Your driver has arrived</Text>
            <Text style={styles.arrivalModalBody}>
              Your driver is waiting at {ride.pickup_place}. Please head outside.
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.arrivalModalButton}
              onPress={() => setArrivalAlertVisible(false)}
            >
              <Text style={styles.arrivalModalButtonText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.deep },
  arrivalModalBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(4,10,20,0.72)",
  },
  arrivalModalCard: {
    width: "100%",
    maxWidth: 380,
    alignItems: "center",
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.amber,
    padding: 24,
    backgroundColor: colors.card,
  },
  arrivalModalIcon: { fontSize: 42, marginBottom: 8 },
  arrivalModalTitle: {
    color: colors.text,
    fontSize: typography.heading,
    fontWeight: "800",
    textAlign: "center",
  },
  arrivalModalBody: {
    color: colors.textMuted,
    fontSize: typography.body,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 10,
    marginBottom: 18,
  },
  arrivalModalButton: {
    alignSelf: "stretch",
    minHeight: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.ocean,
  },
  arrivalModalButtonText: { color: colors.foam, fontSize: typography.body, fontWeight: "800" },
  loadingText: { color: colors.textMuted, marginTop: 12 },
  errorText: { color: colors.coral, fontSize: typography.body, marginBottom: 16, textAlign: "center" },
  mapAttribution: {
    position: "absolute",
    left: 12,
    top: 48,
    backgroundColor: "rgba(17,28,43,0.75)",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  mapAttributionText: { color: colors.textMuted, fontSize: typography.tiny },
  seatbeltNotice: {
    alignSelf: "stretch",
    alignItems: "center",
    marginTop: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.amber,
    backgroundColor: "rgba(255,170,0,0.12)",
  },
  seatbeltStage: {
    width: 240,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  seatbeltStrap: {
    position: "absolute",
    top: 18,
    width: "50%",
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.amber,
  },
  seatbeltLeftStrap: { left: 0 },
  seatbeltRightStrap: { right: 0 },
  seatbeltBuckle: {
    width: 44,
    height: 36,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: colors.sand,
    backgroundColor: colors.deep,
    alignItems: "center",
    justifyContent: "center",
  },
  seatbeltBuckleSlot: {
    width: 14,
    height: 20,
    borderRadius: 4,
    backgroundColor: colors.coral,
  },
  seatbeltBuckleTongue: {
    position: "absolute",
    right: -7,
    top: 13,
    width: 11,
    height: 7,
    borderRadius: 2,
    backgroundColor: colors.sand,
  },
  seatbeltNoticeCopy: { alignItems: "center", marginTop: 4 },
  seatbeltNoticeTitle: { color: colors.amber, fontSize: typography.subtitle, fontWeight: "900", letterSpacing: 1 },
  seatbeltNoticeText: { color: colors.text, fontSize: typography.small, marginTop: 4, textAlign: "center" },
  noSmokingNotice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  noSmokingIcon: { fontSize: 20 },
  noSmokingTitle: { color: colors.coral, fontSize: typography.small, fontWeight: "900", letterSpacing: 1 },
  card: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
    padding: 18,
    paddingBottom: 14,
  },
  meterSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
    elevation: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
  },
  meterSheetGrabHit: {
    alignItems: "center",
    paddingTop: 2,
    paddingBottom: 10,
    marginTop: -4,
    cursor: "grab" as any,
  },
  meterSheetGrabButton: { alignItems: "center", alignSelf: "stretch" },
  meterSheetGrabber: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.textMuted,
    opacity: 0.7,
  },
  meterSheetHint: {
    color: colors.textMuted,
    fontSize: typography.tiny,
    fontWeight: "700",
    marginTop: 6,
  },
  completedCard: {
    flex: 1,
    justifyContent: "center",
    borderWidth: 0,
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
  },
  statusBlock: { alignItems: "center", paddingVertical: 4 },
  completedStatusBlock: { flex: 1, justifyContent: "center", width: "100%" },
  statusTitle: { fontSize: typography.heading, fontWeight: "800", marginTop: 8, textAlign: "center" },
  statusSub: { color: colors.textMuted, fontSize: typography.small, marginTop: 6, textAlign: "center", lineHeight: 18 },
  eta: { color: colors.amber, fontSize: typography.body, fontWeight: "700", marginTop: 8 },
  driverInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.deep,
    borderRadius: 14,
    padding: 12,
    marginTop: 16,
    alignSelf: "stretch",
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.ocean,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#fff", fontSize: 18, fontWeight: "800" },
  driverName: { color: colors.text, fontSize: typography.subtitle, fontWeight: "700" },
  driverDetail: { color: colors.textMuted, fontSize: typography.small, marginTop: 2 },
  driverRating: { color: colors.amber, fontSize: typography.subtitle, fontWeight: "800" },
  tripSummary: {
    alignSelf: "stretch",
    gap: 10,
    marginTop: 18,
  },
  fareHighlight: {
    alignItems: "center",
    alignSelf: "stretch",
    backgroundColor: colors.ocean,
    borderRadius: 16,
    overflow: "hidden",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  farePulseOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.deep,
    borderColor: colors.ocean,
    borderRadius: 16,
    borderWidth: 2,
  },
  fareHighlightValue: {
    color: colors.text,
    fontSize: 32,
    fontWeight: "900",
    marginTop: 4,
    textAlign: "center",
  },
  fareHighlightLabel: { color: colors.text },
  tripDetails: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
    alignSelf: "stretch",
    backgroundColor: colors.deep,
    borderRadius: 14,
    padding: 14,
  },
  tripMetaLabel: {
    color: colors.textMuted,
    fontSize: typography.body,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  tripMetaValue: {
    color: colors.text,
    fontSize: typography.subtitle,
    fontWeight: "900",
    marginTop: 6,
    textAlign: "center",
  },
  codeCard: {
    alignSelf: "stretch",
    marginTop: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.deep,
    paddingVertical: 14,
    alignItems: "center",
  },
  codeCardHighlight: { borderColor: colors.green, backgroundColor: "rgba(34,197,94,0.10)" },
  codeCardLabel: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700" },
  codeCardValue: { color: colors.text, fontSize: 40, fontWeight: "900", letterSpacing: 10, marginVertical: 4 },
  codeCardHint: { color: colors.textMuted, fontSize: typography.tiny },
  receiptThumbsUp: { fontSize: 48, marginBottom: 2 },
  paymentNotice: {
    alignSelf: "stretch",
    marginTop: 12,
    padding: 16,
    borderRadius: 14,
    backgroundColor: "rgba(34,197,94,0.12)",
  },
  paymentNoticeText: { color: colors.green, fontSize: typography.heading, fontWeight: "900", textAlign: "center" },
  receiptMetric: { flex: 1, minWidth: 0, alignItems: "center" },
  receiptDetail: { color: colors.textMuted, fontSize: typography.small, marginTop: 10, marginBottom: 16, textAlign: "center" },
  ratingTitle: { color: colors.text, fontSize: typography.subtitle, fontWeight: "700", textAlign: "center", marginBottom: 16 },
  primaryBtn: { backgroundColor: colors.ocean, borderRadius: 14, padding: 15, alignItems: "center", alignSelf: "stretch" },
  primaryBtnDisabled: { opacity: 0.5 },
  primaryBtnText: { color: "#fff", fontWeight: "800", fontSize: typography.subtitle },
  cancelBtn: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.coral,
    borderRadius: 12,
    padding: 12,
    alignItems: "center",
  },
  cancelBtnText: { color: colors.coral, fontWeight: "700" },
});