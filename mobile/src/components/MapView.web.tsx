import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet, ViewStyle, TouchableOpacity, Text } from "react-native";
import L from "leaflet";
import type { Map as MapLibreMap } from "maplibre-gl";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "@maplibre/maplibre-gl-leaflet";
import { colors, type AppearanceMode } from "../theme";
import {
  MapMarker,
  MapPoint,
  MapVehicle,
  MAP_STYLE_URL,
  DARK_MAP_STYLE_URL,
  USE_VECTOR_BASEMAP,
  rasterBasemapOptions,
  highlightDarkRoads,
  setVectorMapAppearance,
  ROUTE_COLOR,
  ROUTE_CASING,
  ROUTE_SHADOW,
  markerPinHtml,
  vehicleHtml,
  mapStateFromProps,
  MapState,
} from "./mapShared";

export type { MapMarker, MapPoint, MapVehicle };
export { project, toLeafletZoom } from "./mapShared";

type Props = {
  appearance: AppearanceMode;
  center: { lat: number; lng: number };
  zoom?: number;
  markers?: MapMarker[];
  route?: MapPoint[];
  vehicle?: MapVehicle;
  vehicleAngle?: number;
  style?: ViewStyle;
  onMapClick?: (p: MapPoint) => void;
  recenterToken?: number;
  locateBottom?: number;
  onLocated?: (p: { lat: number; lng: number; accuracy: number }) => void;
};

type LayerBundle = {
  markers: L.LayerGroup;
  routes: L.LayerGroup;
  vehicles: L.LayerGroup;
};

type MapRuntime = {
  map: L.Map;
  layers: LayerBundle;
  basemap: L.Layer;
  vectorMap: MapLibreMap | null;
  darkMode: boolean;
  move(fn: () => void): void;
  lastCenter: { lat: number; lng: number } | null;
  lastToken: number | null;
  userMoved: boolean;
  routeSig: string | null;
  markerSig: string | null;
  vehicleMarker: L.Marker | null;
  vehicleAngle: number | null;
  vehicleIcon?: string;
  needsFit: boolean;
  pinZoom: number | null;
};

let mapSeq = 0;

function initLeaflet(
  el: HTMLDivElement,
  clickRef: { current?: (p: MapPoint) => void } | undefined,
  darkMode: boolean
): MapRuntime {
  const map = L.map(el, {
    zoomControl: false,
    attributionControl: true,
    scrollWheelZoom: true,
  });
  let vectorMap: MapLibreMap | null = null;
  const createBasemap = (isDark: boolean) => {
    const rasterBasemap = () => {
      const options = rasterBasemapOptions(isDark);
      const layer = L.tileLayer(options.urlTemplate, {
        maxZoom: 19,
        attribution: options.attribution,
      }).addTo(map);
      const container = layer.getContainer();
      if (container) container.style.filter = options.filter;
      return layer;
    };

    if (USE_VECTOR_BASEMAP) {
      try {
        const layer = L.maplibreGL({ style: isDark ? DARK_MAP_STYLE_URL : MAP_STYLE_URL }).addTo(map);
        vectorMap = layer.getMaplibreMap();
        if (isDark) highlightDarkRoads(vectorMap);
        return layer;
      } catch {
        vectorMap = null;
        // No WebGL (old browser, software rendering disabled) — use raster.
        return rasterBasemap();
      }
    }
    return rasterBasemap();
  };
  const basemap = createBasemap(darkMode);
  map.setView([-18.1416, 178.4419], 12);
  const layers: LayerBundle = {
    markers: L.layerGroup().addTo(map),
    routes: L.layerGroup().addTo(map),
    vehicles: L.layerGroup().addTo(map),
  };

  let programmatic = false;
  const rt: MapRuntime = {
    map,
    layers,
    basemap,
    vectorMap,
    darkMode,
    lastCenter: null,
    lastToken: null,
    userMoved: false,
    routeSig: null,
    markerSig: null,
    vehicleMarker: null,
    vehicleAngle: null,
    needsFit: false,
    pinZoom: null,
    move(fn) {
      programmatic = true;
      fn();
    },
  };
  map.on("movestart", () => {
    if (!programmatic) rt.userMoved = true;
  });
  map.on("moveend", () => {
    programmatic = false;
  });
  map.on("click", (e: L.LeafletMouseEvent) => {
    if (clickRef && clickRef.current) {
      clickRef.current({
        lat: +e.latlng.lat.toFixed(6),
        lng: +e.latlng.lng.toFixed(6),
      });
    }
  });
  return rt;
}

