import { isNewerApkUpdate, parseApkRelease, parseInstalledVersionCode, type ApkUpdate } from "./apkRelease";
import { isMeterActive } from "./meterActivity";
import { isAndroidApp, nativePlugin } from "./nativeBridge";

export type { ApkUpdate } from "./apkRelease";

let availableUpdate: ApkUpdate | null = null;
const listeners = new Set<(update: ApkUpdate | null) => void>();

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

  const response = await http.get({
    url: "https://api.github.com/repos/fijirealmproperties-star/pointbreak-rides-fiji/releases/tags/apk-latest",
    headers: {
      Accept: "application/vnd.github+json",
      "Cache-Control": "no-cache",
    },
    connectTimeout: 10000,
    readTimeout: 10000,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Could not check for updates (GitHub returned ${response.status}).`);
  }

  let release = response.data;
  if (typeof release === "string") {
    try {
      release = JSON.parse(release);
    } catch {
      throw new Error("GitHub returned an unreadable update response.");
    }
  }
  const latest = parseApkRelease(release);
  if (!latest) throw new Error("The latest APK release is missing version information.");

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
