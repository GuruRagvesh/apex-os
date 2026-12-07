// Static checks for the Night Blue insights kit and every dashboard built on it.
// There is no frontend test runner in this repo, so this script stands in for a
// render test: it proves from the source that each dashboard passes exactly six
// KPI cards and six chart cards to the one layout, and that the kit keeps the
// design rules (tokens only, one gradient, no text under 11.5px, text
// alternatives on charts, server-side flags).
//
// Run from the repo root: node scripts/frontend/verify-insights-night-blue.mjs
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { stripTypeScriptTypes } from 'node:module';

const root = process.cwd();
const kitDir = path.join(root, 'frontend/components/insights');
const read = (p) => fs.readFileSync(p, 'utf8');
const rel = (p) => path.relative(root, p).split(path.sep).join('/');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(e.name) ? [p] : [];
  });
}

/** Text of the bracketed block that opens at `open` (index of '[' or '{'), strings and comments skipped. */
function block(text, open) {
  const pairs = { '[': ']', '{': '}', '(': ')' };
  const stack = [];
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); continue; }
    if (ch === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
      i = j;
      continue;
    }
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === stack[stack.length - 1]) {
      stack.pop();
      if (!stack.length) return text.slice(open, i + 1);
    }
  }
  return null;
}

/** Number of top-level elements in an array literal's text "[a, b, c]". */
function topLevelCount(arrayText) {
  const inner = arrayText.slice(1, -1);
  let depth = 0;
  let count = 0;
  let sawToken = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < inner.length && inner[j] !== ch) j += inner[j] === '\\' ? 2 : 1;
      i = j;
      sawToken = true;
      continue;
    }
    if ('[{('.includes(ch)) depth += 1;
    else if (')}]'.includes(ch)) depth -= 1;
    if (depth === 0 && ch === ',') {
      if (sawToken) count += 1;
      sawToken = false;
    } else if (!/\s/.test(ch)) sawToken = true;
  }
  return count + (sawToken ? 1 : 0);
}

/** The array returned by the function declared with `): <returnType> {`. */
function returnedArray(text, returnType) {
  const at = text.indexOf(`): ${returnType} {`);
  if (at < 0) return null;
  const body = block(text, text.indexOf('{', at + returnType.length + 3));
  const ret = body.lastIndexOf('return [');
  return ret < 0 ? null : block(body, ret + 'return '.length);
}

const checks = [];
const check = (name, ok, detail = '') => checks.push([name, Boolean(ok), detail]);

