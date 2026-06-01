# KeyGenius Pro - Windows Desktop Build

This is the **Windows desktop (`.exe`) build** of KeyGenius Pro - the exact same
app that ships as the Android `KeyGeniusPro-v5.apk`, just wrapped in
[Electron](https://www.electronjs.org/) instead of Capacitor.

The original APK is a Capacitor wrapper around a self-contained web app. The web
assets in [`www/`](./www) are copied **verbatim** from the APK
(`assets/public/`), so the desktop app is feature-for-feature identical:

- Keyword mining (Google / YouTube / Bing autocomplete, A-Z + 0-9 expansion)
- Keyword difficulty + opportunity finder
- YouTube SERP analyzer, channel analyzer
- Title / description / hashtag / thumbnail generators
- SEO score, content calendar, CSV export, and more

## Why Electron + CORS note

The app scrapes Google/YouTube/Bing by making cross-origin `fetch()` calls. On
Android this worked because Capacitor's `CapacitorHttp` plugin proxied requests
natively. On desktop we reproduce that by launching the app window with
`webSecurity: false` and relaxed CORS headers (see [`main.js`](./main.js)).

## Run from source

```bash
cd desktop
npm install
npm start
```

## Build the Windows .exe

### Recommended: GitHub Actions (no local Windows/Wine needed)

A workflow at [`.github/workflows/build-windows.yml`](../.github/workflows/build-windows.yml)
builds the installer on a `windows-latest` runner.

1. Push this branch (or open the PR) to GitHub.
2. Go to the **Actions** tab -> **Build Windows EXE** -> run it (or it runs
   automatically when `desktop/**` changes).
3. Download the **KeyGeniusPro-Windows** artifact. It contains:
   - `KeyGeniusPro-Setup-v5.0.0.exe` - installer (NSIS)
   - `KeyGeniusPro-v5.0.0-portable.exe` - single-file portable build

Pushing a tag like `v5.0.0` additionally publishes the `.exe` files to a GitHub
Release.

### Build locally on Windows

```bash
cd desktop
npm install
npm run dist:win
# output in desktop/dist/
```

### Build locally on Linux/macOS (app folder only, no installer)

A full Windows **installer** needs Wine on Linux/macOS, but you can still produce
a runnable Windows app folder (containing `KeyGenius Pro.exe`) with
`@electron/packager`, which needs no Wine:

```bash
cd desktop
npm install
npm run pack:win
# output in desktop/dist-packager/KeyGenius Pro-win32-x64/
```
