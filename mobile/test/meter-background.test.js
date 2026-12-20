const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

function load(name, dependencies) {
  const filename = path.join(__dirname, "../src", name + ".ts");
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = module.paths;
  loaded.require = (id) => Object.hasOwn(dependencies, id) ? dependencies[id] : module.require(id);
  loaded._compile(compiled, filename);
  return loaded.exports;
}

test("meters only charge waiting time while the last GPS fix is fresh", () => {
  const { chargeableWaitingSeconds, isMeterGpsFresh } = load("meterTiming", {});

  assert.equal(chargeableWaitingSeconds(9000, 0, 0, 10000, 0, 15), 0);
  assert.equal(chargeableWaitingSeconds(9000, 0, 3999, 10000, 0, 15), 0);
  assert.equal(isMeterGpsFresh(4000, 10000), true);
  assert.equal(chargeableWaitingSeconds(9000, 0, 4000, 10000, 0, 15), 1);
  assert.equal(chargeableWaitingSeconds(9000, 9900, 9999, 10000, 0, 15), 0.1);
  assert.equal(chargeableWaitingSeconds(9000, 0, 4000, 10000, 15.01, 15), 0);
  assert.equal(isMeterGpsFresh(11000, 10000), false);
});

test("active meter state notifies and releases subscribers", () => {
  const { isMeterActive, setMeterActive, subscribeMeterActivity } = load("meterActivity", {});
  const changes = [];
  const unsubscribe = subscribeMeterActivity((active) => changes.push(active));

  setMeterActive(true);
  assert.equal(isMeterActive(), true);
  unsubscribe();
  setMeterActive(false);
  setMeterActive(true);

  assert.deepEqual(changes, [false, true]);
});

test("a silent native GPS watcher is retained instead of switching to browser GPS", async (t) => {
  const savedSetInterval = globalThis.setInterval;
  const savedClearInterval = globalThis.clearInterval;
  const savedDateNow = Date.now;
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const savedDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const intervals = [];
  let nativeStarts = 0;
  let nativeFixListener;
  let browserStarts = 0;
  let appStateListener;
  let now = savedDateNow();

  t.after(() => {
    globalThis.setInterval = savedSetInterval;
    globalThis.clearInterval = savedClearInterval;
    Date.now = savedDateNow;
    if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
    else delete globalThis.navigator;
    if (savedDocument) Object.defineProperty(globalThis, "document", savedDocument);
    else delete globalThis.document;
  });

  globalThis.setInterval = (callback) => {
    intervals.push(callback);
    return 1;
  };
  globalThis.clearInterval = () => {};
  Date.now = () => now;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { geolocation: { watchPosition() { browserStarts++; return 1; }, clearWatch() {} } },
  });
  Object.defineProperty(globalThis, "document", { configurable: true, value: undefined });

  const nativeGps = {
    nativeGpsAvailable: () => true,
    startNativeWatch: async (onFix) => {
      nativeStarts++;
      nativeFixListener = onFix;
      return () => {};
    },
  };
  const { startMeterGps } = load("meterGps", {
    "expo-location": {},
    "react-native": {
      AppState: {
        addEventListener: (_event, listener) => {
          appStateListener = listener;
          return { remove() {} };
        },
      },
    },
    "./nativeBridge": { nativePlugin: () => null },
    "./nativeGps": nativeGps,
  });
  const problems = [];
  let deliveredFix;
  const stop = startMeterGps((fix) => { deliveredFix = fix; }, (problem) => problems.push(problem));
  t.after(stop);

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(nativeStarts, 1);
  assert.equal(typeof appStateListener, "function");
  nativeFixListener({
    latitude: -17,
    longitude: 177,
    accuracy: 5,
    speed: 2,
    time: now,
    heading: 90,
    bearing: 90,
  });
  assert.equal(deliveredFix.heading, 90);
  assert.equal(deliveredFix.bearing, 90);

  now += 11000;
  intervals[0]();

  assert.deepEqual(problems, ["unavailable"]);
  assert.equal(nativeStarts, 1);
  assert.equal(browserStarts, 0);
});

test("resuming the app reattaches the native GPS watcher and coalesces lifecycle signals", async (t) => {
  const savedSetInterval = globalThis.setInterval;
  const savedClearInterval = globalThis.clearInterval;
  const savedDateNow = Date.now;
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const savedDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const documentListeners = {};
  const startResolvers = [];
  let nativeStarts = 0;
  let stoppedWatchers = 0;
  let appStateListener;
  let capacitorListener;
  let now = savedDateNow();

  t.after(() => {
    globalThis.setInterval = savedSetInterval;
    globalThis.clearInterval = savedClearInterval;
    Date.now = savedDateNow;
    if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
    else delete globalThis.navigator;
    if (savedDocument) Object.defineProperty(globalThis, "document", savedDocument);
    else delete globalThis.document;
  });

  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};
  Date.now = () => now;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: undefined });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      visibilityState: "visible",
      addEventListener: (event, listener) => { documentListeners[event] = listener; },
      removeEventListener: () => {},
    },
  });

  const { startMeterGps } = load("meterGps", {
    "expo-location": {},
    "react-native": {
      AppState: {
        addEventListener: (_event, listener) => {
          appStateListener = listener;
          return { remove() {} };
        },
      },
    },
    "./nativeBridge": {
      nativePlugin: () => ({
        addListener: (_event, listener) => {
          capacitorListener = listener;
          return { remove: async () => {} };
        },
      }),
    },
    "./nativeGps": {
      nativeGpsAvailable: () => true,
      startNativeWatch: async () => {
        nativeStarts++;
        return new Promise((resolve) => startResolvers.push(() => resolve(() => { stoppedWatchers++; })));
      },
    },
  });
  const stop = startMeterGps(() => {}, () => {});
  t.after(stop);

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(nativeStarts, 1);
  assert.equal(typeof capacitorListener, "function");

  capacitorListener({ isActive: true });
  appStateListener("active");
  documentListeners.visibilitychange();
  assert.equal(nativeStarts, 1);

  startResolvers[0]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(nativeStarts, 2);
  startResolvers[1]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stoppedWatchers, 1);

  now += 5000;
  capacitorListener({ isActive: true });
  appStateListener("active");
  documentListeners.visibilitychange();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(nativeStarts, 3);
  startResolvers[2]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stoppedWatchers, 2);
});
