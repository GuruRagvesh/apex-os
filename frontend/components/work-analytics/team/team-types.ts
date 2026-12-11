// Analytics -> Team -> Today: the response of GET /team-analytics/today.
// A copy of backend/src/modules/platform/work-analytics/team/team-today.types.ts. Change both.
// Team counts nothing: attendance comes from HR Management -> Attendance, workday
// state from Workday, tickets and reviews from Tickets. null shows "—".
import type { WorkdayNow } from '../workday/workday-types';

export type { WorkdayNow };

/** HR Management -> Attendance daily status: in, late, on leave, no-show, missing punch-out, off, checking. */
export type DailyStatus = 'in' | 'lt' | 'lv' | 'ab' | 'mp' | 'off' | 'chk';

export interface TeamTodayKpis {
  members: { total: number; departments: number; department: string | null };
  inToday: { present: number; late: number; expected: number } | null;
  onLeave: { total: number; names: string[] } | null;
  activeWorkdays: { total: number; working: number; inMeeting: number; onBreakOrCall: number; idle: number };
  overdue: { total: number; people: number };
  reviewOverTwoDays: { total: number; oldestDays: number | null };
  /** Deferred: "—" with "Coming soon". */
  myTicketDecisions: null;
  myOtherApprovals: null;
}

export type TeamReason = 'notInYet' | 'noWorkday' | 'overdue' | 'reviewOverTwoDays';

export interface TeamPersonRow {
  userId: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
  attendance: DailyStatus | null;
  firstIn: string | null;
  workdayNow: WorkdayNow | null;
  open: number;
  overdue: number;
  waitingForReview: number;
  reviewOverTwoDays: number;
  nextLeave: { from: string; to: string } | null;
  reasons: TeamReason[];
}

export interface TeamAttentionRow {
  kind: 'overdue' | 'review';
  ticketId: string;
  number: string;
  title: string;
  person: string | null;
  isTeamLead: boolean;
  days: number;
  reviewer: string | null;
}

export interface TeamTodayData {
  view: 'today';
  date: string;
  /** False while HR Management -> Attendance is switched off: attendance is not shown. */
  attendanceOn: boolean;
  kpis: TeamTodayKpis;
  rows: TeamPersonRow[];
  attention: TeamAttentionRow[];
}
