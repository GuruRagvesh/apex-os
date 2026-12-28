import { api, unwrap as r } from '@apex/shared-auth';

export interface AbsentDayRow {
  userId: string;
  name: string;
  employeeId: string | null;
  department: string | null;
  date: string;
  status: string;
  why: string;
  paidLeft: number | null;
  blocked: string | null;
  /** HR to review: leave was approved for this day but the day could not follow (month closed). */
  review?: boolean;
}

export interface AbsentDayAnswer {
  id: string;
  userId: string;
  name: string;
  employeeId: string | null;
  date: string;
  decision: 'LEAVE' | 'ABSENT';
  leaveType: string | null;
  paidDays: number | null;
  unpaidDays: number | null;
  note: string | null;
  by: string;
  at: string;
  canUndo: boolean;
}

export interface AbsentDaysData {
  /** The company's last confirmed day; null until a leave balance or attendance sheet is imported. */
  startsAfter: string | null;
  today: string;
  can: { decide: boolean };
  open: AbsentDayRow[];
  answered: AbsentDayAnswer[];
}

export interface DecideResult {
  done: number;
  failed: number;
  results: Array<{ userId: string; date: string; ok: boolean; message: string }>;
}

const BASE = '/hr-analytics/absent-days';

export const absentDayKeys = {
  all: ['absent-days'] as const,
  list: (search: string) => ['absent-days', 'list', search] as const,
};

export const absentDaysApi = {
  list: (search: string) => r<AbsentDaysData>(api.get(BASE, { params: search ? { search } : {}, timeout: 120_000 })),
  decide: (body: { items: Array<{ userId: string; date: string }>; decision: 'LEAVE' | 'ABSENT'; leaveType?: 'PAID' | 'UNPAID'; note?: string }) =>
    r<DecideResult>(api.post(`${BASE}/decide`, body, { timeout: 120_000 })),
  undo: (id: string) => r<{ ok: boolean }>(api.post(`${BASE}/${encodeURIComponent(id)}/undo`)),
};

/** "Fri, 05 Dec 2026". */
export function dayText(d: string): string {
  const date = new Date(`${d}T00:00:00.000Z`);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}
