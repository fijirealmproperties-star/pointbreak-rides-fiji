const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.join(__dirname, "../src/navigation.ts");
const source = fs.readFileSync(filename, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = module.paths;
loaded._compile(compiled, filename);
const { shouldKeepDriverHomeMounted } = loaded.exports;

test("driver home stays mounted across home, trips, and profile tabs only", () => {
  for (const name of ["driver-home", "driver-trips", "profile"]) {
    assert.equal(shouldKeepDriverHomeMounted({ name }, true), true, name);
  }

  for (const name of ["driver-active-ride", "driver-meter", "rider-home", "login"]) {
    const screen = name === "driver-active-ride" ? { name, rideId: "ride-1" } : { name };
    assert.equal(shouldKeepDriverHomeMounted(screen, true), false, name);
  }

  assert.equal(shouldKeepDriverHomeMounted({ name: "driver-home" }, false), false);
});
