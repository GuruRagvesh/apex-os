// Rendered layout check for the ten Night Blue insights dashboards.
//
// verify-insights-night-blue.mjs proves the rules it can from the source. This
// script loads every dashboard in headless Chrome at several widths and fails on
// text a person cannot read whole:
//   (a) clipped text: a visible text element whose content is wider or taller than
//       its box (scrollWidth/scrollHeight over clientWidth/clientHeight), including
//       text cut by text-overflow: ellipsis or a line clamp;
//   (b) text, or a chart's drawing, reaching outside its card's content box
//       (the card minus its border and padding);
//   (c) chart text (SVG <text>: ticks, dot labels) overlapping other chart text or
//       falling outside its SVG;
//   (d) a category axis (departments: DepartmentColumnChart x axis,
//       HorizontalBarChart y axis) showing fewer tick labels than it has categories;
//   (e) horizontal scrolling of the page or of any box around the dashboard;
//   (f) a department axis label split inside a word (hyphen) at more than 10px: the
//       kit must first shrink that label, down to 10px, breaking only between words;
//   (g) a donut whose ring is not drawn or is under 96px across (a long legend once
//       squeezed the People department donut down to its centre number);
//   (h) the dashboard list beside the page out of number order (01 to 10);
//   (i) any digit on an insights page (list, KPI figures, chart labels, switches screen)
//       drawn in the app font, whose zero is slashed, instead of the plain-zero digits.
//
// Explicitly not checked:
//   - the visually hidden chart tables (`.sr-only`): hidden on purpose, for screen readers;
//   - inactive chart tooltips (visibility: hidden until hovered);
//   - time axes (days or months on ColumnChart and LineChart slots 1 and 5): recharts
//     thins those labels on purpose (interval "preserveStartEnd"); (c) still fails
//     them if two labels collide;
//   - native <select> boxes (the browser draws their text);
//   - rows of a legend that scrolls on purpose (data-nb-scroll) while scrolled out of
//     view; the scroll box itself must still sit inside its card.
//
// It needs a running local stack (backend + `next start`) with the insights switches
// on and a user who can open every dashboard. No npm dependency: it drives Chrome
// through the DevTools protocol over a websocket (Node 22+ has WebSocket and fetch).
//
//   INSIGHTS_WEB=http://localhost:3117 INSIGHTS_API=http://localhost:3011/api \
//   INSIGHTS_EMAIL=<admin email> INSIGHTS_PASSWORD_FILE=<file holding the password> \
//   node scripts/frontend/verify-insights-layout.mjs [--widths=1440,1100,900,390] [name ...]
//
// CHROME_PATH overrides the Chrome binary. Names filter the dashboards ("assets", "07").
// "switches" adds the switches screen (/insights/switches; needs a Super Admin).
// Prints every violation (dashboard, width, kind, text) and exits 1 on any.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const WEB = process.env.INSIGHTS_WEB ?? 'http://localhost:3000';
const API = process.env.INSIGHTS_API ?? 'http://localhost:3001/api';
const EMAIL = process.env.INSIGHTS_EMAIL;
const PASSWORD = process.env.INSIGHTS_PASSWORD_FILE ? fs.readFileSync(process.env.INSIGHTS_PASSWORD_FILE, 'utf8').trim() : process.env.INSIGHTS_PASSWORD;
const CHROME = process.env.CHROME_PATH
  ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
const PORT = Number(process.env.CHROME_DEBUG_PORT ?? 9351);

const args = process.argv.slice(2);
const widthArg = args.find((a) => a.startsWith('--widths='));
const WIDTHS = widthArg ? widthArg.slice(9).split(',').map(Number) : [1440, 1100, 900, 390];
const only = args.filter((a) => !a.startsWith('--'));

const DASHBOARDS = [
  ['01-attendance', '/insights/attendance'],
  ['02-leave', '/insights/leave'],
  ['03-workday', '/insights/workday'],
  ['04-work-and-output', '/insights/tickets'],
  ['05-accounts-and-projects', '/insights/projects'],
  ['06-people', '/insights/people'],
  ['07-assets', '/insights/assets'],
  ['08-sales', '/insights/sales'],
  ['09-business-overview', '/insights/company'],
  ['10-data-health', '/insights/data-health'],
].filter(([name]) => !only.length || only.some((o) => name.includes(o)))
  // Not a dashboard: the Super Admin switches screen. Checked only when named
  // ("switches"), signed in as a Super Admin; it also passes with every switch off.
  .concat([['11-switches', '/insights/switches']].filter(([name]) => only.some((o) => name.includes(o))));

