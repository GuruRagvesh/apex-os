/**
 * HR's leave balance sheet, read in any layout: which column holds the person
 * and which holds the days, guessed from the headings and changeable by HR.
 * Pure functions; nothing here reads or writes the database.
 */
import { cellText, findHeaderRow } from '../../../platform/attendance/import/sheet-layout';
import type { Cell } from '../../../platform/attendance/import/import-rows';

export const BALANCE_FIELDS = ['employeeId', 'employeeName', 'allowed', 'left', 'used', 'ignore'] as const;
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
  /** HR's choice of person for a row Apex could not match (row number -> user id, or null to leave it out). */
  picks?: Record<string, string | null>;
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The field a heading most likely names. Order matters: "opening balance" is what was allowed, "balance" is what is left. */
export function guessBalanceField(heading: string): BalanceField {
  const h = letters(heading);
  if (!h) return 'ignore';
  if (['id', 'code', 'ecode', 'empid', 'empno', 'empcode', 'staffid', 'employeeid', 'employeecode', 'employeeno', 'idno'].includes(h) || /employeeid|employeecode|empcode|empid|staffid/.test(h)) return 'employeeId';
  if (['name', 'employee', 'staff', 'staffname', 'empname', 'employeename', 'fullname', 'nameofemployee', 'person'].includes(h) || /employeename|empname|staffname|fullname/.test(h)) return 'employeeName';
  if (/opening|entitle|allot|allocat|allowed|credit|granted|eligible|totalleave|annualleave|leavesperyear|peryear|quota/.test(h)) return 'allowed';
  if (/taken|used|availed|consumed|utili[sz]ed|applied/.test(h)) return 'used';
  if (/balance|remaining|left|available|closing/.test(h)) return 'left';
  if (h === 'total' || h === 'leaves' || h === 'leave') return 'allowed';
  return 'ignore';
}

export interface BalanceColumn { index: number; heading: string; field: BalanceField; samples: string[] }

/** The heading row and a guess for every column, with HR's changes on top. */
export function readBalanceShape(grid: Cell[][], setup: BalanceSetup = {}): { headerRow: number; columns: BalanceColumn[] } {
  const headerRow = setup.headerRow ?? findHeaderRow(grid);
  const header = grid[headerRow] ?? [];
  const width = Math.max(header.length, ...grid.slice(headerRow + 1, headerRow + 30).map((r) => r?.length ?? 0));
  const columns: BalanceColumn[] = [];
  const seen = new Set<BalanceField>();
  for (let i = 0; i < width; i += 1) {
    const heading = cellText(header[i]);
    const picked = setup.columns?.[String(i)];
    let field = picked ?? guessBalanceField(heading);
    // One column per field from the guess; HR may still pick a second one by hand.
    if (!picked && field !== 'ignore' && seen.has(field)) field = 'ignore';
    if (field !== 'ignore') seen.add(field);
    const samples = grid.slice(headerRow + 1, headerRow + 4).map((r) => cellText(r?.[i])).filter(Boolean);
    if (!heading && !samples.length) continue;
    columns.push({ index: i, heading: heading || `Column ${i + 1}`, field, samples });
  }
  return { headerRow, columns };
}

/** A number of days as written ("12", "6.5", "6,5", "7 days"); null when empty; NaN when not a number. */
export function daysOf(cell: Cell): number | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number') return cell;
  const text = cellText(cell).replace(',', '.').replace(/days?$/i, '').trim();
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
    let problem: string | null = null;
    if (!sheetId && !sheetName) problem = 'No name or Employee ID on this row (a total or a note).';
    else if (!sheetId && TOTAL_LINE.test(sheetName)) problem = 'A total line, not a person.';
    else if ([allowed, left, used].some((v) => v !== null && Number.isNaN(v))) problem = 'A days cell is not a number.';
    else if ([allowed, left, used].some((v) => v !== null && (v < 0 || v > 366))) problem = 'Days must be between 0 and 366.';
    else if ([allowed, left, used].some((v) => v !== null && Math.round(v * 2) !== v * 2)) problem = 'Days must be whole or half days.';
    else if (leftCol !== undefined ? left === null : allowedCol !== undefined ? allowed === null : true) problem = 'No days written for this person.';
    out.push({ row: r + 1, sheetName, sheetId, allowed, left, used, problem });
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
  return null;
}

/** 2026-11-30 -> "30 Nov 2026". */
export function niceDay(d: string | null | undefined): string {
  if (!d) return '';
  const name = MONTH_NAMES[Number(d.slice(5, 7)) - 1] ?? '';
  return `${d.slice(8, 10)} ${name.charAt(0).toUpperCase()}${name.slice(1)} ${d.slice(0, 4)}`;
}
