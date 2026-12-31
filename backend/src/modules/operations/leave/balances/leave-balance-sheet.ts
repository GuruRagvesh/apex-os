/**
 * HR's leave balance sheet, read in any layout: which column holds the person
 * and which holds the days, guessed from the headings and changeable by HR.
 * Pure functions; nothing here reads or writes the database.
 */
import { cellText } from '../../../platform/attendance/import/sheet-layout';
import type { Cell } from '../../../platform/attendance/import/import-rows';

export const BALANCE_FIELDS = ['employeeId', 'employeeName', 'month', 'date', 'allowed', 'left', 'used', 'note', 'ignore'] as const;
export type BalanceField = (typeof BALANCE_FIELDS)[number];

/** What HR confirmed about the sheet. Column keys are 0-based column numbers as text. */
export interface BalanceSetup {
  sheet?: string;
  headerRow?: number;
  columns?: Record<string, BalanceField>;
  /** The financial year (its start year, 2026 = Apr 2026 - Mar 2027). */
  year?: number;
  /** For a "left" column: the day the sheet was counted on (yyyy-MM-dd). */
  asOfDate?: string;
  /** A sheet with a month or a balance date per row: the month (yyyy-MM) or day (yyyy-MM-dd) whose rows are saved. Default: the latest. */
  month?: string;
  /** HR's choice of person for a row Apex could not match (row number -> user id, or null to leave it out). */
  picks?: Record<string, string | null>;
  /** Rows where HR chose the balance already in Apex over the sheet's: shown, not saved. */
  keep?: number[];
}

const TOTAL_LEAVES = /^total(leaves?|leavedays)?(available)?$/;
const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The field a heading most likely names. Order matters: "opening balance" is what was allowed, "balance" is what is left. */
export function guessBalanceField(heading: string): BalanceField {
  const h = letters(heading);
  if (!h) return 'ignore';
  if (['id', 'code', 'ecode', 'empid', 'empno', 'empcode', 'staffid', 'employeeid', 'employeecode', 'employeeno', 'idno'].includes(h) || /employeeid|employeecode|empcode|empid|staffid/.test(h)) return 'employeeId';
  if (['name', 'employee', 'staff', 'staffname', 'empname', 'employeename', 'fullname', 'nameofemployee', 'person'].includes(h) || /employeename|empname|staffname|fullname/.test(h)) return 'employeeName';
  // "Month", "Payroll month", "Leave month": the row's month in a month-by-month sheet. Not "Previous payroll month".
  if (/^(month|period|monthyear|payrollmonth|salarymonth|leavemonth|formonth|forthemonth)$/.test(h)) return 'month';
  // "Balance Date" of the Apex template: the day the balance was counted.
  if (/^((leave)?balance)?(ason|asof|counted)(on)?(date)?$|^(leave)?balancedate$/.test(h)) return 'date';
  if (/^(note|remark|comment)s?$|^reasonnote$/.test(h)) return 'note';
  if (/opening|entitle|allot|allocat|allowed|credit|given|granted|eligible|totalleave|annualleave|leavesperyear|peryear|quota/.test(h)) return 'allowed';
  if (/taken|used|availed|consumed|utili[sz]ed|applied/.test(h)) return 'used';
  if (/balance|remaining|left|available|closing/.test(h)) return 'left';
  if (h === 'total' || h === 'leaves' || h === 'leave') return 'allowed';
  return 'ignore';
}

export interface BalanceColumn { index: number; heading: string; field: BalanceField; samples: string[] }

/**
 * The row holding the headings: of the first 30 rows, the one with the most
 * headings Apex knows (at least two). -1 when no row looks like headings, so
 * a person's row is never taken for the headings.
 */
export function findBalanceHeaderRow(grid: Cell[][]): number {
  let best = -1;
  let bestScore = 1;
  for (let r = 0; r < Math.min(grid.length, 30); r += 1) {
    const known = new Set((grid[r] ?? []).map((c) => (typeof c === 'string' ? guessBalanceField(c) : 'ignore')).filter((f) => f !== 'ignore'));
    if (known.size > bestScore) { best = r; bestScore = known.size; }
  }
  return best;
}