if (!EMAIL || !PASSWORD) {
  console.error('Set INSIGHTS_EMAIL and INSIGHTS_PASSWORD_FILE (or INSIGHTS_PASSWORD) for a user who can open every dashboard.');
  process.exit(2);
}
if (!CHROME) {
  console.error('Chrome not found; set CHROME_PATH.');
  process.exit(2);
}

/** Runs inside the page. Returns a list of { kind, where, text }. */
async function inspectPage() {
  const TOL = 1;
  const out = [];
  const root = document.querySelector('[data-nb="dashboard"]');
  if (!root) return [{ kind: 'missing', where: 'page', text: 'no [data-nb="dashboard"] on the page' }];

  const short = (s) => String(s).replace(/\s+/g, ' ').trim().slice(0, 90);
  const where = (el) => {
    const card = el.closest('[data-nb="chart-card"], [data-nb="kpi-card"], [data-nb="hero"]');
    if (!card) return 'page';
    if (card.dataset.nb === 'chart-card') return `chart "${card.getAttribute('aria-label')}"`;
    if (card.dataset.nb === 'kpi-card') return `KPI "${short(card.querySelector('[data-nb="kpi-label"]')?.textContent ?? card.textContent)}"`;
    return 'hero';
  };
  const excluded = (el) => Boolean(el.closest('.sr-only, .recharts-tooltip-wrapper, select, option'));
  const visible = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getClientRects().length > 0;
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim();
  const contentBox = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const px = (v) => parseFloat(v) || 0;
    return {
      left: r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft),
      right: r.right - px(cs.borderRightWidth) - px(cs.paddingRight),
      top: r.top + px(cs.borderTopWidth) + px(cs.paddingTop),
      bottom: r.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom),
    };
  };
  const outside = (r, box) => r.left < box.left - TOL || r.right > box.right + TOL || r.top < box.top - TOL || r.bottom > box.bottom + TOL;

  // (a) clipped or overflowing text boxes, and (b) text outside its card.
  for (const el of root.querySelectorAll('*')) {
    if (!(el instanceof HTMLElement) || excluded(el) || !visible(el)) continue;
    const text = ownText(el);
    if (!text) continue;
    const cs = getComputedStyle(el);
    if (cs.display !== 'inline') {
      const wide = el.scrollWidth > el.clientWidth + TOL;
      const tall = el.scrollHeight > el.clientHeight + TOL;
      if (wide || tall) {
        const cut = cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none' || cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
        out.push({ kind: cut ? 'clipped text' : 'text overflows its box', where: where(el), text: `${short(text)} (${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight})` });
      }
    }
    const card = el.closest('[data-nb="chart-card"], [data-nb="kpi-card"], [data-nb="hero"]');
    // A legend that scrolls on purpose (data-nb-scroll): its rows may sit below the
    // visible part; the scroll box itself is checked against the card below.
    if (card && !el.closest('[data-nb-scroll]')) {
      const box = contentBox(card);
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width > 0 && outside(r, box)) {
            out.push({ kind: 'text outside its card', where: where(el), text: short(node.textContent) });
            break;
          }
        }
      }
    }
  }

  // (b) for scrolling legends: the scroll box must sit inside its card.
  for (const sc of root.querySelectorAll('[data-nb-scroll]')) {
    const card = sc.closest('[data-nb="chart-card"]');
    if (card && visible(sc) && outside(sc.getBoundingClientRect(), contentBox(card))) {
      out.push({ kind: 'scrolling legend outside its card', where: where(sc), text: sc.getAttribute('aria-label') ?? '' });
    }
  }

  // (b) for drawings, and (c) chart text overlapping or outside its SVG.
  for (const svg of root.querySelectorAll('svg')) {
    if (excluded(svg) || !visible(svg)) continue;
    const texts = [...svg.querySelectorAll('text')].filter((t) => t.textContent.trim() && visible(t) && t.getBoundingClientRect().width > 0);
    if (!texts.length) continue;
    const sr = svg.getBoundingClientRect();
    const card = svg.closest('[data-nb="chart-card"]');
    if (card && outside(sr, contentBox(card))) out.push({ kind: 'chart outside its card', where: where(svg), text: `${Math.round(sr.width)}x${Math.round(sr.height)}` });
    const rects = texts.map((t) => t.getBoundingClientRect());
    texts.forEach((t, i) => {
      if (outside(rects[i], sr)) out.push({ kind: 'chart text outside its SVG', where: where(svg), text: short(t.textContent) });
      for (let j = i + 1; j < texts.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > TOL && h > TOL) out.push({ kind: 'chart text overlaps', where: where(svg), text: `"${short(t.textContent)}" and "${short(texts[j].textContent)}"` });
      }
    });
  }

  // (d) category axes that drop labels.
  for (const fig of root.querySelectorAll('[data-nb-category-axis]')) {
    if (!visible(fig)) continue;
    const axis = fig.dataset.nbCategoryAxis;
    const want = Number(fig.dataset.nbCategories);
    const shown = [...fig.querySelectorAll(`.recharts-${axis}Axis .recharts-cartesian-axis-tick text`)].filter((t) => t.textContent.trim() && visible(t)).length;
    if (shown < want) out.push({ kind: 'category axis drops labels', where: where(fig), text: `${shown} of ${want} labels on the ${axis} axis` });
  }

  // (f) a department axis label split inside a word while it could still shrink: the kit
  // shrinks a label to 10px before any hyphenated break (marked data-nb-axis-tick).
  for (const t of root.querySelectorAll('text[data-nb-axis-tick]')) {
    if (!visible(t)) continue;
    const size = parseFloat(t.getAttribute('font-size') ?? '0');
    if ([...t.querySelectorAll('tspan')].some((s) => s.textContent.endsWith('-')) && size > 10) {
      out.push({ kind: 'axis label split inside a word above 10px', where: where(t), text: `${short([...t.querySelectorAll('tspan')].map((s) => s.textContent).join(' '))} at ${size}px` });
    }
  }

  // (g) a donut whose ring is not drawn, or is too small to read. The drawing shares its
  // card with the legend; a long legend (one row per department) used to squeeze the
  // drawing to a sliver, so only the centre number showed. A donut is the drawing box
  // that holds a centred overlay (the total); its ring must be drawn and at least
  // DONUT_MIN px on its shorter side.
  const DONUT_MIN = 96;
  for (const box of root.querySelectorAll('[role="img"]')) {
    if (!visible(box) || !box.querySelector(':scope > .pointer-events-none.absolute')) continue;
    const r = box.getBoundingClientRect();
    const ring = [...box.querySelectorAll('.recharts-pie-sector path, path.recharts-sector')].map((p) => p.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
    const side = ring.length
      ? Math.min(Math.max(...ring.map((b) => b.right)) - Math.min(...ring.map((b) => b.left)), Math.max(...ring.map((b) => b.bottom)) - Math.min(...ring.map((b) => b.top)))
      : 0;
    if (side < DONUT_MIN) out.push({ kind: 'donut not drawn or too small', where: where(box), text: `ring ${Math.round(side)}px (drawing box ${Math.round(r.width)}x${Math.round(r.height)}), needs ${DONUT_MIN}px` });
  }

  // (e) horizontal scroll: the page, and every box from the dashboard up.
  for (let el = root; el; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + TOL && (el === document.documentElement || ['auto', 'scroll'].includes(getComputedStyle(el).overflowX))) {
      out.push({ kind: 'horizontal scroll', where: el === document.documentElement ? 'page' : el.tagName.toLowerCase(), text: `${el.scrollWidth} > ${el.clientWidth}` });
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth + TOL) {
    out.push({ kind: 'horizontal scroll', where: 'window', text: `${document.documentElement.scrollWidth} > ${window.innerWidth}` });
  }

  // (h) the dashboard list beside every insights page, in number order (01 to 10).
  const shellRoot = document.querySelector('[data-nb="insights-root"]') ?? root;
  const listed = [...shellRoot.querySelectorAll('aside a[href^="/insights/"]')].map((a) => a.textContent.match(/\b(\d\d)\b/)?.[1]).filter(Boolean);
  if (listed.some((n, i) => i > 0 && Number(n) <= Number(listed[i - 1]))) {
    out.push({ kind: 'dashboard list out of number order', where: 'dashboard list', text: listed.join(', ') });
  }

  // (i) plain zeros: the app font draws 0 with a slash. Every digit on an insights page
  // (dashboard numbers, KPI figures, chart axes and labels, the switches screen) must be
  // drawn with the plain-zero digit faces, and those faces must resolve on this device.
  const loaded = await document.fonts.load('400 16px "NB Plain Digits"', '0');
  if (!loaded.length) out.push({ kind: 'plain-zero digits not loaded', where: 'page', text: 'no "NB Plain Digits" face resolved' });
  const slashed = new Map();
  for (const el of shellRoot.querySelectorAll('*')) {
    if (el.closest('.sr-only, select, option') || !visible(el)) continue;
    const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('');
    if (!/\d/.test(own)) continue;
    const first = getComputedStyle(el).fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    if (first !== 'NB Plain Digits') slashed.set(where(el), `${short(own)} (font: ${first})`);
  }
  for (const [at, text] of slashed) out.push({ kind: 'digits in the slashed-zero font', where: at, text });
  return out;
}

