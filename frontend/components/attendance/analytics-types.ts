/**
 * The shapes Company Attendance Analytics speaks in, and the one pure function
 * that turns a filter set into query parameters.
 *
 * Split out of analytics-api.ts so the screen's pure presentation logic and the
 * backend suite that exercises it can reach these WITHOUT importing the
 * authenticated HTTP client that file carries. analytics-api.ts re-exports
 * everything here, so a consumer that wants the transport keeps one import.
 *
 * No network, no React, no clock.
 */

export interface AnalyticsQuery {
  from?: string;
  to?: string;
  employeeId?: string;
  departmentId?: string;
  managerId?: string;
  employmentCategory?: string;
  shiftId?: string;
  status?: string;
  late?: boolean;
  shortfall?: boolean;
  missingPunch?: boolean;
  needsReview?: boolean;
  granularity?: 'day' | 'week' | 'month';
}

export interface AnalyticsSummary {
  employees: number;
  employeesNotApplicable: number;
  employeesEmploymentUnresolved: number;
  eligibleEmployeeDays: number;
  attendanceDenominator: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  lwpDays: number;
  shortfallDays: number;
  needsReviewDays: number;
  noRecordDays: number;
  missingPunchInDays: number;
  missingPunchOutDays: number;
  leaveUnits: number;
  lwpUnits: number;
  attendancePercent: number | null;
  onTimePercent: number | null;
  latePercent: number | null;
  requiredHoursCompletionPercent: number | null;
  halfDayPercent: number | null;
}

export interface AnalyticsTimeMetrics {
  averagePunchInMinutes: number | null;
  medianPunchInMinutes: number | null;
  averagePunchOutMinutes: number | null;
  medianPunchOutMinutes: number | null;
  averageOfficePresenceMinutes: number | null;
  averageEffectiveWorkMinutes: number | null;
  averageBreakMinutes: number | null;
  sampleSize: number;
}

export interface AnalyticsDataQuality {
  missingPunchIn: number;
  missingPunchOut: number;
  needsReview: number;
  noRecord: number;
  pendingRegularizations: number;
  manualRecoveries: number;
  importedCorrections: number;
  regularizedDays: number;
  employeesMissingJoiningDate: number;
  employeesEmploymentCategoryUnresolved: number;
  calendarConflicts: number;
  calendarResolved: boolean;
}

export interface AnalyticsTrendPoint {
  bucket: string;
  eligibleEmployeeDays: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  shortfallDays: number;
  missingPunchDays: number;
  attendancePercent: number | null;
  onTimePercent: number | null;
}

export interface AnalyticsEmployeeRow {
  userId: string;
  name: string;
  employeeId: string | null;
  departmentId: string | null;
  departmentName: string | null;
  managerLabel: string | null;
  category: string | null;
  eligibleDays: number;
  attendanceDenominator: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  lateExemptedDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  lwpDays: number;
  shortfallDays: number;
  needsReviewDays: number;
  noRecordDays: number;
  missingPunchInDays: number;
  missingPunchOutDays: number;
  regularizedDays: number;
  leaveUnits: number;
  lwpUnits: number;
  attendancePercent: number | null;
  onTimePercent: number | null;
  requiredHoursCompletionPercent: number | null;
  averagePunchInMinutes: number | null;
  averagePunchOutMinutes: number | null;
  averageOfficePresenceMinutes: number | null;
  averageEffectiveWorkMinutes: number | null;
  employmentUnresolved: boolean;
  notApplicable: boolean;
}

export interface AnalyticsDepartment extends AnalyticsSummary {
  departmentId: string | null;
  departmentName: string;
}

export interface AnalyticsPeriod {
  month: string;
  status: 'OPEN' | 'REVIEWING' | 'FINALIZED' | 'SENT';
  finalizedAt: string | null;
  recordedDays: number;
  lockedDays: number;
  /** The rows themselves cannot move, whatever the close row declares. */
  sealed: boolean;
}

export interface CompanyAttendanceAnalytics {
  range: { from: string; to: string; elapsedThrough: string; days: number };
  periodState: AnalyticsPeriod[];
  scope: { isHr: boolean; restrictedToTeam: boolean };
  calendar: {
    workingDaysInRange: number;
    elapsedWorkingDays: number;
    /** False means the weekly-off policy could not be resolved for a month. */
    resolved: boolean;
  };
  summary: AnalyticsSummary;
  timeMetrics: AnalyticsTimeMetrics;
  dataQuality: AnalyticsDataQuality;
  trend: AnalyticsTrendPoint[];
  departments: AnalyticsDepartment[];
  employees: AnalyticsEmployeeRow[];
  dayFilter: { applied: boolean; matchedDays: number | null };
  filterOptions: {
    departments: Array<{ id: string | null; name: string }>;
    categories: string[];
  };
}

/**
 * Only the flags that are actually on are sent.
 *
 * A `late=false` on the wire is indistinguishable from a deliberate choice in
 * a server log and invites a reader to handle it as a filter meaning "not
 * late", which is not what an unticked box means.
 */
export function toParams(query: AnalyticsQuery): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    params[key] = String(value);
  }
  return params;
}
