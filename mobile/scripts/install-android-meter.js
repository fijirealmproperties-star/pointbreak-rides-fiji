const fs = require("node:fs");
const path = require("node:path");

const androidProject = path.resolve(process.argv[2] || path.join(__dirname, "../android"));
const nativeRoot = path.resolve(__dirname, "../native/android");
const javaSource = path.join(androidProject, "app", "src", "main", "java", "fj", "pointbreak", "rides");
const manifestPath = path.join(androidProject, "app", "src", "main", "AndroidManifest.xml");
const activityPath = path.join(javaSource, "MainActivity.java");

for (const requiredPath of [activityPath, manifestPath, nativeRoot]) {
  if (!fs.existsSync(requiredPath)) throw new Error(`Required Android meter build path is missing: ${requiredPath}`);
}

for (const filename of ["RideMeterPlugin.java", "RideMeterWidgetProvider.java"]) {
  fs.copyFileSync(path.join(nativeRoot, filename), path.join(javaSource, filename));
}
fs.cpSync(path.join(nativeRoot, "res"), path.join(androidProject, "app", "src", "main", "res"), { recursive: true });

let activity = fs.readFileSync(activityPath, "utf8");
if (!activity.includes("registerPlugin(RideMeterPlugin.class)")) {
  const classDeclaration = "public class MainActivity extends BridgeActivity {";
  if (!activity.includes(classDeclaration)) {
    throw new Error("Could not locate the generated Capacitor MainActivity declaration.");
  }
  activity = activity.replace(
    classDeclaration,
    `${classDeclaration}
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(RideMeterPlugin.class);
        super.onCreate(savedInstanceState);
    }`
  );
}
fs.writeFileSync(activityPath, activity);

let manifest = fs.readFileSync(manifestPath, "utf8");
if (!manifest.includes('android.permission.POST_NOTIFICATIONS')) {
  const applicationStart = manifest.indexOf("<application");
  if (applicationStart < 0) throw new Error("Could not locate the Android application opening tag.");
  manifest = `${manifest.slice(0, applicationStart)}    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    ${manifest.slice(applicationStart)}`;
}
if (!manifest.includes('android:name=".RideMeterWidgetProvider"')) {
  const applicationEnd = manifest.lastIndexOf("</application>");
  if (applicationEnd < 0) throw new Error("Could not locate the Android application closing tag.");
  const receiver = `
        <receiver
            android:name=".RideMeterWidgetProvider"
            android:exported="true"
            android:label="@string/ride_meter_widget_label">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/ride_meter_widget_info" />
        </receiver>
    `;
  manifest = `${manifest.slice(0, applicationEnd)}${receiver}${manifest.slice(applicationEnd)}`;
}
fs.writeFileSync(manifestPath, manifest);

console.log("Installed the Android live ride-meter notification and home-screen widget.");
