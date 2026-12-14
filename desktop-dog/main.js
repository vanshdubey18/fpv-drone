/**
 * Desktop Dog — Electron main process.
 *
 * One transparent, click-through, always-on-top window covers the primary
 * display's work area (= the screen minus the taskbar). The dog is drawn on a
 * canvas inside it and "stands" on the bottom edge, which is the top of the
 * taskbar. The window only becomes clickable while the mouse is over the dog,
 * so everything else on the desktop keeps working normally.
 */
const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, powerMonitor, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const DEFAULTS = {
  name: 'Buddy',
  size: 0.7,            // 1.0 = sprite art at its native (2x) resolution / 2
  activity: 1.0,        // 0.4 lazy .. 1.8 hyper
  sleepAfterSec: 120,   // nap when you've been away this long
  sounds: false,
  startWithWindows: false,
  floorOffset: 2,       // px the paws sink into the taskbar edge
};

const smokeArg = process.argv.find((a) => a.startsWith('--smoke='));
const SMOKE_FILE = smokeArg ? smokeArg.slice('--smoke='.length) : null;

if (!app.requestSingleInstanceLock() && !SMOKE_FILE) {
  app.quit();
}

let petWin = null;
let settingsWin = null;
let tray = null;
let cfg = { ...DEFAULTS };
let petVisible = true;

const cfgPath = () => path.join(app.getPath('userData'), 'config.json');
const spritesUserDir = () => path.join(app.getPath('userData'), 'sprites');

function loadConfig() {
  try {
    cfg = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(cfgPath(), 'utf8')) };
  } catch (e) {
    cfg = { ...DEFAULTS };
  }
}
function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(cfgPath()), { recursive: true });
    fs.writeFileSync(cfgPath(), JSON.stringify(cfg, null, 2));
  } catch (e) { /* non-fatal */ }
}

function applyLoginItem() {
  if (!app.isPackaged && !cfg.startWithWindows) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: !!cfg.startWithWindows,
      path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, // portable build keeps its real path here
    });
  } catch (e) { /* non-fatal */ }
}

/** Built-in sprites, overridden per-pose by anything in <userData>/sprites. */
function resolveSprites() {
  const builtinDir = path.join(__dirname, 'assets', 'sprites');
  const manifest = JSON.parse(fs.readFileSync(path.join(builtinDir, 'sprites.json'), 'utf8'));
  const userDir = spritesUserDir();
  try { fs.mkdirSync(userDir, { recursive: true }); } catch (e) { /* ignore */ }
  let userManifest = {};
  try { userManifest = JSON.parse(fs.readFileSync(path.join(userDir, 'sprites.json'), 'utf8')); } catch (e) { /* none */ }

  const out = {};
  for (const key of Object.keys(manifest)) {
    const frames = [];
    const single = path.join(userDir, `${key}.png`);
    if (fs.existsSync(single)) {
      frames.push(single);
    } else {
      for (let i = 1; i <= 32; i++) {
        const f = path.join(userDir, `${key}_${i}.png`);
        if (!fs.existsSync(f)) break;
        frames.push(f);
      }
    }
    const files = frames.length ? frames : manifest[key].files.map((f) => path.join(builtinDir, f));
    out[key] = { ...manifest[key], ...(userManifest[key] || {}), urls: files.map((p) => pathToFileURL(p).href) };
  }
  return out;
}

function workArea() {
  return screen.getPrimaryDisplay().workArea;
}

function createPetWindow() {
  const wa = workArea();
  petWin = new BrowserWindow({
    x: wa.x, y: wa.y, width: wa.width, height: wa.height,
    transparent: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true, show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
    },
  });
  petWin.setAlwaysOnTop(true, 'screen-saver');
  petWin.setIgnoreMouseEvents(true, { forward: true });
  petWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  petWin.once('ready-to-show', () => { if (petVisible) petWin.showInactive(); });
  petWin.on('closed', () => { petWin = null; });
}

