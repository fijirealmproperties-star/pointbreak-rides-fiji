const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.join(__dirname, "../src/meterPosition.ts");
const source = fs.readFileSync(filename, "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = module.paths;
loaded._compile(compiled, filename);
const { distanceWithForwardOffset, projectForward } = loaded.exports;

const distanceM = (a, b) => {
  const radians = (degrees) => degrees * Math.PI / 180;
  const p1 = radians(a.latitude);
  const p2 = radians(b.latitude);
  const dp = p2 - p1;
  const dl = radians(b.longitude - a.longitude);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 6371e3 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

test("projects a coordinate one metre forward using its bearing", () => {
  const origin = { latitude: -17.8, longitude: 177.4, accuracy: 5 };
  const north = projectForward(origin, 0);
  const east = projectForward(origin, 90);

  assert.ok(Math.abs(distanceM(origin, north) - 1) < 0.001);
  assert.ok(north.latitude > origin.latitude);
  assert.ok(east.longitude > origin.longitude);
});

test("forward offsets preserve a straight-line interval when direction is inferred", () => {
  const from = { latitude: -17.8, longitude: 177.4, accuracy: 5 };
  const to = { latitude: -17.7999, longitude: 177.4, accuracy: 5 };

  assert.ok(Math.abs(distanceWithForwardOffset(from, to) - distanceM(from, to)) < 0.001);
});
