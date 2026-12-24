const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.join(__dirname, "../src/components/mapShared.ts");
const source = fs.readFileSync(filename, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = module.paths;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent === loaded && request === "../geo") return { toRad: (degrees) => degrees * Math.PI / 180 };
  return originalLoad.call(this, request, parent, isMain);
};
try {
  loaded._compile(compiled, filename);
} finally {
  Module._load = originalLoad;
}
const {
  DARK_ROAD_CASING,
  DARK_ROAD_COLOR,
  DARK_RASTER_FILTER,
  MAP_STYLE_URL,
  DARK_MAP_STYLE_URL,
  rasterBasemapOptions,
  highlightDarkRoads,
  setVectorMapAppearance,
} = loaded.exports;

function createMap(isStyleLoaded) {
  const layers = [
    { id: "highway_minor", type: "line", "source-layer": "transportation" },
    { id: "highway_major_casing", type: "line", "source-layer": "transportation" },
    { id: "railway", type: "line", "source-layer": "transportation" },
    { id: "waterway", type: "line", "source-layer": "waterway" },
    { id: "place_label", type: "symbol", "source-layer": "place" },
  ];
  const paintChanges = [];
  const styleChanges = [];
  let styleLoaded = isStyleLoaded;
  let styleListener;
  return {
    layers,
    paintChanges,
    map: {
      isStyleLoaded: () => styleLoaded,
      getStyle: () => ({ layers }),
      once: (event, listener) => {
        assert.equal(event, "style.load");
        styleListener = listener;
      },
      setStyle: (...args) => styleChanges.push(args),
      setPaintProperty: (...args) => paintChanges.push(args),
    },
    loadStyle: () => {
      styleLoaded = true;
      styleListener();
    },
    styleChanges,
  };
}

test("highlights dark vector road lines while retaining road casing", () => {
  const fixture = createMap(true);
  highlightDarkRoads(fixture.map);

  assert.deepEqual(fixture.paintChanges, [
    ["highway_minor", "line-color", DARK_ROAD_COLOR],
    ["highway_major_casing", "line-color", DARK_ROAD_CASING],
  ]);
});

test("waits for the vector style to load before highlighting roads", () => {
  const fixture = createMap(false);
  highlightDarkRoads(fixture.map);
  assert.equal(fixture.paintChanges.length, 0);

  fixture.loadStyle();
  assert.deepEqual(fixture.paintChanges, [
    ["highway_minor", "line-color", DARK_ROAD_COLOR],
    ["highway_major_casing", "line-color", DARK_ROAD_CASING],
  ]);
});

test("light mode fully replaces the dark vector style", () => {
  const fixture = createMap(false);
  setVectorMapAppearance(fixture.map, false);

  assert.deepEqual(fixture.styleChanges, [[MAP_STYLE_URL, { diff: false }]]);
  assert.equal(fixture.paintChanges.length, 0);
});

test("dark mode applies road highlights after the new vector style loads", () => {
  const fixture = createMap(false);
  setVectorMapAppearance(fixture.map, true);

  assert.deepEqual(fixture.styleChanges, [[DARK_MAP_STYLE_URL, { diff: false }]]);
  assert.equal(fixture.paintChanges.length, 0);
  fixture.loadStyle();
  assert.deepEqual(fixture.paintChanges, [
    ["highway_minor", "line-color", DARK_ROAD_COLOR],
    ["highway_major_casing", "line-color", DARK_ROAD_CASING],
  ]);
});

test("dark raster mode filters the configured tiles without changing their source or attribution", () => {
  const light = rasterBasemapOptions(false);
  const dark = rasterBasemapOptions(true);

  assert.equal(dark.urlTemplate, light.urlTemplate);
  assert.equal(dark.attribution, light.attribution);
  assert.equal(dark.filter, DARK_RASTER_FILTER);
  assert.equal(light.filter, "");
  assert.doesNotMatch(dark.urlTemplate, /cartocdn\.com\/dark_all/);
});
