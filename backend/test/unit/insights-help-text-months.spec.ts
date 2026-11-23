/**
 * Help text on all ten insights dashboards names no calendar month.
 *
 * The financial year starts in FINANCIAL_YEAR_START_MONTH (TVAService), so text such
 * as "April to March" is wrong for any other setting. Help text says "the financial
 * year"; each page shows the span the server sends (its year label, formatYearSpan).
 *
 * Covers, for every dashboard (01 Attendance, 02 Leave, 03 Workday, 04 Work and
 * Output, 05 Accounts and Projects, 06 People, 07 Assets, 08 Sales, 09 Business
 * Overview, 10 Data Health) and the shared definitions:
 *   - every string exported by its backend definitions file (labels, info lines,
 *     rules, not-available reasons, flag text), walked deeply;
 *   - every string literal in its frontend screen folder (the info lines and
 *     subtitles the page writes itself).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as assets from '../../src/modules/platform/insights/assets/assets.definitions';
import * as attendance from '../../src/modules/platform/insights/attendance/attendance.definitions';
import * as company from '../../src/modules/platform/insights/company/company.definitions';
import * as dataHealth from '../../src/modules/platform/insights/data-health/data-health.definitions';
import * as shared from '../../src/modules/platform/insights/insights-shared.definitions';
import * as leave from '../../src/modules/platform/insights/leave/leave.definitions';
import * as people from '../../src/modules/platform/insights/people/people.definitions';
import * as projects from '../../src/modules/platform/insights/projects/projects.definitions';
import * as sales from '../../src/modules/platform/insights/sales/sales.definitions';
import * as tickets from '../../src/modules/platform/insights/tickets/tickets.definitions';
import * as workday from '../../src/modules/platform/insights/workday/workday.definitions';

const MONTH = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/;

const DEFINITIONS: Record<string, object> = {
  '01 attendance': attendance,
  '02 leave': leave,
  '03 workday': workday,
  '04 tickets': tickets,
  '05 projects': projects,
  '06 people': people,
  '07 assets': assets,
  '08 sales': sales,
  '09 company': company,
  '10 data-health': dataHealth,
  shared,
};

const SCREEN_FOLDERS = ['attendance', 'leave', 'workday', 'tickets', 'projects', 'people', 'assets', 'sales', 'company', 'data-health'];
const FRONTEND = path.resolve(__dirname, '../../../frontend/components/insights');

/** Every string reachable from a value (arrays and plain objects; functions skipped). */
function strings(value: unknown, where: string, out: Array<[string, string]> = [], seen = new Set<unknown>()): Array<[string, string]> {
  if (typeof value === 'string') out.push([where, value]);
  else if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value);
    for (const [k, v] of Object.entries(value)) strings(v, `${where}.${k}`, out, seen);
  }
  return out;
}

/** String literals in TypeScript source ('…', "…", `…` without the ${} parts). */
function literals(source: string): string[] {
  const found: string[] = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  for (let m = re.exec(source); m; m = re.exec(source)) found.push((m[1] ?? m[2] ?? m[3] ?? '').replace(/\$\{[^}]*\}/g, ''));
  return found;
}

describe('insights help text names no month (financial year start is configurable)', () => {
  it.each(Object.entries(DEFINITIONS))('%s: definitions text', (name, mod) => {
    const all = strings(mod, name);
    expect(all.length).toBeGreaterThan(0);
    expect(all.filter(([, s]) => MONTH.test(s))).toEqual([]);
  });

  it.each(SCREEN_FOLDERS)('%s: screen text', (folder) => {
    const dir = path.join(FRONTEND, folder);
    const files = fs.readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    const hits = files.flatMap((f) => literals(fs.readFileSync(path.join(dir, f), 'utf8')).filter((s) => MONTH.test(s)).map((s) => `${f}: ${s}`));
    expect(hits).toEqual([]);
  });

  it('the check itself catches a month name', () => {
    expect(strings({ a: [{ info: 'per month of the year (April to March)' }] }, 'x').some(([, s]) => MONTH.test(s))).toBe(true);
    expect(literals("const info = 'per month (April to March)';").some((s) => MONTH.test(s))).toBe(true);
  });
});
