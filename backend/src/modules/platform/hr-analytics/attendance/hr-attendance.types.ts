// The Attendance tab responses (GET /api/hr-analytics/attendance*). The
// frontend keeps a copy of these types in
// components/hr-management/attendance/attendance-types.ts.

import type { DepartmentRef, EmploymentBucket } from '../people/hr-people.types';

/**
 * Day counts for a group of person-months (a month, a department, a person...).
 * Every percentage on the page is worked out from these, so a tooltip and its
 * card always agree.
 */
export interface Agg {
  /** Distinct people with at least one stored working day. */
  people: number;
  /** Working days, as the monthly report counts them (to today in the current month). */
  expected: number;
  /** Days attendance % is measured on: present + absent + half days (the report's Eligible Working Days). */
  eligible: number;
  /** Days in: the report's Present column (present, late or short hours). */
  inDays: number;
  /** Half days (worked or half-day leave), counted on their own. */
  halfDays: number;
  /** Working days recorded absent with no approved leave. */
  noShow: number;
  paidLeave: number;
  unpaidLeave: number;
  /** Approved leave days whose paid/unpaid split is not settled yet. */
  unsettledLeave: number;
  /** Days in with a punch-in after shift start plus grace. */
  late: number;
  /** Closed days in (punch-in and punch-out) under the shift's minimum hours. */
  shortDays: number;
  /** Closed days in, and the minutes worked on them. */
  closedDays: number;
  workedMinutes: number;
  /** Days someone came in, settled or not. A day with a missing punch counts. */
  cameIn: number;
  missingIn: number;
  missingOut: number;
  /** Attendance correction requests for days in the group. */
  corrections: number;
  /** Working days still to check (not final). */
  toCheck: number;
}

export interface AttendanceRange {
  fromMonth: string;
  toMonth: string;
  from: string;
  /** Last day counted: the range end, or today when the range is still running. */
  until: string;
  today: string;
  fyStartMonth: number;
}

export interface TrendBucket {
  key: string;
  label: string;
  /** True when a month in the bucket is not closed by Accounts yet. */
  provisional: boolean;
  agg: Agg;
}

export interface GroupRow {
  key: string;
  label: string;
  /** Null when the group is hidden (the under-5 rule, hr-small-groups.ts). */
  agg: Agg | null;
  /** Null for a hidden gender group: how many there are is a personal fact too. */
  people: number | null;
  hidden: boolean;
  /** Only on the merged row: the groups in it. */
  includes?: string[];
}

export interface LeaderList {
  key: 'bestAttendance' | 'lowestAttendance' | 'missingOut' | 'missingIn' | 'corrections' | 'leaveDays';
  label: string;
  rows: Array<{ personId: string; name: string; value: number; display: string }>;
}

export const CORRECTION_TYPES = ['MISSING_PUNCH', 'LOCATION_EXCEPTION', 'FACE_EXCEPTION', 'LATE_CORRECTION', 'HALF_DAY_CORRECTION', 'OTHER'] as const;
export type CorrectionType = (typeof CORRECTION_TYPES)[number];

export interface DecisionsSummary {
  waiting: number;
  waitingOverAlert: number;
  /** Days the oldest waiting request has waited; null when nothing is waiting. */
  oldestDays: number | null;
  /** Average days from raised to decided, over requests decided in the dates picked; null when none. */
  avgDaysToDecide: number | null;
  byKind: { corrections: number; leave: number };
}

export interface AttendanceKpis {
  total: Agg;
  /** Per-person facts the cards need. */
  peopleLate5: number;
  peopleWithNoShow: number;
  /** No-show share of working days for the last six buckets (sparkline). */
  noShowSpark: number[];
  decisions: DecisionsSummary;
  ready: { month: string; monthLabel: string; expected: number; toCheck: number; share: number | null };
}

export interface AttendanceTabData {
  scope: 'COMPANY' | 'TEAM';
  range: AttendanceRange;
  /** False when the scope has no stored daily records in the dates picked: the page shows "No processed days yet". */
  processed: boolean;
  /** False when records exist but the filters leave none. */
  matched: boolean;
  assumptions: { targetPct: { value: number; toConfirm: true }; waitingAlertDays: number; lateDaysFlag: number; smallGroupMin: number };
  kpis: AttendanceKpis;
  trend: { granularity: 'month' | 'quarter'; buckets: TrendBucket[] };
  byDepartment: GroupRow[];
  /** HR and admins only; null for team leaders. */
  byGender: GroupRow[] | null;
  byType: GroupRow[];
  punches: Array<{ key: string; label: string; missingIn: number; missingOut: number }>;
  corrections: Array<{ type: CorrectionType; label: string; count: number }>;
  leaders: LeaderList[];
  filters: { departments: DepartmentRef[]; types: Array<{ key: EmploymentBucket; label: string }> };
  generatedAt: string;
}

// ── Daily register ──────────────────────────────────────────────────────────

export type DailyStatus = 'in' | 'lt' | 'lv' | 'ab' | 'mp' | 'off' | 'chk';

