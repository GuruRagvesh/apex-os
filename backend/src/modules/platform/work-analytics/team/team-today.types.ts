/**
 * Analytics -> Team -> Today: what GET /team-analytics/today returns
 * (docs/design/team/team.html, the Today view only).
 *
 * Team counts nothing itself. Every number is taken from the service that
 * owns it: attendance from HR Management -> Attendance (its daily register),
 * workday state from Workday, tickets and reviews from Tickets. This file
 * only names the pieces; team-today.build.ts lines them up per person.
 *
 * Missing is never 0: a number that cannot be read is null and shows "—".
 *
 * The frontend keeps a copy in frontend/components/work-analytics/team/team-types.ts. Change both.
 */
import type { DailyStatus } from '../../hr-analytics/attendance/hr-attendance.types';
import type { WorkdayNow } from '../workday/workday-analytics.types';

export type { DailyStatus, WorkdayNow };

export interface TeamTodayKpis {
  /** People of the team today: still with the company, joined, last day not passed. */
  members: { total: number; departments: number; department: string | null };
  /**
   * The HR daily register's tiles for today, as HR Management -> Attendance shows them.
   * present: in, late and missing punch-out (HR "Present"). expected: HR "Expected" minus on leave.
   * null before the day's attendance is worked out (no stored record yet).
   */
  inToday: { present: number; late: number; expected: number } | null;
  /** HR "On leave" tile; names: the first two, A to Z. null before the day is worked out. */
  onLeave: { total: number; names: string[] } | null;
  /** Workday's "Active workdays" (activeNow), unchanged. */
  activeWorkdays: { total: number; working: number; inMeeting: number; onBreakOrCall: number; idle: number };
  /** Tickets' "Overdue now", unchanged. */
  overdue: { total: number; people: number };
  /** Tickets' waiting-for-review numbers: over two days, and the oldest wait in days. */
  reviewOverTwoDays: { total: number; oldestDays: number | null };
  /** Deferred: shown "—" with "Coming soon". */
  myTicketDecisions: null;
  myOtherApprovals: null;
}

export interface TeamPersonRow {
  userId: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
  /** Today's status on the HR daily register; null when the person has no stored record yet ("Not recorded"), or attendance is off. */
  attendance: DailyStatus | null;
  /** First in today, HH:mm in the company time zone, from the register. */
  firstIn: string | null;
  /** Workday's live state; null when Workday has no state for the person. */
  workdayNow: WorkdayNow | null;
  /** From Tickets' Work by person row: open now, overdue, waiting for review. */
  open: number;
  overdue: number;
  waitingForReview: number;
  /** Tickets this person finished that wait for review over two days (Tickets' attention list). */
  reviewOverTwoDays: number;
  /** Next approved leave that has not ended: first and last day (yyyy-MM-dd). null when none. */
  nextLeave: { from: string; to: string } | null;
  /** Why the person needs a look; empty when not. */
  reasons: TeamReason[];
}

export type TeamReason = 'notInYet' | 'noWorkday' | 'overdue' | 'reviewOverTwoDays';

export interface TeamAttentionRow {
  kind: 'overdue' | 'review';
  ticketId: string;
  /** The ticket number people see. */
  number: string;
  title: string;
  /** The owner of the work (overdue: assignee; review: who finished it). */
  person: string | null;
  isTeamLead: boolean;
  /** overdue: days past due; review: days waiting. */
  days: number;
  /** review only: who is to review it (null when nobody has picked it up). */
  reviewer: string | null;
}

export interface TeamTodayData {
  view: 'today';
  /** Company date, yyyy-MM-dd. */
  date: string;
  /** False while HR Management -> Attendance is switched off: attendance is then not shown (never "Not recorded"). */
  attendanceOn: boolean;
  kpis: TeamTodayKpis;
  /** One row per person, A to Z. */
  rows: TeamPersonRow[];
  /** Overdue tickets and reviews waiting over two days, oldest first. */
  attention: TeamAttentionRow[];
}