// ── The layout enforces six and six ────────────────────────────────────────
const layout = read(path.join(kitDir, 'dashboard-layout.tsx'));
check('layout: Six<T> is a six-tuple', /type Six<T> = readonly \[T, T, T, T, T, T\]/.test(layout));
check('layout: kpis typed Six<KpiCardProps>', layout.includes('kpis: Six<KpiCardProps>'));
check('layout: charts typed Six<ChartSlot>', layout.includes('charts: Six<ChartSlot>'));
check('layout: every KPI renders a KpiCard', /kpis\.map\([^)]*\)\s*=>\s*\(\s*<KpiCard/.test(layout));
check('layout: every chart renders a ChartCard', /charts\.map\(/.test(layout) && layout.includes('<ChartCard {...card}>'));
check('layout: wide-narrow rows on a 3-column grid, 12px gap', layout.includes(':grid-cols-3') && layout.includes(":col-span-2'") && read(path.join(kitDir, 'tokens.ts')).includes('NB_GAP = 12'));
check('layout: columns follow the dashboard width (container queries), not the window', layout.includes('[container-type:inline-size]') && !/\b(sm|md|lg|xl):grid-cols/.test(layout));

// ── Every dashboard passes exactly 6 KPIs and 6 charts ─────────────────────
const files = walk(kitDir);
const screens = files.filter((f) => f.endsWith('.tsx') && !f.endsWith('dashboard-layout.tsx') && read(f).includes('<NightBlueDashboard'));
check('at least one dashboard uses the layout', screens.length > 0);
for (const screen of screens) {
  const text = read(screen);
  const kpis = returnedArray(text, 'Six<KpiCardProps>');
  const charts = returnedArray(text, 'Six<ChartSlot>');
  check(`${rel(screen)}: exactly 6 KPI cards`, kpis && topLevelCount(kpis) === 6, kpis ? `found ${topLevelCount(kpis)}` : 'no function returning Six<KpiCardProps>');
  check(`${rel(screen)}: exactly 6 chart cards`, charts && topLevelCount(charts) === 6, charts ? `found ${topLevelCount(charts)}` : 'no function returning Six<ChartSlot>');
  const flagged = [...text.matchAll(/flagged:\s*([^,\n]+)/g)].map((m) => m[1].trim());
  check(`${rel(screen)}: every flag comes from the server payload`, flagged.length === 12 && flagged.every((f) => /^flags\?\.\w+$/.test(f)), flagged.join(' | '));
}

// ── Registry: every Insights tab has a route ────────────────────────────────
const nav = read(path.join(kitDir, 'insights-nav.ts'));
const entries = [...nav.matchAll(/\{ key: '(\w+)', number: '(\d\d)', label: '([^']+)', href: '([^']+)'/g)];
check('registry: at least one dashboard', entries.length > 0);
const numbers = entries.map((e) => e[2]);
check('registry: Insights tabs in number order (01 to 10)', numbers.length === 10 && numbers.every((n, i) => Number(n) === i + 1), numbers.join(','));
check('Total Hours shows the server text (one shared formatter) on 04, 05 and 09', ['tickets/tickets-dashboard-screen.tsx', 'projects/projects-dashboard-screen.tsx', 'company/company-dashboard-screen.tsx'].every((f) => read(path.join(kitDir, f)).includes('value: k ? k.totalHours.text : null')));
// Plain zeros: the app font's 0 is slashed. Every insights page takes digits from
// the plain-zero faces (NB_FONT on the insights root); nothing in the kit picks its own font.
{
  const tokensTs = read(path.join(kitDir, 'tokens.ts'));
  const shell = read(path.join(kitDir, 'insights-shell.tsx'));
  check('plain zeros: digit faces cover only 0-9', tokensTs.includes('unicode-range:U+0030-0039') && /NB_FONT = `'\$\{NB_DIGITS_FAMILY\}', 'Hyperlegible Sans'/.test(tokensTs));
  check('plain zeros: the insights root uses NB_FONT and loads the digit faces', shell.includes('fontFamily: NB_FONT') && shell.includes("'--font-sans': NB_FONT") && shell.includes('{NB_DIGITS_FONT_FACES}'));
  const ownFont = files.filter((f) => !f.endsWith('tokens.ts') && !f.endsWith('insights-shell.tsx') && /fontFamily\s*:|font-family\s*:|font-mono|slashed-zero|fontVariantNumeric|font-feature/.test(read(f)));
  check('plain zeros: no other font, monospace or zero setting in the kit', ownFont.length === 0, ownFont.map(rel).join(', '));
}
for (const [, key, , , href] of entries) {
  const page = path.join(root, 'frontend/app/(dashboard)', href, 'page.tsx');
  check(`registry: ${key} has a page at ${href}`, fs.existsSync(page));
}
{
  const shell = read(path.join(kitDir, 'insights-shell.tsx'));
  check('Insights page: the layout uses InsightsShell with a hero titled "Insights" and a tab row', read(path.join(root, 'frontend/app/(dashboard)/insights/layout.tsx')).includes('InsightsShell') && shell.includes('data-nb="insights-hero"') && />\s*Insights\s*</.test(shell) && shell.includes('<TabRow'));
  check('Insights page: tabs come from the role-based access (no switches)', shell.includes('useInsightsAccess') && shell.includes('tabEntries('));
  check('Insights page: the tab row scrolls sideways on narrow screens', /data-nb="insights-tabs"[^>]*overflow-x-auto/.test(shell));
  check('Insights page: /insights and old addresses open the first allowed tab', fs.existsSync(path.join(root, 'frontend/app/(dashboard)/insights/page.tsx')) && fs.existsSync(path.join(root, 'frontend/app/(dashboard)/insights/[...rest]/page.tsx')) && shell.includes('router.replace(target)'));
  check('no left dashboard list and no switches screen', !fs.existsSync(path.join(kitDir, 'dashboard-switcher.tsx')) && !fs.existsSync(path.join(kitDir, 'switches')));
}

// ── Design rules ───────────────────────────────────────────────────────────
const nonToken = files.filter((f) => !f.endsWith('tokens.ts'));
const hex = nonToken.filter((f) => /#[0-9A-Fa-f]{3,8}\b/.test(read(f).replace(/^\s*(\/\/|\*).*$/gm, '')));
check('no hex colour outside tokens.ts', hex.length === 0, hex.map(rel).join(', '));
const gradients = nonToken.filter((f) => /gradient\(/.test(read(f)));
check('the only gradient is the hero token', gradients.length === 0 && read(path.join(kitDir, 'tokens.ts')).match(/gradient\(/g)?.length === 1, gradients.map(rel).join(', '));
const small = [];
for (const f of files) {
  const text = read(f);
  for (const m of text.matchAll(/fontSize:\s*([\d.]+)/g)) if (Number(m[1]) < 11.5) small.push(`${rel(f)} fontSize ${m[1]}`);
  for (const m of text.matchAll(/text-\[([\d.]+)px\]/g)) if (Number(m[1]) < 11.5) small.push(`${rel(f)} text-[${m[1]}px]`);
  if (/\btext-(2xs|\[0?\.\d+rem\])/.test(text)) small.push(`${rel(f)} tiny text class`);
}
check('no text under 11.5px', small.length === 0, small.join(', '));
const tokens = read(path.join(kitDir, 'tokens.ts'));
check('tokens: min text 11.5', tokens.includes('min: 11.5'));
// The one exception to 11.5px (owner's instruction): a department axis tick label may
// shrink to 10px before a word is split. Only NB_TEXT.axisFloor may be under 11.5, and
// only the axis-label layout may read it.
const textBlock = tokens.slice(tokens.indexOf('export const NB_TEXT'), tokens.indexOf('} as const', tokens.indexOf('export const NB_TEXT')));
const under = [...textBlock.matchAll(/^\s*(\w+):\s*([\d.]+)/gm)].filter((m) => Number(m[2]) < 11.5).map((m) => `${m[1]}: ${m[2]}`);
check('only axisFloor (10px, axis tick labels) is under 11.5px', under.length === 1 && under[0] === 'axisFloor: 10', under.join(', '));
const floorUsers = files.filter((f) => !f.endsWith('tokens.ts') && read(f).includes('axisFloor')).map(rel);
check('axisFloor is used only for department axis tick labels (wrapCategoryLabel / uprightCategoryLabel in charts.tsx)', floorUsers.length === 1 && floorUsers[0].endsWith('components/insights/charts.tsx') && (read(path.join(kitDir, 'charts.tsx')).match(/axisFloor/g) ?? []).length === (read(path.join(kitDir, 'charts.tsx')).match(/(wrap|upright)CategoryLabel\([^)]*NB_TEXT\.axisFloor\)/g) ?? []).length, floorUsers.join(', '));
check('tokens: series colours in order', tokens.includes("['#0A1F5C', '#2447B8', '#22C3B6', '#7FA3F0', '#A7E8E1', '#D5D9E2']"));
check('tokens: alert shadow as approved', tokens.includes("'0 0 0 4px rgba(229,72,77,.22), 0 0 26px 2px rgba(229,72,77,.7)'"));
check('no green or amber status colours', !files.some((f) => /--(success|warning)-/.test(read(f))));

const charts = read(path.join(kitDir, 'charts.tsx'));
for (const name of ['ColumnChartBase', 'DonutChart', 'ScatterChart', 'LineChart', 'HorizontalBarChart']) {
  const at = charts.indexOf(`function ${name}(`);
  const body = at >= 0 ? block(charts, charts.indexOf('{', charts.indexOf(')', at))) : '';
  check(`${name}: aria-label and a hidden table`, body && (body.includes('<ChartBox') || (body.includes('aria-label') && body.includes('<HiddenTable'))));
}
check('ColumnChart and DepartmentColumnChart are the one column chart', charts.includes('return <ColumnChartBase {...props} />;') && charts.includes('return <ColumnChartBase {...props} categories />;'));
check('category axes keep every label (interval 0, wrapped ticks)', (charts.match(/interval=\{0\}/g) ?? []).length >= 2 && charts.includes('wrapCategoryLabel'));
check('scatter names placed clear of each other and the edges', charts.includes('placeScatterLabels') && !charts.includes('LabelList'));
check('no truncated text in the kit (ellipsis or line clamp)', !files.some((f) => /\btruncate\b|line-clamp|text-ellipsis/.test(read(f))), files.filter((f) => /\btruncate\b|line-clamp|text-ellipsis/.test(read(f))).map(rel).join(', '));
const filterBar = read(path.join(kitDir, 'filter-bar.tsx'));
check('filters: Business, Department, Account, Period, Person in order', /Business[\s\S]*Department[\s\S]*Account[\s\S]*Period[\s\S]*Person/.test(filterBar.slice(filterBar.indexOf('export function FilterBar'))));
check('filters: Business and Account disabled with "All"', filterBar.includes("options: [{ value: 'all', label: 'All' }], disabled: true") && (filterBar.match(/select=\{ALL_ONLY\}/g) ?? []).length === 2);
const card = read(path.join(kitDir, 'kit-parts.tsx'));
check('flagged box: 2px alert border and alert shadow', card.includes('`2px solid ${NB.alert}`') && card.includes('NB_ALERT_SHADOW') && card.includes('Needs attention'));
check('chart card: 5x16 brand marker and fixed height', read(path.join(kitDir, 'chart-card.tsx')).includes('width: 5, height: 16') && read(path.join(kitDir, 'chart-card.tsx')).includes('height: NB_CHART_CARD_HEIGHT'));

// ── formatYearSpan: the months come from the server's dates ────────────────
// format.ts runs here with its types stripped (node:module) and its one import
// (company date, not used by formatYearSpan) replaced by stubs.
{
  const formatTs = read(path.join(kitDir, 'format.ts'));
  const source = stripTypeScriptTypes(formatTs).replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const { formatYearSpan } = new Function('formatCompanyDate', 'getCompanyNow', `${source}\nreturn { formatYearSpan };`)(() => '2026-11-23', () => new Date());
  const cases = [
    [{ from: '2026-04-01', to: '2027-03-31' }, 'Apr 2026 – Mar 2027'],
    [{ from: '2026-01-01', to: '2026-12-31' }, 'Jan 2026 – Dec 2026'],
    [{ from: '2026-07-01', to: '2027-06-30' }, 'Jul 2026 – Jun 2027'],
    [null, '—'],
  ];
  for (const [span, expected] of cases) {
    const got = formatYearSpan(span);
    check(`formatYearSpan(${JSON.stringify(span)}) is "${expected}"`, got === expected, `got "${got}"`);
  }
  check('formatYearSpan hard-codes no month name', !/April|March/.test(block(formatTs, formatTs.indexOf('{', formatTs.indexOf(')', formatTs.indexOf('export function formatYearSpan('))))));
}

// ── wrapCategoryLabel: break between words, shrink to 10px, hyphen last ─────
// chart-layout.ts has no imports; with no document (here) it measures with its
// built-in estimate (textWidth), so the widths below are worked out the same way.
{
  const source = stripTypeScriptTypes(read(path.join(kitDir, 'chart-layout.ts'))).replace(/^export /gm, '');
  const { wrapCategoryLabel, uprightCategoryLabel, textWidth } = new Function(`${source}\nreturn { wrapCategoryLabel, uprightCategoryLabel, textWidth };`)();
  const w = (s, size) => textWidth(s, size);
  const hyphenated = (r) => r.lines.some((l) => l.endsWith('-'));
  // 1. Two words that do not fit on one line: broken between them, size kept.
  let r = wrapCategoryLabel('Gamma Desk', w('Gamma', 12) + 1, 12, 10);
  check('axis label: two words break between words at full size', r.fontSize === 12 && r.lines.join('|') === 'Gamma|Desk' && !hyphenated(r), JSON.stringify(r));
  // 2. One word too wide at 12px but fitting at 10px: shrunk, not split.
  r = wrapCategoryLabel('Unassigned', (w('Unassigned', 12) + w('Unassigned', 10)) / 2, 12, 10);
  check('axis label: a long word shrinks (10–12px) before it is split', r.fontSize < 12 && r.fontSize >= 10 && r.lines.length === 1 && !hyphenated(r), JSON.stringify(r));
  // 3. A word that does not fit even at 10px: split with a hyphen, at 10px.
  r = wrapCategoryLabel('Unassigned', w('Unassigned', 10) * 0.6, 12, 10);
  check('axis label: a word too wide at 10px is split with a hyphen, at 10px', r.fontSize === 10 && hyphenated(r), JSON.stringify(r));
  // 4. Never dropped: every label keeps all its letters.
  r = wrapCategoryLabel('No department', w('No', 10), 12, 10);
  check('axis label: never dropped (all letters kept)', r.lines.join('').replace(/-/g, '').replace(/\s/g, '') === 'Nodepartment', JSON.stringify(r));
  // 5. Upright labels (columns too narrow for a word across): one line, shrunk to 10px,
  // then broken between words; never split inside a word.
  r = uprightCategoryLabel('Corporate Training', w('Corporate Training', 12) + 1, 12, 10);
  check('upright label: one line at full size when it fits', r.fontSize === 12 && r.lines.length === 1, JSON.stringify(r));
  r = uprightCategoryLabel('Corporate Training', (w('Corporate Training', 12) + w('Corporate Training', 10)) / 2, 12, 10);
  check('upright label: shrinks (10–12px) before it breaks', r.fontSize < 12 && r.fontSize >= 10 && r.lines.length === 1, JSON.stringify(r));
  r = uprightCategoryLabel('Social Media Marketing', w('Social Media', 10) + 1, 12, 10);
  check('upright label: too long at 10px breaks between words, at 10px', r.fontSize === 10 && r.lines.join('|') === 'Social Media|Marketing' && !hyphenated(r), JSON.stringify(r));
}

// ── Not-available register ─────────────────────────────────────────────────
const naPath = path.join(root, 'docs/insights/NOT_AVAILABLE.md');
const na = fs.existsSync(naPath) ? read(naPath) : '';
const headings = [...na.matchAll(/^## (\d\d) /gm)].map((m) => m[1]);
check('NOT_AVAILABLE.md: ten dashboards in stack order', headings.join(',') === '01,02,10,04,06,03,05,07,08,09', headings.join(','));

let failed = 0;
for (const [name, ok, detail] of checks) {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` (${detail})` : ''}`);
}
if (failed) {
  console.error(`\n${failed} Night Blue check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} Night Blue checks passed.`);
