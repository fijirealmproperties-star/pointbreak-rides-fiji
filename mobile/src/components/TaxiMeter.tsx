import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { colors, typography, fmtFare, fmtKm, fmtDuration, fmtWaitTimer, parseServerDate } from "../theme";
import { Ride } from "../api";
import { estimateRideMeter, MAX_ESTIMATE_MS } from "../rideMeterDisplay";
import { setMeterSnapshot } from "../meterActivity";

export default function TaxiMeter({
  ride,
  role,
  showWaitingTimer = true,
}: {
  ride: Ride;
  role: "Rider" | "Driver";
  showWaitingTimer?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (
      ride.meter_started_at == null &&
      (ride.stopped_recv_at == null || ride.speed_kmh == null || ride.speed_kmh >= 10)
    ) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (
        ride.meter_started_at == null &&
        Date.now() - (ride.stopped_recv_at ?? Date.now()) > MAX_ESTIMATE_MS
      ) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [ride.meter_started_at, ride.stopped_recv_at, ride.speed_kmh]);
  const metered = typeof ride.meter_distance_km === "number";
  const distanceKm = metered ? (ride.meter_distance_km as number) : ride.distance_km;
  const display = estimateRideMeter(ride.meter_wait_min, ride.meter_fare, ride.speed_kmh, ride.stopped_recv_at, now);
  const fare = typeof display.fare === "number" ? display.fare : ride.fare;
  const stale = ride.stopped_recv_at != null && now - ride.stopped_recv_at > MAX_ESTIMATE_MS;
  const meterStartedAt = parseServerDate(ride.meter_started_at);
  const elapsedMin = meterStartedAt
    ? Math.max(0, (now - meterStartedAt.getTime()) / 60000)
    : ride.meter_duration_min ?? ride.duration_min;
  useEffect(() => {
    setMeterSnapshot({
      role,
      fare,
      distanceKm,
      elapsedSeconds: elapsedMin * 60,
      status: display.estimated ? "Estimated live meter" : stale ? "Waiting for meter update" : "Trip in progress",
    });
  }, [distanceKm, display.estimated, elapsedMin, fare, role, stale]);
  useEffect(() => () => setMeterSnapshot(null), []);

  return (
    <View style={styles.meter}>
      <Text style={styles.meterLabel}>● TAXI METER · LIVE</Text>
      <Text style={styles.meterFare}>{fmtFare(fare)}</Text>
      <View style={styles.meterRow}>
        <View style={styles.meterCell}>
          <Text style={styles.meterCellValue}>{fmtKm(distanceKm)}</Text>
          <Text style={styles.meterCellLabel}>Travelled</Text>
        </View>
        <View style={styles.meterCell}>
          <Text style={styles.meterCellValue}>{fmtKm(ride.distance_km)}</Text>
          <Text style={styles.meterCellLabel}>Trip est.</Text>
        </View>
        <View style={styles.meterCell}>
          <Text style={styles.meterCellValue}>
            {fmtDuration(elapsedMin)}
          </Text>
          <Text style={styles.meterCellLabel}>
            {meterStartedAt || typeof ride.meter_duration_min === "number" ? "Elapsed" : "Trip est."}
          </Text>
        </View>
      </View>
      {showWaitingTimer ? (
        <View style={styles.waiting}>
          <Text style={styles.waitingLabel}>WAITING TIME</Text>
          <Text style={styles.waitingTime}>{fmtWaitTimer(display.waitMin)}</Text>
          <Text style={styles.waitingNote}>
            {display.estimated ? "Estimated between updates · final fare confirmed by server"
              : stale ? "Waiting for meter update · last confirmed reading"
              : "Confirmed meter reading · minutes:seconds"}
          </Text>
        </View>
      ) : null}
      <Text style={styles.tariff}>
        Fare uses distance travelled and waiting time: FJ$0.14 / 100 m · FJ$0.18 / min waiting
      </Text>
      <View style={styles.safetyRules} accessibilityLabel="Buckle up. No smoking.">
        <Text style={styles.safetyRule}>BUCKLE UP</Text>
        <Text style={styles.safetyRuleSeparator}>·</Text>
        <Text style={styles.safetyRule}>NO SMOKING</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  meter: {
    alignSelf: "stretch",
    marginTop: 16,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.28)",
    borderWidth: 1,
    borderColor: colors.ocean,
    padding: 16,
    alignItems: "center",
  },
  meterLabel: { color: colors.green, fontSize: typography.tiny, fontWeight: "800", letterSpacing: 1 },
  meterFare: { color: colors.ocean, fontSize: 46, fontWeight: "900", marginTop: 2 },
  meterRow: { flexDirection: "row", alignSelf: "stretch", marginTop: 12, gap: 8 },
  meterCell: { flex: 1, alignItems: "center" },
  waiting: { alignItems: "center", marginTop: 16 },
  waitingLabel: { color: colors.textMuted, fontSize: typography.tiny, fontWeight: "800", letterSpacing: 0.4 },
  waitingTime: { color: colors.text, fontSize: typography.heading, fontWeight: "800", marginTop: 3 },
  waitingNote: { color: colors.textMuted, fontSize: typography.tiny, marginTop: 3 },
  tariff: { color: colors.textMuted, fontSize: typography.tiny, marginTop: 12, textAlign: "center" },
  safetyRules: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 12 },
  safetyRule: { color: colors.amber, fontSize: typography.small, fontWeight: "900", letterSpacing: 0.6 },
  safetyRuleSeparator: { color: colors.textMuted, fontSize: typography.small, fontWeight: "900" },
  meterCellValue: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  meterCellLabel: { color: colors.textMuted, fontSize: typography.tiny, marginTop: 3, textTransform: "uppercase", letterSpacing: 0.4 },
});
