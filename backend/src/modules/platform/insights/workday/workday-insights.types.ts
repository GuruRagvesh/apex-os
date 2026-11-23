/**
 * Response shape of GET /api/insights/workday/dashboard.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No scores, ratings or rankings of people. A percentage the page shows
 *    is sent by the server (percentOf, insights-shared.definitions.ts).
 *  - Person lists are sorted A to Z by name.
 *  - Minutes are whole minutes.
 */
import type { DashboardPeriodKind, DashboardSpan, DepartmentRef, SeriesBucket } from '../attendance/attendance-insights.types';
import type { WorkdayChartKey, WorkdayKpiKey } from './workday.definitions';

// ── Night Blue dashboard: GET /api/insights/workday/dashboard ──────────────
// Counts and minutes, plus the one percentage the page shows. A department or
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
    /** percentOfPresent: untracked as a share of present minutes on the same days (one decimal), null when unknown. */
    untrackedHours: { minutes: number | null; presentMinutes: number | null; percentOfPresent: number | null; days: number; span: DashboardSpan };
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
    /** The applied filters; NO_DEPARTMENT_FILTER (insights-shared.definitions.ts) is the "No department" choice. */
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
