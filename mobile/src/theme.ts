const DEFAULT_COLORS = {
  ocean: "#2E7D73",
  sky: "#78B5A7",
  sand: "#F2E6D2",
  sunset: "#B98B4B",
  coral: "#C9695B",
  foam: "#FFF9EF",
  deep: "#111C2B",
  muted: "#AAA296",
  green: "#56A57B",
  amber: "#C69B52",
  card: "#1B2938",
  border: "#40515A",
  text: "#FFF9EF",
  textMuted: "#B5AC9D",
};

const LIGHT_COLORS: typeof DEFAULT_COLORS = {
  ocean: "#21685F",
  sky: "#3D8277",
  sand: "#55635E",
  sunset: "#9B6C2B",
  coral: "#B34E43",
  foam: "#FCFAF5",
  deep: "#F2F4EF",
  muted: "#77766F",
  green: "#347A50",
  amber: "#93651F",
  card: "#FFFFFF",
  border: "#D8DED8",
  text: "#1C2A26",
  textMuted: "#5B6963",
};

export type AppearanceMode = "light" | "dark";

const cssColor = (name: keyof typeof DEFAULT_COLORS) =>
  `var(--vitify-${name}, ${DEFAULT_COLORS[name]})`;

export const colors = Object.fromEntries(
  Object.keys(DEFAULT_COLORS).map((name) => [name, cssColor(name as keyof typeof DEFAULT_COLORS)])
) as Record<keyof typeof DEFAULT_COLORS, string>;

export function applyAppearance(mode: AppearanceMode) {
  if (typeof document === "undefined") return;
  const palette = mode === "light" ? LIGHT_COLORS : DEFAULT_COLORS;
  Object.entries(palette).forEach(([name, value]) => {
    document.documentElement.style.setProperty(`--vitify-${name}`, value);
  });
  document.documentElement.dataset.appearance = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", palette.deep);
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