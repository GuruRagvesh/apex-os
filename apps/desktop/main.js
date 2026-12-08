/**
 * Apex OS workday widget for the desktop (Windows and macOS).
 *
 * One see-through, frameless window that stays above other apps and shows the
 * Apex OS page /desktop-widget: the same workday widget, clock and smoke as in
 * the browser, signed in with the person's own Apex login. It keeps running
 * when every browser is closed, starts with the computer, and hides to the
 * tray (Windows) or the menu bar (macOS) instead of quitting.
 *
 * The app holds no Apex data of its own. Sign-in lives in this app's own
 * browser storage, like a browser profile, and goes only to the Apex address
 * it is set up for.
 */
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const WIDGET_PATH = '/desktop-widget';
const PARTITION = 'persist:apex';
const DEFAULT_SIZE = { width: 340, height: 280 };

// ── Settings kept on this computer ───────────────────────────────────────────
// Tests run with their own profile so they never touch a real one.
if (process.env.APEX_DESKTOP_PROFILE) app.setPath('userData', process.env.APEX_DESKTOP_PROFILE);
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const PACKAGED_URL = require('./package.json').apexUrl;

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function saveSettings(change) {
  const next = { ...readSettings(), ...change };
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
  return next;
}

/** The Apex address: APEX_URL for testing, else the one this build was made for. */
function apexOrigin() {
  const raw = process.env.APEX_URL || readSettings().url || PACKAGED_URL;
  const url = new URL(raw);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error(`Apex address must use https: ${raw}`);
  }
  return url.origin;
}
const isApex = (address) => { try { return new URL(address).origin === apexOrigin(); } catch { return false; } };
const isWidgetPage = (address) => isApex(address) && new URL(address).pathname.startsWith(WIDGET_PATH);

// ── Windows ──────────────────────────────────────────────────────────────────
let widget = null;
let signIn = null;
let tray = null;
let quitting = false;

const webPreferences = {
  preload: path.join(__dirname, 'preload.js'),
  partition: PARTITION,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  spellcheck: false,
};

/** Keeps a window on a screen that is still attached. */
function onScreen(bounds) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    width,
    height,
    x: Math.min(Math.max(bounds.x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - height),
  };
}

function createWidget() {
  const area = screen.getPrimaryDisplay().workArea;
  const saved = readSettings().position;
  const start = onScreen({
    ...DEFAULT_SIZE,
    x: saved?.x ?? area.x + area.width - DEFAULT_SIZE.width - 24,
    y: saved?.y ?? area.y + area.height - DEFAULT_SIZE.height - 24,
  });
  widget = new BrowserWindow({
    ...start,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Apex OS workday',
    webPreferences,
  });
  // Above ordinary windows, and on every desktop or Space on macOS.
  widget.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') widget.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  keepToApex(widget.webContents, { widget: true });
  widget.once('ready-to-show', () => { if (readSettings().hidden !== true) widget.showInactive(); });
  widget.on('moved', () => { const [x, y] = widget.getPosition(); saveSettings({ position: { x, y } }); });
  widget.on('close', (event) => { if (!quitting) { event.preventDefault(); hideWidget(); } });
  // The page could not be reached (offline, or Apex is restarting): try again shortly.
  widget.webContents.on('did-fail-load', (_event, code, _text, address, isMainFrame) => {
    if (isMainFrame && code !== -3) setTimeout(() => widget && !widget.isDestroyed() && widget.loadURL(address), 15_000);
  });
  widget.loadURL(apexOrigin() + WIDGET_PATH);
}

function showWidget() {
  saveSettings({ hidden: false });
  if (!widget) createWidget();
  else { widget.showInactive(); widget.moveTop(); }
  buildMenu();
}
function hideWidget() {
  saveSettings({ hidden: true });
  widget?.hide();
  buildMenu();
}

/** A normal window for Apex sign-in. Once signed in, it closes and the widget reloads. */
function openSignIn() {
  if (signIn && !signIn.isDestroyed()) { signIn.show(); signIn.focus(); return; }
  signIn = new BrowserWindow({ width: 480, height: 720, title: 'Sign in to Apex OS', autoHideMenuBar: true, webPreferences });
  keepToApex(signIn.webContents, { widget: false });
  const finished = (_event, address) => {
    if (!isWidgetPage(address)) return;
    signIn.close();
    widget?.loadURL(apexOrigin() + WIDGET_PATH);
    showWidget();
  };
  signIn.webContents.on('did-navigate', finished);
  signIn.webContents.on('did-navigate-in-page', finished);
  signIn.on('closed', () => { signIn = null; });
  signIn.loadURL(`${apexOrigin()}/login?next=${encodeURIComponent(WIDGET_PATH)}`);
}

