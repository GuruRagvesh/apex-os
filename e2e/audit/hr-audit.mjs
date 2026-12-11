// HR Management control-matrix audit (local stack only).
//
// For every role and page: console errors, failed API calls, load time,
// sideways scroll at 1680/1280/1024/820/390, keyboard reachability, and an
// inventory of every control with its state. Enabled controls get a click
// probe ("does something": URL, DOM, dialog or network change). Writes
// audit-out/raw.json; build-matrix.mjs turns it into CONTROL-MATRIX rows.
//
// Usage (local only):
//   AUDIT_BASE=http://localhost:3127 AUDIT_PASSWORD=<local synthetic password> node e2e/audit/hr-audit.mjs [roles] [pages]
// Never point this at staging or production.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.AUDIT_BASE || 'http://localhost:3127';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error(`AUDIT_BASE must be a local address, got ${BASE}`);
const PASSWORD = process.env.AUDIT_PASSWORD;
if (!PASSWORD) throw new Error('AUDIT_PASSWORD is not set');
const OUT = process.env.AUDIT_OUT || path.resolve('audit-out');
fs.mkdirSync(OUT, { recursive: true });

export const ROLES = {
  super: 'super.admin@integration.invalid',
  admin: 'admin@integration.invalid',
  hr: 'hr@integration.invalid',
  manager: 'manager@integration.invalid',
  teamlead: 'teamlead@integration.invalid',
  employee: 'employee@integration.invalid',
  intern: 'intern@integration.invalid',
};

export const PAGES = [
  { id: 'people', path: '/analytics/hr/people' },
  { id: 'att-analytics', path: '/analytics/hr/attendance#analytics' },
  { id: 'att-daily', path: '/analytics/hr/attendance#daily' },
  { id: 'att-requests', path: '/analytics/hr/attendance#requests' },
  { id: 'att-monthly', path: '/analytics/hr/attendance#monthly' },
  { id: 'assets-analytics', path: '/analytics/hr/assets#analytics' },
  { id: 'assets-register', path: '/analytics/hr/assets#register' },
  { id: 'assets-requests', path: '/analytics/hr/assets#requests' },
  { id: 'my-assets', path: '/my-assets' },
  { id: 'my-assets-waiting', path: '/my-assets?tab=waiting' },
  { id: 'asset-forms', path: '/asset-forms' },
  { id: 'dashboard', path: '/dashboard' },
  // Work and Productivity, Tickets (#321): audited with its switch on locally only.
  { id: 'tickets', path: '/analytics/work/tickets' },
  // My Team: a page while HR Management is off; with the switches on, /team redirects.
  { id: 'my-team', path: '/team' },
];
export const REDIRECTS = ['/insights', '/team', '/analytics', '/attendance/admin', '/assets', '/asset-forms', '/leave', '/analytics/hr'];
const WIDTHS = [1680, 1280, 1024, 820, 390];
// Never click these in a probe: they change data or end the session.
const NO_CLICK = /(delete|remove|retire|sign ?out|log ?out|logout|confirm|submit|save|send|approve|reject|handed over|mark |cancel request|upload)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Sign in once per role; one retry, so a single slow sign-in does not end the whole run. */
async function login(browser, role) {
  try {
    return await loginOnce(browser, role);
  } catch (e) {
    console.log(`sign-in for ${role} failed once (${String(e.message || e).split(String.fromCharCode(10))[0]}); retrying`);
    return loginOnce(browser, role);
  }
}

async function loginOnce(browser, role) {
  const statePath = path.join(OUT, `state-${role}.json`);
  if (fs.existsSync(statePath)) return statePath;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.fill('input[type="email"]', ROLES[role]);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  for (let i = 0; i < 3; i++) {
    if (page.url().includes('/welcome')) {
      const b = page.locator('button:has-text("Enter Apex OS")');
      await b.waitFor({ state: 'visible', timeout: 30000 });
      await b.click();
      await page.waitForURL((u) => !u.pathname.startsWith('/welcome'), { timeout: 30000 });
    }
    if (page.url().includes('/select-mode')) {
      const b = page.locator('button', { has: page.locator('h2') }).first();
      await b.waitFor({ state: 'visible', timeout: 30000 });
      await b.click();
      await page.waitForURL((u) => !u.pathname.startsWith('/select-mode'), { timeout: 30000 });
    }
  }
  await ctx.storageState({ path: statePath });
  await ctx.close();
  return statePath;
}

