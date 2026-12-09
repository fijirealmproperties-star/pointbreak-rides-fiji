const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

function load() {
  const filename = path.join(__dirname, "../src/apkRelease.ts");
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = module.paths;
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
