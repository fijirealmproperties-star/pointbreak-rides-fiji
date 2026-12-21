const fs = require("node:fs");
const path = require("node:path");

const outputDirectory = path.resolve(__dirname, "../dist-capacitor");
for (const publicSitePath of [
  "download",
  "icons",
  ".htaccess",
  "manifest.webmanifest",
  "sw.js",
]) {
  fs.rmSync(path.join(outputDirectory, publicSitePath), { recursive: true, force: true });
}