/** The first rows of a sheet as short text, for HR to point at the heading row. */
export function topRows(grid: Cell[][], count = 15): Array<{ index: number; text: string }> {
  const out: Array<{ index: number; text: string }> = [];
  for (let r = 0; r < grid.length && out.length < count; r += 1) {
    const text = (grid[r] ?? []).map((c) => cellText(c)).filter(Boolean).join(' · ');
    if (text) out.push({ index: r, text: text.length > 90 ? `${text.slice(0, 89)}…` : text });
  }
  return out;
}

/** The heading row and a guess for every column, with HR's changes on top. */
export function readBalanceShape(grid: Cell[][], setup: BalanceSetup = {}): { headerRow: number; headerFound: boolean; columns: BalanceColumn[] } {
  const found = setup.headerRow ?? findBalanceHeaderRow(grid);
  const headerFound = found >= 0;
  const headerRow = headerFound ? found : Math.max(0, grid.findIndex((row) => row?.some((c) => cellText(c) !== '')));
  const header = grid[headerRow] ?? [];
  const width = Math.max(header.length, ...grid.slice(headerRow + 1, headerRow + 30).map((r) => r?.length ?? 0));
  // "Total leaves" beside "Leave credited" is what was used, not what was given.
  const givenElsewhere = header.some((c) => { const h = cellText(c); return !TOTAL_LEAVES.test(letters(h)) && guessBalanceField(h) === 'allowed'; });
  const guess = (heading: string) => (givenElsewhere && TOTAL_LEAVES.test(letters(heading)) ? 'used' : guessBalanceField(heading));
  const columns: BalanceColumn[] = [];
  const seen = new Set<BalanceField>();
  for (let i = 0; i < width; i += 1) {
    const heading = cellText(header[i]);
    const picked = setup.columns?.[String(i)];
    let field = picked ?? guess(heading);
    // One column per field from the guess; HR may still pick a second one by hand.
    if (!picked && field !== 'ignore' && seen.has(field)) field = 'ignore';
    if (field !== 'ignore') seen.add(field);
    const samples = grid.slice(headerRow + 1, headerRow + 4).map((r) => cellText(r?.[i])).filter(Boolean);
    if (!heading && !samples.length) continue;
    columns.push({ index: i, heading: heading || `Column ${i + 1}`, field, samples });
  }
  return { headerRow, headerFound, columns };
}