/** Every control inside the page body except the sidebar, with label, state and visible reason. */
async function inventory(page) {
  return page.evaluate(() => {
    const side = document.querySelector('aside, nav[aria-label*="ain" i], [data-sidebar]');
    const els = [...document.querySelectorAll('button, a[href], select, input, textarea, [role="button"], [role="tab"], [role="link"], [role="combobox"]')];
    const out = [];
    const seen = new Set();
    const floating = (el) => {
      // Global floating widgets (workday timer, toasts) are not part of the page.
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.matches('[role="dialog"], dialog')) return false;
        if (getComputedStyle(n).position === 'fixed') return true;
      }
      return false;
    };
    for (const el of els) {
      if (side && side.contains(el)) continue;
      if (floating(el)) continue;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || st.display === 'none') continue;
      const tag = el.tagName.toLowerCase();
      const type = el.getAttribute('type') || '';
      let label = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (tag === 'select') label = el.getAttribute('aria-label') || el.options[el.selectedIndex]?.text || label;
      if (!label) label = `${tag}${type ? `[${type}]` : ''}`;
      const disabled = el.disabled === true || el.getAttribute('aria-disabled') === 'true';
      const desc = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.innerText || '').join(' ');
      const reason = (el.getAttribute('title') || desc || el.closest('[title]')?.getAttribute('title') || '').trim().slice(0, 140);
      const key = `${tag}|${label}|${disabled}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const focusable = el.tabIndex >= 0 && !disabled;
      out.push({ tag, type, role: el.getAttribute('role') || '', label, disabled, reason, selected: el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'page' || el.getAttribute('aria-current') === 'true', href: tag === 'a' ? el.getAttribute('href') : null, focusable, idx: els.indexOf(el) });
    }
    return out;
  });
}

async function sideways(page) {
  const res = {};
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 900 });
    await sleep(400);
    res[w] = await page.evaluate(() => {
      const se = document.scrollingElement;
      const over = se.scrollWidth - se.clientWidth;
      return over > 1 ? over : 0;
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  return res;
}

const SEL = 'button, a[href], select, input, textarea, [role="button"], [role="tab"], [role="link"], [role="combobox"]';

/** Marks the first visible control with the same tag and label; true when found. */
async function mark(page, ctrl) {
  return page.evaluate(({ sel, tag, label }) => {
    document.querySelectorAll('[data-audit-probe]').forEach((e) => e.removeAttribute('data-audit-probe'));
    const side = document.querySelector('aside, nav[aria-label*="ain" i], [data-sidebar]');
    for (const el of document.querySelectorAll(sel)) {
      if (el.tagName.toLowerCase() !== tag) continue;
      if (side && side.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const t = el.getAttribute('type') || '';
      let l = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (tag === 'select') l = el.getAttribute('aria-label') || el.options[el.selectedIndex]?.text || l;
      if (!l) l = `${tag}${t ? `[${t}]` : ''}`;
      if (l !== label) continue;
      el.setAttribute('data-audit-probe', '1');
      el.scrollIntoView({ block: 'center' });
      return true;
    }
    return false;
  }, { sel: SEL, tag: ctrl.tag, label: ctrl.label });
}

async function probeOnce(page, ctrl) {
  const found = await mark(page, ctrl);
  const before = { url: page.url(), html: await page.evaluate(() => (() => { const h = document.body.innerHTML; let x = 0; for (let i = 0; i < h.length; i++) x = (x * 31 + h.charCodeAt(i)) | 0; return document.body.innerText.length + ':' + x; })()) };
  let requests = 0;
  const onReq = (r) => { if (r.url().includes('/api/')) requests++; };
  page.on('request', onReq);
  let error = null;
  let accepted = false; // a text field that kept what was typed works, even if nothing else on the page moves
  try {
    if (!found) throw new Error('gone');
    const handle = page.locator('[data-audit-probe]').first();
    if (ctrl.tag === 'select') {
      const opts = await handle.evaluate((s) => [...s.options].map((o) => o.value));
      if (opts.length > 1) await handle.selectOption(opts[1]);
    } else if (ctrl.tag === 'input' && ctrl.type === 'date') {
      await handle.fill(new Date().toISOString().slice(0, 10));
    } else if (ctrl.tag === 'input' && ctrl.type === 'month') {
      await handle.fill(new Date().toISOString().slice(0, 7));
    } else if (ctrl.tag === 'input' && !['checkbox', 'radio', 'button', 'submit'].includes(ctrl.type)) {
      await handle.fill('a');
      accepted = (await handle.inputValue()) === 'a';
    } else if (ctrl.tag === 'textarea') {
      await handle.fill('audit note');
      accepted = (await handle.inputValue()) === 'audit note';
    } else {
      await handle.click({ timeout: 4000 });
    }
    await sleep(900);
  } catch (e) {
    error = String(e.message || e).split(String.fromCharCode(10))[0].slice(0, 120);
  }
  page.off('request', onReq);
  const after = { url: page.url(), html: await page.evaluate(() => (() => { const h = document.body.innerHTML; let x = 0; for (let i = 0; i < h.length; i++) x = (x * 31 + h.charCodeAt(i)) | 0; return document.body.innerText.length + ':' + x; })()), dialog: await page.locator('[role="dialog"], dialog[open]').count() };
  const changed = accepted || after.url !== before.url || after.html !== before.html || after.dialog > 0 || requests > 0;
  return { changed, accepted, urlAfter: after.url !== before.url ? after.url : null, dialog: after.dialog > 0, requests, error };
}

/** A work-status break (e.g. "Call") from an earlier probe covers the page; end it so controls can be clicked. */
async function resumeIfOnBreak(page) {
  // The product asks for a second click ("Click again to resume") before it ends the break.
  for (let i = 0; i < 2; i++) {
    const btn = page.getByRole("button", { name: /resume/i });
    if (!(await btn.count())) return;
    try { await btn.first().click({ timeout: 4000 }); await sleep(1500); } catch { return; /* overlay stays; the rows will show it */ }
  }
}

async function reload(page, pg) {
  // A hash-only goto is same-document and would keep open popovers; leave the page first.
  await page.goto('about:blank');
  await page.goto(`${BASE}${pg.path}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  try { await page.waitForLoadState('networkidle', { timeout: 20000 }); } catch { /* */ }
  await sleep(500);
  await resumeIfOnBreak(page);
}