/**
 * Only Apex pages open inside the app. Any other address opens in the person's
 * browser, and the widget window never leaves the widget page: if Apex sends it
 * elsewhere (for example to sign in again), sign-in opens in its own window.
 */
function keepToApex(contents, { widget: isWidget }) {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!isApex(url)) { event.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url); return; }
    if (isWidget && !isWidgetPage(url)) { event.preventDefault(); openSignIn(); }
  });
  if (isWidget) {
    contents.on('did-navigate-in-page', (_event, url) => {
      if (!isWidgetPage(url)) { contents.loadURL(apexOrigin() + WIDGET_PATH); openSignIn(); }
    });
  }
}

// ── Calls from the widget page (see preload.js) ───────────────────────────────
const fromWidget = (event) => widget && event.sender === widget.webContents && isWidgetPage(event.senderFrame?.url ?? '');

ipcMain.on('apex:fit', (event, width, height) => {
  if (!fromWidget(event)) return;
  const w = Math.round(Math.min(Math.max(Number(width) || 0, 120), 900));
  const h = Math.round(Math.min(Math.max(Number(height) || 0, 60), 900));
  const [x, y] = widget.getPosition();
  const [oldW, oldH] = widget.getSize();
  if (oldW === w && oldH === h) return;
  // Grows and shrinks from its bottom-right corner, where it was placed.
  widget.setBounds(onScreen({ x: x + oldW - w, y: y + oldH - h, width: w, height: h }));
});
// Dragging the widget moves the window. A window drag region would swallow the clicks
// that minimize and maximize the widget, so the page reports the drag instead.
ipcMain.on('apex:move', (event, x, y) => {
  if (!fromWidget(event) || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return;
  const [width, height] = widget.getSize();
  widget.setBounds(onScreen({ x: Math.round(Number(x)), y: Math.round(Number(y)), width, height }));
});
ipcMain.on('apex:hide', (event) => { if (fromWidget(event)) hideWidget(); });
ipcMain.on('apex:sign-in', (event) => { if (fromWidget(event)) openSignIn(); });

// ── Tray or menu bar ─────────────────────────────────────────────────────────
const startsWithComputer = () => app.getLoginItemSettings().openAtLogin;

function buildMenu() {
  if (!tray) return;
  const visible = Boolean(widget?.isVisible());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: visible ? 'Hide workday widget' : 'Show workday widget', click: () => (visible ? hideWidget() : showWidget()) },
    { label: 'Open Apex OS', click: () => void shell.openExternal(apexOrigin() + '/dashboard') },
    { type: 'separator' },
    { label: 'Start when the computer starts', type: 'checkbox', checked: startsWithComputer(), click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked }); saveSettings({ startAsked: true }); } },
    { label: 'Move to the bottom-right corner', click: () => { saveSettings({ position: null }); const area = screen.getPrimaryDisplay().workArea; const [w, h] = widget.getSize(); widget.setPosition(area.x + area.width - w - 24, area.y + area.height - h - 24); showWidget(); } },
    { label: 'Sign out', click: signOut },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

async function signOut() {
  await session.fromPartition(PARTITION).clearStorageData({ storages: ['localstorage', 'cookies', 'indexdb', 'serviceworkers', 'cachestorage'] });
  widget?.loadURL(apexOrigin() + WIDGET_PATH);
}

function createTray() {
  const size = process.platform === 'darwin' ? 18 : 16;
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')).resize({ width: size, height: size }));
  tray.setToolTip('Apex OS workday');
  tray.on('click', () => (widget?.isVisible() ? widget.moveTop() : showWidget()));
  buildMenu();
}

// ── Start ────────────────────────────────────────────────────────────────────
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWidget);
  app.whenReady().then(() => {
    if (process.platform === 'darwin') app.dock?.hide();
    // Starting with the computer is on from the first run; the tray menu turns it off.
    if (!readSettings().startAsked && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: true });
      saveSettings({ startAsked: true });
    }
    createTray();
    createWidget();
  });
  // Closing the windows keeps the app in the tray; only Quit ends it.
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => { quitting = true; });
}
