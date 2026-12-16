/**
 * Work and Productivity -> Workday: what the three views return.
 *
 * COPY of backend/src/modules/platform/work-analytics/workday/workday-analytics.types.ts
 * (and the KpiState, Rate, WorkdayLiveState and AutoCloseHow types of
 * work-analytics.definitions.ts). The two must change together: a field added
 * or renamed on one side must be added or renamed here.
 *
 * Missing is never 0: a number that cannot be worked out is null, and the
 * page shows "—".
 */
import type { Rate } from '../tickets/tickets-types';

export type { Rate };
export type KpiState = 'available' | 'provisional' | 'unavailable' | 'suppressed';
export type WorkdayLiveState = 'WORKING' | 'IN_MEETING' | 'ON_CALL' | 'ON_BREAK' | 'IDLE' | 'LOGGED_OUT';
export type AutoCloseHow = 'midnightClose' | 'inactivityLogout' | 'companyStopTime' | 'other';

/** Months are 'YYYY-MM' in the company time zone. */
export type MonthKey = string;

export interface WorkdayQuery {
  /** First month, 'YYYY-MM'. Default: first month of this financial year. */
  from?: string;
  /** Last month, 'YYYY-MM'. Default: this month. */
  to?: string;
  /** A department id inside the viewer's scope. */
  departmentId?: string;
  /** Part of a person's name. */
  q?: string;
  /** Page of the auto-closed list (attention view), from 1. Default 1. */
  page?: string | number;
}

export interface WorkdayFilters {
  from: MonthKey;
  to: MonthKey;
  departmentId: string | null;
  q: string | null;
}

export interface WorkdayOptions {
  /** Departments the viewer may pick (only those with people in scope), A to Z. */
  departments: Array<{ id: string; name: string }>;
  /** First month with a started workday in scope, or null when there are none. */
  firstMonth: MonthKey | null;
  currentMonth: MonthKey;
  financialYearStart: MonthKey;
}

export interface NotRecorded {
  key: 'idleMinutes' | 'workFromHome' | 'autoCloseConfirmation';
  label: string;
  state: Extract<KpiState, 'unavailable'>;
  reason: string;
}

/**
 * Kept apart (design v2; owner, 11 Dec 2026): Workday, Meeting and Break hours,
 * the average workday, the time split, the department and weekday charts and
 * the people hours count only workdays that are neither auto-closed nor
 * marked NEEDS_REVIEW (a session still open from an earlier day, or over 16
 * hours). Auto-closed hours and review hours are each returned as their own
 * figure, so nothing disappears silently. A workday that is both is counted
 * once, under auto-closed. "Workdays recorded" counts every workday.
 */
export interface WorkdayKpis {
  /** keptApartHours: auto-closed plus needs-review hours in the dates (both kept apart), added up here so the page never adds. */
  /** people: people with at least one workday recorded in the dates, kept-apart workdays included ("N people with a workday"). */
  workdayHours: { state: KpiState; hours: number | null; people: number; keptApartHours: number | null };
  /** share: meeting minutes over workday minutes. */
  meetingHours: { state: KpiState; hours: number | null; share: Rate };
  /** Manual breaks and calls. */
  breakHours: { state: KpiState; hours: number | null; minutesPerWorkday: number | null };
  /** Person-days with a started session in the dates; sessions = the sessions added up into them. */
  workdaysRecorded: { state: KpiState; count: number | null; sessions: number | null };
  /** Over workdays that are not auto-closed. */
  averageWorkday: {
    state: KpiState;
    minutes: number | null;
    workdays: number | null;
    /** The six months ending at filters.to; null for a month with no such workday. */
    lastSix: Array<{ month: MonthKey; minutes: number | null }>;
  };
  /** Now: people with a started, not ended session. The split may add up to less than total (a session the live rule cannot name). */
  activeNow: { state: KpiState; total: number; working: number; inMeeting: number; onBreakOrCall: number; idle: number };
  /** Person-days in the dates with an auto-closed session; share of workdays recorded; their hours, kept apart. */
  autoClosed: { state: KpiState; workdays: number | null; share: Rate; hours: number | null };
  /**
   * Workdays in the dates kept apart for review (NEEDS_REVIEW, not auto-closed)
   * and their hours. A session still open from an earlier day adds its stored
   * minutes only (0 until it is closed), never live minutes.
   */
  keptApartForReview: { state: KpiState; workdays: number | null; hours: number | null };
  /** Live, any date: each person-day once. endBeforeStart should be 0. */
  needsReviewNow: { state: KpiState; total: number; openFromEarlierDay: number; over16Hours: number; endBeforeStart: number };
  notRecorded: NotRecorded[];
}

