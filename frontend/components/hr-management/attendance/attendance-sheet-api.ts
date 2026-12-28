import { api, unwrap as r } from '@apex/shared-auth';
import type { ImportFormat } from '../../ui/import-formats';

// HR's own attendance sheet (HR Management › Attendance › Import sheet).
// read: how Apex understands the sheet, saves nothing. sheet: stores the batch
// for the preview. Approve, apply and the rows are the attendance import's own
// routes (components/attendance/import-api). Admin / Super Admin only (server).

export type SheetField = 'employeeId' | 'employeeName' | 'date' | 'status' | 'punchIn' | 'punchOut' | 'halfDay' | 'leaveType' | 'reason' | 'extra';
export type CodeMeaning = 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LEAVE' | 'LWP' | 'DAY_OFF' | 'KEEP';
export type SheetLayout = 'DAILY' | 'GRID' | 'SUMMARY';

export interface SheetSetup {
  sheet: string;
  headerRow: number;
  layout: SheetLayout;
  month?: string | null;
  dateOrder: 'DMY' | 'MDY';
  columns: Record<string, SheetField>;
  codes: Record<string, CodeMeaning>;
  people?: Record<string, string | null>;
}

export interface SheetPersonMatch {
  key: string;
  sheetId: string;
  sheetName: string;
  rows: number;
  userId: string | null;
  how: 'id' | 'name' | 'picked' | 'ambiguous' | 'none';
  candidates: Array<{ id: string; name: string; employeeId: string | null }>;
}

export interface SheetReading {
  fileName: string;
  sheets: Array<{ name: string; rows: number }>;
  sheet: string;
  remembered: boolean;
  headerRow: number;
  layout: SheetLayout;
  month: string | null;
  dateOrder: 'DMY' | 'MDY';
  columns: Array<{ index: number; header: string; samples: string[]; field: SheetField; day?: number }>;
  codes: Array<{ code: string; count: number; meaning: CodeMeaning }>;
  people: SheetPersonMatch[];
  directory: Array<{ id: string; name: string; employeeId: string | null }>;
  /** Rows the AI that filled the template was unsure about: shown, never imported. */
  issueCount?: number;
  issues?: Array<{ sheet: string; row: string; problem: string }>;
}

export interface SheetRowSource {
  sheetRow: number;
  column?: string;
  cells: Record<string, string>;
}

const BASE = '/attendance/import';
const LONG = { timeout: 120_000 };
/** The shared client sends JSON by default, which turns a FormData body into empty JSON (the file is lost). Uploads say multipart; the browser adds the boundary. */
const UPLOAD = { ...LONG, headers: { 'Content-Type': 'multipart/form-data' } };

function form(file: File, setup?: Partial<SheetSetup>) {
  const body = new FormData();
  body.append('file', file);
  if (setup) body.append('setup', JSON.stringify(setup));
  return body;
}

export const sheetApi = {
  read: (file: File, setup?: Partial<SheetSetup>) => r<SheetReading>(api.post(`${BASE}/read`, form(file, setup), UPLOAD)),
  upload: (file: File, setup: SheetSetup) => r<{ id: string; reference: string; status: string }>(api.post(`${BASE}/sheet`, form(file, setup), UPLOAD)),
  /** Puts back every day an applied import changed. */
  undo: (id: string) => r<{ undone: number; keptLater: number }>(api.post(`${BASE}/${id}/undo`, undefined, { timeout: 600_000 })),
  cancel: (id: string) => r<unknown>(api.post(`${BASE}/${id}/cancel`)),
  prompts: () => r<Record<ImportFormat, string>>(api.get(`${BASE}/sheet-prompts`)),
  downloadTemplate: async (format: ImportFormat) => {
    const blob = await r<Blob>(api.get(`${BASE}/sheet-template.${format}`, { responseType: 'blob' }));
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = `apex-attendance-template.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};

/** The setup the server read, as the window sends it back. */
export function setupOf(reading: SheetReading, people: Record<string, string | null>): SheetSetup {
  return {
    sheet: reading.sheet,
    headerRow: reading.headerRow,
    layout: reading.layout,
    month: reading.month,
    dateOrder: reading.dateOrder,
    columns: Object.fromEntries(reading.columns.filter((c) => c.day === undefined).map((c) => [String(c.index), c.field])),
    codes: Object.fromEntries(reading.codes.map((c) => [c.code, c.meaning])),
    people,
  };
}
