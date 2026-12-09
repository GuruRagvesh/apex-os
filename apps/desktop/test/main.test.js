/**
 * The desktop app's rules, checked without starting Electron: it opens only
 * the configured Apex address, the widget page alone may move its window, and
 * the window always stays on a screen.
 */
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

function load({ url = 'https://apex.example.com', packaged = true } = {}) {
  const handlers = {};
  const opened = [];
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-desktop-'));
  let ready;
  const windows = [];
  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.bounds = { x: options.x ?? 0, y: options.y ?? 0, width: options.width, height: options.height };
      this.listeners = {};
      this.visible = false;
      this.webContents = {
        handlers: {},
        on: (name, fn) => { this.webContents.handlers[name] = fn; },
        setWindowOpenHandler: (fn) => { this.webContents.open = fn; },
        loadURL: (address) => { this.webContents.url = address; },
      };
      windows.push(this);
    }
    setAlwaysOnTop(on, level) { this.top = [on, level]; }
    setVisibleOnAllWorkspaces() {}
    once(name, fn) { this.listeners[name] = fn; }
    on(name, fn) { this.listeners[name] = fn; }
    loadURL(address) { this.webContents.url = address; }
    getPosition() { return [this.bounds.x, this.bounds.y]; }
    getSize() { return [this.bounds.width, this.bounds.height]; }
    setBounds(bounds) { this.bounds = bounds; }
    isVisible() { return this.visible; }
    showInactive() { this.visible = true; }
    hide() { this.visible = false; }
    isDestroyed() { return false; }
    moveTop() {}
    show() { this.visible = true; }
    focus() {}
  }
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const electron = {
    app: {
      getPath: () => userData,
      isPackaged: packaged,
      requestSingleInstanceLock: () => true,
      on() {},
      whenReady: () => ({ then: (fn) => { ready = fn; } }),
      getLoginItemSettings: () => ({ openAtLogin: false }),
      setLoginItemSettings: (value) => { electron.loginItem = value; },
      dock: { hide() {} },
      quit() {},
    },
    BrowserWindow,
    Menu: { buildFromTemplate: (items) => items },
    Tray: class { setToolTip() {} on() {} setContextMenu(menu) { electron.menu = menu; } },
    ipcMain: { on: (name, fn) => { handlers[name] = fn; } },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    screen: { getPrimaryDisplay: () => ({ workArea: area }), getDisplayMatching: () => ({ workArea: area }) },
    session: { fromPartition: () => ({ clearStorageData: async () => {} }) },
    shell: { openExternal: (address) => { opened.push(address); } },
  };
  const original = Module._load;
  Module._load = function patched(request, ...rest) { return request === 'electron' ? electron : original.call(this, request, ...rest); };
  process.env.APEX_URL = url;
  const main = require.resolve('../main.js');
  delete require.cache[main];
  try { require(main); } finally { Module._load = original; }
  ready();
  const widget = windows[0];
  const from = (address, sender = widget.webContents) => ({ sender, senderFrame: { url: address } });
  return { handlers, opened, widget, windows, electron, from, area };
}

test('opens the widget page at the bottom right, above other windows, starting with the computer', () => {
  const { widget, electron } = load();
  assert.equal(widget.webContents.url, 'https://apex.example.com/desktop-widget');
  assert.deepEqual(widget.top, [true, 'floating']);
  assert.equal(widget.options.transparent, true);
  assert.equal(widget.options.webPreferences.contextIsolation, true);
  assert.equal(widget.options.webPreferences.sandbox, true);
  assert.equal(widget.bounds.x + widget.bounds.width, 1920 - 24);
  assert.deepEqual(electron.loginItem, { openAtLogin: true });
});

test('only the widget page may size or hide the window, and the window stays on screen', () => {
  const { handlers, widget, from } = load();
  handlers['apex:fit'](from('https://evil.example.com/desktop-widget'), 600, 600);
  handlers['apex:fit'](from('https://apex.example.com/login'), 600, 600);
  handlers['apex:fit'](from('https://apex.example.com/desktop-widget', {}), 600, 600);
  assert.deepEqual(widget.getSize(), [340, 280]);
  handlers['apex:fit'](from('https://apex.example.com/desktop-widget'), 5000, 10);
  assert.deepEqual(widget.getSize(), [900, 60]);
  assert.ok(widget.bounds.x >= 0 && widget.bounds.y >= 0);
  // It grows from its bottom-right corner.
  handlers['apex:fit'](from('https://apex.example.com/desktop-widget'), 400, 300);
  assert.equal(widget.bounds.x + widget.bounds.width, 1920 - 24);
  widget.visible = true;
  handlers['apex:hide'](from('https://apex.example.com/desktop-widget'));
  assert.equal(widget.isVisible(), false);
});

test('dragging the widget moves its window, only from the widget page, and never off screen', () => {
  const { handlers, widget, from } = load();
  handlers['apex:move'](from('https://evil.example.com/desktop-widget'), 10, 10);
  assert.notDeepEqual(widget.getPosition(), [10, 10]);
  handlers['apex:move'](from('https://apex.example.com/desktop-widget'), 100, 200);
  assert.deepEqual(widget.getPosition(), [100, 200]);
  handlers['apex:move'](from('https://apex.example.com/desktop-widget'), -500, 99999);
  assert.deepEqual(widget.getPosition(), [0, 1040 - 280]);
  handlers['apex:move'](from('https://apex.example.com/desktop-widget'), 'x', 5);
  assert.deepEqual(widget.getPosition(), [0, 1040 - 280]);
});

test('other addresses open in the browser, and signing in happens in its own window', () => {
  const { widget, windows, opened, handlers, from } = load();
  const prevented = [];
  const event = { preventDefault: () => prevented.push(true) };
  widget.webContents.handlers['will-navigate'](event, 'https://example.org/');
  assert.deepEqual(opened, ['https://example.org/']);
  assert.deepEqual(widget.webContents.open({ url: 'javascript:alert(1)' }), { action: 'deny' });
  assert.deepEqual(opened, ['https://example.org/']);
  widget.webContents.handlers['will-navigate'](event, 'https://apex.example.com/login');
  assert.equal(prevented.length, 2);
  assert.equal(windows.length, 2);
  assert.equal(windows[1].webContents.url, 'https://apex.example.com/login?next=%2Fdesktop-widget');
  // Signed in: the sign-in window lands on the widget page, closes, and the widget reloads.
  let closed = false;
  windows[1].close = () => { closed = true; };
  windows[1].webContents.handlers['did-navigate']({}, 'https://apex.example.com/desktop-widget');
  assert.equal(closed, true);
  assert.equal(widget.isVisible(), true);
  handlers['apex:sign-in'](from('https://apex.example.com/desktop-widget'));
});

test('refuses an Apex address without https, except on this computer', () => {
  assert.throws(() => load({ url: 'http://apex.example.com' }), /https/);
  assert.doesNotThrow(() => load({ url: 'http://localhost:3000' }));
});
