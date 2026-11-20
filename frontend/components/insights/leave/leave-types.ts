/**
 * Response shape of GET /api/insights/leave, mirrored from the backend
 * (backend/src/modules/platform/insights/leave/leave-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 */
import type { DepartmentRef, OfCount } from '../insights-types';

export type DayLeave = 'FULL' | 'HALF' | null;

export interface WhoIsOffPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  days: DayLeave[];
}

export interface WaitingLine {
  count: number;
  oldestWaitDays: number | null;
}

export interface BalanceRow {
  userId: string;
  name: string;
  department: DepartmentRef;
  left: OfCount;
  taken: number | null;
  compOffLeft: number;
  unpaidDays: number | null;
}

export interface LeaveData {
  date: string;
  week: { from: string; to: string };
  nextWeek: { from: string; to: string };
  month: string;
  fy: string;
  dayRecordsOfficial: boolean;
  /** Approved requests still at a review step; Attendance may not show them as leave yet. */
  approvedAtReviewStep: number;
  numbers: {
    onLeaveToday: number;
    needAnswer: WaitingLine;
    leaveDaysThisMonth: number | null;
    unpaidDaysThisMonth: number | null;
    unsettledDaysThisMonth: number | null;
    offNextWeek: number;
    owesProof: { count: number; overdue: number };
  };
  whoIsOff: {
    days: Array<{ date: string; people: number }>;
    people: WhoIsOffPerson[];
  };
  waiting: { manager: WaitingLine; hr: WaitingLine; proof: WaitingLine };
  byMonth: Array<{ month: string; paid: number | null; unpaid: number | null }> | null;
  kinds: {
    planned: number | null;
    emergency: number | null;
    halfDays: number | null;
    compOff: number | null;
    unpaid: number | null;
    unmeasured: number;
  };
  balances: BalanceRow[];
  departmentsNextWeek: Array<DepartmentRef & { off: number; people: number }>;
}
