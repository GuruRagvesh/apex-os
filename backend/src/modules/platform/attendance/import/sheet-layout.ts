/**
 * Reading HR's own attendance sheet, whatever its shape.
 *
 * HR sheets are not Apex's template. They come as one row per day, as a month
 * grid (one row per person, a column per day holding P / A / HD / L ...), or as
 * monthly totals. This module works out which, guesses what each column holds
 * and what each code means, and turns the sheet into the import's own rows
 * (RawImportRow) so every existing rule still applies.
 *
 * NOTHING IN THE SHEET IS DROPPED. A column Apex has no field for is kept on
 * every row as extra information; a code with no Apex status, a weekly off, a
 * totals row, a note under the table -- each becomes a KEPT row: stored and
 * shown, never applied. The person reviewing the import sees all of it.
 *
 * Pure: no database, no clock except the "today" passed in.
 */
import { MIN_REASON_ENTERED_CORRECTION } from '../regularization/correction-proposal';
import type { Cell, RawImportRow } from './import-rows';

// ─────────────────────────────────────────────────────────────────────────────
// Vocabulary
// ─────────────────────────────────────────────────────────────────────────────

/** What a sheet column can hold. `extra` = kept on the row, not used by Apex. */
export const SHEET_FIELDS = ['employeeId', 'employeeName', 'date', 'status', 'punchIn', 'punchOut', 'halfDay', 'leaveType', 'reason', 'extra'] as const;
export type SheetField = (typeof SHEET_FIELDS)[number];

export type SheetLayout = 'DAILY' | 'GRID' | 'SUMMARY';

/** What a code in the sheet means. DAY_OFF and KEEP rows are stored, not applied. */
export const CODE_MEANINGS = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'LWP', 'DAY_OFF', 'KEEP'] as const;
export type CodeMeaning = (typeof CODE_MEANINGS)[number];

export type DateOrder = 'DMY' | 'MDY';

/** What HR may choose for a day the sheet leaves in doubt. "LEAVE:x" names the leave type. */
export const DAY_CHOICES = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'LEAVE:CASUAL', 'LEAVE:SICK', 'LEAVE:EMERGENCY', 'LEAVE:COMP_OFF', 'LWP'] as const;
export type DayChoice = (typeof DAY_CHOICES)[number];

/** Why a day is in doubt: its status says "not at work", but its note or its punches may say otherwise. */
export type DayDoubt = 'NOTE' | 'PUNCHES';

/** Why a row is kept but not applied. Stored as the row's message code. */
export type KeptCode =
  | 'KEPT_CODE_NOT_IN_APEX'
  | 'KEPT_DAY_OFF'
  | 'KEPT_NO_STATUS'
  | 'KEPT_NOT_A_DAY'
  | 'KEPT_SUMMARY_ONLY'
  | 'KEPT_DAY_NOT_IN_MONTH'
  | 'KEPT_NO_DAY_MARKED'
  | 'KEPT_SECOND_PUNCH'
  | 'KEPT_SYSTEM_DATA';

export const KEPT_MESSAGE: Record<KeptCode, string> = {
  KEPT_CODE_NOT_IN_APEX: 'This code has no attendance status in Apex. Kept as written, not applied.',
  KEPT_DAY_OFF: 'Weekly off or holiday. Apex takes these from its own calendar. Kept, not applied.',
  KEPT_NO_STATUS: 'No status or times on this row. Kept, not applied.',
  KEPT_NOT_A_DAY: 'Not an attendance day (no person or no date), for example a total or a note. Kept, not applied.',
  KEPT_SUMMARY_ONLY: 'Monthly totals only. Apex needs day-by-day records to change attendance. Kept, not applied.',
  KEPT_DAY_NOT_IN_MONTH: 'This day does not exist in the chosen month. Kept, not applied.',
  KEPT_NO_DAY_MARKED: 'No day is marked for this person. Kept, not applied.',
  KEPT_SECOND_PUNCH: 'Another punch of the same day. Its times are joined with the row above.',
  KEPT_SYSTEM_DATA: "HR chose to keep Apex's own data for this day. The sheet's row is not applied.",
};

/** How HR set the sheet up (from the read step, after any changes HR made). */
export interface SheetSetup {
  sheet: string;
  /** 0-based index of the heading row in the sheet. */
  headerRow: number;
  layout: SheetLayout;
  /** yyyy-MM, for a month grid. */
  month?: string | null;
  dateOrder: DateOrder;
  /** Column index (as a string key) -> field. Day columns of a grid are not listed. */
  columns: Record<string, SheetField>;
  /** Upper-cased code -> meaning. */
  codes: Record<string, CodeMeaning>;
  /** Person key -> Apex user id, or null for "not in Apex". Missing keys are matched automatically. */
  people?: Record<string, string | null>;
  /** Row number -> what HR chose for a day in doubt. Read only for days that are in doubt; no entry = as the sheet says. */
  days?: Record<string, DayChoice>;
}

export interface SheetColumnView {
  index: number;
  header: string;
  samples: string[];
  field: SheetField;
  /** Set when this column is a day of a month grid. */
  day?: number;
}

export interface CodeView {
  code: string;
  count: number;
  meaning: CodeMeaning;
}

// ─────────────────────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────────────────────

export const cellText = (cell: Cell): string => {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  if (typeof cell === 'object') {
    const v = cell as any;
    if (Array.isArray(v.richText)) return v.richText.map((p: any) => p.text ?? '').join('').trim();
    if ('text' in v) return String(v.text ?? '').trim();
    if ('result' in v) return cellText(v.result);
    return '';
  }
  return String(cell).trim();
};

