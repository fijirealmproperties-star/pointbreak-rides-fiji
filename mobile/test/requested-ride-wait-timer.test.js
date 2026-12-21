const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

function load(file, mocks = {}) {
  const filename = path.join(__dirname, "../src", file);
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = module.paths;
  loaded.require = (name) => Object.prototype.hasOwnProperty.call(mocks, name)
    ? mocks[name]
    : module.require(name);
  loaded._compile(compiled, filename);
  return loaded.exports;
}

function loadTheme() {
  return load("theme.ts", {
    "@react-native-async-storage/async-storage": {
      default: { getItem: async () => null, setItem: async () => {} },
    },
    "react-native": { Platform: { OS: "web" } },
    "./config": { API_URL: "http://localhost:3003" },
  });
}

test("waiting timer displays recorded minutes and seconds without rounding ahead", () => {
  const { fmtWaitTimer } = loadTheme();
  assert.equal(fmtWaitTimer(0), "00:00");
  assert.equal(fmtWaitTimer(30 / 60), "00:30");
  assert.equal(fmtWaitTimer(125 / 60), "02:05");
  assert.equal(fmtWaitTimer(3600 / 60), "60:00");
  assert.equal(fmtWaitTimer(null), "—");
  assert.equal(fmtWaitTimer(NaN), "—");
  assert.equal(fmtWaitTimer(-1), "—");
});

test("requested ride meter displays its recorded waiting time", () => {
  const theme = loadTheme();
  const { default: TaxiMeter } = load("components/TaxiMeter.tsx", {
    "../theme": theme,
    "../rideMeterDisplay": load("rideMeterDisplay.ts"),
    "react": { ...require("react"), useState: () => [0, () => {}], useEffect: () => {} },
    "react-native": {
      View: "View",
      Text: "Text",
      StyleSheet: { create: (styles) => styles },
    },
  });
  const element = TaxiMeter({ ride: {
    fare: 2.09, distance_km: 2.73, duration_min: 4,
    meter_distance_km: 0, meter_fare: 2.09, meter_wait_min: 0.5,
  } });
  const text = [];
  function collect(node) {
    if (typeof node === "string" || typeof node === "number") text.push(String(node));
    else if (Array.isArray(node)) node.forEach(collect);
    else if (node && node.props) collect(node.props.children);
  }
  collect(element);
  assert.ok(text.includes("WAITING TIME"));
  assert.ok(text.includes("00:30"));
});

test("requested ride meter labels the estimated timer and fare", () => {
  const { default: TaxiMeter } = load("components/TaxiMeter.tsx", {
    "../theme": loadTheme(),
    "../rideMeterDisplay": load("rideMeterDisplay.ts"),
    "react": { ...require("react"), useState: () => [4000, () => {}], useEffect: () => {} },
    "react-native": { View: "View", Text: "Text", StyleSheet: { create: (styles) => styles } },
  });
  const element = TaxiMeter({ ride: {
    fare: 2, distance_km: 1, duration_min: 4, meter_distance_km: 0,
    meter_fare: 2.18, meter_wait_min: 1, speed_kmh: 0, stopped_recv_at: 1000,
  } });
  const text = [];
  function collect(node) {
    if (typeof node === "string" || typeof node === "number") text.push(String(node));
    else if (Array.isArray(node)) node.forEach(collect);
    else if (node && node.props) collect(node.props.children);
  }
  collect(element);
  assert.ok(text.includes("01:03"));
  assert.ok(text.includes("FJ$2.19"));
  assert.ok(text.includes("Estimated between updates · final fare confirmed by server"));
});

