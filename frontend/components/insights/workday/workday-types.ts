// Response of GET /api/insights/workday/dashboard (insights dashboard 03,
// Night Blue). Mirrors backend/src/modules/platform/insights/workday/workday-insights.types.ts
// (the frontend never imports backend files). Counts and minutes only; a
// number that cannot be worked out is null ("—"), never 0.
import type { DashboardPeriodKind, DashboardSpan, DepartmentRef, SeriesBucket } from '../insights-types';

export type WorkdayKpiKey = 'workingNow' | 'onBreak' | 'avgHoursPresent' | 'avgHoursTracked' | 'untrackedHours' | 'sessionsNotClosed';
export type WorkdayChartKey = 'hoursByDay' | 'whereTheDayGoes' | 'hoursByDepartment' | 'hoursByPerson' | 'untrackedTrend' | 'notClosedByDepartment';

/** The Department filter's value for people with no department. */
export const NO_DEPARTMENT_FILTER = '__none__';

export interface WorkdayDashboardData {
  period: { kind: DashboardPeriodKind; from: string; to: string; until: string; key: string };
  today: string;
  kpis: {
    workingNow: number | null;
    onBreak: number | null;
    startedToday: number | null;
    avgHoursPresent: { minutes: number | null; days: number; span: DashboardSpan };
    avgHoursTracked: { minutes: number | null; days: number; span: DashboardSpan; longRunningTimers: number; subLabel: string | null };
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
  /** "Needs attention", decided on the server. */
  flags: Record<WorkdayKpiKey | WorkdayChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    departments: Array<{ id: string; name: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface WorkdayDashboardQuery {
  period?: DashboardPeriodKind;
  month?: string;
  departmentId?: string;
  personId?: string;
}
