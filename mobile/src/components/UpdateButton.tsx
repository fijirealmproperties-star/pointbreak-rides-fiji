import { useEffect, useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { colors, typography } from "../theme";
import { applyUpdate, useUpdateAvailable } from "../updateState";
import { checkForApkUpdate, getAvailableApkUpdate, installApkUpdate, subscribeApkUpdate, type ApkUpdate } from "../apkUpdate";
import { isAndroidApp } from "../nativeBridge";

// Shows an Android release checker or the web app's update action in Profile.
export default function UpdateButton() {
  const available = useUpdateAvailable();
  const [apkUpdate, setApkUpdate] = useState<ApkUpdate | null>(getAvailableApkUpdate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => subscribeApkUpdate(setApkUpdate), []);

  if (Platform.OS !== "web") return null;

  if (isAndroidApp()) {
    return (
      <View>
        <TouchableOpacity style={styles.btn} onPress={async () => {
          setBusy(true);
          setError("");
          setStatus("");
          try {
            const update = apkUpdate ?? await checkForApkUpdate();
            if (!update) {
              setStatus("You have the latest version.");
              return;
            }
            setStatus(`Downloading version ${update.versionName}…`);
            await installApkUpdate(update.downloadUrl);
            setStatus("Android's installer is open. Confirm Install to finish updating.");
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not check or install the app update.");
          } finally {
            setBusy(false);
          }
        }} disabled={busy}>
          <Text style={styles.text}>{busy ? "Updating…" : apkUpdate ? "Update app" : "Check for app updates"}</Text>
        </TouchableOpacity>
        {status ? <Text style={styles.note}>{status}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    );
  }

  if (!available) return null;

  return (
    <View>
      <TouchableOpacity style={styles.btn} onPress={async () => {
        setBusy(true);
        setError("");
        try {
          await applyUpdate();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not apply the update. Please try again.");
          setBusy(false);
        }
      }} disabled={busy}>
        <Text style={styles.text}>{busy ? "Updating..." : "Update app"}</Text>
      </TouchableOpacity>
      <Text style={styles.note}>A new version is available. Tap to update and restart.</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { backgroundColor: colors.sunset, borderRadius: 12, paddingVertical: 14, alignItems: "center", marginTop: 12 },
  text: { color: "#14100c", fontWeight: "800", fontSize: typography.body },
  note: { color: colors.textMuted, fontSize: 12, textAlign: "center", marginTop: 6 },
  error: { color: colors.coral, fontSize: typography.body, textAlign: "center", marginTop: 6 },
});