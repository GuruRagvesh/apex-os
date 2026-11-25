// Rendered check of the Insights page's tabs, role by role (owner decision,
// 24 Nov 2026: the dashboards are always on and access is by role only).
//
// For each role it signs in through the API and checks, in headless Chrome:
//   (1) the tab row shows exactly that role's tabs, in number order;
//   (2) "/insights" opens the first allowed tab, and so does a tab address the
//       role may not open;
//   (3) the hero says "Insights" and the open tab is marked aria-current;
// and, against the API with the role's token:
//   (4) GET /insights/access lists exactly those tabs;
//   (5) every dashboard endpoint answers 200 for those tabs and 403 for the others.
//
// It needs a running local stack (backend + `next start`) and one account per
// role, all with the same test password:
//
//   INSIGHTS_WEB=http://localhost:3117 INSIGHTS_API=http://localhost:3011/api \
//   INSIGHTS_PASSWORD_FILE=<file> INSIGHTS_ROLE_EMAILS='employee=…,intern=…,teamLead=…,manager=…,hrEmployee=…,hrManager=…,admin=…,superAdmin=…' \
//   node scripts/frontend/verify-insights-tabs.mjs
//
// No npm dependency (Chrome over the DevTools protocol, Node 22+). Exits 1 on any failure.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const WEB = process.env.INSIGHTS_WEB ?? 'http://localhost:3000';
const API = process.env.INSIGHTS_API ?? 'http://localhost:3001/api';
const PASSWORD = process.env.INSIGHTS_PASSWORD_FILE ? fs.readFileSync(process.env.INSIGHTS_PASSWORD_FILE, 'utf8').trim() : process.env.INSIGHTS_PASSWORD;
const EMAILS = Object.fromEntries((process.env.INSIGHTS_ROLE_EMAILS ?? '').split(',').filter(Boolean).map((pair) => pair.split('=').map((s) => s.trim())));
const CHROME = process.env.CHROME_PATH
  ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
const PORT = Number(process.env.CHROME_DEBUG_PORT ?? 9353);

const TABS = [
  ['attendance', '01 Attendance', '/insights/attendance', '/insights/attendance/dashboard'],
  ['leave', '02 Leave', '/insights/leave', '/insights/leave/dashboard'],
  ['workday', '03 Workday', '/insights/workday', '/insights/workday/dashboard'],
  ['tickets', '04 Work and Output', '/insights/tickets', '/insights/tickets/dashboard'],
  ['projects', '05 Accounts and Projects', '/insights/projects', '/insights/projects/dashboard'],
  ['people', '06 People', '/insights/people', '/insights/people/dashboard'],
  ['assets', '07 Assets', '/insights/assets', '/insights/assets/dashboard'],
  ['sales', '08 Sales', '/insights/sales', '/insights/sales/dashboard'],
  ['company', '09 Business Overview', '/insights/company', '/insights/company/dashboard'],
  ['dataHealth', '10 Data Health', '/insights/data-health', '/insights/data-health/dashboard'],
];
const TEAM = ['attendance', 'leave', 'workday', 'tickets', 'projects'];
const COMPANY = [...TEAM, 'people', 'assets', 'dataHealth'];
const ALL = TABS.map((t) => t[0]);
/** The owner's access rule, exactly. */
const EXPECTED = {
  employee: ['attendance'],
  intern: ['attendance'],
  teamLead: TEAM,
  manager: TEAM,
  hrEmployee: COMPANY,
  hrManager: COMPANY,
  admin: ALL,
  superAdmin: ALL,
};