/** Letters and digits only, lower case: "In Time (HH:MM)" -> "intimehhmm". */
const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const codeKey = (s: string) => s.trim().toUpperCase().replace(/\s+/g, ' ');

const ALIASES: Record<Exclude<SheetField, 'extra'>, { exact: string[]; contains: string[] }> = {
  employeeId: { exact: ['id', 'code', 'ecode', 'empid', 'empno', 'eno', 'empcode', 'staffid', 'staffcode', 'employeeid', 'employeecode', 'employeeno', 'employeenumber', 'idno', 'cardno', 'biometricid'], contains: ['employeeid', 'employeecode', 'empcode', 'empid', 'staffid'] },
  employeeName: { exact: ['name', 'employee', 'staff', 'staffname', 'empname', 'employeename', 'fullname', 'nameofemployee', 'person'], contains: ['employeename', 'empname', 'staffname', 'fullname'] },
  date: { exact: ['date', 'dt', 'attendancedate', 'workdate', 'day', 'dated'], contains: ['attendancedate', 'workdate'] },
  status: { exact: ['status', 'attendance', 'attendancestatus', 'att', 'mark', 'presentabsent', 'pa', 'daystatus'], contains: ['status', 'attendance'] },
  punchIn: { exact: ['in', 'intime', 'timein', 'punchin', 'checkin', 'login', 'logintime', 'entry', 'entrytime', 'firstin', 'inpunch', 'arrival'], contains: ['intime', 'timein', 'punchin', 'checkin', 'login', 'firstin', 'entrytime', 'arrival'] },
  punchOut: { exact: ['out', 'outtime', 'timeout', 'punchout', 'checkout', 'logout', 'logouttime', 'exit', 'exittime', 'lastout', 'outpunch', 'departure'], contains: ['outtime', 'timeout', 'punchout', 'checkout', 'logout', 'lastout', 'exittime', 'departure'] },
  halfDay: { exact: ['halfday', 'session', 'half', 'halfdaysession', 'firsthalfsecondhalf'], contains: ['halfday', 'session'] },
  leaveType: { exact: ['leavetype', 'leave', 'typeofleave', 'leavecategory'], contains: ['leavetype', 'typeofleave'] },
  reason: { exact: ['reason', 'remark', 'remarks', 'note', 'notes', 'comment', 'comments', 'narration'], contains: ['reason', 'remark', 'comment'] },
};

/** The field a heading most likely names, or null. */
export function guessField(header: string): Exclude<SheetField, 'extra'> | null {
  const l = letters(header);
  if (!l) return null;
  for (const [field, a] of Object.entries(ALIASES) as Array<[Exclude<SheetField, 'extra'>, { exact: string[] }]>) {
    if (a.exact.includes(l)) return field;
  }
  for (const [field, a] of Object.entries(ALIASES) as Array<[Exclude<SheetField, 'extra'>, { contains: string[] }]>) {
    if (a.contains.some((c) => l.includes(c))) return field;
  }
  return null;
}

/** What a code most likely means. Anything unknown is KEEP: stored, never guessed into a status. */
export function guessCode(code: string): CodeMeaning {
  const raw = codeKey(code);
  const l = letters(raw);
  if (raw === '½' || raw === '1/2' || raw === '0.5' || raw === 'H/D') return 'HALF_DAY';
  if (raw === 'W/O' || raw === 'W.O' || raw === 'W.O.') return 'DAY_OFF';
  if (['p', 'pr', 'pre', 'present', 'x', 'wfh', 'workfromhome', 'od', 'onduty', 'pp', 'po'].includes(l) || raw === '✓' || raw === '✔') return 'PRESENT';
  if (['a', 'ab', 'abs', 'absent', 'aa'].includes(l)) return 'ABSENT';
  if (['hd', 'half', 'halfday', 'hf', 'hfd', 'ph2', 'halfdayleave'].includes(l)) return 'HALF_DAY';
  if (['lwp', 'lop', 'ul', 'unpaid', 'unpaidleave', 'leavewithoutpay', 'lossofpay', 'npl'].includes(l)) return 'LWP';
  if (['l', 'lv', 'leave', 'cl', 'sl', 'pl', 'el', 'ml', 'co', 'coff', 'compoff', 'casualleave', 'sickleave', 'paidleave', 'earnedleave', 'privilegeleave', 'annualleave', 'al'].includes(l)) return 'LEAVE';
  if (['wo', 'woff', 'off', 'weekoff', 'weeklyoff', 'h', 'hol', 'holiday', 'ph', 'publicholiday', 'sun', 'sunday', 'sat', 'saturday', 'w', 'nh', 'fh', 'gh'].includes(l)) return 'DAY_OFF';
  return 'KEEP';
}

/** The Apex leave type a leave code names, when it names one. */
export function leaveTypeOfCode(code: string): string {
  const l = letters(code);
  if (l === 'cl' || l === 'casualleave') return 'CASUAL';
  if (l === 'sl' || l === 'ml' || l === 'sickleave') return 'SICK';
  if (['pl', 'el', 'al', 'paidleave', 'earnedleave', 'privilegeleave', 'annualleave'].includes(l)) return 'ANNUAL';
  if (l === 'co' || l === 'coff' || l === 'compoff') return 'COMP_OFF';
  if (l === 'emergency' || l === 'emergencyleave') return 'EMERGENCY';
  if (l === 'lwp' || l === 'unpaid' || l === 'unpaidleave' || l === 'leavewithoutpay') return 'UNPAID';
  return '';
}

