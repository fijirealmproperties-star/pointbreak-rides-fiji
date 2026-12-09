const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

function load() {
  return loadModule("apkRelease");
}

function loadModule(name, dependencies = {}) {
  const filename = path.join(__dirname, "../src", `${name}.ts`);
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = module.paths;
  loaded.require = (id) => Object.hasOwn(dependencies, id) ? dependencies[id] : module.require(id);
  loaded._compile(compiled, filename);
  return loaded.exports;
}

function release(overrides = {}) {
  return {
    tag_name: "apk-latest",
    body: "Latest Vitify Rides Android APK.\n\nversionName: 3.8.4+19\nversionCode: 30823",
    assets: [{
      name: "pointbreak.apk",
      browser_download_url: "https://github.com/fijirealmproperties-star/pointbreak-rides-fiji/releases/download/apk-latest/pointbreak.apk",
    }],
    ...overrides,
  };
}

test("parses the published latest APK metadata and detects newer builds", () => {
  const { parseApkRelease, isNewerApkUpdate } = load();
  const update = parseApkRelease(release());
  assert.deepEqual(update, {
    versionCode: 30823,
    versionName: "3.8.4+19",
    downloadUrl: "https://github.com/fijirealmproperties-star/pointbreak-rides-fiji/releases/download/apk-latest/pointbreak.apk",
  });
  assert.equal(isNewerApkUpdate(update, 30804), true);
  assert.equal(isNewerApkUpdate(update, 30823), false);
  assert.equal(isNewerApkUpdate(update, 30824), false);
});

test("rejects releases without valid version metadata or the trusted APK asset", () => {
  const { parseApkRelease } = load();
  assert.equal(parseApkRelease(release({ body: "Latest APK" })), null);
  assert.equal(parseApkRelease(release({ tag_name: "other-tag" })), null);
  assert.equal(parseApkRelease(release({
    assets: [{ name: "pointbreak.apk", browser_download_url: "https://attacker.example/app.apk" }],
  })), null);
  assert.equal(parseApkRelease(release({
    body: "versionName: 3.8.4\nversionCode: 0",
  })), null);
});

test("parses the installed build code returned by the native Capacitor App plugin", () => {
  const { parseInstalledVersionCode } = load();
  assert.equal(parseInstalledVersionCode("30885"), 30885);
  assert.equal(parseInstalledVersionCode(30885), 30885);
  assert.equal(parseInstalledVersionCode(undefined), null);
  assert.equal(parseInstalledVersionCode(""), null);
  assert.equal(parseInstalledVersionCode("not-a-version"), null);
  assert.equal(parseInstalledVersionCode("0"), null);
});

test("checks updates against the installed build reported by Capacitor App", async (t) => {
  const original = globalThis.Capacitor;
  let infoCalls = 0;
  let requestCalls = 0;
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => "android",
    Plugins: {
      App: { getInfo: async () => { infoCalls++; return { build: "30885" }; } },
      CapacitorHttp: {
        get: async () => {
          requestCalls++;
          return { status: 200, data: release({ body: "versionName: 3.8.4+82\nversionCode: 30886" }) };
        },
      },
    },
  };
  t.after(() => { globalThis.Capacitor = original; });

  const apkRelease = loadModule("apkRelease");
  const nativeBridge = loadModule("nativeBridge");
  const apkUpdate = loadModule("apkUpdate", {
    "./apkRelease": apkRelease,
    "./nativeBridge": nativeBridge,
    "./meterActivity": { isMeterActive: () => false },
  });
  const update = await apkUpdate.checkForApkUpdate();
  assert.equal(infoCalls, 1);
  assert.equal(requestCalls, 1);
  assert.equal(update.versionCode, 30886);
});

test("reports an unreadable installed build before making the update request", async (t) => {
  const original = globalThis.Capacitor;
  let requestCalls = 0;
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => "android",
    Plugins: {
      App: { getInfo: async () => ({ build: "" }) },
      CapacitorHttp: { get: async () => { requestCalls++; return { status: 200, data: release() }; } },
    },
  };
  t.after(() => { globalThis.Capacitor = original; });

  const apkRelease = loadModule("apkRelease");
  const nativeBridge = loadModule("nativeBridge");
  const apkUpdate = loadModule("apkUpdate", {
    "./apkRelease": apkRelease,
    "./nativeBridge": nativeBridge,
    "./meterActivity": { isMeterActive: () => false },
  });
  await assert.rejects(apkUpdate.checkForApkUpdate(), /Could not read this app's installed version/);
  assert.equal(requestCalls, 0);
});
