import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { API_URL } from "./config";

const DEFAULT_COLORS = {
  ocean: "#0066CC",
  sky: "#33AADD",
  sand: "#F5E6C8",
  sunset: "#FF6B35",
  coral: "#FF4444",
  foam: "#FFFFFF",
  deep: "#0A1628",
  muted: "#8899AA",
  green: "#22CC66",
  amber: "#FFAA00",
  card: "#1A2B3D",
  border: "#2A3B4D",
  text: "#FFFFFF",
  textMuted: "#8899AA",
};

type ThemePalette = Record<keyof typeof DEFAULT_COLORS, string>;
const activeColors: ThemePalette = { ...DEFAULT_COLORS };
const colorKeys = Object.keys(DEFAULT_COLORS) as Array<keyof ThemePalette>;
export const colors = {} as ThemePalette;

for (const key of colorKeys) {
  Object.defineProperty(colors, key, {
    enumerable: true,
    get: () => Platform.OS === "web"
      ? `var(--pb-${key}, ${DEFAULT_COLORS[key]})`
      : activeColors[key],
    set: (value: string) => { activeColors[key] = value; },
  });
}

export let appThemeDecoration = "🌊 · ☀️";
export let appThemeId = "ocean";
export let appThemeGreeting = "";
export let appThemeStickerId = "";
const APP_THEME_CACHE_KEY = "pb_app_theme_palette";
const themeListeners = new Set<() => void>();

export function subscribeToAppTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
}

function notifyThemeChanged() {
  themeListeners.forEach((listener) => listener());
}

function syncWebThemeColors() {
  if (typeof document === "undefined") return;
  for (const key of colorKeys) {
    document.documentElement.style.setProperty(`--pb-${key}`, activeColors[key]);
  }
}

function applyAppThemeColors(palette: unknown): boolean {
  if (!palette || typeof palette !== "object") return false;
  const values = palette as Record<string, unknown>;
  const next: Partial<typeof colors> = {};
  for (const key of colorKeys) {
    const value = values[key];
    if (typeof value !== "string" || !/^#[\da-f]{6}$/i.test(value)) return false;
    next[key] = value;
  }
  for (const key of colorKeys) activeColors[key] = next[key]!;
  syncWebThemeColors();
  return true;
}

function applyAppTheme(theme: unknown): boolean {
  if (!theme || typeof theme !== "object") return false;
  const data = theme as { themeId?: unknown; stickerId?: unknown; colors?: unknown; decoration?: unknown; greeting?: unknown };
  const previous = `${appThemeId}|${appThemeStickerId}|${appThemeDecoration}|${appThemeGreeting}|${colorKeys.map((key) => activeColors[key]).join("|")}`;
  if (!applyAppThemeColors(data.colors)) return false;
  appThemeId = typeof data.themeId === "string" ? data.themeId : "ocean";
  appThemeStickerId = typeof data.stickerId === "string" ? data.stickerId : "";
  appThemeDecoration = typeof data.decoration === "string" && data.decoration.length <= 48
    ? data.decoration
    : "🌊 · ☀️";
  appThemeGreeting = typeof data.greeting === "string" && data.greeting.length <= 80
    ? data.greeting
    : "";
  const current = `${appThemeId}|${appThemeStickerId}|${appThemeDecoration}|${appThemeGreeting}|${colorKeys.map((key) => activeColors[key]).join("|")}`;
  if (current !== previous) notifyThemeChanged();
  return true;
}

async function fetchAppTheme(): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch(`${API_URL}/api/app-theme`, { signal: controller.signal });
    if (!response.ok) throw new Error(`App theme request failed (${response.status})`);
    const data = await response.json();
    if (!applyAppTheme(data)) throw new Error("The server returned an invalid app theme.");
    try {
      await AsyncStorage.setItem(APP_THEME_CACHE_KEY, JSON.stringify(data));
    } catch (error) {
      console.warn("Could not cache the app theme for offline use.", error);
    }
    return true;
  } finally {
    clearTimeout(timeout);
  }
}

export async function refreshAppTheme(): Promise<boolean> {
  try {
    return await fetchAppTheme();
  } catch (error) {
    console.warn("Could not refresh the app theme; keeping the saved or current palette.", error);
    return false;
  }
}

export async function initializeAppTheme(): Promise<void> {
  try {
    const cached = await AsyncStorage.getItem(APP_THEME_CACHE_KEY);
    if (cached) {
      const saved = JSON.parse(cached);
      if (!applyAppTheme(saved)) {
        applyAppThemeColors(saved);
      }
    }
  } catch (error) {
    console.warn("Could not load the saved app theme; using the default palette.", error);
  }

  await refreshAppTheme();
}

export const typography = {
  title: 26,
  heading: 20,
  subtitle: 16,
  body: 14,
  small: 12,
  tiny: 11,
  bold: "800" as const,
  semibold: "600" as const,
  medium: "500" as const,
};

export const fmtFare = (n: number | null | undefined) =>
  n == null ? "—" : `FJ$${Number(n).toFixed(2)}`;

export function fmtKm(km: number | null | undefined): string {
  if (km == null) return "—";
  return km >= 10 ? `${km.toFixed(1)} km` : `${km.toFixed(2)} km`;
}

export function fmtDuration(min: number | null | undefined): string {
  if (min == null) return "—";
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

export function fmtWaitTimer(min: number | null | undefined): string {
  if (min == null || !Number.isFinite(min) || min < 0) return "—";
  const seconds = Math.floor(min * 60);
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

// Server timestamps are UTC ("YYYY-MM-DD HH:MM:SS" without a zone); show them in the device's local time.
export function parseServerDate(iso?: string | null): Date | null {
  if (!iso) return null;
  let s = String(iso).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) s = s.replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/.test(s)) s += "Z";
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

export function fmtDate(iso?: string | null): string {
  const d = parseServerDate(iso);
  return d ? d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
}

export function fmtTime(iso?: string | null): string {
  const d = parseServerDate(iso);
  return d ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
}
export function statusLabel(status: string): string {
  switch (status) {
    case "requested": return "Requested";
    case "scheduled": return "Booked";
    case "searching": return "Searching";
    case "accepted": return "Driver found";
    case "arrived": return "Driver arrived";
    case "in_progress": return "On trip";
    case "completed": return "Completed";
    case "cancelled": return "Cancelled";
    default: return status;
  }
}

export function statusColor(status: string): string {
  switch (status) {
    case "requested": return colors.sky;
    case "scheduled": return colors.amber;
    case "searching": return colors.sky;
    case "accepted": return colors.amber;
    case "arrived": return colors.green;
    case "in_progress": return colors.ocean;
    case "completed": return colors.green;
    case "cancelled": return colors.coral;
    default: return colors.muted;
  }
}