function updateBasemap(rt: MapRuntime, darkMode: boolean) {
  if (rt.darkMode === darkMode) return;
  const styleUrl = darkMode ? DARK_MAP_STYLE_URL : MAP_STYLE_URL;
  if (USE_VECTOR_BASEMAP && rt.vectorMap) {
    try {
      setVectorMapAppearance(rt.vectorMap, darkMode);
      rt.darkMode = darkMode;
      return;
    } catch (error) {
      console.error("Could not switch vector map appearance; using raster tiles.", error);
      rt.vectorMap = null;
    }
  }
  rt.map.removeLayer(rt.basemap);
  if (USE_VECTOR_BASEMAP) {
    try {
      const layer = L.maplibreGL({ style: styleUrl }).addTo(rt.map);
      rt.basemap = layer;
      rt.vectorMap = layer.getMaplibreMap();
      if (darkMode) highlightDarkRoads(rt.vectorMap);
      rt.darkMode = darkMode;
      return;
    } catch {
      rt.vectorMap = null;
    }
  }
  const options = rasterBasemapOptions(darkMode);
  const layer = L.tileLayer(options.urlTemplate, {
    maxZoom: 19,
    attribution: options.attribution,
  }).addTo(rt.map);
  rt.basemap = layer;
  const container = layer.getContainer();
  if (container) container.style.filter = options.filter;
  rt.vectorMap = null;
  rt.darkMode = darkMode;
}

