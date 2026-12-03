'use strict';
// SuperCharting desktop: a thin, locked-down window onto https://supercharting.com.
// Every site deploy reaches the app because the app loads the live site; only this shell ships in the installer.

const { app, BrowserWindow, Menu, Tray, Notification, session, shell, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { APP_ORIGIN, isInApp, isSignIn, isSafeExternal, handbackCode, googleStartUrl } = require('./policy');

const DEV = !app.isPackaged && process.env.SC_DEV === '1';
const START_URL = process.env.SC_START_URL && DEV ? process.env.SC_START_URL : APP_ORIGIN + '/';

app.setAppUserModelId('com.supercharting.desktop');   // Windows notifications show the app name

// A packaged app never accepts debugger switches: another local program could otherwise drive the signed-in window.
if (app.isPackaged && process.argv.some((a) => /^--(remote-debugging-(port|pipe)|inspect(-brk)?|js-flags)\b/.test(a))) {
  app.exit(1);
}

// supercharting:// links (the Google sign-in hand-back) open this app. In development the exe is electron.exe, so the
// script path is passed along.
if (app.isPackaged) app.setAsDefaultProtocolClient('supercharting');
else if (DEV && process.argv[1]) app.setAsDefaultProtocolClient('supercharting', process.execPath, [path.resolve(process.argv[1])]);

// ---- single instance -------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

let win = null;
let tray = null;

// ---- window state ----------------------------------------------------------
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if ([s.width, s.height].every((n) => Number.isInteger(n) && n >= 400 && n <= 10000)) return s;
  } catch { /* first run or unreadable: defaults */ }
  return { width: 1400, height: 900, maximized: true };
}
function saveState() {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try {
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch { /* ignore */ }
}

// ---- external links --------------------------------------------------------
function openExternal(u) {
  if (isSafeExternal(u)) shell.openExternal(u).catch(() => {});
}

// ---- Google sign-in hand-back ----------------------------------------------
// Google refuses sign-in inside embedded windows, so it runs in the system browser. The app makes a random verifier,
// sends only its SHA-256 (the challenge) to the site, and keeps the verifier in memory. The browser comes back with
// supercharting://auth?code=...; the app POSTs code + verifier, and the site sets the session cookie in this window.
// A supercharting:// link the app did not ask for (no pending verifier) is ignored.
let pending = null;                                   // { verifier, until }

function startGoogle(signInUrl) {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  pending = { verifier, until: Date.now() + 10 * 60 * 1000 };
  openExternal(googleStartUrl(signInUrl, challenge));
}

function handleDeepLink(u) {
  const code = handbackCode(u);
  if (!code || !win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (!pending || pending.until < Date.now()) {
    dialog.showMessageBox(win, { type: 'info', message: 'Please start Google sign-in from this app again.', detail: 'That sign-in link was not started here, or it is older than 10 minutes.' });
    return;
  }
  const body = new URLSearchParams({ code, verifier: pending.verifier }).toString();
  pending = null;                                     // one try per sign-in
  win.loadURL(APP_ORIGIN + '/auth/desktop', {
    postData: [{ type: 'rawData', bytes: Buffer.from(body) }],
    extraHeaders: 'Content-Type: application/x-www-form-urlencoded',
  });
}

const linkIn = (argv) => argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith('supercharting:'));

function harden(contents) {
  // Links with target=_blank / window.open: never a second Electron window. Site pages open in this window,
  // everything else in the system browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (isSignIn(url)) startGoogle(url);
    else if (isInApp(url)) contents.loadURL(url);
    else openExternal(url);
    return { action: 'deny' };
  });
  const guard = (e, url) => {
    if (isInApp(url) && !isSignIn(url)) return;
    e.preventDefault();
    if (isSignIn(url)) startGoogle(url);
    else openExternal(url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-attach-webview', (e) => e.preventDefault());
  if (!DEV) contents.on('devtools-opened', () => contents.closeDevTools());
}

// ---- session lock-down -----------------------------------------------------
function lockSession(ses) {
  // Notifications only. Camera, mic, geolocation, clipboard-read, USB, HID, serial, MIDI... all refused.
  ses.setPermissionRequestHandler((_wc, perm, cb, details) => cb(perm === 'notifications' && isInApp(details.requestingUrl || '')));
  ses.setPermissionCheckHandler((_wc, perm, origin) => perm === 'notifications' && isInApp(origin || ''));
  ses.setDevicePermissionHandler(() => false);
  ses.on('will-download', (e, item) => {               // the site's own exports (CSV, images) save normally
    if (!isInApp(item.getURL()) && !item.getURL().startsWith('blob:') && !item.getURL().startsWith('data:')) e.preventDefault();
  });
  // A CSP for anything the shell itself renders (the offline page). Site pages keep the site's own CSP.
  ses.webRequest.onHeadersReceived((d, cb) => {
    if (d.url.startsWith('file:')) {
      cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': ["default-src 'none'; style-src 'unsafe-inline'; img-src data:"] } });
    } else cb({ responseHeaders: d.responseHeaders });
  });
}

// ---- window ----------------------------------------------------------------
function createWindow() {
  const s = loadState();
  win = new BrowserWindow({
    x: s.x, y: s.y, width: s.width, height: s.height,
    minWidth: 400, minHeight: 400,
    title: 'SuperCharting',
    backgroundColor: '#0b0e14',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      experimentalFeatures: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      devTools: DEV,
      safeDialogs: true,
    },
  });
  // Maximize only after the first show: maximizing a hidden window left the page unpainted (blank window) on Windows.
  win.once('ready-to-show', () => {
    win.show();
    if (s.maximized) win.maximize();
  });
  ['resize', 'move', 'close'].forEach((ev) => win.on(ev, saveState));
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'), { query: { u: START_URL } });
  });
  win.loadURL(START_URL);
}

