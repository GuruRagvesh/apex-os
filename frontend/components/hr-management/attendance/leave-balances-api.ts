import { api, unwrap as r } from '@apex/shared-auth';
import type { ImportFormat } from '../../ui/import-formats';

// HR Management › Attendance › Leave balances. Everyone's paid-leave balance
// for a financial year with the pro rata check; one person's balance set by an
// Admin / Super Admin; and HR's balance sheet, read first then saved at once.

export type BalanceKind = 'POLICY' | 'ALLOWED' | 'LEFT_ON_DATE';
export type BalanceField = 'employeeId' | 'employeeName' | 'month' | 'date' | 'allowed' | 'left' | 'used' | 'note' | 'ignore';

export interface LeaveBalanceLine {
  userId: string;
  name: string;
  employeeId: string | null;
  department: string | null;
  joinedOn: string | null;
  internFrom?: string | null;
  leftOn: string | null;
  /** No longer works here. */
  hasLeft?: boolean;
  kind: BalanceKind;
  days: number | null;
  asOfDate: string | null;
  source: 'POLICY' | 'SHEET' | 'MANUAL';
  note: string | null;
  updatedOn: string | null;
  updatedBy: string | null;
  used: number;
  waiting: number;
  left: number | null;
  policyDays: number | null;
  proRataYear: number | null;
  proRataToDate: number | null;
  /** Set when the attendance and leave rules decide the year. Exact amounts as text. */
  rules?: {
    given: string;
    used: string;
    left: string;
    salary: string;
    /** Set for someone without a salary: days leave could not cover, which cut nothing. */
    overLeave?: string | null;
    pools: Array<{ name: 'Casual' | 'Emergency' | 'Monthly'; left: string }>;
    recordedThrough: string | null;
    /** HR's own figure and how far Apex is from it; "0" = they agree. */
    check: { sheet: string; apex: string; difference: string } | null;
    /** The balance starts from HR's sheet: this much was left on this day. Given and used are the year's totals when the sheet gave them, else they count from then. */
    startsFrom?: { date: string; left: string; totals?: boolean } | null;
  } | null;
}

export interface LeaveBalancesData {
  year: number;
  label: string;
  from: string;
  to: string;
  today: string;
  /** The attendance and leave rules decide this year. */
  ruled?: boolean;
  years: number[];
  departments: Array<{ id: string; label: string }>;
  /** change: a balance outside the rules (admins). edit: leave and days under the rules (HR and admins). */
  can: { change: boolean; edit?: boolean };
  lines: LeaveBalanceLine[];
}

export interface BalanceSetup {
  sheet?: string;
  headerRow?: number;
  columns?: Record<string, BalanceField>;
  year?: number;
  asOfDate?: string;
  /** A sheet with a month or a balance date per row: the one to save (yyyy-MM or yyyy-MM-dd). */
  month?: string;
  picks?: Record<string, string | null>;
  /** Rows where HR chose the balance already in Apex: shown, not saved. */
  keep?: number[];
}

export interface BalanceSheetLine {
  row: number;
  sheetName: string;
  sheetId: string;
  allowed: number | null;
  left: number | null;
  used: number | null;
  userId: string | null;
  name: string | null;
  employeeId: string | null;
  how: 'id' | 'name' | 'picked' | 'ambiguous' | 'none';
  candidates: Array<{ id: string; name: string; employeeId: string | null }>;
  /** How Apex read the row, e.g. "OWN0049_A read as OWN0049." */
  note?: string | null;
  before: string;
  after: string | null;
  status: 'CHANGE' | 'SAME' | 'KEPT' | 'PROBLEM';
  /** Apex has a balance of this person's own and the sheet says something else: HR picks one. */
  twoAnswers?: boolean;
  /** Where the balance already in Apex came from. */
  beforeFrom?: { source: string; by: string | null; at: string | null } | null;
  problem: string | null;
}

export interface BalanceSheetReading {
  /** Rows the AI that filled the template was unsure about: shown, never imported. */
  issueCount?: number;
  issues?: Array<{ sheet: string; row: string; problem: string }>;
  fileName: string;
  sheets: Array<{ name: string; rows: number }>;
  sheet: string;
  headerRow: number;
  /** False when no row looked like headings: HR picks the row. */
  headerFound: boolean;
  topRows: Array<{ index: number; text: string }>;
  /** A month-by-month sheet: the month used and every month in it, newest first. */
  ledger: { month: string; label: string; months: Array<{ month: string; label: string; rows: number }>; otherRows: number } | null;
  columns: Array<{ index: number; heading: string; field: BalanceField; samples: string[] }>;
  year: number;
  yearLabel: string;
  from: string;
  to: string;
  asOfDate: string;
  /** False when the sheet does not say which day the balance was counted on: asOfDate is only today. */
  dateFound?: boolean;
  saves: 'LEFT_ON_DATE' | 'ALLOWED';
  policyDays: number | null;
  missing: string[];
  counts: { rows: number; change: number; same: number; kept?: number; problems: number };
  lines: BalanceSheetLine[];
  people: Array<{ id: string; name: string; employeeId: string | null }>;
}

export interface BalanceImportResult {
  alreadyImported: boolean;
  importedAt?: string;
  importedByName?: string;
  rows: number;
  change: number;
  same: number;
  kept?: number;
  problems: number;
  changed: number;
  lines: BalanceSheetLine[];
}

