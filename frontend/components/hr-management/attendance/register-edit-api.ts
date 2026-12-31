import { api, unwrap as r } from '@apex/shared-auth';
import type { DayCode } from './attendance-types';

// Edit and Delete in the registers. Every number is counted from days, so the
// server changes the days behind it (never the punches) and can undo that.

/** What a day can be set to. CLEAR: nobody has decided it, so nothing is counted or cut. */
export type DayChoice = 'PRESENT' | 'EXCUSED' | 'HALF_DAY' | 'LEAVE' | 'UNPAID' | 'ABSENT' | 'WEEKLY_OFF' | 'HOLIDAY' | 'CLEAR';

/** The numbers of the Monthly register that are counted from days. */
export type RegisterNumber =
  | 'workingDays' | 'present' | 'halfDays' | 'paidLeave' | 'unpaidLeave' | 'noShow' | 'holidays' | 'weeklyOffs' | 'lateDays' | 'shortDays' | 'unresolved' | 'attendancePct';

export interface RegisterEditDay {
  date: string;
  code: DayCode;
  status: string;
  in: string | null;
  out: string | null;
  counts: RegisterNumber[];
  edited: { by: string; at: string; reason: string } | null;
}

export interface RegisterEditMonth {
  userId: string;
  name: string;
  month: string;
  canEdit: boolean;
  blocked: string | null;
  days: RegisterEditDay[];
}

export interface LeaveNumbers { given: string; used: string; left: string; salary: string }

const path = (userId: string) => `/hr-analytics/register-edit/${encodeURIComponent(userId)}`;
const LONG = { timeout: 120_000 };

export const registerEditKeys = {
  month: (userId: string, month: string) => ['register-edit', userId, month] as const,
};

export const registerEditApi = {
  month: (userId: string, month: string) => r<RegisterEditMonth>(api.get(path(userId), { params: { month } })),
  change: (userId: string, body: { dates: string[]; to: DayChoice; in?: string; out?: string; reason: string }) => r<{ changed: number }>(api.post(path(userId), body, LONG)),
  undo: (userId: string, dates: string[]) => r<{ undone: number }>(api.post(`${path(userId)}/undo`, { dates }, LONG)),
  /** Leave given, used or left, and the salary cut, each set to a number. Without a number it brings the stored leave up to date. */
  setLeaveNumbers: (userId: string, body: { year: number; given?: string; used?: string; left?: string; salary?: string; reason?: string }) =>
    r<{ ok: boolean; before: LeaveNumbers; after: LeaveNumbers }>(api.post(`/attendance/rules/ledger/${encodeURIComponent(userId)}/numbers`, body)),
};