export interface DailyRow {
  personId: string;
  name: string;
  /** The account is deactivated now; the person worked on this day. */
  left: boolean;
  employeeCode: string | null;
  department: string;
  shift: string | null;
  status: DailyStatus;
  firstIn: string | null;
  lastOut: string | null;
  /** True on today's register when the last session has no end yet. */
  stillIn: boolean;
  sessions: Array<{ start: string; end: string | null }>;
  workedMinutes: number | null;
  note: string;
}

export interface DailyTile {
  key: 'all' | 'in' | 'lt' | 'lv' | 'ab' | 'mp';
  label: string;
  count: number;
  /** Change against the day before; null when the day before has no records. */
  vsYesterday: number | null;
}

/**
 * "Needs attention" (HR and admins) / "Your actions" (managers, team leads):
 * the Attendance Console's card, on the daily register, in HR scope.
 */
export type AttentionKey = 'notRecorded' | 'needsReview' | 'missingOut' | 'missingPunch' | 'outsideGeofence' | 'corrections' | 'setup';

export interface AttentionLine {
  key: AttentionKey;
  label: string;
  /** null = not worked out yet (Setup incomplete before any processing run), never "none". */
  count: number | null;
  /** The people the line is about, to filter the table (empty for corrections and setup). */
  personIds: string[];
  /** Names for "No record yet", who have no row in the table. */
  names: string[];
}

export interface DailyAttention {
  title: 'Needs attention' | 'Your actions';
  lines: AttentionLine[];
}

export interface DailyRegisterData {
  /** People who have left and belong to this day or month: shown on their own, with `left=true`. */
  leftCount?: number;
  scope: 'COMPANY' | 'TEAM';
  date: string;
  today: string;
  live: boolean;
  /** False when nobody in scope has a stored record for the day. */
  processed: boolean;
  /** True when every stored record for the day is a holiday or weekly off. */
  offDay: boolean;
  offCount: number;
  tiles: DailyTile[];
  rows: DailyRow[];
  /** People in scope (and filters) with no stored record for the day. */
  notRecorded: number;
  attention: DailyAttention;
  shifts: string[];
  canExport: boolean;
  generatedAt: string;
}

// ── Monthly register ────────────────────────────────────────────────────────

export type DayCode = 'P' | 'HD' | 'L' | 'LWP' | 'A' | '?' | 'H' | 'WO' | '';

export interface MonthlyRow {
  personId: string;
  name: string;
  /** The account is deactivated now; the person worked in this month. */
  left: boolean;
  employeeCode: string | null;
  department: string;
  shift: string | null;
  workingDays: number;
  present: number;
  halfDays: number;
  paidLeave: number;
  unpaidLeave: number;
  noShow: number;
  holidays: number;
  weeklyOffs: number;
  lateDays: number;
  shortDays: number;
  unresolved: number;
  attendancePct: number | null;
  codes: DayCode[];
  /** Paid leave left for the financial year of this month (HR's sheet or an edit, else the leave policy). Null = not known. */
  leaveLeft?: number | null;
}

export interface MonthlyRegisterData {
  /** People who have left and belong to this day or month: shown on their own, with `left=true`. */
  leftCount?: number;
  scope: 'COMPANY' | 'TEAM';
  month: string;
  label: string;
  thisMonth: string;
  final: boolean;
  processed: boolean;
  /** Most common counts across the people listed (people can differ, e.g. joiners). */
  meta: { workingDays: number; holidays: number; weeklyOffs: number };
  days: Array<{ day: number; dow: number; off: boolean }>;
  rows: MonthlyRow[];
  canDownloadReport: boolean;
  generatedAt: string;
}

// ── Requests ────────────────────────────────────────────────────────────────

export type RequestKind = 'cor' | 'lv';
export type RequestState = 'p' | 'a' | 'r';

export interface RequestRow {
  id: string;
  kind: RequestKind;
  personId: string;
  name: string;
  employeeCode: string | null;
  role: string;
  department: string;
  raisedOn: string;
  forLabel: string;
  /** First and last day the request is for (YYYY-MM-DD); one day for a correction. */
  forFrom: string;
  forTo: string;
  /** Correction type or leave summary, e.g. "Missing punch" or "Paid leave · 3 days". */
  what: string;
  reason: string;
  recorded: { in: string | null; out: string | null } | null;
  requested: { in: string | null; out: string | null } | null;
  state: RequestState;
  waitingDays: number;
  decidedBy: string | null;
  decidedAt: string | null;
  /** False when the request is not waiting, or is the viewer's own: nobody decides their own request. */
  canDecide: boolean;
  /** Waiting leave: who decides it now ('HR', or 'Team Lead · Name'). */
  waitingFor?: string;
  /** Approving needs a granted status (Present or Half Day), as in the Console. Corrections only. */
  grantsStatus?: boolean;
}

export interface RequestsData {
  scope: 'COMPANY' | 'TEAM';
  summary: DecisionsSummary;
  rows: RequestRow[];
  total: number;
  generatedAt: string;
}
