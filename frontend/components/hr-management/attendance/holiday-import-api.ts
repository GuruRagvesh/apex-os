import { api, unwrap as r } from '@apex/shared-auth';
import type { ImportFormat } from '../../ui/import-formats';
import type { DataChoice } from './attendance-sheet-api';

// Import holidays: HR's holiday list into the company holiday calendar that
// attendance, leave and the calendars already use.

export type HolidayState = 'NEW' | 'CHANGE' | 'DIFFERENT' | 'KEPT' | 'SAME' | 'PROBLEM';
export interface StoredHoliday { id: string; date: string; name: string; optional: boolean }
export interface HolidayLine {
  id: string;
  sheet: string;
  row: number;
  date: string | null;
  day: string;
  occasion: string;
  status: 'Holiday' | 'Optional Holiday' | null;
  state: HolidayState;
  before: StoredHoliday | null;
  problem: string | null;
  canConfirmDate: boolean;
  past: boolean;
}
export interface HolidayCounts { add: number; change: number; choose: number; kept: number; same: number; problems: number; past: number }
export interface HolidayReading {
  fileName: string;
  years: string[];
  calendar: string | null;
  calendars: Array<{ key: string; name: string; people: number }>;
  lines: HolidayLine[];
  onlyInApex: StoredHoliday[];
  counts: HolidayCounts;
  issueCount: number;
  issues: Array<{ sheet: string; row: string; problem: string }>;
}
export interface HolidaySetup { calendar?: string; sides: Record<string, DataChoice>; dateIsRight: string[] }
export interface HolidayImportEntry { id: string; fileName: string; at: string; by: string; added: number; changed: number; undone: { at: string; by: string; kept: number } | null }

const BASE = '/attendance/calendar/holidays';
/** The shared client sends JSON by default, which turns a FormData body into empty JSON (the file is lost). Uploads say multipart; the browser adds the boundary. */
const UPLOAD = { timeout: 60_000, headers: { 'Content-Type': 'multipart/form-data' } };
const form = (file: File, setup: HolidaySetup) => {
  const body = new FormData();
  body.append('file', file);
  body.append('setup', JSON.stringify(setup));
  return body;
};

export const holidayImportKeys = { imports: ['holiday-imports'] as const };

export const holidayImportApi = {
  read: (file: File, setup: HolidaySetup) => r<HolidayReading>(api.post(`${BASE}/import/read`, form(file, setup), UPLOAD)),
  apply: (file: File, setup: HolidaySetup) => r<{ importId: string | null; saved: number; counts: HolidayCounts; lines: HolidayLine[] }>(api.post(`${BASE}/import`, form(file, setup), UPLOAD)),
  imports: () => r<{ imports: HolidayImportEntry[] }>(api.get(`${BASE}/imports`)),
  undo: (id: string) => r<{ restored: number; kept: number }>(api.post(`${BASE}/imports/${encodeURIComponent(id)}/undo`, {})),
  importPrompts: () => r<Record<ImportFormat, string>>(api.get(`${BASE}/import/prompts`)),
  template: (format: ImportFormat) => r<Blob>(api.get(`${BASE}/import/template.${format}`, { responseType: 'blob' })),
};
