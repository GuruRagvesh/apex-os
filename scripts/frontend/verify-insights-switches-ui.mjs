// Rendered check for the insights switches screen (/insights/switches): only a
// Super Admin can reach it.
//
// Signs in as each given user (headless Chrome over the DevTools protocol, no npm
// dependency; the same approach as verify-insights-layout.mjs) and checks:
//   every user who is NOT a Super Admin:
//     - the sidebar has no "Insights switches" item (no link to /insights/switches);
//     - /insights/switches shows "Not available yet" and no switch rows;
//     - the browser made no successful request to the switches API (any method);
//   the Super Admin:
//     - the sidebar has the item;
//     - the page shows ten rows, every one Off with its switch unchecked;
//     - GET /api/insights/switches answered 200.
// It never clicks a switch, and fails if the browser sent any PATCH at all.
//
// Needs a running local stack on a THROWAWAY database with synthetic users
// (@integration.invalid) sharing one password:
//
//   INSIGHTS_WEB=http://localhost:3127 INSIGHTS_API=http://localhost:3021/api \
//   INSIGHTS_PASSWORD_FILE=<file holding the password> \
//   INSIGHTS_SUPER_EMAIL=<super admin email> \
//   INSIGHTS_OTHER_EMAILS=<comma-separated emails: admin, manager, team lead, employee, intern, HR...> \
//   node scripts/frontend/verify-insights-switches-ui.mjs
//
// CHROME_PATH overrides the Chrome binary; CHROME_DEBUG_PORT the port (default 9352).
// Exits 1 on any failed check, 2 when it cannot run.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const WEB = process.env.INSIGHTS_WEB ?? 'http://localhost:3000';
const API = process.env.INSIGHTS_API ?? 'http://localhost:3001/api';
const PASSWORD = process.env.INSIGHTS_PASSWORD_FILE ? fs.readFileSync(process.env.INSIGHTS_PASSWORD_FILE, 'utf8').trim() : process.env.INSIGHTS_PASSWORD;
const SUPER = process.env.INSIGHTS_SUPER_EMAIL;
const OTHERS = (process.env.INSIGHTS_OTHER_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH
  ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
const PORT = Number(process.env.CHROME_DEBUG_PORT ?? 9352);
const ROUTE = '/insights/switches';

if (!PASSWORD || !SUPER || !OTHERS.length) {
  console.error('Set INSIGHTS_PASSWORD_FILE, INSIGHTS_SUPER_EMAIL and INSIGHTS_OTHER_EMAILS.');
  process.exit(2);
}
if (!CHROME) {
  console.error('Chrome not found; set CHROME_PATH.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (who, name, ok, detail = '') => results.push([who, name, Boolean(ok), detail]);

async function signIn(email) {
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
  const body = await res.json().catch(() => ({}));
  if (!body.accessToken) throw new Error(`login failed for ${email} (${res.status})`);
  return body;
}

/** Runs in the page: what the sidebar and the switches page show. */
function readPage() {
  const rows = [...document.querySelectorAll('[data-switch-row]')];
  return {
    path: location.pathname,
    sidebarReady: Boolean(document.querySelector('a[href="/settings"]')),
    sidebarItem: Boolean(document.querySelector('a[href="/insights/switches"]')),
    notAvailable: /not available/i.test(document.body.innerText),
    loading: Boolean(document.querySelector('[data-nb-page="switches"] .animate-pulse')),
    rows: rows.map((r) => ({
      key: r.dataset.switchRow,
      state: r.querySelector('[data-switch-state]')?.textContent?.trim() ?? null,
      checked: r.querySelector('[role="switch"]')?.getAttribute('aria-checked') ?? null,
    })),
  };
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'insights-switches-ui-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--hide-scrollbars', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
let exitCode = 0;
try {
  let target;
  for (let i = 0; i < 60 && !target; i += 1) {
    await sleep(300);
    target = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null);
  }
  if (!target) throw new Error('Chrome did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  // Every request to the switches API: method and final status.
  let calls = new Map();
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    if (msg.method === 'Network.requestWillBeSent' && msg.params.request.url.includes('/api/insights/switches')) {
      calls.set(msg.params.requestId, { method: msg.params.request.method, url: msg.params.request.url, status: null });
    }
    if (msg.method === 'Network.responseReceived' && calls.has(msg.params.requestId)) {
      calls.get(msg.params.requestId).status = msg.params.response.status;
    }
  });
  const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description ?? 'page error');
    return res.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  for (const [email, isSuper] of [...OTHERS.map((e) => [e, false]), [SUPER, true]]) {
    const login = await signIn(email);
    const role = login.user?.role?.name ?? '?';
    const who = `${email} (${role}${login.user?.isHR ? ', HR' : ''})`;
    // A fresh app load per user: storage replaced, query cache gone.
    await send('Page.navigate', { url: `${WEB}/login` });
    await sleep(2500);
    const auth = JSON.stringify({ state: { user: login.user, token: login.accessToken, isAuthenticated: true }, version: 0 });
    await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('apex_token', ${JSON.stringify(login.accessToken)}); localStorage.setItem('apex-auth', ${JSON.stringify(auth)}); true`);
    calls = new Map();
    await send('Page.navigate', { url: `${WEB}${ROUTE}` });

    let page = null;
    for (let i = 0, retries = 0; i < 60; i += 1) {
      await sleep(500);
      page = await evaluate(`(${readPage.toString()})()`).catch(() => null);
      if (!page) continue;
      if (retries < 2 && i > 4 && page.path === '/login') { retries += 1; i = 0; await send('Page.navigate', { url: `${WEB}${ROUTE}` }); continue; }
      const done = isSuper ? page.rows.length === 10 && !page.loading && page.rows.every((r) => r.state) : page.notAvailable;
      if (page.sidebarReady && done) break;
    }
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Not now'); b?.click(); return true; })()`);
    await sleep(1500); // let any late request finish before reading the log
    page = await evaluate(`(${readPage.toString()})()`);
    const seen = [...calls.values()];
    check(who, 'stayed on /insights/switches', page.path === ROUTE, page.path);
    check(who, 'no PATCH sent (nothing switched)', !seen.some((c) => c.method === 'PATCH'), JSON.stringify(seen));
    if (isSuper) {
      check(who, 'sidebar shows "Insights switches"', page.sidebarItem);
      check(who, 'GET /api/insights/switches answered 200', seen.some((c) => c.method === 'GET' && c.status === 200), JSON.stringify(seen));
      check(who, 'ten rows', page.rows.length === 10, `found ${page.rows.length}`);
      check(who, 'every row Off, switch unchecked', page.rows.length === 10 && page.rows.every((r) => r.state === 'Off' && r.checked === 'false'), JSON.stringify(page.rows));
    } else {
      check(who, 'sidebar has no "Insights switches" item', page.sidebarReady && !page.sidebarItem, `sidebar rendered: ${page.sidebarReady}`);
      check(who, 'page shows "Not available"', page.notAvailable);
      check(who, 'no switch rows on the page', page.rows.length === 0, `found ${page.rows.length}`);
      check(who, 'no successful switches API call', !seen.some((c) => c.status !== null && c.status >= 200 && c.status < 300), JSON.stringify(seen));
    }
  }
  ws.close();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  exitCode = 2;
} finally {
  chrome.kill();
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

let failed = 0;
for (const [who, name, ok, detail] of results) {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${who}: ${name}${!ok && detail ? ` (${detail})` : ''}`);
}
if (exitCode === 0) {
  console.log(failed ? `\n${failed} of ${results.length} check(s) failed.` : `\nAll ${results.length} switches UI checks passed.`);
  exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