test("rider meter shows the live waiting timer", () => {
  const { default: TaxiMeter } = load("components/TaxiMeter.tsx", {
    "../theme": loadTheme(),
    "../rideMeterDisplay": load("rideMeterDisplay.ts"),
    "react": { ...require("react"), useState: () => [0, () => {}], useEffect: () => {} },
    "react-native": { View: "View", Text: "Text", StyleSheet: { create: (styles) => styles } },
  });
  const element = TaxiMeter({ ride: {
    fare: 2, distance_km: 1, duration_min: 4, meter_distance_km: 0,
    meter_fare: 2, meter_wait_min: 1,
  } });
  const text = [];
  function collect(node) {
    if (typeof node === "string" || typeof node === "number") text.push(String(node));
    else if (Array.isArray(node)) node.forEach(collect);
    else if (node && node.props) collect(node.props.children);
  }
  collect(element);
  assert.ok(text.includes("WAITING TIME"));
  assert.ok(text.includes("01:00"));
});

test("ride meter displays elapsed trip time alongside the distance-based fare", () => {
  const { default: TaxiMeter } = load("components/TaxiMeter.tsx", {
    "../theme": loadTheme(),
    "../rideMeterDisplay": load("rideMeterDisplay.ts"),
    "react": { ...require("react"), useState: () => [0, () => {}], useEffect: () => {} },
    "react-native": { View: "View", Text: "Text", StyleSheet: { create: (styles) => styles } },
  });
  const element = TaxiMeter({ ride: {
    fare: 4.8, distance_km: 3.2, duration_min: 12,
    meter_distance_km: 2, meter_fare: 4.8, meter_wait_min: 5,
    meter_duration_min: 7,
  } });
  const text = [];
  function collect(node) {
    if (typeof node === "string" || typeof node === "number") text.push(String(node));
    else if (Array.isArray(node)) node.forEach(collect);
    else if (node && node.props) collect(node.props.children);
  }
  collect(element);
  assert.ok(text.includes("7 min"));
  assert.ok(text.includes("Elapsed"));
  assert.ok(text.includes("Fare uses distance travelled and waiting time: FJ$0.14 / 100 m · FJ$0.18 / min waiting"));
});

test("elapsed meter time runs from the server timestamp set when the pickup PIN is accepted", () => {
  const originalNow = Date.now;
  Date.now = () => Date.UTC(2026, 2, 5, 0, 2, 10);
  try {
    const { default: TaxiMeter } = load("components/TaxiMeter.tsx", {
      "../theme": loadTheme(),
      "../rideMeterDisplay": load("rideMeterDisplay.ts"),
      "react": { ...require("react"), useState: (initial) => [initial(), () => {}], useEffect: () => {} },
      "react-native": { View: "View", Text: "Text", StyleSheet: { create: (styles) => styles } },
    });
    const element = TaxiMeter({ ride: {
      fare: 2, distance_km: 1, duration_min: 4, meter_distance_km: 0,
      meter_fare: 2, meter_wait_min: 0, meter_duration_min: 0,
      meter_started_at: "2026-03-05 00:00:00",
    } });
    const text = [];
    function collect(node) {
      if (typeof node === "string" || typeof node === "number") text.push(String(node));
      else if (Array.isArray(node)) node.forEach(collect);
      else if (node && node.props) collect(node.props.children);
    }
    collect(element);
    assert.ok(text.includes("2 min"));
    assert.ok(text.includes("Elapsed"));
  } finally {
    Date.now = originalNow;
  }
});

test("stationary GPS fixes reach the ride meter without moving the map position", () => {
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let success;
  let stopped = false;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { geolocation: {
      watchPosition(onSuccess) { success = onSuccess; return 42; },
      clearWatch(id) { assert.equal(id, 42); stopped = true; },
    } },
  });

  try {
    const { watchCurrentLocation } = load("geo.ts", {
      "./nativeGps": { nativeGpsAvailable: () => false },
      "expo-location": {},
    });
    const positions = [];
    const stop = watchCurrentLocation((p) => positions.push(p), undefined, 250, true);
    success({ coords: { latitude: -17.8, longitude: 177.4, accuracy: 10, speed: 0 } });
    success({ coords: { latitude: -17.80001, longitude: 177.4, accuracy: 10, speed: 0 } });
    assert.equal(positions.length, 2);
    assert.equal(positions[1].lat, positions[0].lat);
    assert.equal(positions[1].speed, 0);
    stop();
    assert.equal(stopped, true);
  } finally {
    if (oldNavigator) Object.defineProperty(globalThis, "navigator", oldNavigator);
    else delete globalThis.navigator;
  }
});