/** A "Leave type" cell as Apex writes it: "Casual Leave" -> CASUAL. Anything else is passed on, to be reported. */
const leaveTypeCell = (text: string) => leaveTypeOfCode(text) || (/^(casual|sick|annual)$/i.test(text.trim()) ? text.trim().toUpperCase() : text);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);
const daysIn = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const validIso = (y: number, m: number, d: number) => {
  if (!y || m < 1 || m > 12 || d < 1) return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);

/**
 * A date cell as yyyy-MM-dd, reading day/month the way the sheet does (DMY in
 * India unless the sheet itself proves otherwise). Null when it is not a date.
 */
export function toIsoDate(cell: Cell, order: DateOrder): string | null {
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? null : cell.toISOString().slice(0, 10);
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    const whole = Math.floor(cell);
    if (whole < 20_000 || whole > 80_000) return null;
    return new Date(EXCEL_EPOCH_UTC + whole * 86_400_000).toISOString().slice(0, 10);
  }
  const t = cellText(cell);
  if (!t) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  if (m) return validIso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(t);
  if (m) {
    const [a, b, y] = [+m[1], +m[2], fullYear(+m[3])];
    return order === 'MDY' ? validIso(y, a, b) : validIso(y, b, a);
  }
  // 3-Nov-2026, 03 Nov 2026, 3 November 2026
  m = /^(\d{1,2})[\s\-/.]*([a-z]{3,9})[\s\-/.,]*(\d{2,4})$/i.exec(t);
  if (m) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    return mi < 0 ? null : validIso(fullYear(+m[3]), mi + 1, +m[1]);
  }
  // Nov 3, 2026
  m = /^([a-z]{3,9})[\s\-/.]*(\d{1,2})[\s,\-/.]*(\d{2,4})$/i.exec(t);
  if (m) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    return mi < 0 ? null : validIso(fullYear(+m[3]), mi + 1, +m[2]);
  }
  return null;
}