/** The month a cell names, as yyyy-MM: a date cell, 2026-11-01, 2026-11, Nov 2026, November-26, 11/2026. */
export function monthOf(cell: unknown): string | null {
  const ym = (y: number, m: number) => (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, '0')}` : null);
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) return ym(cell.getUTCFullYear(), cell.getUTCMonth() + 1);
  const text = String(cell ?? '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?\b/.exec(text);
  if (m) return ym(+m[1], +m[2]);
  m = /^(?:\d{1,2}[-/.])?(\d{1,2})[-/.](\d{4})$/.exec(text);
  if (m) return ym(+m[2], +m[1]);
  m = /^([a-z]{3})[a-z]*[\s,'-]*(\d{4}|\d{2})$/i.exec(text);
  if (m && MONTH_NAMES.includes(m[1].toLowerCase())) return ym(m[2].length === 2 ? 2000 + +m[2] : +m[2], MONTH_NAMES.indexOf(m[1].toLowerCase()) + 1);
  return null;
}

/** The last day of a month: 2026-11 -> 2026-11-30. */
export function monthEnd(month: string): string {
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** The day a balance date cell names. A month alone (Nov 2026) means its last day. */
export function balanceDayOf(cell: unknown): string | null {
  const month = dayIn(cell) ?? monthOf(cell);
  return month && periodEnd(month);
}

/** The day a row's balance was counted: its balance date, or its month's last day. */
export const periodEnd = (period: string) => (period.length === 10 ? period : monthEnd(period));
export const nicePeriod = (period: string) => (period.length === 10 ? niceDay(period) : niceMonth(period));

/** 2026-11 -> "Nov 2026". */
export function niceMonth(month: string): string {
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}

/**
 * An Employee ID with a short tail HR adds for a second line of the same
 * person ("OWN0049_A" after moving from intern to employee): the ID without
 * it, else null.
 */
export function baseEmployeeId(id: string): string | null {
  const m = /^(.+?\d)[_-][a-z]{1,2}$/i.exec(id.trim());
  return m ? m[1] : null;
}

/** "SHAMA KADAM_A" -> "SHAMA KADAM": the same tail on a name. */
export function withoutTail(name: string): string {
  return name.replace(/_[a-z]{1,2}$/i, '').trim();
}

/** A number of days as written ("12", "6.5", "6,5", "7 days", "(2.5)" for -2.5); null when empty; NaN when not a number. */
export function daysOf(cell: Cell): number | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number') return cell;
  const text = cellText(cell).replace(',', '.').replace(/days?$/i, '').trim().replace(/^\((\d+(?:\.\d+)?)\)$/, '-$1');
  if (!text || text === '-' || text === '—') return null;
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : Number.NaN;
}

export interface SheetBalanceRow {
  /** The row number in the sheet (1-based), also the key for HR's picks. */
  row: number;
  sheetName: string;
  sheetId: string;
  allowed: number | null;
  left: number | null;
  used: number | null;
  /** The row's month (yyyy-MM), or its balance date (yyyy-MM-dd), when the sheet has such a column. */
  month: string | null;
  /** What the sheet's note column says about this person. */
  remark?: string | null;
  /** Why this row cannot be saved as it is, in HR's words. */
  problem: string | null;
}

/** Every person row under the headings. Totals and note lines (no person) are returned too, marked, never dropped. */
export function balanceRows(grid: Cell[][], headerRow: number, columns: BalanceColumn[]): SheetBalanceRow[] {
  const col = (f: BalanceField) => columns.filter((c) => c.field === f).map((c) => c.index);
  const [idCol] = col('employeeId');
  const [nameCol] = col('employeeName');
  const [allowedCol] = col('allowed');
  const [leftCol] = col('left');
  const [usedCol] = col('used');
  const [monthCol] = col('month');
  const [dateCol] = col('date');
  const [noteCol] = col('note');
  const dated = dateCol !== undefined;
  const out: SheetBalanceRow[] = [];
  for (let r = headerRow + 1; r < grid.length; r += 1) {
    const cells = grid[r] ?? [];
    if (!cells.some((c) => cellText(c) !== '')) continue;
    const sheetId = idCol === undefined ? '' : cellText(cells[idCol]);
    const sheetName = nameCol === undefined ? '' : cellText(cells[nameCol]).replace(/\s+/g, ' ');
    const read = (i: number | undefined) => (i === undefined ? null : daysOf(cells[i]));
    const allowed = read(allowedCol);
    const left = read(leftCol);
    const used = read(usedCol);
    const month = dated ? balanceDayOf(cells[dateCol]) : monthCol === undefined ? null : monthOf(cells[monthCol]);
    const remark = noteCol === undefined ? '' : cellText(cells[noteCol]).replace(/\s+/g, ' ').slice(0, 200);
    let problem: string | null = null;
    if (!sheetId && !sheetName) problem = 'No name or Employee ID on this row (a total or a note).';
    else if (TOTAL_LINE.test(sheetId) || (!sheetId && TOTAL_LINE.test(sheetName))) problem = 'A total line, not a person.';
    else if (dated && !month) problem = 'No balance date on this row.';
    else if (monthCol !== undefined && !month) problem = 'No month on this row.';
    else if ([allowed, left, used].some((v) => v !== null && Number.isNaN(v))) problem = 'A days cell is not a number.';
    else if ([allowed, used].some((v) => v !== null && (v < 0 || v > 366))) problem = 'Days must be between 0 and 366.';
    // Days left may be below 0: more leave taken than allowed (HR's sheet keeps it).
    else if (left !== null && (left < -366 || left > 366)) problem = 'Days left must be between -366 and 366.';
    else if ([allowed, left, used].some((v) => v !== null && Math.round(v * 2) !== v * 2)) problem = 'Days must be whole or half days.';
    else if (leftCol !== undefined ? left === null : allowedCol !== undefined ? allowed === null : true) problem = 'No days written for this person.';
    out.push({ row: r + 1, sheetName, sheetId, allowed, left, used, month, ...(remark ? { remark } : {}), problem });
  }
  return out;
}

/** What Apex saves from one row: the days left on the sheet's date when a "left" column is set, else the days allowed for the year. */
export function balanceToSave(row: SheetBalanceRow, hasLeftColumn: boolean, asOfDate: string): { kind: 'ALLOWED' | 'LEFT_ON_DATE'; days: number; asOfDate: string | null } | null {
  if (row.problem) return null;
  if (hasLeftColumn && row.left !== null) return { kind: 'LEFT_ON_DATE', days: row.left, asOfDate };
  if (!hasLeftColumn && row.allowed !== null) return { kind: 'ALLOWED', days: row.allowed, asOfDate: null };
  return null;
}

const dayNumber = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;
const half = (v: number) => Math.round(v * 2) / 2;

/**
 * Pro rata: the policy's days for the part of the year the person is employed
 * (joining and leaving dates), to the nearest half day. `toDate` = the share
 * earned up to `today` (the whole year once it has ended). For checking only.
 */
export function proRata(input: { policyDays: number | null; fyStart: string; fyEnd: string; joinedOn: string | null; leftOn: string | null; today: string }): { year: number | null; toDate: number | null; employedDays: number } {
  const { policyDays, fyStart, fyEnd } = input;
  const from = input.joinedOn && input.joinedOn > fyStart ? input.joinedOn : fyStart;
  const to = input.leftOn && input.leftOn < fyEnd ? input.leftOn : fyEnd;
  const yearDays = dayNumber(fyEnd) - dayNumber(fyStart) + 1;
  const employedDays = Math.max(0, dayNumber(to) - dayNumber(from) + 1);
  const until = input.today < to ? input.today : to;
  const earnedDays = Math.max(0, dayNumber(until) - dayNumber(from) + 1);
  if (policyDays === null) return { year: null, toDate: null, employedDays };
  return { year: half((policyDays * employedDays) / yearDays), toDate: half((policyDays * earnedDays) / yearDays), employedDays };
}

/** "Total", "Grand total", "Sub-total", "Sum": a sheet's total line, not a person. */
const TOTAL_LINE = /^(grand|sub)?[\s-]*totals?\b|^sum$/i;

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number): string | null => {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** A day written in one cell: a date cell, 2026-11-30, 30/11/2026 (day first), 30 Nov 2026, 30-Nov-26. */
export function dayIn(cell: unknown): string | null {
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) return iso(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate());
  const text = String(cell ?? '');
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(text);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]*([a-z]{3})[a-z]*[\s,-]*(\d{4}|\d{2})\b/i.exec(text);
  if (m && MONTH_NAMES.includes(m[2].toLowerCase())) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], MONTH_NAMES.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  return null;
}

/** The day a sheet says its balance was counted ("Leave balance as on 30 Nov 2026"), from the lines above the headings. */
export function sheetCountedOn(grid: Cell[][], headerRow: number): string | null {
  for (const row of grid.slice(0, Math.max(0, headerRow))) {
    for (const cell of row ?? []) {
      const found = dayIn(cell);
      if (found) return found;
    }
  }
  // "April to November 2026": counted at the end of the last month named.
  for (const row of grid.slice(0, Math.max(0, headerRow))) {
    for (const cell of row ?? []) {
      const m = /\b(?:to|till|until|upto|-|–)\s*([a-z]{3,9})[\s,'-]*(\d{4})\b/i.exec(typeof cell === 'string' ? cell : '');
      const month = m && monthOf(`${m[1]} ${m[2]}`);
      if (month) return monthEnd(month);
    }
  }
  return null;
}

/** How surely a sheet of the file is the balance sheet: a person with days left beats a person with days allowed. */
export function sheetFit(grid: Cell[][]): number {
  const shape = readBalanceShape(grid);
  if (!shape.headerFound) return 0;
  const has = (f: BalanceField) => shape.columns.some((c) => c.field === f);
  if (!has('employeeId') && !has('employeeName')) return 0;
  return has('left') ? 2 : has('allowed') ? 1 : 0;
}

/** 2026-11-30 -> "30 Nov 2026". */
export function niceDay(d: string | null | undefined): string {
  if (!d) return '';
  const name = MONTH_NAMES[Number(d.slice(5, 7)) - 1] ?? '';
  return `${d.slice(8, 10)} ${name.charAt(0).toUpperCase()}${name.slice(1)} ${d.slice(0, 4)}`;
}
