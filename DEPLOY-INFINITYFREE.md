# InfinityFree static web preview

This guide covers the public website only. For the Android app update path,
use the separate app-only instructions below; do not upload Android update
files into the website root or replace the public site.

## Upload an Android app update only

The Android build workflow continues publishing each signed APK to the
`apk-latest` GitHub Release. To also serve updates from InfinityFree, create a
folder such as `htdocs/app/` in File Manager and set the repository variable
`APK_UPDATE_MANIFEST_URL` to the public HTTPS URL of
`apk-update.json` in that folder (for example,
`https://your-domain.example/app/apk-update.json`). The Android build workflow
embeds this URL in new APKs. If the variable is unset, Android app updates
continue checking GitHub Releases directly.

After downloading `pointbreak.apk` from the latest GitHub Release, package it
for upload from the repository root:

```powershell
npm --prefix mobile run package:infinityfree-apk -- .\pointbreak.apk 30824 3.8.4+20
```

Replace the version code and name with the values in the release notes. The
script creates `mobile/dist-app-update.zip`, containing only `pointbreak.apk`
and `apk-update.json` (and an unpacked staging folder with those same files).
Upload and extract the ZIP inside `htdocs/app/`; keep the manifest and APK
together so its relative download URL resolves. The package does not contain
or modify the public website.

Only set `APK_UPDATE_MANIFEST_URL` after verifying that its HTTPS endpoint
returns plain JSON to the app (not a browser challenge or HTML page). Apps
already installed before the manifest URL was configured keep using the GitHub
Releases fallback. New APKs built after setting the repository variable check
the InfinityFree manifest first and fall back to GitHub if it is missing or
unavailable.

InfinityFree can host the exported passenger/driver web client, but it cannot
run this repository's Node.js API or Socket.IO ride-matching service. This is
therefore only a static front end: sign-in, booking, live driver matching, and
trip updates will not work until the API is deployed separately on a Node.js
host. Do not publish this as a working ride service before the API is available.

## Export the web client

On a computer with Node.js installed, from the repository root:

```powershell
npm ci --prefix mobile
npm --prefix mobile run export
```

The finished static site is in `mobile/dist/`. The build automatically includes
`mobile/public/.htaccess` for Apache routing, MIME types, and cache headers.

If a separate HTTPS API is available, set its origin while building so the
client calls that API instead of the InfinityFree website itself:

```powershell
$env:EXPO_PUBLIC_API_URL = "https://api.example.com"
npm --prefix mobile run export
Remove-Item Env:EXPO_PUBLIC_API_URL
```

The API host must allow browser requests from the actual InfinityFree website
origin in its `CORS_ORIGINS` setting and support the app's Socket.IO connection.
Never use a localhost address, LAN address, or temporary tunnel in a public
build.

## Build a manual upload package

To build the PWA on GitHub Actions, run **build static PWA** from the
repository's Actions tab. Download the `vitify-rides-pwa` artifact from that
run; its ZIP contains the contents of `mobile/dist/` at the archive root and
uses the production Railway API URL. Upload and extract those files into
`htdocs`, replacing the previous static build. The artifact is retained for 14
days.

## Upload

1. Create an InfinityFree account and a website in its control panel. Choose a
   domain or subdomain that the account actually controls.
2. Open File Manager (or FTP) and enter the website's `htdocs` directory.
3. Upload the **contents** of `mobile/dist/` into `htdocs`—including
   `.htaccess`, `_expo/`, `icons/`, `download/`, `index.html`, `manifest.webmanifest`,
   and `sw.js`. Do not upload only the `dist` directory as a nested folder.
4. Open the website's root and `/download/` in a browser. Use the browser console
   to check that the web bundle loads without 404s.

InfinityFree deployment credentials are private: do not paste passwords, FTP
credentials, or account tokens into chat. A static InfinityFree site does not
make the backend or database available and does not provide an uptime or
capacity guarantee. For actual rides, deploy the API on a host that supports
Node.js and persistent storage, then rebuild the web client with that API's
public HTTPS origin.
