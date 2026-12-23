import { type ComponentType, useEffect, useState } from "react";
import Constants from "expo-constants";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  ScrollView,
  Platform,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { AppearanceMode, applyAppearance, colors, typography } from "./src/theme";
import { loadAppearance, saveAppearance } from "./src/appearance";
import { nativePlugin } from "./src/nativeBridge";
import {
  getUser,
  clearAuth,
  getToken,
  getRefreshToken,
  isTokenExpired,
  refreshAccessToken,
  signOut,
  setOnUnauthorized,
  User,
  dropSessionOnlyLogin,
} from "./src/api";
import { connectSocket, disconnectSocket, getSocket } from "./src/socket";
import { Screen, shouldKeepDriverHomeMounted } from "./src/navigation";
import LoginScreen from "./src/screens/LoginScreen";
import RiderHome from "./src/screens/RiderHome";
import RiderActiveRide from "./src/screens/RiderActiveRide";
import RiderTrips from "./src/screens/RiderTrips";
import DriverHome from "./src/screens/DriverHome";
import DriverActiveRide from "./src/screens/DriverActiveRide";
import DriverTrips from "./src/screens/DriverTrips";
import DriverMeter from "./src/screens/DriverMeter";
import NoticeBell from "./src/components/NoticeBell";
import ShareAppCard from "./src/components/ShareAppCard";
import UpdatePrompt from "./src/components/UpdatePrompt";
import UpdateButton from "./src/components/UpdateButton";
import NotificationButton from "./src/components/NotificationButton";
import NotificationPrompt from "./src/components/NotificationPrompt";
import LocationGate from "./src/components/LocationGate";

type TabKey = "home" | "trips" | "meter" | "profile";
type Props = { Landing?: ComponentType<{ onContinue: () => void }> };

const TABS: Array<{ key: TabKey; label: string; icon: string }> = [
  { key: "home", label: "Home", icon: "🏠" },
  { key: "trips", label: "Trips", icon: "📋" },
  { key: "meter", label: "Meter", icon: "🚕" },
  { key: "profile", label: "Profile", icon: "👤" },
];

