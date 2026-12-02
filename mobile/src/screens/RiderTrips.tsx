import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, typography, fmtFare, fmtKm, fmtDuration, fmtDate, fmtTime, statusLabel, statusColor } from "../theme";
import { api, Ride } from "../api";
import { confirmAsync } from "../confirm";

export default function RiderTrips({ onOpenRide }: { onOpenRide: (rideId: string) => void }) {
  const insets = useSafeAreaInsets();
  const [trips, setTrips] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [expandedRideId, setExpandedRideId] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const d = await api<{ rides: Ride[] }>("/rides");
      setTrips(d.rides || []);
      setError("");
    } catch (e: any) {
      setError(e.message || "Could not load trips.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function cancelScheduled(item: Ride) {
    const ok = await confirmAsync("Cancel booking", "Cancel this booked ride? There is no charge.", "Cancel booking", "Keep");
    if (!ok) return;
    try {
      await api(`/rides/${item.id}/cancel`, { method: "POST" });
      load(true);
    } catch (e: any) {
      setError(e.message || "Could not cancel.");
    }
  }

  function renderTrip({ item }: { item: Ride }) {
    const sc = statusColor(item.status);
    const scheduled = item.status === "scheduled" && item.scheduled_at;
    const when = scheduled ? new Date(String(item.scheduled_at).replace(" ", "T") + "Z") : null;
    const active = ["accepted", "in_progress", "requested", "arrived"].includes(item.status);
    const expanded = expandedRideId === item.id;
    const finalFare = item.final_fare ?? item.meter_fare ?? item.fare;
    const distance = item.final_distance_km ?? item.meter_distance_km ?? item.distance_km;
    const duration = item.final_duration_min ?? item.meter_duration_min ?? item.duration_min;
    const receiptTime = (value?: string | null) => {
      if (!value) return "—";
      return [fmtDate(value), fmtTime(value)].filter(Boolean).join(" · ") || "—";
    };
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => {
          if (active) onOpenRide(item.id);
          else setExpandedRideId((current) => current === item.id ? null : item.id);
        }}
        activeOpacity={0.7}
      >
        <View style={styles.cardHead}>
          <Text style={styles.date}>
            {when
              ? `📅 ${when.toLocaleString()}`
              : `${fmtDate(item.requested_at)} · ${fmtTime(item.requested_at)}`}
          </Text>
          <View style={[styles.badge, { borderColor: sc }]}>
            <Text style={[styles.badgeText, { color: sc }]}>{statusLabel(item.status)}</Text>
          </View>
        </View>
        <View style={styles.routeRow}>
          <View style={styles.routeCol}>
            <View style={[styles.stopDot, { borderColor: colors.green }]} />
            <Text style={styles.routePlace}>{item.pickup_place}</Text>
          </View>
          <View style={styles.routeLine} />
          <View style={styles.routeCol}>
            <View style={[styles.stopDot, { borderColor: colors.coral }]} />
            <Text style={styles.routePlace}>{item.dropoff_place}</Text>
          </View>
        </View>
        <View style={styles.cardFoot}>
          <Text style={styles.footLeft}>{item.driver_name ? `Driver: ${item.driver_name}` : `${item.distance_km?.toFixed(1) ?? "—"} km · ${Math.round(item.duration_min ?? 0)} min`}</Text>
          <Text style={styles.fare}>{fmtFare(item.fare)}</Text>
        </View>
        {item.status === "cancelled" && item.cancel_fee && item.cancel_fee > 0 ? (
          <Text style={styles.feeNote}>Cancellation fee: {fmtFare(item.cancel_fee)}</Text>
        ) : null}
        <View style={styles.expandHint}>
          <Text style={styles.expandText}>
            {active ? "Open active ride" : expanded ? "Hide trip receipt" : "View trip receipt"}
          </Text>
          <Text style={styles.expandIcon}>{active ? "→" : expanded ? "⌃" : "⌄"}</Text>
        </View>
        {expanded ? (
          <View style={styles.receipt}>
            <View style={styles.receiptHeader}>
              <View>
                <Text style={styles.receiptKicker}>POINTBREAK FIJI RIDES</Text>
                <Text style={styles.receiptTitle}>Trip receipt</Text>
              </View>
              <View style={[styles.receiptBadge, { borderColor: sc }]}>
                <Text style={[styles.receiptBadgeText, { color: sc }]}>{statusLabel(item.status)}</Text>
              </View>
            </View>
            <Text style={styles.receiptReference}>Reference · {item.id.slice(0, 8).toUpperCase()}</Text>
            <View style={styles.receiptDivider} />
            <Text style={styles.receiptSection}>JOURNEY</Text>
            <ReceiptRow label="Pickup" value={item.pickup_place} />
            <ReceiptRow label="Drop-off" value={item.dropoff_place} />
            {scheduled && item.scheduled_at ? (
              <ReceiptRow label="Scheduled for" value={receiptTime(item.scheduled_at)} />
            ) : null}
            {item.requested_at ? <ReceiptRow label="Requested" value={receiptTime(item.requested_at)} /> : null}
            {item.accepted_at ? <ReceiptRow label="Driver accepted" value={receiptTime(item.accepted_at)} /> : null}
            {item.arrived_at ? <ReceiptRow label="Driver arrived" value={receiptTime(item.arrived_at)} /> : null}
            {item.pickup_at ? <ReceiptRow label="Trip started" value={receiptTime(item.pickup_at)} /> : null}
            {item.completed_at ? <ReceiptRow label="Completed" value={receiptTime(item.completed_at)} /> : null}
            {item.cancelled_at ? <ReceiptRow label="Cancelled" value={receiptTime(item.cancelled_at)} /> : null}
            <ReceiptRow label="Distance" value={fmtKm(distance)} />
            <ReceiptRow label="Duration" value={fmtDuration(duration)} />
            {typeof item.meter_wait_min === "number" && item.meter_wait_min > 0 ? (
              <ReceiptRow label="Waiting time" value={fmtDuration(item.meter_wait_min)} />
            ) : null}
            {item.passengers != null ? <ReceiptRow label="Passengers" value={String(item.passengers)} /> : null}
            {item.driver_name ? <ReceiptRow label="Driver" value={item.driver_name} /> : null}
            {item.vehicle_model || item.vehicle_type ? (
              <ReceiptRow label="Vehicle" value={[item.vehicle_model, item.vehicle_type].filter(Boolean).join(" · ")} />
            ) : null}
            {item.license_plate ? <ReceiptRow label="Plate" value={item.license_plate} /> : null}
            {item.rating != null ? (
              <ReceiptRow label="Your driver rating" value={`${"★".repeat(Math.max(0, Math.min(5, item.rating)))}${"☆".repeat(Math.max(0, 5 - item.rating))}`} />
            ) : null}
            <View style={styles.receiptDivider} />
            <Text style={styles.receiptSection}>FARE SUMMARY</Text>
            {item.status === "completed" ? (
              <>
                {item.quoted_fare != null && item.quoted_fare !== finalFare ? (
                  <ReceiptRow label="Initial estimate" value={fmtFare(item.quoted_fare)} />
                ) : null}
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Final fare</Text>
                  <Text style={styles.totalAmount}>{fmtFare(finalFare)}</Text>
                </View>
              </>
            ) : item.status === "cancelled" ? (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Cancellation fee</Text>
                <Text style={styles.totalAmount}>{fmtFare(item.cancel_fee ?? 0)}</Text>
              </View>
            ) : (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Estimated fare</Text>
                <Text style={styles.totalAmount}>{fmtFare(item.quoted_fare ?? item.fare)}</Text>
              </View>
            )}
          </View>
        ) : null}
        {scheduled ? (
          <TouchableOpacity style={styles.cancelBooking} onPress={() => cancelScheduled(item)}>
            <Text style={styles.cancelBookingText}>Cancel booking</Text>
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
    );
  }

  if (loading) {
    return (
      <View style={[styles.screen, { alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator size="large" color={colors.ocean} />
        <Text style={{ color: colors.textMuted, marginTop: 12 }}>Loading trips…</Text>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <FlatList
        data={trips}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={colors.ocean}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.title}>Your trips</Text>
            <Text style={styles.sub}>{trips.length} ride{trips.length !== 1 ? "s" : ""} on record</Text>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyIcon}>🏄</Text>
            <Text style={styles.emptyTitle}>No trips yet</Text>
            <Text style={styles.emptySub}>
              {error || "Request a ride and it will show up here."}
            </Text>
          </View>
        }
        renderItem={renderTrip}
      />
    </View>
  );
}

function ReceiptRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.receiptRow}>
      <Text style={styles.receiptLabel}>{label}</Text>
      <Text style={styles.receiptValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.deep },
  header: { marginBottom: 14 },
  title: { color: colors.text, fontSize: typography.heading, fontWeight: "800" },
  sub: { color: colors.textMuted, fontSize: typography.small, marginTop: 2 },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  date: { color: colors.textMuted, fontSize: typography.small },
  badge: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: typography.tiny, fontWeight: "700" },
  routeRow: { marginTop: 12, flexDirection: "row" },
  routeCol: { flexDirection: "row", alignItems: "center", flex: 1, gap: 8, minWidth: 0 },
  stopDot: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, backgroundColor: colors.deep },
  routePlace: { color: colors.text, fontSize: typography.body, fontWeight: "600", flexShrink: 1 },
  routeLine: { width: 24, borderTopWidth: 2, borderTopColor: colors.border, marginHorizontal: 8, alignSelf: "center" },
  cardFoot: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footLeft: { color: colors.textMuted, fontSize: typography.small, flex: 1 },
  fare: { color: colors.ocean, fontSize: typography.subtitle, fontWeight: "800" },
  feeNote: { color: colors.coral, fontSize: typography.small, marginTop: 8 },
  expandHint: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6, marginTop: 10 },
  expandText: { color: colors.sky, fontSize: typography.small, fontWeight: "700" },
  expandIcon: { color: colors.sky, fontSize: typography.subtitle, fontWeight: "700" },
  receipt: { marginTop: 12, padding: 14, borderRadius: 12, backgroundColor: colors.deep, borderWidth: 1, borderColor: colors.border },
  receiptHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  receiptKicker: { color: colors.textMuted, fontSize: typography.tiny, letterSpacing: 1 },
  receiptTitle: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800", marginTop: 3 },
  receiptBadge: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4 },
  receiptBadgeText: { fontSize: typography.tiny, fontWeight: "700" },
  receiptReference: { color: colors.textMuted, fontSize: typography.tiny, marginTop: 8 },
  receiptDivider: { borderTopWidth: 1, borderTopColor: colors.border, borderStyle: "dashed", marginVertical: 12 },
  receiptSection: { color: colors.sky, fontSize: typography.tiny, fontWeight: "800", letterSpacing: 1, marginBottom: 5 },
  receiptRow: { flexDirection: "row", justifyContent: "space-between", gap: 16, paddingVertical: 5 },
  receiptLabel: { color: colors.textMuted, fontSize: typography.small, flexShrink: 0 },
  receiptValue: { color: colors.text, fontSize: typography.small, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 5 },
  totalLabel: { color: colors.text, fontSize: typography.body, fontWeight: "700" },
  totalAmount: { color: colors.green, fontSize: typography.heading, fontWeight: "800" },
  cancelBooking: { marginTop: 10, borderWidth: 1, borderColor: colors.coral, borderRadius: 10, paddingVertical: 8, alignItems: "center" },
  cancelBookingText: { color: colors.coral, fontWeight: "700" },
  empty: { alignItems: "center", paddingVertical: 60 },
  emptyIcon: { fontSize: 44 },
  emptyTitle: { color: colors.text, fontSize: typography.heading, fontWeight: "700", marginTop: 12 },
  emptySub: { color: colors.textMuted, fontSize: typography.small, marginTop: 6, textAlign: "center" },
});