export interface BalanceImportEntry {
  id: string;
  fileName: string;
  /** The financial year's start (2026 = Apr 2026 to Mar 2027). */
  year?: number;
  at: string;
  by: string;
  saves: 'LEFT_ON_DATE' | 'ALLOWED' | null;
  asOfDate: string | null;
  changed: number;
  same: number;
  kept?: number;
  problems: number;
  undone: { at: string; by: string; restored: number; skipped: number } | null;
}

export interface BalanceHistoryEntry {
  now: boolean;
  kind: 'ALLOWED' | 'LEFT_ON_DATE';
  days: number;
  asOfDate: string | null;
  source: 'SHEET' | 'MANUAL';
  note: string | null;
  by: string | null;
  at: string;
}

export interface BalanceFilters {
  year: string;
  departmentId: string;
  search: string;
}

const BASE = '/leave-balances';
const LONG = { timeout: 120_000 };
/** The shared client sends JSON by default, which turns a FormData body into empty JSON (the file is lost). Uploads say multipart; the browser adds the boundary. */
const UPLOAD = { ...LONG, headers: { 'Content-Type': 'multipart/form-data' } };
const clean = (f: BalanceFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()]));
const form = (file: File, setup?: BalanceSetup) => {
  const body = new FormData();
  body.append('file', file);
  if (setup) body.append('setup', JSON.stringify(setup));
  return body;
};

/** Hands a file the server made to the browser's downloads. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const leaveBalanceKeys = {
  all: ['hr-leave-balances'] as const,
  imports: () => [...leaveBalanceKeys.all, 'imports'] as const,
  history: (userId: string, year: number) => [...leaveBalanceKeys.all, 'history', userId, year] as const,
  list: (f: BalanceFilters) => [...leaveBalanceKeys.all, f] as const,
};

export const leaveBalancesApi = {
  imports: () => r<{ can: { undo: boolean }; imports: BalanceImportEntry[] }>(api.get(`${BASE}/imports`)),
  undo: (id: string) => r<{ restored: number; skipped: number }>(api.post(`${BASE}/imports/${encodeURIComponent(id)}/undo`)),
  history: (userId: string, year: number) => r<{ year: number; entries: BalanceHistoryEntry[] }>(api.get(`${BASE}/${encodeURIComponent(userId)}/history`, { params: { year } })),
  list: (f: BalanceFilters) => r<LeaveBalancesData>(api.get(BASE, { params: clean(f), ...LONG })),
  /** The joining date on the person's profile. */
  setJoined: (userId: string, joiningDate: string) => r<unknown>(api.patch(`/users/${encodeURIComponent(userId)}/profile`, { joiningDate })),
  setOne: (userId: string, body: { year: number; kind: 'ALLOWED' | 'LEFT_ON_DATE'; days: number; asOfDate?: string; note: string }) => r<{ ok: boolean }>(api.put(`${BASE}/${encodeURIComponent(userId)}`, body)),
  read: (file: File, setup?: BalanceSetup) => r<BalanceSheetReading>(api.post(`${BASE}/import/read`, form(file, setup), UPLOAD)),
  apply: (file: File, setup: BalanceSetup) => r<BalanceImportResult>(api.post(`${BASE}/import`, form(file, setup), UPLOAD)),
  importPrompts: () => r<Record<ImportFormat, string>>(api.get(`${BASE}/import/prompts`)),
  downloadTemplate: async (format: ImportFormat) => saveBlob(await r<Blob>(api.get(`${BASE}/import/template.${format}`, { responseType: 'blob' })), `apex-leave-balance-template.${format}`),
};

/** 2026 -> "FY 26–27". */
export const fyLabel = (y: number) => `FY ${String(y % 100).padStart(2, '0')}–${String((y + 1) % 100).padStart(2, '0')}`;

/** The setup the server read, with HR's picks, as the window sends it back. */
export function setupOf(reading: BalanceSheetReading, picks: Record<string, string | null>, change: Partial<BalanceSetup> = {}): BalanceSetup {
  return {
    sheet: reading.sheet,
    headerRow: reading.headerFound ? reading.headerRow : undefined,
    month: reading.ledger?.month,
    columns: Object.fromEntries(reading.columns.map((c) => [String(c.index), c.field])),
    year: reading.year,
    // No day found and none picked yet: the server's stand-in (today) is not sent back as HR's choice.
    asOfDate: reading.dateFound === false ? undefined : reading.asOfDate,
    picks,
    ...change,
  };
}

/** The server's sentence for a refused call. */
export function failText(error: unknown, fallback: string): string {
  const m = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (typeof m === 'string') return m;
  if (Array.isArray(m) && typeof m[0] === 'string') return m[0];
  // Some clients hand back the server's body, or an Error carrying its message.
  const body = (error as { data?: { message?: unknown }; message?: unknown } | null) ?? null;
  if (typeof body?.data?.message === 'string') return body.data.message;
  if (typeof body?.message === 'string' && body.message && !/^(Request failed|Network Error|timeout)/i.test(body.message)) return body.message;
  return fallback;
}

/** The company's day (yyyy-MM-dd) and time (HH:mm) of a stored moment: India time, as the rest of Apex shows. */
export const companyDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
export const companyTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/** 6.5 -> "6.5", 7 -> "7". */
export const daysText = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