const missing = Object.keys(EXPECTED).filter((role) => !EMAILS[role]);
if (!PASSWORD || missing.length) {
  console.error(`Set INSIGHTS_PASSWORD_FILE and INSIGHTS_ROLE_EMAILS (missing: ${missing.join(', ') || 'password'}).`);
  process.exit(2);
}
if (!CHROME) {
  console.error('Chrome not found; set CHROME_PATH.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const fail = (role, what) => failures.push(`${role}: ${what}`);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'insights-tabs-'));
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
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description ?? 'page error');
    return res.result?.result?.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  /** Opens an address and waits until the tab row shows (or 20s), returning what the page shows. */
  const openAndRead = async (route) => {
    await send('Page.navigate', { url: `${WEB}${route}` });
    let seen = null;
    for (let i = 0; i < 40; i += 1) {
      await sleep(500);
      seen = await evaluate(`(() => {
        const tabs = [...document.querySelectorAll('[data-nb="insights-tabs"] a')];
        const hero = document.querySelector('[data-nb="insights-hero"] h1');
        return {
          path: location.pathname,
          tabs: tabs.map((a) => a.textContent.replace(/\\s+/g, ' ').trim()),
          current: tabs.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href')),
          hero: hero ? hero.textContent.trim() : null,
          dashboard: Boolean(document.querySelector('[data-nb="dashboard"]')),
        };
      })()`).catch(() => null);
      if (seen && seen.tabs.length && seen.path !== '/insights' && seen.dashboard) break;
    }
    return seen;
  };

  for (const [role, allowed] of Object.entries(EXPECTED)) {
    const login = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAILS[role], password: PASSWORD }),
    }).then((r) => r.json());
    if (!login.accessToken) { fail(role, 'could not sign in'); continue; }
    const auth = { authorization: `Bearer ${login.accessToken}` };

    // (4) and (5): the API.
    const access = await fetch(`${API}/insights/access`, { headers: auth }).then((r) => r.json());
    const listed = Object.entries(access.dashboards ?? {}).filter(([, on]) => on).map(([k]) => k);
    if (listed.sort().join() !== [...allowed].sort().join()) fail(role, `GET /insights/access lists ${listed.join(', ')}; expected ${allowed.join(', ')}`);
    for (const [key, , , endpoint] of TABS) {
      const status = await fetch(`${API}${endpoint}`, { headers: auth }).then((r) => r.status);
      const want = allowed.includes(key) ? 200 : 403;
      if (status !== want) fail(role, `${endpoint} answered ${status}; expected ${want}`);
    }

    // (1) to (3): the page.
    const authState = JSON.stringify({ state: { user: login.user, token: login.accessToken, isAuthenticated: true }, version: 0 });
    await send('Page.navigate', { url: `${WEB}/login` });
    await sleep(2500);
    await evaluate(`localStorage.clear(); localStorage.setItem('apex_token', ${JSON.stringify(login.accessToken)}); localStorage.setItem('apex-auth', ${JSON.stringify(authState)}); true`);
    const wantTabs = TABS.filter((t) => allowed.includes(t[0])).map((t) => t[1]);
    const first = TABS.find((t) => allowed.includes(t[0]))[2];

    let seen = await openAndRead('/insights');
    if (!seen) { fail(role, '/insights did not load'); continue; }
    if (seen.path !== first) fail(role, `/insights opened ${seen.path}; expected ${first}`);
    if (seen.tabs.join(' | ') !== wantTabs.join(' | ')) fail(role, `tabs shown: ${seen.tabs.join(' | ')}; expected: ${wantTabs.join(' | ')}`);
    if (seen.hero !== 'Insights') fail(role, `hero title is ${JSON.stringify(seen.hero)}`);
    if (seen.current.join() !== first) fail(role, `aria-current on ${seen.current.join(', ') || 'nothing'}; expected ${first}`);

    const closed = TABS.find((t) => !allowed.includes(t[0]));
    if (closed) {
      seen = await openAndRead(closed[2]);
      if (!seen || seen.path !== first) fail(role, `${closed[2]} (not allowed) ended on ${seen?.path}; expected ${first}`);
    }
    console.log(`${failures.some((f) => f.startsWith(`${role}:`)) ? 'FAIL' : 'PASS'} ${role}: ${wantTabs.length} tab(s)`);
  }
  ws.close();
  for (const f of failures) console.log(`  ${f}`);
  console.log(failures.length ? `\n${failures.length} failure(s).` : '\nEvery role sees exactly its tabs; the API refuses the others.');
  exitCode = failures.length ? 1 : 0;
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  exitCode = 2;
} finally {
  chrome.kill();
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(exitCode);
