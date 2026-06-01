// KeyGenius Pro - Desktop (Electron) entry point.
//
// This is the Windows/desktop build of the SAME app that ships in the Android
// APK (KeyGeniusPro-v5.apk). The Android version is a Capacitor wrapper around a
// self-contained web app; this loads those exact same web assets (see ./www).
//
// The app performs cross-origin requests to Google / YouTube / Bing autocomplete
// and SERP pages. On Android that worked because Capacitor's CapacitorHttp plugin
// proxied requests natively (bypassing CORS). On desktop we reproduce the same
// behaviour by disabling Chromium's CORS enforcement for the app window.

const { app, BrowserWindow, shell, Menu, session } = require('electron');
const path = require('path');

// Disable Chromium's out-of-process CORS so the scraping fetch() calls succeed,
// matching the CapacitorHttp behaviour from the Android build.
app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 820,
    minWidth: 380,
    minHeight: 600,
    backgroundColor: '#0f172a',
    title: 'KeyGenius Pro',
    icon: path.join(__dirname, 'www', 'icons', 'icon-512.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      // Bypass the same-origin policy for this window so the keyword-mining
      // requests to external search engines work just like in the mobile app.
      webSecurity: false,
      allowRunningInsecureContent: true,
    },
  });

  // No native menu bar (the app has its own UI).
  Menu.setApplicationMenu(null);

  mainWindow.loadFile(path.join(__dirname, 'www', 'index.html'));

  // Open any external links (e.g. "Watch", "Open in browser") in the user's
  // default browser instead of a new Electron window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Belt-and-suspenders: strip CORS-related response headers so cross-origin
// reads are never blocked, mirroring the native HTTP proxy on Android.
function relaxCorsHeaders() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = details.responseHeaders || {};
    responseHeaders['access-control-allow-origin'] = ['*'];
    callback({ responseHeaders });
  });
}

app.whenReady().then(() => {
  relaxCorsHeaders();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