// ── Chrome over the DevTools protocol ────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const login = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
}).then((r) => r.json());
if (!login.accessToken) {
  console.error('Login failed; check INSIGHTS_EMAIL / INSIGHTS_PASSWORD_FILE and that the backend is running.');
  process.exit(2);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'insights-layout-'));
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
  const resize = (width) => send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 768 });

  await send('Page.enable');
  await send('Runtime.enable');
  await resize(1440);
  const auth = JSON.stringify({ state: { user: login.user, token: login.accessToken, isAuthenticated: true }, version: 0 });
  await send('Page.navigate', { url: `${WEB}/login` });
  await sleep(3000);
  await evaluate(`localStorage.setItem('apex_token', ${JSON.stringify(login.accessToken)}); localStorage.setItem('apex-auth', ${JSON.stringify(auth)}); true`);

  let total = 0;
  for (const width of WIDTHS) {
    for (const [name, route] of DASHBOARDS) {
      await resize(width);
      await send('Page.navigate', { url: `${WEB}${route}` });
      // Ready: the dashboard is on the page and nothing is still loading. Sent to the
      // sign-in page (the first page opened after signing in can miss the session):
      // open the dashboard again, up to twice.
      let ready = false;
      for (let i = 0, retries = 0; i < 60 && !ready; i += 1) {
        await sleep(500);
        if (retries < 2 && i > 4 && (await evaluate('location.pathname').catch(() => '')) === '/login') {
          retries += 1;
          i = 0;
          await send('Page.navigate', { url: `${WEB}${route}` });
          continue;
        }
        ready = await evaluate(`(() => { const r = document.querySelector('[data-nb="dashboard"]'); return Boolean(r) && !r.querySelector('.animate-pulse'); })()`).catch(() => false);
      }
      await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Not now'); b?.click(); return true; })()`);
      await sleep(1500);
      const found = ready ? await evaluate(`(${inspectPage.toString()})()`) : [{ kind: 'not loaded', where: 'page', text: 'the dashboard did not finish loading in 30s' }];
      const unique = [...new Map(found.map((v) => [`${v.kind}|${v.where}|${v.text}`, v])).values()];
      total += unique.length;
      console.log(`${unique.length ? 'FAIL' : 'PASS'} ${name} @${width}px${unique.length ? ` (${unique.length})` : ''}`);
      for (const v of unique) console.log(`  ${name} @${width}px  ${v.kind}  ${v.where}: ${v.text}`);
    }
  }
  console.log(total ? `\n${total} layout violation(s).` : '\nNo layout violations.');
  exitCode = total ? 1 : 0;
  ws.close();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  exitCode = 2;
} finally {
  chrome.kill();
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(exitCode);