export interface WorkdayOverviewCharts {
  /** hours: workdays counted (see above); autoClosedHours and reviewHours: shown apart. null for a month with no workday of that kind. */
  hoursByMonth: Array<{ month: MonthKey; hours: number | null; autoClosedHours: number | null; reviewHours: number | null; partial: boolean }>;
  /** Auto-closed workdays left out. Work outside meetings = workday hours - meeting hours; the three never overlap. */
  timeSplit: Array<{ month: MonthKey; workOutsideMeetings: number | null; meetings: number | null; breaksAndCalls: number | null; partial: boolean }>;
  /** Auto-closed left out. Departments with fewer than MIN_GROUP_SIZE people in scope are grouped as "Other departments". */
  hoursByDepartment: Array<{ department: string; hours: number; people: number; workdays: number; averageWorkdayMinutes: number | null }>;
  /** Monday first, by the company date of the workday; auto-closed left out. */
  averageByWeekday: Array<{ weekday: string; workdays: number; averageMinutes: number | null }>;
  /**
   * Every workday of the month, each in one series: ended by the person,
   * auto-closed, needs review (kept apart, not auto-closed), or still open
   * today (not a review case yet). The four add up to the month's workdays.
   */
  endedByMonth: Array<{ month: MonthKey; endedByPerson: number; autoClosed: number; needsReview: number; stillOpenToday: number; partial: boolean }>;
  /** Every workday recorded. */
  startTimes: Array<{ bucket: string; workdays: number }>;
}

export type NeedsReviewKind = 'openFromEarlierDay' | 'over16Hours' | 'endBeforeStart';

/** One workday the app marks for review, live (any date). */
export interface NeedsReviewRow {
  kind: NeedsReviewKind;
  userId: string;
  person: string;
  department: string | null;
  /** The design labels a team lead under the name in every person cell. */
  isTeamLead: boolean;
  /** The company date, yyyy-MM-dd. */
  day: string;
  /** First start of work that day (endBeforeStart: the start of the bad session), ISO. */
  startedAt: string;
  /** endBeforeStart: the end that is before the start, ISO. */
  endedAt: string | null;
  /** Work minutes recorded for the day (live for an open day). */
  minutes: number;
}

/** One auto-closed workday in the dates. */
/** One page of the auto-closed list: AUTO_CLOSED_PAGE_SIZE rows, newest first. */
export interface AutoClosedPage {
  rows: AutoClosedRow[];
  /** The page shown (a page past the end shows the last page). */
  page: number;
  pageSize: number;
  /** At least 1. */
  pages: number;
  /** Auto-closed workdays in the dates. */
  total: number;
}

export interface AutoClosedRow {
  userId: string;
  person: string;
  department: string | null;
  /** The design labels a team lead under the name in every person cell. */
  isTeamLead: boolean;
  day: string;
  how: AutoCloseHow;
  /** When the system ended it (the last auto-closed session's end), ISO. */
  closedAt: string | null;
  /** Work minutes recorded for the day. */
  minutes: number;
}

/** WorkdayLiveState, or NO_WORKDAY_TODAY. null for a person who has left. */
export type WorkdayNow = WorkdayLiveState | 'NO_WORKDAY_TODAY';

export interface WorkdayPersonRow {
  userId: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
  /** null (shown "—") for everything below when the person has no workday in the dates. */
  workdays: number | null;
  /** Workday, meeting and break hours and the average leave out auto-closed workdays (as the cards do). */
  hours: number | null;
  averageWorkdayMinutes: number | null;
  meetingHours: number | null;
  breakHours: number | null;
  autoClosed: number | null;
  now: WorkdayNow | null;
  /** Why the person is on the Needs attention list; empty when not. */
  reasons: string[];
}

export interface WorkdayOverviewData {
  view: 'overview';
  kpis: WorkdayKpis;
  charts: WorkdayOverviewCharts;
}
export interface WorkdayAttentionData {
  view: 'attention';
  kpis: WorkdayKpis;
  /** Live, any date: open from an earlier day first, then over 16 hours, then end before start; newest day first. */
  needsReview: NeedsReviewRow[];
  /** In the dates, newest first, one page at a time (query.page). */
  autoClosed: AutoClosedPage;
}
/** The list's total row: added up on the server from the workdays, by the rules of the rows. null when there is nothing to add. */
export interface WorkdayPeopleTotals {
  people: number;
  workdays: number | null;
  hours: number | null;
  averageWorkdayMinutes: number | null;
  meetingHours: number | null;
  breakHours: number | null;
  autoClosed: number | null;
}

export interface WorkdayPeopleData {
  view: 'people';
  kpis: WorkdayKpis;
  rows: WorkdayPersonRow[];
  /** everyone: every row; needsAttention: the rows with a reason (the list's two toggles). */
  totals: { everyone: WorkdayPeopleTotals; needsAttention: WorkdayPeopleTotals };
}

export type WorkdayViewData = WorkdayOverviewData | WorkdayAttentionData | WorkdayPeopleData;
