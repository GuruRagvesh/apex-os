/**
 * Response shape of GET /api/insights/leave.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores or rankings of people. "X of Y" is two numbers.
 *  - Person lists are sorted A to Z by name.
 */
import type { DepartmentRef, OfCount } from '../attendance/attendance-insights.types';

export type DayLeave = 'FULL' | 'HALF' | null;

export interface WhoIsOffPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  /** Monday to Sunday of this week. */
  days: DayLeave[];
}

export interface WaitingLine {
  count: number;
  /** Days the oldest request in this line has waited; null when there is none. */
  oldestWaitDays: number | null;
}

export interface BalanceRow {
  userId: string;
  name: string;
  department: DepartmentRef;
  /** Paid leave left of this year's allocation; both null when leave setup is pending, a request cannot be measured, or paid leave is marked approved before its approval chain completed. */
  left: OfCount;
  /** Approved paid leave days this year; null when a request cannot be measured or is approved before its chain completed. */
  taken: number | null;
  /** Comp off credits available today. */
  compOffLeft: number;
  /** Unpaid leave days this year so far, from the day records; null when there are none or attendance is not official. */
  unpaidDays: number | null;
}

export interface LeaveData {
  /** The day the page is about ('yyyy-MM-dd', company time). */
  date: string;
  week: { from: string; to: string };
  nextWeek: { from: string; to: string };
  month: string;
  fy: string;
  /** True when stored day records are the official attendance record; the numbers that read them are null otherwise. */
  dayRecordsOfficial: boolean;
  /**
   * Approved requests still at a review step (approval stage not COMPLETE),
   * touching this financial year, this week or next week. Counted as leave
   * here; the attendance evaluator does not record them as leave yet (FU6).
   */
  approvedAtReviewStep: number;
  numbers: {
    onLeaveToday: number;
    needAnswer: WaitingLine;
    leaveDaysThisMonth: number | null;
    unpaidDaysThisMonth: number | null;
    /** Approved leave days this month whose paid/unpaid split is not settled; in neither number above. */
    unsettledDaysThisMonth: number | null;
    offNextWeek: number;
    owesProof: { count: number; overdue: number };
  };
  whoIsOff: {
    /** Monday to Sunday: people off that day, half days counting half. */
    days: Array<{ date: string; people: number }>;
    people: WhoIsOffPerson[];
  };
  waiting: { manager: WaitingLine; hr: WaitingLine; proof: WaitingLine };
  /** Null when stored day records are not official. */
  byMonth: Array<{ month: string; paid: number | null; unpaid: number | null }> | null;
  kinds: {
    /** Days per kind; null for a kind when one of its requests cannot be measured yet. */
    planned: number | null;
    emergency: number | null;
    halfDays: number | null;
    compOff: number | null;
    unpaid: number | null;
    /** Approved requests this year whose length could not be measured (leave setup pending). */
    unmeasured: number;
  };
  balances: BalanceRow[];
  departmentsNextWeek: Array<DepartmentRef & { off: number; people: number }>;
}
