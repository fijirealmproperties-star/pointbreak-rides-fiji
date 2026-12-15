const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const Module = require("node:module");
const ts = require("typescript");

function loadMeterActivity(nativeBridge) {
  const filename = path.join(__dirname, "../src/meterActivity.ts");
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = module.paths;
  loaded.require = (id) => id === "./nativeBridge" ? nativeBridge : module.require(id);
  loaded._compile(compiled, filename);
  return loaded.exports;
}

test("native ride meter starts, updates, and stops with active meter state", async (t) => {
  const calls = [];
  const plugin = {
    start: async (options) => { calls.push(["start", options]); },
    update: async (options) => { calls.push(["update", options]); },
    stop: async () => { calls.push(["stop"]); },
  };
  const meter = loadMeterActivity({
    isAndroidApp: () => true,
    nativePlugin: () => plugin,
  });
  const activityChanges = [];
  meter.subscribeMeterActivity((active) => activityChanges.push(active));

  meter.setMeterSnapshot({
    role: "Driver",
    fare: 6.25,
    distanceKm: 2.4,
    elapsedSeconds: 90,
  });
  meter.setMeterSnapshot({
    role: "Driver",
    fare: 6.43,
    distanceKm: 2.53,
    elapsedSeconds: 91,
    status: "Trip in progress",
  });
  meter.setMeterSnapshot(null);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(activityChanges, [false, true, false]);
  assert.equal(calls[0][0], "start");
  assert.deepEqual(calls[0][1], {
    role: "Driver",
    fare: 6.25,
    distanceKm: 2.4,
    elapsedSeconds: 90,
    status: "Trip in progress",
  });
  assert.equal(calls[1][0], "update");
  assert.equal(calls[1][1].fare, 6.43);
  assert.deepEqual(calls[2], ["stop"]);
});

test("Android build installer registers the native plugin and home-screen widget idempotently", (t) => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ride-meter-android-"));
  t.after(() => fs.rmSync(temporaryDirectory, { recursive: true, force: true }));
  const androidRoot = path.join(temporaryDirectory, "app", "src", "main");
  const javaRoot = path.join(androidRoot, "java", "fj", "pointbreak", "rides");
  fs.mkdirSync(javaRoot, { recursive: true });
  fs.writeFileSync(
    path.join(javaRoot, "MainActivity.java"),
    "package fj.pointbreak.rides;\nimport com.getcapacitor.BridgeActivity;\npublic class MainActivity extends BridgeActivity {\n}\n"
  );
  fs.writeFileSync(
    path.join(androidRoot, "AndroidManifest.xml"),
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application></application></manifest>\n'
  );

  const installer = path.join(__dirname, "../scripts/install-android-meter.js");
  const first = spawnSync(process.execPath, [installer, temporaryDirectory], { encoding: "utf8" });
  assert.equal(first.status, 0, first.stderr);
  const second = spawnSync(process.execPath, [installer, temporaryDirectory], { encoding: "utf8" });
  assert.equal(second.status, 0, second.stderr);

  const activity = fs.readFileSync(path.join(javaRoot, "MainActivity.java"), "utf8");
  const manifest = fs.readFileSync(path.join(androidRoot, "AndroidManifest.xml"), "utf8");
  assert.equal((activity.match(/registerPlugin\(RideMeterPlugin\.class\)/g) || []).length, 1);
  assert.equal((manifest.match(/android:name="\.RideMeterWidgetProvider"/g) || []).length, 1);
  assert.equal((manifest.match(/android.permission.POST_NOTIFICATIONS/g) || []).length, 1);
  assert.equal(fs.existsSync(path.join(javaRoot, "RideMeterPlugin.java")), true);
  assert.equal(fs.existsSync(path.join(androidRoot, "res", "layout", "ride_meter_widget.xml")), true);
});
