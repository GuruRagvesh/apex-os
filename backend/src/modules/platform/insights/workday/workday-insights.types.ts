/**
 * Response shape of GET /api/insights/workday.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores, ratings or rankings of people.
 *  - Person lists are sorted A to Z by name.
 *  - Times are 'HH:mm' in company time; minutes are whole minutes.
 */
import type { DashboardPeriodKind, DashboardSpan, DepartmentRef, SeriesBucket } from '../attendance/attendance-insights.types';
import type { WorkdayChartKey, WorkdayKpiKey } from './workday.definitions';

// ── Night Blue dashboard: GET /api/insights/workday/dashboard ──────────────
// Counts and minutes only; the page may show percentages. A department or
// person group with an empty field is sent as its own group ("No department",
// id null), never dropped.

export interface WorkdayDashboardData {
  period: { kind: DashboardPeriodKind; from: string; to: string; until: string; key: string };
  today: string;
  kpis: {
    /** Right now; null when the period does not include today. */
    workingNow: number | null;
    onBreak: number | null;
    /** Everyone who started work today (for the sub-label); null like the two above. */
    startedToday: number | null;
    /** Average per counted day over `span`. */
    avgHoursPresent: { minutes: number | null; days: number; span: DashboardSpan };
    /** This dashboard's "Total Hours" for ticket hours: the long-running timer rule applies here. */
    avgHoursTracked: { minutes: number | null; days: number; span: DashboardSpan; longRunningTimers: number; subLabel: string | null };
    /** Added up over the counted days of `span`. */
    untrackedHours: { minutes: number | null; presentMinutes: number | null; days: number; span: DashboardSpan };
    sessionsNotClosed: { value: number; daysStarted: number; span: DashboardSpan };
  };
  charts: {
    hoursByDay: { bucket: SeriesBucket; rows: Array<{ key: string; presentMinutes: number | null; trackedMinutes: number | null; days: number }> };
    whereTheDayGoes: {
      span: DashboardSpan;
      days: number;
      split: { trackedMinutes: number; meetingMinutes: number; otherUntrackedMinutes: number; breakMinutes: number } | null;
    };
    hoursByDepartment: { span: DashboardSpan; rows: Array<DepartmentRef & { presentMinutes: number | null; trackedMinutes: number | null; days: number }> };
    hoursByPerson: { span: DashboardSpan; rows: Array<{ userId: string; name: string; department: DepartmentRef; presentMinutes: number; trackedMinutes: number; days: number }> };
    untrackedTrend: { bucket: SeriesBucket; rows: Array<{ key: string; untrackedMinutes: number | null; days: number }> };
    notClosedByDepartment: { span: DashboardSpan; rows: Array<DepartmentRef & { dayEnd: number; stopTime: number; other: number }> };
  };
  /** "Needs attention", decided on the server from WORKDAY_FLAG_RULES and the long-running timer rule. */
  flags: Record<WorkdayKpiKey | WorkdayChartKey, boolean>;
  filters: {
    /** The applied filters; '__none__' is the "No department" choice. */
    departmentId: string | null;
    personId: string | null;
    departments: Array<{ id: string; name: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface NowCounts {
  working: number;
  inMeeting: number;
  onBreak: number;
  away: number;
  done: number;
  /** Everyone who started work today: the five above added up. */
  started: number;
}

export interface StartStopBucket {
  /** Half-hour start, 'HH:mm' company time. */
  from: string;
  started: number;
  stopped: number;
}

export interface WeekDay {
  date: string;
  /** People whose day ended normally that day; null for a day still ahead. */
  people: number | null;
  /** Average per person: work without meetings, meetings, breaks. Null when nobody is counted. */
  workMinutes: number | null;
  meetingMinutes: number | null;
  breakMinutes: number | null;
  /** People who started work that day but are not counted (day still open, or closed by the system). */
  leftOut: number;
}

export interface BreakTypeRow {
  type: string;
  label: string;
  /** Finished breaks of this kind with a planned length. */
  breaks: number;
  plannedMinutes: number;
  realMinutes: number;
  /** Of `breaks`, how many lasted longer than planned. */
  ranOver: number;
}

export interface PersonDay {
  userId: string;
  name: string;
  department: DepartmentRef;
  started: string;
  stopped: string | null;
  workedMinutes: number | null;
  breakMinutes: number | null;
  meetingMinutes: number | null;
  /** Why worked/breaks are "—": still open, or closed by the system. */
  note: 'OPEN' | 'CLOSED_BY_SYSTEM' | null;
}

export interface ForgotRow {
  userId: string;
  name: string;
  department: DepartmentRef;
  date: string;
  /** When the system closed it, 'HH:mm' company time. */
  closedAt: string | null;
  /** DAY_END = closed at the company day boundary; STOP_TIME = closed at the company stop time; OTHER = no reason stored. */
  how: 'DAY_END' | 'STOP_TIME' | 'OTHER';
}

export interface WorkdayData {
  /** The day the page is about ('yyyy-MM-dd', company time). */
  date: string;
  today: string;
  /** False for an earlier day: what people are doing right now is only known for today. */
  isToday: boolean;
  /** The full day the "yesterday" numbers, the start/stop chart and the person list use. */
  day: string;
  /** Monday to Sunday holding `date`. Counted up to `date`. */
  week: { from: string; to: string };
  numbers: {
    workingNow: number | null;
    onBreakNow: number | null;
    workedAverage: { minutes: number | null; people: number; leftOut: number };
    breakAverage: { minutes: number | null; people: number };
    forgotThisWeek: number;
    meetingMinutesThisWeek: number;
  };
  /** Null for an earlier day. */
  now: NowCounts | null;
  startStop: {
    buckets: StartStopBucket[];
    /** People who started on `day` whose stop time is not shown (still open, or closed by the system). */
    stopsLeftOut: number;
  };
  weekDays: WeekDay[];
  breaks: {
    rows: BreakTypeRow[];
    /** Finished breaks this week with no planned length. */
    withoutPlan: number;
    /** Breaks still running, or in a day the system closed. */
    leftOut: number;
  };
  people: PersonDay[];
  forgot: ForgotRow[];
}