function TabBar({ active, onTab, isDriver }: { active: TabKey | null; onTab: (t: TabKey) => void; isDriver: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.tabbar, { paddingBottom: insets.bottom, backgroundColor: colors.deep, borderTopColor: colors.border }]}>
      <View style={styles.tabbarItems}>
        {TABS.filter((t) => isDriver || t.key !== "meter").map((t) => {
          const isActive = active === t.key;
          return (
            <TouchableOpacity key={t.key} style={styles.tab} onPress={() => onTab(t.key)}>
              <Text style={[styles.tabIcon, isActive && { transform: [{ translateY: -2 }] }]}>{t.icon}</Text>
              <Text style={[styles.tabLabel, isActive && { color: colors.ocean, fontWeight: "800" }]}>{t.label}</Text>
              {isActive ? <View style={[styles.tabBar, { backgroundColor: colors.ocean }]} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function ProfileScreen({
  user,
  appearance,
  onAppearanceChange,
  onLogout,
}: {
  user: User;
  appearance: AppearanceMode;
  onAppearanceChange: (mode: AppearanceMode) => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const roleLabel = user.role === "driver" ? "Driver" : "Rider";
  const dp = user.driverProfile;
  const [appVersion, setAppVersion] = useState(Constants.expoConfig?.version ?? "Unknown");
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [appearanceError, setAppearanceError] = useState("");

  async function handleLogout() {
    setLogoutBusy(true);
    setLogoutError("");
    try {
      await onLogout();
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Could not sign out. Check your connection and try again.");
      setLogoutBusy(false);
    }
  }

  async function handleAppearanceChange(mode: AppearanceMode) {
    setAppearanceError("");
    try {
      await onAppearanceChange(mode);
    } catch (error) {
      setAppearanceError(error instanceof Error ? error.message : "Could not save your appearance setting.");
    }
  }

  useEffect(() => {
    const app = nativePlugin("App");
    if (!app) return;
    let active = true;
    app.getInfo().then(({ version }) => {
      if (active && version) setAppVersion(version);
    }).catch((error) => {
      console.warn("Could not read the installed app version.", error);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.deep }}
      contentContainerStyle={[styles.profileContent, { paddingBottom: insets.bottom + 24 }]}
    >
      <View style={styles.profileHero}>
        {user.role !== "driver" ? <NoticeBell /> : null}
        <View style={styles.profileAvatar}>
          <Text style={styles.profileAvatarText}>{(user.name || user.phone || "P")[0].toUpperCase()}</Text>
        </View>
        <Text style={styles.profileName}>{user.name}</Text>
        <Text style={styles.profileRole}>{roleLabel}</Text>
        <View style={styles.profilePhonePill}>
          <Text style={styles.profilePhone}>{user.phone}</Text>
        </View>
        <View style={styles.appearancePicker} accessibilityLabel="Appearance setting">
          <Text style={styles.appearanceLabel}>Appearance</Text>
          <View style={styles.appearanceOptions} accessibilityLabel="Choose light or dark mode">
            {(["light", "dark"] as const).map((mode) => {
              const selected = appearance === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => handleAppearanceChange(mode)}
                  style={[
                    styles.appearanceOption,
                    selected && styles.appearanceOptionSelected,
                  ]}
                >
                  <Text style={[styles.appearanceOptionText, selected && styles.appearanceOptionTextSelected]}>
                    {mode === "light" ? "☀️ Light" : "🌙 Dark"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {appearanceError ? <Text style={{ color: colors.coral }}>{appearanceError}</Text> : null}
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>About you</Text>
        <View style={styles.cardRow}>
          <Text style={styles.cardLabel}>Role</Text>
          <Text style={styles.cardValue}>{roleLabel}</Text>
        </View>
        <View style={styles.cardRow}>
          <Text style={styles.cardLabel}>Member ID</Text>
          <Text style={styles.cardValue}>{user.id}</Text>
        </View>
        <View style={styles.cardRow}>
          <Text style={styles.cardLabel}>Phone</Text>
          <Text style={styles.cardValue}>{user.phone}</Text>
        </View>
      </View>

      {dp ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Driver profile</Text>
          <View style={styles.cardRow}>
            <Text style={styles.cardLabel}>Vehicle</Text>
            <Text style={styles.cardValue}>{dp.vehicle_type || "—"} {dp.vehicle_model || ""}</Text>
          </View>
          <View style={styles.cardRow}>
            <Text style={styles.cardLabel}>Plate</Text>
            <Text style={styles.cardValue}>{dp.license_plate || "—"}</Text>
          </View>
          <View style={styles.cardRow}>
            <Text style={styles.cardLabel}>Rating</Text>
            <Text style={styles.cardValue}>★ {dp.rating != null ? Number(dp.rating).toFixed(1) : "—"}</Text>
          </View>
          <View style={styles.cardRow}>
            <Text style={styles.cardLabel}>Trips</Text>
            <Text style={styles.cardValue}>{dp.trips != null ? dp.trips : "—"}</Text>
          </View>
          <View style={styles.cardRow}>
            <Text style={styles.cardLabel}>Status</Text>
            <Text style={styles.cardValue}>{dp.status || "—"}</Text>
          </View>
        </View>
      ) : null}

      <NotificationButton />

      <ShareAppCard />

      <UpdateButton />

      {logoutError ? <Text style={{ color: colors.coral, textAlign: "center" }}>{logoutError}</Text> : null}
      <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} disabled={logoutBusy}>
        <Text style={styles.logoutText}>{logoutBusy ? "Signing out…" : "Logout"}</Text>
      </TouchableOpacity>
      <Text style={styles.surfTag}>Version {appVersion}</Text>
    </ScrollView>
  );
}

function Root({ Landing }: Props) {
  const [user, setUser] = useState<User | null>(null);
  const [booted, setBooted] = useState(false);
  const [screen, setScreen] = useState<Screen>({ name: "login" });
  const [showLanding, setShowLanding] = useState(Boolean(Landing && Platform.OS === "web"));
  const [appearance, setAppearance] = useState<AppearanceMode>("dark");

  useEffect(() => {
    loadAppearance().then((saved) => {
      applyAppearance(saved);
      setAppearance(saved);
    }).catch((error) => {
      console.warn("Could not load the saved appearance setting.", error);
      applyAppearance("dark");
    });
  }, []);

  async function changeAppearance(mode: AppearanceMode) {
    await saveAppearance(mode);
    setAppearance(mode);
  }

  useEffect(() => {
    (async () => {
      await dropSessionOnlyLogin();
      let u = await getUser();
      if (u) {
        const token = await getToken();
        if (token && isTokenExpired(token)) {
          const refresh = await getRefreshToken();
          if (refresh) {
            await refreshAccessToken();
          } else {
            // Stale session with no way to refresh — start clean at login.
            await clearAuth();
            u = null;
          }
        }
      }
      setUser(u);
      if (u) setShowLanding(false);
      setScreen(u ? (u.role === "driver" ? { name: "driver-home" } : { name: "rider-home" }) : { name: "login" });
      setBooted(true);
    })();
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      clearAuth().finally(() => {
        disconnectSocket();
        setUser(null);
        setScreen({ name: "login" });
        setShowLanding(Boolean(Landing && Platform.OS === "web"));
      });
    });
    return () => setOnUnauthorized(null);
  }, []);

  function goTab(tab: TabKey) {
    if (!user) return;
    if (tab === "home") {
      const next: Screen = user.role === "driver" ? { name: "driver-home" } : { name: "rider-home" };
      setScreen(next);
    } else if (tab === "trips") {
      const next: Screen = user.role === "driver" ? { name: "driver-trips" } : { name: "rider-trips" };
      setScreen(next);
    } else if (tab === "meter") {
      setScreen({ name: "driver-meter" });
    } else {
      setScreen({ name: "profile" });
    }
  }

  async function logout() {
    await signOut();
    disconnectSocket();
    setUser(null);
    setScreen({ name: "login" });
  }

  if (!booted) {
    return (
      <View style={[styles.screen, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={styles.bootTitle}>🏄 Vitify Rides</Text>
        <Text style={{ color: colors.textMuted, fontSize: typography.small, marginTop: 8 }}>
          Catching the swell…
        </Text>
      </View>
    );
  }

  const isRider = user?.role === "rider";

  // Which tab is highlighted (null while on a full-screen active ride).
  let activeTab: TabKey | null = null;
  if (screen.name === "rider-home" || screen.name === "driver-home") activeTab = "home";
  else if (screen.name === "rider-trips" || screen.name === "driver-trips") activeTab = "trips";
  else if (screen.name === "driver-meter") activeTab = "meter";
  else if (screen.name === "profile") activeTab = "profile";

  const showTab =
    user !== null &&
    activeTab !== null;
  const keepDriverHomeMounted = shouldKeepDriverHomeMounted(screen, user?.role === "driver");

  return (
    <View style={[styles.screen, { backgroundColor: colors.deep }]}>
      <StatusBar
        barStyle={appearance === "dark" ? "light-content" : "dark-content"}
        backgroundColor={appearance === "dark" ? "#111C2B" : "#F2F4EF"}
      />
      {!user || screen.name === "login" ? (
        showLanding && Landing ? (
          <Landing onContinue={() => setShowLanding(false)} />
        ) : (
          <LoginScreen
            onBackToLanding={Landing && Platform.OS === "web" ? () => setShowLanding(true) : undefined}
            onLogin={(u) => {
              setUser(u);
              setScreen(u.role === "driver" ? { name: "driver-home" } : { name: "rider-home" });
            }}
          />
        )
      ) : screen.name === "rider-home" ? (
        <RiderHome
          appearance={appearance}
          onOpenRide={(rideId) => setScreen({ name: "rider-active-ride", rideId })}
        />
      ) : screen.name === "rider-active-ride" ? (
        <RiderActiveRide
          appearance={appearance}
          rideId={screen.rideId}
          onClose={() => (isRider ? setScreen({ name: "rider-home" }) : setScreen({ name: "driver-home" }))}
        />
      ) : screen.name === "rider-trips" ? (
        <RiderTrips onOpenRide={(rideId) => setScreen({ name: "rider-active-ride", rideId })} />
      ) : screen.name === "driver-home" ? (
        null
      ) : screen.name === "driver-active-ride" ? (
        <DriverActiveRide
          appearance={appearance}
          rideId={screen.rideId}
          onDone={() => (isRider ? setScreen({ name: "rider-home" }) : setScreen({ name: "driver-home" }))}
        />
      ) : screen.name === "driver-trips" ? (
        <DriverTrips />
      ) : screen.name === "driver-meter" ? (
        null
      ) : screen.name === "profile" && user ? (
        <ProfileScreen
          user={user}
          appearance={appearance}
          onAppearanceChange={changeAppearance}
          onLogout={logout}
        />
      ) : null}
      {keepDriverHomeMounted ? (
        <View style={screen.name === "driver-home" ? { flex: 1 } : { display: "none" }}>
          <DriverHome
            appearance={appearance}
            onOpenRide={(rideId) => setScreen({ name: "driver-active-ride", rideId })}
          />
        </View>
      ) : null}
      {user?.role === "driver" && screen.name !== "login" ? (
        <View style={screen.name === "driver-meter" ? { flex: 1 } : { display: "none" }}>
          <DriverMeter />
        </View>
      ) : null}
      {showTab && <TabBar active={activeTab} onTab={goTab} isDriver={user?.role === "driver"} />}
      {user ? <LocationGate /> : null}
    </View>
  );
}

export default function AppCore({ Landing }: Props) {
  return (
    <SafeAreaProvider>
      <Root Landing={Landing} />
      <UpdatePrompt />
      <NotificationPrompt />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.deep },
  bootTitle: { color: colors.sand, fontSize: typography.heading, fontWeight: "800" },
  tabbar: {
    flexDirection: "column",
    backgroundColor: colors.deep,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  tabbarItems: { flexDirection: "row" },
  tab: { flex: 1, alignItems: "center", paddingTop: 10, gap: 3 },
  tabIcon: { fontSize: 20 },
  tabLabel: { fontSize: 11, color: colors.textMuted, fontWeight: "600" },
  tabLabelActive: { color: colors.ocean, fontWeight: "800" },
  tabBar: { width: 26, height: 3, borderRadius: 2, backgroundColor: colors.ocean, marginTop: 2 },
  profileContent: { padding: 20 },
  profileHero: { alignItems: "center", paddingVertical: 24, alignSelf: "stretch" },
  profileAvatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.ocean,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: colors.sky,
  },
  profileAvatarText: { color: "#fff", fontSize: 36, fontWeight: "800" },
  profileName: { color: colors.text, fontSize: typography.heading, fontWeight: "800", marginTop: 12 },
  profileRole: { color: colors.sky, fontSize: typography.small, fontWeight: "700", marginTop: 2, textTransform: "uppercase", letterSpacing: 1 },
  profilePhonePill: {
    marginTop: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  profilePhone: { color: colors.text, fontSize: typography.small },
  appearancePicker: { marginTop: 18, alignItems: "center", gap: 8 },
  appearanceLabel: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700" },
  appearanceOptions: {
    flexDirection: "row",
    padding: 4,
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  appearanceOption: { minWidth: 104, alignItems: "center", paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10 },
  appearanceOptionSelected: { backgroundColor: colors.ocean },
  appearanceOptionText: { color: colors.textMuted, fontWeight: "700", fontSize: typography.small },
  appearanceOptionTextSelected: { color: "#FFFFFF" },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  cardTitle: { color: colors.text, fontSize: typography.body, fontWeight: "800", marginBottom: 8 },
  cardRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6,
  },
  cardLabel: { color: colors.textMuted, fontSize: typography.small },
  cardValue: { color: colors.text, fontSize: typography.small, fontWeight: "700", flexShrink: 1, textAlign: "right" },
  logoutBtn: {
    marginTop: 6,
    backgroundColor: "#241018",
    borderWidth: 1,
    borderColor: colors.coral,
    borderRadius: 14,
    padding: 16,
    alignItems: "center",
  },
  logoutText: { color: colors.coral, fontWeight: "800", fontSize: typography.subtitle },
  surfTag: { color: colors.textMuted, fontSize: typography.tiny, textAlign: "center", marginTop: 20 },
});