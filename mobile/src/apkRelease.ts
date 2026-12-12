export type ApkUpdate = {
  versionCode: number;
  versionName: string;
  downloadUrl: string;
};

type GithubRelease = {
  tag_name?: unknown;
  body?: unknown;
  assets?: unknown;
};

type GithubAsset = {
  name?: unknown;
  browser_download_url?: unknown;
};

export function parseApkRelease(value: unknown): ApkUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const release = value as GithubRelease;
  if (release.tag_name !== "apk-latest" || typeof release.body !== "string" || !Array.isArray(release.assets)) {
    return null;
  }

  const versionCode = release.body.match(/versionCode:\s*(\d+)/i);
  const versionName = release.body.match(/versionName:\s*([0-9]+\.[0-9]+\.[0-9]+(?:\+[0-9]+)?)/i);
  const asset = release.assets.find((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    return (entry as GithubAsset).name === "pointbreak.apk";
  }) as GithubAsset | undefined;

  if (!versionCode || !versionName || typeof asset?.browser_download_url !== "string") return null;
  const code = Number(versionCode[1]);
  if (!Number.isSafeInteger(code) || code <= 0) return null;

  try {
    const url = new URL(asset.browser_download_url);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "github.com" ||
      url.pathname !== "/fijirealmproperties-star/pointbreak-rides-fiji/releases/download/apk-latest/pointbreak.apk"
    ) {
      return null;
    }
    return { versionCode: code, versionName: versionName[1], downloadUrl: url.href };
  } catch {
    return null;
  }
}

export function parseApkUpdateManifest(value: unknown, manifestUrl: string): ApkUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const manifest = value as Record<string, unknown>;
  if (
    typeof manifest.versionCode !== "number" ||
    !Number.isSafeInteger(manifest.versionCode) ||
    manifest.versionCode <= 0 ||
    typeof manifest.versionName !== "string" ||
    !/^[0-9]+\.[0-9]+\.[0-9]+(?:\+[0-9]+)?$/.test(manifest.versionName) ||
    typeof manifest.downloadUrl !== "string"
  ) {
    return null;
  }

  try {
    const source = new URL(manifestUrl);
    const download = new URL(manifest.downloadUrl, source);
    if (source.protocol !== "https:" || download.protocol !== "https:") return null;
    return {
      versionCode: manifest.versionCode,
      versionName: manifest.versionName,
      downloadUrl: download.href,
    };
  } catch {
    return null;
  }
}

export function isNewerApkUpdate(update: ApkUpdate, installedVersionCode: number): boolean {
  return Number.isSafeInteger(installedVersionCode) && update.versionCode > installedVersionCode;
}

export function parseInstalledVersionCode(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value.trim()))) {
    return null;
  }
  const versionCode = Number(value);
  return Number.isSafeInteger(versionCode) && versionCode > 0 ? versionCode : null;
}