// ---- updates ---------------------------------------------------------------
async function checkForUpdates(manual) {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = false;
    const r = await autoUpdater.checkForUpdates();
    const latest = r && r.updateInfo && r.updateInfo.version;
    if (latest && latest !== app.getVersion()) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'info', buttons: ['Get the update', 'Later'], defaultId: 0, cancelId: 1,
        message: 'SuperCharting ' + latest + ' is available',
        detail: 'You have ' + app.getVersion() + '. The download page picks the right file for your computer.',
      });
      // Each architecture has its own installer, and builds are not code-signed yet, so the update is fetched from
      // the download page in the browser (which shows the SHA-256 checksums) rather than installed silently.
      if (response === 0) openExternal(APP_ORIGIN + '/download');
    } else if (latest && manual === false) {
      // nothing new: stay quiet on the automatic check
    } else if (manual) {
      dialog.showMessageBox(win, { type: 'info', message: 'You have the latest version (' + app.getVersion() + ').' });
    }
  } catch (err) {
    if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates.', detail: String(err && err.message || err).slice(0, 300) });
  }
}

function buildMenus() {
  const items = [
    { label: 'Open SuperCharting', click: () => { if (win) { win.show(); win.focus(); } } },
    { label: 'Reload', accelerator: 'F5', click: () => win && win.webContents.reload() },
    { label: 'Home', click: () => win && win.loadURL(START_URL) },
    { type: 'separator' },
    { label: 'Check for updates', click: () => checkForUpdates(true) },
    { label: 'About', click: () => dialog.showMessageBox(win, { type: 'info', message: 'SuperCharting ' + app.getVersion(), detail: 'supercharting.com' }) },
    { type: 'separator' },
    { label: 'Quit', role: 'quit' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'App', submenu: items },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { label: 'Back', accelerator: 'Alt+Left', click: () => win && win.webContents.navigationHistory.goBack() }] },
  ]));
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('SuperCharting');
    tray.setContextMenu(Menu.buildFromTemplate(items));
    tray.on('click', () => { if (win) { win.show(); win.focus(); } });
  } catch { tray = null; }   // some Linux desktops have no tray: the app works without it
}

app.on('web-contents-created', (_e, contents) => harden(contents));

app.on('second-instance', (_e, argv) => {
  if (!win) return;
  const link = linkIn(argv);
  if (link) { handleDeepLink(link); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.whenReady().then(() => {
  lockSession(session.defaultSession);
  buildMenus();
  createWindow();
  const first = linkIn(process.argv);                 // started by a link while closed: no verifier, so this says "start again"
  if (first) win.webContents.once('did-finish-load', () => handleDeepLink(first));
  setTimeout(() => checkForUpdates(false), 15000);
});

app.on('window-all-closed', () => app.quit());
