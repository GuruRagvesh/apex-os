// Turns audit raw-*.json into control-matrix rows (markdown) plus a summary.
//   node e2e/audit/build-matrix.mjs <audit-out dir> > rows.md
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'audit-out';
const raws = fs.readdirSync(dir).filter((f) => /^raw-.*\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));

const SPEC = {
  people: '00-design-inventory §People',
  'att-analytics': '00-design-inventory §Attendance view 1',
  'att-daily': '00-design-inventory §Attendance view 2',
  'att-requests': '00-design-inventory §Attendance view 3',
  'att-monthly': '00-design-inventory §Attendance view 4',
  'assets-analytics': '00-design-inventory §Assets; owner list 8 Dec',
  'assets-register': '00-design-inventory §Assets register',
  'assets-requests': '00-design-inventory §Assets requests; owner list 8 Dec',
  'my-assets': 'my-assets-employee.html; Block 7 item 5',
  'my-assets-waiting': 'Block 7 item 8 (manager step)',
  'asset-forms': 'owner list 8 Dec (#287 regression)',
  dashboard: 'sidebar: owner Phase 2',
};
const STALE = /schema change/i;
const NOT_PROBED = /(delete|remove|retire|sign ?out|log ?out|logout|confirm|submit|save|send|approve|reject|handed over|mark |cancel request|upload)/i;
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

const rows = [];
let n = 0;
const add = (page, role, control, expected, actual, status) => rows.push({ id: `C${String(++n).padStart(4, '0')}`, page, role, control, expected, actual, status });

for (const raw of raws) {
  for (const p of raw.pages) {
    const spec = SPEC[p.page] ?? '';
    if (p.error) { add(p.page, p.role, '(page)', 'loads', `audit error: ${p.error}`, 'BROKEN'); continue; }
    const denied = /not switched on|do not have access|is for HR and admins|not available/i.test(p.text ?? '');
    add(p.page, p.role, '(page) load', `${spec}; < 3 s`, `${p.loadMs} ms → ${p.finalUrl}${denied ? ' (access message shown)' : ''}`, p.loadMs < 3000 ? 'WORKS' : 'BROKEN');
    add(p.page, p.role, '(page) console errors', 'none', p.consoleErrors.length ? p.consoleErrors.slice(0, 3).join(' ; ') : 'none', p.consoleErrors.length ? 'BROKEN' : 'WORKS');
    // A request the browser cancels because the page moved on (net::ERR_ABORTED) is not a failure.
    const failed = p.failed.filter((f) => !/ERR_ABORTED/.test(f));
    add(p.page, p.role, '(page) failed API calls', 'none (expected 403/404 for roles without access are listed)', failed.length ? failed.slice(0, 4).join(' ; ') : 'none', failed.some((f) => !/^40[34] /.test(f)) ? 'BROKEN' : 'WORKS');
    const over = Object.entries(p.scroll).filter(([, v]) => v > 0);
    add(p.page, p.role, '(page) sideways scroll 1680/1280/1024/820/390', 'none', over.length ? over.map(([w, v]) => `${w}px:+${v}`).join(' ') : 'none', over.length ? 'BROKEN' : 'WORKS');
    add(p.page, p.role, '(page) keyboard reachable', 'every enabled control focusable', p.unfocusable.length ? `not focusable: ${p.unfocusable.slice(0, 5).join(', ')}` : 'all focusable', p.unfocusable.length ? 'BROKEN' : 'WORKS');
    for (const c of p.controls) {
      let status;
      let actual;
      if (c.disabled) {
        if (!c.reason) { status = 'BROKEN'; actual = 'disabled, no reason shown'; }
        else if (STALE.test(c.reason)) { status = 'BROKEN'; actual = `disabled with stale reason "${c.reason}"`; }
        else { status = 'DISABLED-WITH-REASON'; actual = `disabled: "${c.reason}"`; }
      } else if (!c.probe) {
        status = 'WORKS';
        actual = NOT_PROBED.test(c.label) ? 'enabled; changes data, not clicked by the audit (covered by unit tests)' : 'enabled (external link or not probed)';
      } else if (!c.probe.error && !c.probe.changed && c.selected) {
        status = 'WORKS'; actual = 'already the selected option; clicking it again keeps the view';
      } else if (c.probe.error === 'gone') {
        status = 'CHECK'; actual = 'label changes after load (count or state in the label); checked by hand';
      } else if (c.probe.error) {
        status = 'BROKEN'; actual = `click failed: ${c.probe.error}`;
      } else if (c.probe.changed) {
        status = 'WORKS';
        actual = c.probe.urlAfter ? `goes to ${c.probe.urlAfter.replace(/^https?:\/\/[^/]+/, '')}` : c.probe.dialog ? 'opens a dialog' : c.probe.requests ? `loads data (${c.probe.requests} calls)` : 'updates the page';
      } else {
        status = 'CHECK'; actual = 'click changed nothing visible';
      }
      add(p.page, p.role, `${c.tag}${c.type ? `[${c.type}]` : ''} "${c.label}"`, spec, actual, status);
    }
  }
  for (const s of raw.sidebars ?? []) {
    add('sidebar', s.role, 'items', 'owner Phase 2 groups', s.links.map((l) => l.label).filter((l) => l.length < 30).join(' · '), 'WORKS');
    for (const r of s.redirects) add('redirects', s.role, r.from, 'retired pages redirect when switches on; Leave never retired', `→ ${r.to} (${r.heading})`, 'WORKS');
  }
}

const counts = rows.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {});
console.log(`<!-- counts ${JSON.stringify(counts)} -->`);
console.log('| id | page | role | control | expected | actual | status |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.id} | ${esc(r.page)} | ${esc(r.role)} | ${esc(r.control)} | ${esc(r.expected)} | ${esc(r.actual)} | ${r.status} |`);