const DAY_MS = 86_400_000;
/** The clock time of a moment given in days, to the second Excel meant: 09:29:59.999 is 09:30. */
const clockOf = (days: number): string => {
  const seconds = Math.round((days - Math.floor(days)) * 86_400) % 86_400;
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}`;
};

/**
 * "9:30 AM", "09.30", "0930" -> "09:30". A real Excel time (a Date or a fraction of
 * a day) is read as its clock time too: as a Date its text is only its day, so an in
 * and an out time would look like the same punch.
 */
export function toTimeCell(cell: Cell): Cell {
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? '' : clockOf(cell.getTime() / DAY_MS);
  if (typeof cell === 'number') return Number.isFinite(cell) && cell % 1 !== 0 ? clockOf(cell) : cell;
  if (cell === null || cell === undefined) return cell;
  const t = cellText(cell);
  if (!t) return '';
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i.exec(t);
  if (m) {
    let h = +m[1];
    const ap = m[3]?.toLowerCase().replace(/\./g, '');
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return `${pad(h)}:${m[2]}`;
  }
  const four = /^(\d{2})(\d{2})$/.exec(t);
  if (four) return `${four[1]}:${four[2]}`;
  const ampm = /^(\d{1,2})\s*([ap])\.?m\.?$/i.exec(t);
  if (ampm) {
    let h = +ampm[1];
    if (ampm[2].toLowerCase() === 'p' && h < 12) h += 12;
    if (ampm[2].toLowerCase() === 'a' && h === 12) h = 0;
    return `${pad(h)}:00`;
  }
  return t;
}

/** The day of the month a grid heading names ("1", "01", "1-Nov", "Mon 1", a date), or null. */
export function dayOfHeading(cell: Cell): number | null {
  if (cell instanceof Date) return cell.getUTCDate();
  if (typeof cell === 'number' && Number.isInteger(cell)) {
    if (cell >= 1 && cell <= 31) return cell;
    if (cell > 20_000 && cell < 80_000) return new Date(EXCEL_EPOCH_UTC + cell * 86_400_000).getUTCDate();
    return null;
  }
  const t = cellText(cell);
  if (!t || t.length > 14) return null;
  const iso = /^\d{4}-\d{2}-(\d{2})$/.exec(t);
  if (iso) return +iso[1];
  const m = /(?:^|\D)(\d{1,2})(?:\D|$)/.exec(t);
  if (!m) return null;
  const rest = t.replace(m[1], '').replace(/[^a-z]/gi, '');
  // "1", "01", "1-Nov", "Mon 1", "1st" -- not "Total 12 days" or "Q1 2026".
  if (rest.length > 9) return null;
  const n = +m[1];
  return n >= 1 && n <= 31 ? n : null;
}

/** yyyy-MM from a heading Date cell, a month name above the table, or the file name. */
export function guessMonth(grid: Cell[][], headerRow: number, fileName: string, today: string): string {
  for (const cell of grid[headerRow] ?? []) {
    if (cell instanceof Date) return cell.toISOString().slice(0, 7);
    if (typeof cell === 'number' && cell > 20_000 && cell < 80_000) return new Date(EXCEL_EPOCH_UTC + cell * 86_400_000).toISOString().slice(0, 7);
  }
  const texts = [...grid.slice(0, headerRow).flat().map(cellText), fileName];
  for (const t of texts) {
    const m = /([a-z]{3,9})[\s\-_'’,.]*(\d{4}|\d{2})\b/i.exec(t);
    if (m) {
      const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
      if (mi >= 0) return `${fullYear(+m[2])}-${pad(mi + 1)}`;
    }
    const n = /\b(\d{1,2})[-/](\d{4})\b/.exec(t) ?? /\b(\d{4})[-/](\d{1,2})\b/.exec(t);
    if (n) {
      const [a, b] = [+n[1], +n[2]];
      const [y, mo] = a > 12 ? [a, b] : [b, a];
      if (mo >= 1 && mo <= 12) return `${y}-${pad(mo)}`;
    }
  }
  // Last month: an attendance sheet usually arrives after the month ends.
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
}

/** DMY unless the dates in the sheet prove the month comes first. */
export function guessDateOrder(samples: Cell[]): DateOrder {
  let dmy = 0;
  let mdy = 0;
  for (const c of samples) {
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}$/.exec(cellText(c));
    if (!m) continue;
    if (+m[1] > 12) dmy += 1;
    if (+m[2] > 12) mdy += 1;
  }
  return mdy > dmy ? 'MDY' : 'DMY';
}

// ─────────────────────────────────────────────────────────────────────────────
// Reading the shape
// ─────────────────────────────────────────────────────────────────────────────

const rowIsBlank = (row: Cell[] | undefined) => !row || row.every((c) => cellText(c) === '');

/** The row that looks most like the table's headings (first 30 rows). */
export function findHeaderRow(grid: Cell[][]): number {
  let best = -1;
  let bestScore = 0;
  for (let r = 0; r < Math.min(grid.length, 30); r += 1) {
    const row = grid[r] ?? [];
    const fields = new Set(row.map((c) => guessField(cellText(c))).filter(Boolean));
    const days = new Set(row.map(dayOfHeading).filter((d): d is number => d !== null));
    const score = fields.size * 2 + (days.size >= 7 ? 10 : 0);
    if (score > bestScore) { best = r; bestScore = score; }
  }
  if (best >= 0 && bestScore >= 2) return best;
  return Math.max(0, grid.findIndex((row) => !rowIsBlank(row)));
}

export interface SheetShape {
  headerRow: number;
  layout: SheetLayout;
  columns: SheetColumnView[];
  month: string | null;
  dateOrder: DateOrder;
  codes: CodeView[];
}

/** Day columns of a grid: index -> day of month (only when there are at least 7 distinct days). */
export function dayColumns(header: Cell[], columns: Record<string, SheetField> = {}): Map<number, number> {
  const out = new Map<number, number>();
  header.forEach((cell, i) => {
    if (columns[String(i)] && columns[String(i)] !== 'extra') return;
    const day = dayOfHeading(cell);
    // A heading that is clearly a field ("Date", "In") is not a day.
    if (day !== null && !guessField(cellText(cell))) out.set(i, day);
  });
  return new Set(out.values()).size >= 7 ? out : new Map();
}

const width = (grid: Cell[][]) => grid.reduce((w, row) => Math.max(w, row?.length ?? 0), 0);

/** Works out the layout, what each column holds and every code used. */
export function readShape(grid: Cell[][], fileName: string, today: string, saved?: { columns?: Record<string, SheetField>; codes?: Record<string, CodeMeaning> }): SheetShape {
  const headerRow = findHeaderRow(grid);
  const header = grid[headerRow] ?? [];
  const body = grid.slice(headerRow + 1).filter((row) => !rowIsBlank(row));
  const days = dayColumns(header);
  const n = Math.max(width(grid), header.length);

  const used = new Set<SheetField>();
  const columns: SheetColumnView[] = [];
  for (let i = 0; i < n; i += 1) {
    const headerText = cellText(header[i]) || `Column ${i + 1}`;
    const samples = body.map((row) => cellText(row?.[i])).filter(Boolean).slice(0, 3);
    if (days.has(i)) {
      columns.push({ index: i, header: headerText, samples, field: 'extra', day: days.get(i) });
      continue;
    }
    // An empty column with no heading holds nothing to keep or show.
    if (!cellText(header[i]) && samples.length === 0) continue;
    const remembered = saved?.columns?.[letters(headerText)];
    let field: SheetField = remembered ?? guessField(headerText) ?? 'extra';
    if (field !== 'extra' && used.has(field)) field = 'extra';
    if (field !== 'extra') used.add(field);
    columns.push({ index: i, header: headerText, samples, field });
  }

  const dateCol = columns.find((c) => c.field === 'date');
  const layout: SheetLayout = days.size ? 'GRID' : dateCol ? 'DAILY' : 'SUMMARY';
  const dateOrder = guessDateOrder(dateCol ? body.map((row) => row?.[dateCol.index]) : []);

  // Every code used: in the day columns of a grid, or in the status column.
  const counts = new Map<string, { code: string; count: number }>();
  const add = (cell: Cell) => {
    const t = cellText(cell);
    if (!t) return;
    const k = codeKey(t);
    const hit = counts.get(k);
    if (hit) hit.count += 1;
    else counts.set(k, { code: t, count: 1 });
  };
  const statusCol = columns.find((c) => c.field === 'status');
  for (const row of body) {
    if (layout === 'GRID') days.forEach((_d, i) => add(row?.[i]));
    else if (statusCol) add(row?.[statusCol.index]);
  }
  const codes = [...counts.entries()]
    .map(([k, v]) => ({ code: k, count: v.count, meaning: saved?.codes?.[k] ?? guessCode(k) }))
    .sort((a, b) => b.count - a.count);

  return {
    headerRow,
    layout,
    columns,
    month: layout === 'GRID' ? guessMonth(grid, headerRow, fileName, today) : null,
    dateOrder,
    codes,
  };
}

/** Every code used under HR's setup (after HR changed a column), with its meaning. */
export function codesIn(grid: Cell[][], setup: Pick<SheetSetup, 'headerRow' | 'layout' | 'columns' | 'codes'>): CodeView[] {
  const header = grid[setup.headerRow] ?? [];
  const days = setup.layout === 'GRID' ? dayColumns(header, setup.columns) : new Map<number, number>();
  const statusCol = Object.entries(setup.columns).find(([, f]) => f === 'status')?.[0];
  const counts = new Map<string, number>();
  const add = (cell: Cell) => {
    const t = cellText(cell);
    if (t) counts.set(codeKey(t), (counts.get(codeKey(t)) ?? 0) + 1);
  };
  for (const row of grid.slice(setup.headerRow + 1)) {
    if (rowIsBlank(row)) continue;
    if (setup.layout === 'GRID') days.forEach((_d, i) => add(row?.[i]));
    else if (setup.layout === 'DAILY' && statusCol !== undefined) add(row?.[Number(statusCol)]);
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count, meaning: setup.codes?.[code] ?? guessCode(code) }))
    .sort((a, b) => b.count - a.count);
}

/** A stable name for a sheet's headings, so the setup HR confirmed can be offered next time. */
export function headingSignature(grid: Cell[][], headerRow: number): string {
  const header = grid[headerRow] ?? [];
  return header.map((c) => (dayOfHeading(c) !== null ? '#' : letters(cellText(c)))).filter(Boolean).join('|').slice(0, 500);
}

/** Saved setups are keyed by heading text, so a reordered sheet still matches. */
export function rememberable(setup: SheetSetup, grid: Cell[][]) {
  const header = grid[setup.headerRow] ?? [];
  const columns: Record<string, SheetField> = {};
  for (const [i, field] of Object.entries(setup.columns)) {
    const name = letters(cellText(header[Number(i)]));
    if (name) columns[name] = field;
  }
  return { columns, codes: setup.codes };
}

// ─────────────────────────────────────────────────────────────────────────────
// People
// ─────────────────────────────────────────────────────────────────────────────

/** Who a row is about, as the sheet writes it. The key ties a row to HR's pick. */
export interface SheetPerson { key: string; sheetId: string; sheetName: string }

export function personOf(row: Cell[], setup: Pick<SheetSetup, 'columns'>): SheetPerson | null {
  const col = (field: SheetField) => Object.entries(setup.columns).find(([, f]) => f === field)?.[0];
  const idCol = col('employeeId');
  const nameCol = col('employeeName');
  const sheetId = idCol !== undefined ? cellText(row[Number(idCol)]) : '';
  const sheetName = nameCol !== undefined ? cellText(row[Number(nameCol)]) : '';
  if (!sheetId && !sheetName) return null;
  const key = sheetId ? `id:${sheetId.toUpperCase()}` : `name:${sheetName.toLowerCase().replace(/\s+/g, ' ')}`;
  return { key, sheetId, sheetName };
}

/** Every distinct person in the sheet, with how many rows each has. */
export function peopleIn(grid: Cell[][], setup: Pick<SheetSetup, 'columns' | 'headerRow'>): Array<SheetPerson & { rows: number }> {
  const out = new Map<string, SheetPerson & { rows: number }>();
  // In a one-row-per-day sheet a line with no date (a note, a total) is not a person.
  const dateCol = Object.entries(setup.columns).find(([, f]) => f === 'date')?.[0];
  for (const row of grid.slice(setup.headerRow + 1)) {
    if (rowIsBlank(row)) continue;
    if (dateCol !== undefined && !cellText(row[Number(dateCol)])) continue;
    const p = personOf(row, setup);
    if (!p) continue;
    const hit = out.get(p.key);
    if (hit) hit.rows += 1;
    else out.set(p.key, { ...p, rows: 1 });
  }
  return [...out.values()];
}

// ─────────────────────────────────────────────────────────────────────────────
// Turning the sheet into import rows
// ─────────────────────────────────────────────────────────────────────────────

/** Every cell of the sheet row, by heading, so nothing in it is lost. */
export interface RowSource {
  sheetRow: number;
  /** The day column a grid row came from. */
  column?: string;
  cells: Record<string, string>;
  /** HR chose another status than the sheet's for this day. */
  decision?: { sheetStatus: string; choice: DayChoice; byId?: string; byName?: string };
}

export interface SheetRow extends RawImportRow {
  /** The account HR picked or Apex matched, when known. */
  resolvedUserId?: string | null;
  personKey?: string | null;
  source: RowSource;
  /** Set when the row is stored but never applied. */
  kept?: KeptCode;
  /** The code the sheet used, for a kept row. */
  keptValue?: string;
  /** Set when the sheet's status and its note or punches disagree. */
  doubt?: DayDoubt;
}

/** Notes that say the person was at work. Used on leave days only, where a plain note is the reason for the leave. */
const WORKED_NOTE = /\b(wfh|work(ed|ing)?|home|office|client|visit|event|training|site|on duty|forgot|punch)\b/i;

/**
 * Whether HR should look at a day before it is imported. Apex never guesses the
 * status from a note ("informed, sick" and "work from home" are both notes on an
 * Absent day): it only asks.
 */
export function dayDoubt(meaning: CodeMeaning, note: string, hasTimes: boolean): DayDoubt | null {
  const away = meaning === 'ABSENT' || meaning === 'LEAVE' || meaning === 'LWP';
  if ((away || meaning === 'DAY_OFF') && hasTimes) return 'PUNCHES';
  // A note that only repeats the status ("Absent") raises no question.
  if (meaning === 'ABSENT' && note && guessCode(note) !== 'ABSENT') return 'NOTE';
  if ((meaning === 'LEAVE' || meaning === 'LWP') && WORKED_NOTE.test(note)) return 'NOTE';
  return null;
}

const isMarked = (m: CodeMeaning) => m === 'PRESENT' || m === 'ABSENT' || m === 'HALF_DAY' || m === 'LEAVE' || m === 'LWP';

/**
 * The sheet as import rows. Row numbers are unique within the file: a daily
 * row keeps its sheet line; a grid cell is line × 100 + day.
 */
export function sheetRows(grid: Cell[][], setup: SheetSetup, fileName: string, resolve: (person: SheetPerson | null) => string | null): SheetRow[] {
  const header = grid[setup.headerRow] ?? [];
  const n = Math.max(width(grid), header.length);
  const headings = Array.from({ length: n }, (_, i) => cellText(header[i]) || `Column ${i + 1}`);
  const headingKey = (i: number) => {
    const h = headings[i];
    return headings.indexOf(h) === i ? h : `${h} (${i + 1})`;
  };
  const col = (field: SheetField) => {
    const hit = Object.entries(setup.columns).find(([, f]) => f === field)?.[0];
    return hit === undefined ? -1 : Number(hit);
  };
  const at = (row: Cell[], field: SheetField): Cell => (col(field) >= 0 ? row[col(field)] : undefined);
  const days = setup.layout === 'GRID' ? dayColumns(header, setup.columns) : new Map<number, number>();
  const reasonFor = (row: Cell[]) => {
    const note = cellText(at(row, 'reason'));
    if (!note) return `Imported from ${fileName}`;
    // A short note ("9.39") is kept, with where it came from, so it never stops the row.
    return note.length < MIN_REASON_ENTERED_CORRECTION ? `${note} (note in ${fileName})` : note;
  };
  const meaningOf = (value: string): CodeMeaning => setup.codes[codeKey(value)] ?? guessCode(value);

  const out: SheetRow[] = [];
  for (let r = setup.headerRow + 1; r < grid.length; r += 1) {
    const row = grid[r] ?? [];
    if (rowIsBlank(row)) continue;
    const line = r + 1;
    const cells: Record<string, string> = {};
    for (let i = 0; i < n; i += 1) {
      const t = cellText(row[i]);
      if (t) cells[headingKey(i)] = t;
    }
    // A heading row repeated further down the sheet is not data.
    if (header.length && header.every((h, i) => cellText(h) === cellText(row[i]))) continue;

    const person = personOf(row, setup);
    const userId = resolve(person);
    const base = {
      rawEmployeeId: person?.sheetId ?? '',
      rawEmployeeName: person?.sheetName ?? '',
      rawPunchIn: '',
      rawPunchOut: '',
      rawHalfDay: cellText(at(row, 'halfDay')),
      rawLeaveType: leaveTypeCell(cellText(at(row, 'leaveType'))),
      rawReason: reasonFor(row),
      punchInCell: undefined as Cell,
      punchOutCell: undefined as Cell,
      resolvedUserId: userId,
      personKey: person?.key ?? null,
    };
    const keep = (rowNumber: number, kept: KeptCode, extra: Partial<SheetRow> = {}): SheetRow => ({
      ...base,
      rowNumber,
      rawDate: '',
      rawStatus: '',
      dateCell: undefined,
      source: { sheetRow: line, cells },
      kept,
      ...extra,
    });

    if (setup.layout === 'SUMMARY') {
      out.push(keep(line, 'KEPT_SUMMARY_ONLY'));
      continue;
    }

    if (setup.layout === 'GRID') {
      if (!person) {
        out.push(keep(line * 100, 'KEPT_NOT_A_DAY'));
        continue;
      }
      let marked = 0;
      for (const [i, day] of days) {
        const value = cellText(row[i]);
        if (!value) continue;
        marked += 1;
        const rowNumber = line * 100 + day;
        const source: RowSource = { sheetRow: line, column: headingKey(i), cells };
        const month = setup.month ?? '';
        if (!month || day > daysIn(month)) {
          out.push({ ...keep(rowNumber, 'KEPT_DAY_NOT_IN_MONTH', { keptValue: value }), source });
          continue;
        }
        const iso = `${month}-${pad(day)}`;
        const meaning = meaningOf(value);
        if (!isMarked(meaning)) {
          out.push({ ...keep(rowNumber, meaning === 'DAY_OFF' ? 'KEPT_DAY_OFF' : 'KEPT_CODE_NOT_IN_APEX', { rawDate: iso, dateCell: iso, keptValue: value }), source });
          continue;
        }
        out.push({
          ...base,
          rowNumber,
          rawDate: iso,
          dateCell: iso,
          rawStatus: meaning,
          rawLeaveType: meaning === 'LEAVE' ? leaveTypeOfCode(value) : '',
          rawHalfDay: '',
          source,
        });
      }
      // A person row with nothing marked is still a row of the sheet.
      if (marked === 0) out.push(keep(line * 100, 'KEPT_NO_DAY_MARKED'));
      continue;
    }

    // ── One row per day ───────────────────────────────────────────────────
    const dateCell = at(row, 'date');
    const iso = toIsoDate(dateCell, setup.dateOrder);
    const rawDate = iso ?? cellText(dateCell);
    if (!person && !rawDate) {
      out.push(keep(line, 'KEPT_NOT_A_DAY'));
      continue;
    }
    const statusText = cellText(at(row, 'status'));
    const punchInCell = toTimeCell(at(row, 'punchIn'));
    const punchOutCell = toTimeCell(at(row, 'punchOut'));
    const hasTimes = Boolean(cellText(punchInCell as Cell) || cellText(punchOutCell as Cell));
    const sheetMeaning: CodeMeaning | null = statusText ? meaningOf(statusText) : hasTimes ? 'PRESENT' : null;
    const doubt = (sheetMeaning && person && iso && dayDoubt(sheetMeaning, cellText(at(row, 'reason')), hasTimes)) || undefined;
    const choice = doubt ? setup.days?.[String(line)] : undefined;
    const [chosen, chosenLeave = ''] = (choice?.split(':') ?? []) as [CodeMeaning?, string?];
    const meaning = chosen ?? sheetMeaning;
    if (!meaning) {
      out.push(keep(line, 'KEPT_NO_STATUS', { rawDate, dateCell: iso ?? dateCell }));
      continue;
    }
    if (!isMarked(meaning)) {
      out.push(keep(line, meaning === 'DAY_OFF' ? 'KEPT_DAY_OFF' : 'KEPT_CODE_NOT_IN_APEX', { rawDate, dateCell: iso ?? dateCell, keptValue: statusText, doubt }));
      continue;
    }
    const inText = cellText(punchInCell as Cell);
    const outText = cellText(punchOutCell as Cell);
    // Punch machines split one day over two lines (often merged cells): first in, last out.
    let from = out.length - 1;
    while (from > 0 && out[from].kept === 'KEPT_SECOND_PUNCH') from -= 1;
    const above = out[from];
    if (meaning === 'PRESENT' && above && joinsRowAbove(above, { line: line - (out.length - 1 - from), key: base.personKey, rawDate, inText, outText })) {
      const times = [above.rawPunchIn, above.rawPunchOut, inText, outText].filter(Boolean).sort();
      const first = [above.rawPunchIn, inText].filter(Boolean).sort()[0] ?? '';
      const last = times[times.length - 1];
      above.rawPunchIn = first;
      above.punchInCell = first;
      above.rawPunchOut = last === first ? '' : last;
      above.punchOutCell = above.rawPunchOut;
      out.push(keep(line, 'KEPT_SECOND_PUNCH', { rawDate, dateCell: iso ?? dateCell, keptValue: [inText, outText].filter(Boolean).join(' to ') }));
      continue;
    }
    out.push({
      ...base,
      rowNumber: line,
      rawDate,
      dateCell: iso ?? dateCell,
      rawStatus: meaning,
      rawPunchIn: cellText(punchInCell as Cell),
      rawPunchOut: cellText(punchOutCell as Cell),
      punchInCell: punchInCell as Cell,
      punchOutCell: punchOutCell as Cell,
      rawLeaveType: meaning === 'LEAVE' ? (chosenLeave || base.rawLeaveType || leaveTypeOfCode(statusText)) : meaning === 'HALF_DAY' ? base.rawLeaveType : '',
      // A half named for the sheet's own status does not belong to another one.
      rawHalfDay: chosen && chosen !== 'HALF_DAY' ? '' : base.rawHalfDay,
      source: { sheetRow: line, cells, ...(choice ? { decision: { sheetStatus: statusText, choice } } : {}) },
      doubt,
    });
  }
  // The same minute in and out is one punch, so the out time is missing.
  for (const row of out) {
    if (!row.kept && row.rawPunchIn && row.rawPunchIn === row.rawPunchOut) {
      row.rawPunchOut = '';
      row.punchOutCell = '';
    }
  }
  return out;
}

/** A day HR is asked about before the import. */
export interface DayToDecide {
  /** The row number the choice is sent back under (SheetSetup.days). */
  row: number;
  person: string;
  date: string;
  sheetStatus: string;
  note: string;
  punches: string;
  why: DayDoubt;
}

/** Every day whose status and note or punches disagree, worked out from the rows themselves, for any file. */
export function daysToDecide(grid: Cell[][], setup: SheetSetup, fileName: string): DayToDecide[] {
  if (setup.layout !== 'DAILY') return [];
  const col = (field: SheetField) => Object.entries(setup.columns).find(([, f]) => f === field)?.[0];
  const text = (line: number, field: SheetField) => (col(field) === undefined ? '' : cellText(grid[line - 1]?.[Number(col(field))]));
  const time = (line: number, field: SheetField) => (col(field) === undefined ? '' : cellText(toTimeCell(grid[line - 1]?.[Number(col(field))]) as Cell));
  return sheetRows(grid, { ...setup, days: undefined }, fileName, () => null)
    .filter((r) => r.doubt)
    .map((r) => ({
      row: r.rowNumber,
      person: r.rawEmployeeName || r.rawEmployeeId,
      date: r.rawDate,
      sheetStatus: text(r.source.sheetRow, 'status'),
      note: text(r.source.sheetRow, 'reason'),
      punches: [time(r.source.sheetRow, 'punchIn'), time(r.source.sheetRow, 'punchOut')].filter(Boolean).join(' to '),
      why: r.doubt!,
    }));
}

const CLOCK = /^\d{2}:\d{2}$/;

/** Whether this line is a further punch of the day on the line directly above it. */
function joinsRowAbove(above: SheetRow, row: { line: number; key: string | null; rawDate: string; inText: string; outText: string }): boolean {
  const readable = (t: string) => !t || CLOCK.test(t);
  return (
    !above.kept &&
    above.source.sheetRow === row.line - 1 &&
    row.key !== null &&
    above.personKey === row.key &&
    above.rawDate === row.rawDate &&
    above.rawStatus === 'PRESENT' &&
    Boolean(above.rawPunchIn || above.rawPunchOut) &&
    Boolean(row.inText || row.outText) &&
    [above.rawPunchIn, above.rawPunchOut, row.inText, row.outText].every(readable)
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// HR's setup, as sent by the import window
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The setup field of a request, checked. `partial` allows the read step's
 * "change one thing and read again"; the import step needs the whole setup.
 * Throws a plain Error with a sentence; the controller turns it into a 400.
 */
export function parseSetup(raw: unknown, partial: true): Partial<SheetSetup>;
export function parseSetup(raw: unknown, partial: false): SheetSetup;
export function parseSetup(raw: unknown, partial: boolean): Partial<SheetSetup> {
  let v: any = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) v = {};
    else {
      try { v = JSON.parse(raw); } catch { throw new Error('The sheet setup could not be read.'); }
    }
  }
  if (v === undefined || v === null) v = {};
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('The sheet setup could not be read.');
  const out: Partial<SheetSetup> = {};
  if (v.sheet !== undefined) {
    if (typeof v.sheet !== 'string') throw new Error('Choose a sheet.');
    out.sheet = v.sheet;
  }
  if (v.headerRow !== undefined) {
    if (!Number.isInteger(v.headerRow) || v.headerRow < 0) throw new Error('The heading row is not valid.');
    out.headerRow = v.headerRow;
  }
  if (v.layout !== undefined) {
    if (!['DAILY', 'GRID', 'SUMMARY'].includes(v.layout)) throw new Error('The layout is not valid.');
    out.layout = v.layout;
  }
  if (v.month !== undefined && v.month !== null && v.month !== '') {
    if (typeof v.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v.month)) throw new Error('Choose the month the sheet is for.');
    out.month = v.month;
  }
  if (v.dateOrder !== undefined) {
    if (v.dateOrder !== 'DMY' && v.dateOrder !== 'MDY') throw new Error('The date order is not valid.');
    out.dateOrder = v.dateOrder;
  }
  if (v.columns !== undefined) {
    if (typeof v.columns !== 'object' || v.columns === null) throw new Error('The columns are not valid.');
    const columns: Record<string, SheetField> = {};
    const seen = new Set<SheetField>();
    for (const [k, f] of Object.entries(v.columns)) {
      if (!/^\d+$/.test(k) || !(SHEET_FIELDS as readonly string[]).includes(f as string)) throw new Error('The columns are not valid.');
      if (f !== 'extra' && seen.has(f as SheetField)) throw new Error(`Two columns are set as the same thing (${f}). Choose one.`);
      seen.add(f as SheetField);
      columns[k] = f as SheetField;
    }
    out.columns = columns;
  }
  if (v.codes !== undefined) {
    if (typeof v.codes !== 'object' || v.codes === null) throw new Error('The code meanings are not valid.');
    const codes: Record<string, CodeMeaning> = {};
    for (const [k, m] of Object.entries(v.codes)) {
      if (!(CODE_MEANINGS as readonly string[]).includes(m as string)) throw new Error('The code meanings are not valid.');
      codes[codeKey(k)] = m as CodeMeaning;
    }
    out.codes = codes;
  }
  if (v.people !== undefined) {
    if (typeof v.people !== 'object' || v.people === null) throw new Error('The people are not valid.');
    const people: Record<string, string | null> = {};
    for (const [k, id] of Object.entries(v.people)) {
      if (id !== null && typeof id !== 'string') throw new Error('The people are not valid.');
      people[k] = (id as string | null) || null;
    }
    out.people = people;
  }
  if (v.days !== undefined) {
    if (typeof v.days !== 'object' || v.days === null || Array.isArray(v.days)) throw new Error('The chosen days are not valid.');
    const days: Record<string, DayChoice> = {};
    for (const [k, c] of Object.entries(v.days)) {
      if (!/^\d+$/.test(k) || !(DAY_CHOICES as readonly string[]).includes(c as string)) throw new Error('The chosen days are not valid.');
      days[k] = c as DayChoice;
    }
    out.days = days;
  }
  if (!partial) {
    if (out.sheet === undefined || out.headerRow === undefined || !out.layout || !out.dateOrder || !out.columns || !out.codes) {
      throw new Error('Read the sheet first, then import it.');
    }
    if (out.layout === 'GRID' && !out.month) throw new Error('Choose the month the sheet is for.');
    const has = (f: SheetField) => Object.values(out.columns!).includes(f);
    if (out.layout !== 'SUMMARY' && !has('employeeId') && !has('employeeName')) {
      throw new Error('Choose the column that says who each row is about (Employee ID or name).');
    }
    if (out.layout === 'DAILY' && !has('date')) throw new Error('Choose the date column.');
  }
  return out;
}