function fitPetWindow() {
  if (!petWin) return;
  const wa = workArea();
  petWin.setBounds({ x: wa.x, y: wa.y, width: wa.width, height: wa.height });
}

function send(channel, payload) {
  if (petWin && !petWin.isDestroyed()) petWin.webContents.send(channel, payload);
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 440, height: 720, useContentSize: true, resizable: false, minimizable: false, maximizable: false,
    title: 'Desktop Dog — Settings', autoHideMenuBar: true, backgroundColor: '#14171d',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}

function buildTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(icon);
  tray.setToolTip(`${cfg.name} the dog`);
  const menu = () => Menu.buildFromTemplate([
    { label: `🐕 ${cfg.name}`, enabled: false },
    { type: 'separator' },
    { label: 'Come here!', click: () => send('cmd', 'come') },
    { label: 'Say woof', click: () => send('cmd', 'bark') },
    { label: 'Take a nap', click: () => send('cmd', 'nap') },
    { label: 'Wake up', click: () => send('cmd', 'wake') },
    { type: 'separator' },
    {
      label: petVisible ? 'Hide dog' : 'Show dog',
      click: () => {
        petVisible = !petVisible;
        if (petWin) petVisible ? petWin.showInactive() : petWin.hide();
        tray.setContextMenu(menu());
      },
    },
    { label: 'Settings…', click: openSettings },
    { label: 'Open sprites folder', click: () => shell.openPath(spritesUserDir()) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', () => send('cmd', 'come'));
  tray.on('double-click', openSettings);
  tray.refreshMenu = () => tray.setContextMenu(menu());
}

function setupIpc() {
  ipcMain.handle('cfg:get', () => ({ ...cfg, _smoke: !!SMOKE_FILE }));
  ipcMain.handle('cfg:set', (_e, patch) => {
    cfg = { ...cfg, ...patch };
    saveConfig();
    applyLoginItem();
    send('cfg', cfg);
    if (tray) { tray.setToolTip(`${cfg.name} the dog`); tray.refreshMenu(); }
    return cfg;
  });
  ipcMain.handle('sprites:get', () => resolveSprites());
  ipcMain.handle('pet:cursor', () => {
    const p = screen.getCursorScreenPoint();
    const wa = workArea();
    return { x: p.x - wa.x, y: p.y - wa.y };
  });
  ipcMain.on('pet:interactive', (_e, on) => {
    if (petWin && !petWin.isDestroyed()) petWin.setIgnoreMouseEvents(!on, { forward: true });
  });
  ipcMain.on('app:openSprites', () => shell.openPath(spritesUserDir()));
  ipcMain.on('app:cmd', (_e, name) => send('cmd', name));
  ipcMain.on('smoke:result', (_e, result) => {
    if (!SMOKE_FILE) return;
    try { fs.writeFileSync(SMOKE_FILE, JSON.stringify(result)); } catch (e) { /* ignore */ }
    app.exit(result && result.ok ? 0 : 1);
  });
}

app.whenReady().then(() => {
  loadConfig();
  setupIpc();
  createPetWindow();
  buildTray();
  applyLoginItem();

  // tell the dog how long you've been away so it can nap
  setInterval(() => {
    try { send('idle', powerMonitor.getSystemIdleTime()); } catch (e) { /* ignore */ }
  }, 1000);

  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) {
    screen.on(ev, () => { fitPetWindow(); });
  }

  if (SMOKE_FILE) {
    setTimeout(() => {
      try { fs.writeFileSync(SMOKE_FILE, JSON.stringify({ ok: false, error: 'renderer never reported' })); } catch (e) { /* ignore */ }
      app.exit(2);
    }, 25000);
  }
});

app.on('second-instance', () => openSettings());
app.on('window-all-closed', (e) => { e.preventDefault(); }); // lives in the tray