test("driver ride GPS falls back to foreground location when native GPS fails", () => {
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let success;
  let stopped = false;
  const errors = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { geolocation: {
      watchPosition(onSuccess) { success = onSuccess; return 42; },
      clearWatch(id) { assert.equal(id, 42); stopped = true; },
    } },
  });

  try {
    const { watchCurrentLocation } = load("geo.ts", {
      "./nativeGps": {
        nativeGpsAvailable: () => true,
        startNativeWatch: async (_onFix, onError) => {
          onError("NOT_AUTHORIZED");
          throw new Error("Native GPS is unavailable");
        },
      },
      "expo-location": {},
    });
    const positions = [];
    const stop = watchCurrentLocation(
      (position) => positions.push(position),
      (error) => errors.push(error.message)
    );
    success({ coords: { latitude: -17.8, longitude: 177.4, accuracy: 10, speed: 0 } });
    assert.deepEqual(positions, [{ lat: -17.8, lng: 177.4, accuracy: 10, speed: 0 }]);
    assert.match(errors[0], /Switching to foreground location/);
    stop();
    assert.equal(stopped, true);
  } finally {
    if (oldNavigator) Object.defineProperty(globalThis, "navigator", oldNavigator);
    else delete globalThis.navigator;
  }
});

test("ride notification snapshot formats the same live meter for riders and drivers", () => {
  const { rideMeterSnapshot } = load("rideMeterNotification.ts", {
    "./nativeBridge": {},
    "./rideMeterDisplay": load("rideMeterDisplay.ts"),
    "./theme": loadTheme(),
    "react": { useEffect() {}, useRef: (current) => ({ current }) },
  });
  const ride = {
    status: "in_progress",
    fare: 2,
    distance_km: 3,
    meter_distance_km: 1.25,
    meter_fare: 4.5,
    meter_wait_min: 1,
    meter_duration_min: 3,
    meter_started_at: "2026-03-05 00:00:00",
    speed_kmh: 0,
    stopped_recv_at: Date.UTC(2026, 2, 5, 0, 0, 55),
  };
  const now = Date.UTC(2026, 2, 5, 0, 1, 0);

  assert.deepEqual(rideMeterSnapshot(ride, "driver", now), {
    role: "driver",
    status: "Trip in progress",
    fare: "FJ$4.51",
    waiting: "01:05",
    distance: "1.25 km",
    elapsed: "1 min",
  });
  assert.equal(rideMeterSnapshot(ride, "rider", now).role, "rider");
});

test("stationary visual updates are limited without suppressing movement or the five-second meter update", () => {
  const { skipFrequentStationaryUpdate } = load("geo.ts", {
    "./nativeGps": { nativeGpsAvailable: () => false },
    "expo-location": {},
  });
  const last = { lat: -17.8, lng: 177.4, at: 1000 };
  const still = { lat: -17.8, lng: 177.4, accuracy: 10, speed: 0 };
  assert.equal(skipFrequentStationaryUpdate(still, null, 2000), false);
  assert.equal(skipFrequentStationaryUpdate(still, last, 2000), true);
  assert.equal(skipFrequentStationaryUpdate(still, last, 6000), false);
  assert.equal(skipFrequentStationaryUpdate({ ...still, speed: 5 }, last, 2000), false);
  assert.equal(skipFrequentStationaryUpdate({ ...still, lat: -17.799 }, last, 2000), false);
  assert.equal(skipFrequentStationaryUpdate({ ...still, speed: null }, last, 2000), false);
});