function applyState(rt: MapRuntime, s: MapState) {
  const { map, layers } = rt;
  map.getContainer().style.cursor = s.pinMode ? "crosshair" : "";

  const routePts = s.route && s.route.length >= 2 ? s.route : null;

  // Route geometry only changes occasionally — rebuild only when it does.
  const routeSig = routePts
    ? routePts.map((p) => `${p.lat},${p.lng}`).join("|")
    : "none";
  if (routeSig !== rt.routeSig) {
    layers.routes.clearLayers();
    if (routePts) {
      const pts = routePts.map((p) => [p.lat, p.lng] as [number, number]);
      L.polyline(pts, { color: ROUTE_SHADOW, weight: 14, opacity: 0.5, lineJoin: "round", lineCap: "round" }).addTo(layers.routes);
      L.polyline(pts, { color: ROUTE_CASING, weight: 10, opacity: 1, lineJoin: "round", lineCap: "round" }).addTo(layers.routes);
      L.polyline(pts, { color: ROUTE_COLOR, weight: 6, opacity: 1, lineJoin: "round", lineCap: "round" }).addTo(layers.routes);
    }
    rt.routeSig = routeSig;
    rt.needsFit = true;
  }

  // Static markers — rebuild only when the set changes.
  const markerSig = (s.markers || [])
    .map((m) => `${m.id}:${m.lat},${m.lng}:${m.color}:${m.label || ""}:${m.icon || ""}`)
    .join("|");
  if (markerSig !== rt.markerSig) {
    layers.markers.clearLayers();
    (s.markers || []).forEach((m) => {
      const color = m.color || "#2E7D73";
      L.marker([m.lat, m.lng], {
        icon: L.divIcon({
          className: "",
          html: markerPinHtml(color, m.label, m.icon),
          iconSize: [28, 40],
          iconAnchor: m.icon ? [14, 16] : [14, 30],
        }),
        interactive: false,
      }).addTo(layers.markers);
    });
    rt.markerSig = markerSig;
  }

  // Vehicle — reuse a single marker and just move/rotate it each update.
  if (s.vehicle) {
    const ang = (s.vehicle.angle || s.vehicleAngle || 0) % 360;
    if (rt.vehicleMarker && rt.vehicleIcon !== s.vehicle.icon) {
      rt.vehicleMarker.remove();
      rt.vehicleMarker = null;
    }
    if (!rt.vehicleMarker) {
      rt.vehicleIcon = s.vehicle.icon;
      const color = s.vehicle.color || "#B98B4B";
      rt.vehicleMarker = L.marker([s.vehicle.lat, s.vehicle.lng], {
        icon: L.divIcon({
          className: "",
          html: vehicleHtml(color, ang, s.vehicle.icon),
          iconSize: [32, 40],
          iconAnchor: [16, 20],
        }),
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(layers.vehicles);
      rt.vehicleAngle = ang;
    } else {
      rt.vehicleMarker.setLatLng([s.vehicle.lat, s.vehicle.lng]);
      if (ang !== rt.vehicleAngle) {
        const el = rt.vehicleMarker.getElement();
        const inner = el && (el.querySelector(".pb-veh") as HTMLElement | null);
        if (inner) inner.style.transform = `rotate(${ang}deg)`;
        rt.vehicleAngle = ang;
      }
    }
  } else if (rt.vehicleMarker) {
    layers.vehicles.removeLayer(rt.vehicleMarker);
    rt.vehicleMarker = null;
    rt.vehicleAngle = null;
  }

  const fitToRoute = () => {
    if (!routePts) return;
    const pts = routePts.map((p) => [p.lat, p.lng] as [number, number]);
    const bounds = L.latLngBounds(pts);
    if (s.vehicle) bounds.extend([s.vehicle.lat, s.vehicle.lng]);
    rt.move(() => map.fitBounds(bounds, { padding: [36, 36] }));
  };

  // Pin-dropping needs a street-level view of wherever the rider is looking.
  // Only change zoom — never fight their pan — and suppress any pending fit.
  if (!s.pinMode) rt.pinZoom = null;
  if (s.pinMode) {
    if (rt.pinZoom !== s.zoom) {
      rt.move(() => map.setZoom(s.zoom, { animate: false }));
      rt.pinZoom = s.zoom;
    }
    rt.needsFit = false;
    const c = map.getCenter();
    rt.lastCenter = { lat: c.lat, lng: c.lng };
    rt.lastToken = s.recenterToken;
  } else if (rt.needsFit && routePts) {
    fitToRoute();
    rt.needsFit = false;
    rt.lastCenter = { ...s.center };
    rt.lastToken = s.recenterToken;
  } else if (s.center) {
    const tokenChanged = rt.lastToken !== s.recenterToken;
    const centerChanged =
      !rt.lastCenter ||
      Math.abs(rt.lastCenter.lat - s.center.lat) > 0.00001 ||
      Math.abs(rt.lastCenter.lng - s.center.lng) > 0.00001;
    if (tokenChanged && routePts) {
      fitToRoute();
      rt.lastCenter = { ...s.center };
    } else if (routePts) {
      if (centerChanged && !rt.userMoved) {
        const c = s.center;
        rt.move(() => map.panTo([c.lat, c.lng], { animate: false }));
        rt.lastCenter = { ...s.center };
      }
    } else if (tokenChanged || centerChanged || !rt.userMoved) {
      const c = s.center;
      rt.move(() => map.setView([c.lat, c.lng], s.zoom, { animate: false }));
      rt.lastCenter = { lat: c.lat, lng: c.lng };
    }
    rt.lastToken = s.recenterToken;
  }
}

export default function MapView({
  appearance,
  center,
  zoom = 0.04,
  markers = [],
  route,
  vehicle,
  vehicleAngle,
  style,
  onMapClick,
  recenterToken,
  onLocated,
  locateBottom = 12,
}: Props) {
  const [domId] = useState(() => `pb-map-${++mapSeq}`);
  const darkMode = appearance === "dark";
  const darkModeRef = useRef(darkMode);
  darkModeRef.current = darkMode;
  const bundleRef = useRef<MapRuntime | null>(null);
  const clickRef = useRef(onMapClick);
  clickRef.current = onMapClick;
  const [_, force] = useState(0);

  useEffect(() => {
    let raf = 0;
    let resizeRaf = 0;
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let observedElement: HTMLDivElement | null = null;

    const invalidateSize = () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        bundleRef.current?.map.invalidateSize({ pan: false, animate: false });
      });
    };

    // Try immediately: by the time effects run the container is already laid
    // out. Fall back to animation frames only if it still has no size (e.g. it
    // mounts inside a hidden tab, where rAF may be throttled).
    const start = (): boolean => {
      if (cancelled) return true;
      const el = document.getElementById(domId) as HTMLDivElement | null;
      if (!el || el.clientWidth === 0 || el.clientHeight === 0) return false;
      try {
        bundleRef.current = initLeaflet(el, clickRef, darkModeRef.current);
        observedElement = el;
        if (typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(invalidateSize);
          resizeObserver.observe(el);
        } else {
          window.addEventListener("resize", invalidateSize);
        }
        force((n) => n + 1);
      } catch (err) {
        // WebGL unavailable / style failed to load — keep the app usable.
        console.error("Map initialisation failed", err);
      }
      return true;
    };

    if (!start()) {
      const tick = () => {
        if (!start()) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(resizeRaf);
      resizeObserver?.disconnect();
      if (!resizeObserver && observedElement) {
        window.removeEventListener("resize", invalidateSize);
      }
      if (bundleRef.current) {
        bundleRef.current.map.remove();
        bundleRef.current = null;
      }
    };
  }, [domId]);

  useEffect(() => {
    if (bundleRef.current) updateBasemap(bundleRef.current, darkMode);
  }, [darkMode]);

  const payload = useMemo(
    () => mapStateFromProps({ center, zoom, markers, route, vehicle, vehicleAngle, pinMode: !!onMapClick, recenterToken }),
    [center, zoom, markers, route, vehicle, vehicleAngle, !!onMapClick, recenterToken]
  );

  useEffect(() => {
    if (bundleRef.current) applyState(bundleRef.current, payload);
  }, [payload, bundleRef.current]);

  const [locating, setLocating] = useState(false);
  const onLocatedRef = useRef(onLocated);
  onLocatedRef.current = onLocated;
  const meRef = useRef<L.Layer | null>(null);

  // Sample GPS for a few seconds and keep the most accurate fix; a single
  // reading is often a coarse network guess that jumps around.
  function locateMe() {
    const rt = bundleRef.current;
    if (!rt || !navigator.geolocation || locating) return;
    setLocating(true);
    let best: GeolocationCoordinates | null = null;
    let done = false;
    let watchId = 0;
    const finish = () => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(watchId);
      clearTimeout(timer);
      setLocating(false);
      if (!best) return;
      const { latitude, longitude, accuracy } = best;
      rt.userMoved = true;
      rt.move(() => rt.map.setView([latitude, longitude], Math.max(rt.map.getZoom(), 16), { animate: true }));
      if (meRef.current) rt.map.removeLayer(meRef.current);
      meRef.current = L.layerGroup([
        L.circle([latitude, longitude], { radius: Math.min(accuracy, 200), color: "#2E7D73", weight: 1, fillOpacity: 0.12 }),
        L.circleMarker([latitude, longitude], { radius: 7, color: "#FFF9EF", weight: 2, fillColor: "#2E7D73", fillOpacity: 1 }),
      ]).addTo(rt.map);
      onLocatedRef.current?.({ lat: latitude, lng: longitude, accuracy });
    };
    const timer = setTimeout(finish, 6000);
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!best || pos.coords.accuracy < best.accuracy) best = pos.coords;
        if (best.accuracy <= 20) finish();
      },
      () => finish(),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }
  return (
    <View style={[styles.container, style]}>
      <View nativeID={domId} style={StyleSheet.absoluteFill} />
      <TouchableOpacity style={[styles.locateBtn, { bottom: locateBottom }]} onPress={locateMe} accessibilityLabel="Centre on my location">
        <Text style={styles.locateIcon}>{locating ? "…" : "➤"}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  locateBtn: {
    position: "absolute",
    right: 12,

    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  locateIcon: { fontSize: 22, color: "#2E7D73", fontWeight: "800" },
  container: {
    backgroundColor: colors.deep,
    width: "100%",
    flex: 1,
  },
});
