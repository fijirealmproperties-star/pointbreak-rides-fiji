import {
  isNewerApkUpdate,
  parseApkRelease,
  parseApkUpdateManifest,
  parseInstalledVersionCode,
  type ApkUpdate,
} from "./apkRelease";
import { isMeterActive } from "./meterActivity";
import { isAndroidApp, nativePlugin } from "./nativeBridge";

export type { ApkUpdate } from "./apkRelease";

let availableUpdate: ApkUpdate | null = null;
const listeners = new Set<(update: ApkUpdate | null) => void>();
const APK_UPDATE_MANIFEST_URL = (process.env.EXPO_PUBLIC_APK_UPDATE_MANIFEST_URL || "").trim();
const GITHUB_RELEASE_URL =
  "https://api.github.com/repos/fijirealmproperties-star/pointbreak-rides-fiji/releases/tags/apk-latest";

export function getAvailableApkUpdate(): ApkUpdate | null {
  return availableUpdate;
}

export function subscribeApkUpdate(listener: (update: ApkUpdate | null) => void): () => void {
  listeners.add(listener);
  listener(availableUpdate);
  return () => {
    listeners.delete(listener);
  };
}

function setAvailableApkUpdate(update: ApkUpdate | null) {
  availableUpdate = update;
  listeners.forEach((listener) => listener(update));
}

export async function checkForApkUpdate(): Promise<ApkUpdate | null> {
  if (!isAndroidApp()) throw new Error("APK updates are available only on Android.");
  if (isMeterActive()) throw new Error("Wait until the active meter trip has ended to check for app updates.");
  const app = nativePlugin("App");
  if (!app) throw new Error("App version information is unavailable in this app build.");
  const appInfo = await app.getInfo();
  const installedVersionCode = parseInstalledVersionCode(appInfo.build);
  if (!installedVersionCode) throw new Error("Could not read this app's installed version.");

  const http = nativePlugin("CapacitorHttp");
  if (!http) throw new Error("App update checking is unavailable in this app build.");

  const fetchJson = async (url: string, label: string) => {
    const response = await http.get({
      url,
      headers: {
        Accept: "application/json",
        "Cache-Control": "no-cache",
      },
      connectTimeout: 10000,
      readTimeout: 10000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`${label} returned ${response.status}.`);
    }
    if (typeof response.data !== "string") return response.data;
    try {
      return JSON.parse(response.data) as unknown;
    } catch {
      throw new Error(`${label} returned an unreadable update response.`);
    }
  };

  let manifestError = "";
  if (APK_UPDATE_MANIFEST_URL) {
    try {
      const manifest = await fetchJson(APK_UPDATE_MANIFEST_URL, "The app update manifest");
      const manifestUpdate = parseApkUpdateManifest(manifest, APK_UPDATE_MANIFEST_URL);
      if (!manifestUpdate) throw new Error("The app update manifest is missing valid version information.");
      if (isNewerApkUpdate(manifestUpdate, installedVersionCode)) {
        setAvailableApkUpdate(manifestUpdate);
        return manifestUpdate;
      }
    } catch (reason) {
      manifestError = reason instanceof Error ? reason.message : "The app update manifest could not be read.";
    }
  }

  let release: unknown;
  try {
    release = await fetchJson(GITHUB_RELEASE_URL, "GitHub");
  } catch (reason) {
    const githubError = reason instanceof Error ? reason.message : "GitHub could not be reached.";
    throw new Error(
      manifestError
        ? `Could not check for updates from the manifest (${manifestError}) or GitHub (${githubError}).`
        : `Could not check for updates (${githubError}).`
    );
  }
  const latest = parseApkRelease(release);
  if (!latest) throw new Error("The latest GitHub APK release is missing version information.");

  const update = isNewerApkUpdate(latest, installedVersionCode) ? latest : null;
  setAvailableApkUpdate(update);
  return update;
}

export async function installApkUpdate(url: string): Promise<void> {
  if (!isAndroidApp()) throw new Error("APK updates are available only on Android.");
  if (isMeterActive()) throw new Error("Wait until the active meter trip has ended to install an app update.");

  const filesystem = nativePlugin("Filesystem");
  if (!filesystem) throw new Error("App update downloads are unavailable in this app build.");
  const fileOpener = nativePlugin("FileOpener");
  if (!fileOpener) throw new Error("The Android installer could not be opened in this app build.");

  const path = "pointbreak-update.apk";
  await filesystem.downloadFile({ url, path, directory: "CACHE" });
  const { uri } = await filesystem.getUri({ path, directory: "CACHE" });
  await fileOpener.open({
    filePath: uri,
    contentType: "application/vnd.android.package-archive",
    openWithDefault: true,
  });
}
