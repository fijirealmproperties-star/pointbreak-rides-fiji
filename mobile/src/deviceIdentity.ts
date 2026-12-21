import AsyncStorage from "@react-native-async-storage/async-storage";
import { isNativeApp, nativePlugin } from "./nativeBridge";

const DEVICE_ID_KEY = "pb_device_id";
let deviceIdPromise: Promise<string> | null = null;

function createWebDeviceId(): string {
  const cryptoApi = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return `web:${cryptoApi.randomUUID()}`;
  return `web:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
}

async function loadDeviceId(): Promise<string> {
  const devicePlugin = nativePlugin("Device");
  if (devicePlugin) {
    const result = await devicePlugin.getId();
    const identifier = String(result.identifier || "").trim();
    if (!identifier) throw new Error("Could not read this device's stable identifier. Please update the app.");
    return `native:${identifier}`;
  }
  if (isNativeApp()) {
    throw new Error("This app version cannot identify this device. Please install the latest update.");
  }

  let identifier = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!identifier) {
    identifier = createWebDeviceId();
    await AsyncStorage.setItem(DEVICE_ID_KEY, identifier);
  }
  return identifier;
}

export function getDeviceId(): Promise<string> {
  if (!deviceIdPromise) {
    deviceIdPromise = loadDeviceId().catch((error) => {
      deviceIdPromise = null;
      throw error;
    });
  }
  return deviceIdPromise;
}
