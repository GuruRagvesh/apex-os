import { api, unwrap as r } from '@apex/shared-auth';

/**
 * My Attendance V2 transport.
 *
 * Read-only, and every route is scoped server-side to the authenticated
 * employee, so nothing here takes a user id.
 *
 * The types mirror the backend contract in
 * backend/src/modules/platform/attendance/v2/my-attendance-v2.contract.ts.
 * They are deliberately a copy rather than a shared package: the backend owns
 * the contract, and a drifting copy fails loudly at the type level instead of
 * silently rendering a field the server stopped sending.
 *
 * NOTE ON NULLS. Every figure is `number | null`, and null means "cannot be
 * measured" — never zero. The UI must branch on it. See `unavailable[]` for
 * which fields the backend knows it cannot answer, and why.
 */

export type AttendanceOutcome =
  | 'PRESENT'
  | 'HALF_DAY'
  | 'ABSENT'
  | 'LEAVE'
  | 'LWP'
  | 'HOLIDAY'
  | 'WEEKLY_OFF'
  | 'EXEMPT'
  | 'IN_PROGRESS'
  | 'UNRESOLVED';

export type AttendanceModifier =
  | 'LATE'
  | 'LATE_EXEMPTED'
  | 'INSUFFICIENT_PRESENCE'
  | 'INSUFFICIENT_EFFECTIVE_WORK'
  | 'BREAK_EXCEEDS_ALLOWANCE'
  | 'AUTO_CLOSED'
  | 'REGULARIZED'
  | 'WORKED_ON_HOLIDAY'
  | 'WORKED_ON_WEEKLY_OFF';

export type AttendanceExceptionCode =
  | 'MISSING_IN'
  | 'MISSING_OUT'
  | 'LOCATION_EXCEPTION'
  | 'PHOTO_EXCEPTION'
  | 'EVIDENCE_CONFLICT'
  | 'LEAVE_WORK_CONFLICT'
  | 'CALENDAR_UNRESOLVED'
  | 'POLICY_UNRESOLVED';

export type EvaluationStateV2 = 'CALCULATED' | 'NEEDS_REVIEW' | 'FINALIZED';

export type BannerTone = 'INFO' | 'ATTENTION' | 'NEUTRAL' | 'POSITIVE';

export interface UnavailableField {
  field: string;
  reason: string;
}

export interface MyAttendanceDayV2 {
  date: string;
  calendar?: {
    isWorkingDay: boolean;
    status: 'WORKING' | 'WEEKLY_OFF' | 'HOLIDAY';
    reason: string;
    holidayName: string | null;
  } | null;
  outcome: AttendanceOutcome | null;
  modifiers: AttendanceModifier[];
  exceptions: AttendanceExceptionCode[];
  evaluationState: EvaluationStateV2 | null;

  isApplicable: boolean;
  isToday: boolean;
  isFuture: boolean;
  isInProgress: boolean;

  presenceMinutes: number | null;
  requiredMinutes: number | null;
  workedMinutes: number | null;
  breakMinutes: number | null;
  lateMinutes: number | null;

  punchInAt: string | null;
  punchOutAt: string | null;

  leaveDeducted: number | null;
  lwpDeducted: number | null;

  reason: string | null;
  explanation: string | null;

  sourceStatus: string | null;
  sourceFlags: string[];
  unmappedSourceFlags: string[];

  unavailable: UnavailableField[];
  dataSource: 'APEX_OS' | 'HISTORICAL_RECORD' | null;
  correctionAllowed: boolean;
  /** Recorded work sessions and their added-up time (gaps between them excluded). */
  sessionRecord?: { count: number; workedMinutes: number | null } | null;
}

export interface MyAttendanceSessionBreakV2 {
  id: string;
  type: string;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
  note: string | null;
  purpose: string | null;
}

export interface MyAttendanceSessionWorkItemV2 {
  id: string;
  ticketId: string;
  title: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
}

export interface MyAttendanceSessionNoteV2 {
  id: string;
  content: string;
  createdAt: string;
}

export interface MyAttendanceWorkSessionV2 {
  id: string;
  startedAt: string | null;
  endedAt: string | null;
  workedMinutes: number | null;
  status: string;
  autoClosed: boolean;
  autoClosedAt: string | null;
  closureReason: string | null;
  breaks: MyAttendanceSessionBreakV2[];
  workItems: MyAttendanceSessionWorkItemV2[];
  notes: MyAttendanceSessionNoteV2[];
}

export interface MyAttendanceDayDetailV2 extends MyAttendanceDayV2 {
  workSessions: MyAttendanceWorkSessionV2[];
}

export interface MyAttendanceTodayV2 extends MyAttendanceDayV2 {
  /**
   * Presence still owed against the presence requirement — derived from
   * `presenceMinutes`, never from `workedMinutes`. The two are different
   * measures and the field is named for the one it carries.
   */
  presenceRemainingMinutes: number | null;
  /** Presence against the presence requirement, as a percentage. */
  presenceProgressPercent: number | null;
  firstPunchAt: string | null;
  lastPunchAt: string | null;
  correctionAllowed: boolean;
  finalStatusAvailable: boolean;
  banner: { tone: BannerTone; title: string; detail: string } | null;
}

export interface MyAttendanceOverviewV2 {
  today: MyAttendanceTodayV2;
  month: { year: number; month: number; days: MyAttendanceDayV2[]; summary: AttendanceSummaryV2 };
  /** Optional only while a mixed staging rollout may still serve the older backend. */
  financialYear?: FinancialYearV2;
}

export interface AttendanceSummaryV2 {
  recordedDays: number;
  finalizedDays: number;
  present: number;
  late: number;
  halfDay: number;
  leave: number;
  lwp: number;
  absent: number;
  holiday: number;
  weeklyOff: number;
  needsReview: number;
  attendancePercentage: number | null;
}

export interface FinancialYearV2 {
  label: string;
  startYear: number;
  endYear: number;
  startMonth: number;
  months: string[];
}

export interface MyAttendanceFiscalYearV2 {
  financialYear: FinancialYearV2;
  months: Array<{ year: number; month: number; days: MyAttendanceDayV2[]; summary: AttendanceSummaryV2 }>;
  summary: AttendanceSummaryV2;
}

export async function getMyAttendanceV2(month?: string): Promise<MyAttendanceOverviewV2> {
  return r(api.get('/attendance/me/v2', { params: month ? { month } : undefined }));
}

/** Today only: the Today card loads this on its own, ahead of the month. */
export async function getMyAttendanceTodayV2(): Promise<MyAttendanceTodayV2> {
  return r(api.get('/attendance/me/v2/today'));
}

export async function getMyAttendanceDayV2(date: string): Promise<MyAttendanceDayDetailV2> {
  return r(api.get(`/attendance/me/v2/${date}`));
}

export async function getMyAttendanceFiscalYear(year: string): Promise<MyAttendanceFiscalYearV2> {
  return r(api.get('/attendance/me/v2/fiscal-year', { params: { year } }));
}
