const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const [apkPath, versionCodeText, versionName, outputPath = path.join(__dirname, "..", "dist-app-update")] =
  process.argv.slice(2);
const versionCode = Number(versionCodeText);

if (!apkPath || !Number.isSafeInteger(versionCode) || versionCode <= 0) {
  throw new Error(
    "Usage: node scripts/package-infinityfree-apk.js <apk-path> <version-code> <version-name> [output-directory]"
  );
}
if (typeof versionName !== "string" || !/^[0-9]+\.[0-9]+\.[0-9]+(?:\+[0-9]+)?$/.test(versionName)) {
  throw new Error("Version name must use the app's numeric version format, such as 3.8.4+20.");
}

const source = path.resolve(apkPath);
const outputDirectory = path.resolve(outputPath);
const apkDestination = path.join(outputDirectory, "pointbreak.apk");
const manifestDestination = path.join(outputDirectory, "apk-update.json");
const zipDestination = `${outputDirectory}.zip`;
if (!fs.existsSync(source) || !fs.statSync(source).isFile() || fs.statSync(source).size === 0) {
  throw new Error(`APK file does not exist or is empty: ${source}`);
}
if (source === apkDestination) {
  throw new Error("Choose an output directory separate from the source APK.");
}

fs.mkdirSync(outputDirectory, { recursive: true });
fs.copyFileSync(source, apkDestination);
fs.writeFileSync(
  manifestDestination,
  `${JSON.stringify({ versionCode, versionName, downloadUrl: "pointbreak.apk" }, null, 2)}\n`
);
if (fs.existsSync(zipDestination)) fs.unlinkSync(zipDestination);

let result;
if (process.platform === "win32") {
  const quotePowerShell = (value) => `'${value.replace(/'/g, "''")}'`;
  const command =
    `Compress-Archive -LiteralPath ${quotePowerShell(apkDestination)},${quotePowerShell(manifestDestination)}` +
    ` -DestinationPath ${quotePowerShell(zipDestination)} -Force`;
  result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
    encoding: "utf8",
  });
} else {
  result = spawnSync("zip", ["-q", "-j", zipDestination, "pointbreak.apk", "apk-update.json"], {
    cwd: outputDirectory,
    encoding: "utf8",
  });
}
if (result.error) throw result.error;
if (result.status !== 0) {
  throw new Error(`Could not create the app-only ZIP: ${result.stderr || result.stdout || "ZIP command failed."}`);
}
console.log(`InfinityFree app update package created: ${zipDestination}`);
