import { registerPlugin } from "@capacitor/core";

export type PluginListener = { remove(): Promise<void> };

export type PushPlugin = {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  addListener(event: string, callback: (value: { value?: string; error?: string }) => void): PluginListener | Promise<PluginListener>;
  register(): Promise<void>;
};

export type LocalNotificationsPlugin = {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  schedule(options: { notifications: { id: number; title: string; body: string; smallIcon: string }[] }): Promise<unknown>;
};

export type BackgroundGeolocationPlugin = {
  addWatcher(options: {
    backgroundTitle: string;
    backgroundMessage: string;
    requestPermissions: boolean;
    stale: boolean;
    distanceFilter: number;
  }, callback: (location: unknown, error: { code?: string } | null) => void): Promise<string>;
  removeWatcher(options: { id: string }): Promise<void>;
};

export type NativeHttpPlugin = {
  get(options: {
    url: string;
    headers?: Record<string, string>;
    connectTimeout?: number;
    readTimeout?: number;
  }): Promise<{ data: unknown; status: number }>;
};

export type AppPlugin = {
  getInfo(): Promise<{ build?: string; version?: string }>;
  addListener(event: "appStateChange", callback: (state: { isActive: boolean }) => void): PluginListener | Promise<PluginListener>;
};

export type DevicePlugin = {
  getId(): Promise<{ identifier: string }>;
};

export type FilesystemPlugin = {
  downloadFile(options: { url: string; path: string; directory: "CACHE" }): Promise<{ path: string }>;
  getUri(options: { path: string; directory: "CACHE" }): Promise<{ uri: string }>;
};

export type FileOpenerPlugin = {
  open(options: { filePath: string; contentType: string; openWithDefault: boolean }): Promise<void>;
};

export type RideMeterPlugin = {
  updateRideMeter(snapshot: {
    role: "rider" | "driver";
    status: string;
    fare: string;
    waiting: string;
    distance: string;
    elapsed: string;
  }): Promise<void>;
  clearRideMeter(): Promise<void>;
};

type NativePlugins = {
  PushNotifications: PushPlugin;
  LocalNotifications: LocalNotificationsPlugin;
  BackgroundGeolocation: BackgroundGeolocationPlugin;
  CapacitorHttp: NativeHttpPlugin;
  App: AppPlugin;
  Device: DevicePlugin;
  Filesystem: FilesystemPlugin;
  FileOpener: FileOpenerPlugin;
  RideMeter: RideMeterPlugin;
};

const RideMeterProxy = registerPlugin<RideMeterPlugin>("RideMeter");
const BackgroundGeolocationProxy = registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation");

type CapacitorBridge = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  isPluginAvailable?: (name: string) => boolean;
  Plugins?: Partial<NativePlugins>;
};

function bridge(): CapacitorBridge | undefined {
  return (globalThis as typeof globalThis & { Capacitor?: CapacitorBridge }).Capacitor;
}

export function isNativeApp(): boolean {
  return bridge()?.isNativePlatform?.() === true;
}

export function isAndroidApp(): boolean {
  const cap = bridge();
  return cap?.isNativePlatform?.() === true && cap.getPlatform?.() === "android";
}

export function nativePlugin<K extends keyof NativePlugins>(name: K): NativePlugins[K] | null {
  const cap = bridge();
  if (!cap?.isNativePlatform?.()) return null;
  if (name === "RideMeter") {
    return (cap.getPlatform?.() === "android" ? RideMeterProxy : null) as NativePlugins[K] | null;
  }
  if (name === "BackgroundGeolocation" && cap.isPluginAvailable?.(name)) {
    return BackgroundGeolocationProxy as NativePlugins[K];
  }
  return cap.Plugins?.[name] ?? null;
}