/** Click one control; on a probe failure, retry once on a freshly loaded page so earlier clicks can't hide it. */
async function probe(page, ctrl, pg) {
  let res = await probeOnce(page, ctrl);
  if (res.error) {
    await reload(page, pg);
    res = await probeOnce(page, ctrl);
    res.retried = true;
  }
  return res;
}

async function auditPage(browser, statePath, role, pg, doProbe) {
  const ctx = await browser.newContext({ storageState: statePath, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const failed = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) failed.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
  page.on('requestfailed', (r) => { if (r.url().includes('/api/')) failed.push(`FAILED ${r.method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')} ${r.failure()?.errorText ?? ''}`); });
  const t0 = Date.now();
  await page.goto(`${BASE}${pg.path}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  try { await page.waitForLoadState('networkidle', { timeout: 30000 }); } catch { /* keep going */ }
  // Wait until no "Loading" text remains (max 20 s).
  for (let i = 0; i < 40; i++) {
    const loading = await page.evaluate(() => /Loading/.test(document.querySelector('main')?.innerText ?? document.body.innerText));
    if (!loading) break;
    await sleep(500);
  }
  const loadMs = Date.now() - t0;
  await resumeIfOnBreak(page);
  const finalUrl = page.url().replace(BASE, '');
  const text = (await page.evaluate(() => (document.querySelector('main')?.innerText ?? document.body.innerText))).slice(0, 4000);
  await page.screenshot({ path: path.join(OUT, `${role}-${pg.id}.png`), fullPage: false });
  const controls = await inventory(page);
  const scroll = await sideways(page);
  const unfocusable = controls.filter((c) => !c.disabled && !c.focusable).map((c) => c.label);
  // A retired page that redirects to the home dashboard (e.g. /team for an employee) is checked for
  // health only, like the dashboard itself: the dashboard's controls are outside this audit.
  const landedOnDashboard = /^\/dashboard(\?|$)/.test(finalUrl) && pg.id !== 'dashboard';
  if (doProbe && !landedOnDashboard) {
    for (const c of controls) {
      if (c.disabled || NO_CLICK.test(c.label) || (c.href && /^https?:/.test(c.href))) continue;
      c.probe = await probe(page, c, pg);
      // Back to the page as loaded: close what opened, reload if we left or a dialog stays open.
      await page.keyboard.press('Escape').catch(() => {});
      const stuck = await page.locator('[role="dialog"], dialog[open]').count();
      if (page.url().replace(BASE, '') !== finalUrl || stuck > 0) await reload(page, pg);
    }
  }
  await ctx.close();
  return { role, page: pg.id, path: pg.path, finalUrl, loadMs, consoleErrors: [...new Set(consoleErrors)], failed: [...new Set(failed)], scroll, unfocusable, controls, text };
}

async function sidebar(browser, statePath, role) {
  const ctx = await browser.newContext({ storageState: statePath, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  try { await page.waitForLoadState('networkidle', { timeout: 30000 }); } catch { /* */ }
  await sleep(1500);
  const links = await page.evaluate(() => {
    const side = document.querySelector('aside') || document.querySelector('nav');
    if (!side) return [];
    return [...side.querySelectorAll('a[href], button')].map((a) => ({ label: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') })).filter((l) => l.label);
  });
  const redirects = [];
  for (const r of REDIRECTS) {
    await page.goto(`${BASE}${r}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    try { await page.waitForLoadState('networkidle', { timeout: 20000 }); } catch { /* */ }
    await sleep(1200);
    redirects.push({ from: r, to: page.url().replace(BASE, ''), heading: (await page.evaluate(() => document.querySelector('h1')?.innerText ?? '')).slice(0, 80) });
  }
  await ctx.close();
  return { role, links, redirects };
}

const roles = (process.argv[2] || Object.keys(ROLES).join(',')).split(',');
const pageIds = process.argv[3] ? process.argv[3].split(',') : PAGES.map((p) => p.id);
const doProbe = process.env.AUDIT_PROBE !== '0';
const browser = await chromium.launch();
const result = { base: BASE, at: new Date().toISOString(), pages: [], sidebars: [] };
for (const role of roles) {
  const statePath = await login(browser, role);
  result.sidebars.push(await sidebar(browser, statePath, role));
  for (const pg of PAGES.filter((p) => pageIds.includes(p.id))) {
    process.stdout.write(`${role} ${pg.id} … `);
    try {
      // One stuck page (an open dialog, a hung request) must not hold the whole run.
      const PAGE_LIMIT_MS = Number(process.env.AUDIT_PAGE_LIMIT_MS || 240000);
      const r = await Promise.race([
        auditPage(browser, statePath, role, pg, doProbe && pg.id !== 'dashboard'),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`page did not finish within ${PAGE_LIMIT_MS / 1000}s`)), PAGE_LIMIT_MS)),
      ]);
      result.pages.push(r);
      console.log(`${r.loadMs}ms, ${r.controls.length} controls, ${r.consoleErrors.length} console, ${r.failed.length} failed`);
    } catch (e) {
      console.log(`ERROR ${e.message}`);
      result.pages.push({ role, page: pg.id, path: pg.path, error: String(e.message) });
    }
  }
}
await browser.close();
const file = path.join(OUT, `raw-${roles.join('_')}.json`);
fs.writeFileSync(file, JSON.stringify(result, null, 2));
console.log(`wrote ${file}`);
