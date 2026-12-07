// Typed client for the read-only insights endpoints.
//
// Goes through the app's single authenticated client (@apex/shared-auth).
// No X-View-Scope header is sent: /insights is not a company-wide path, so an
// admin's top-bar department filter narrows these numbers like other pages.
import { api, unwrap as r } from '@apex/shared-auth';
import type { AttendanceDashboardData, AttendanceDashboardQuery, InsightsAccess, InsightsEnvelope } from './insights-types';

/** Only the parameters that are set; never an empty one. */
function params(query: object): { params: Record<string, string> } | undefined {
  const entries = Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '');
  return entries.length ? { params: Object.fromEntries(entries) } : undefined;
}

export const insightsApi = {
  /** Which tabs this person's role may open (no switches: the dashboards are always on). */
  getAccess: () => r<InsightsAccess>(api.get('/insights/access')),
  getAttendanceDashboard: (query: AttendanceDashboardQuery) =>
    r<InsightsEnvelope<AttendanceDashboardData>>(api.get('/insights/attendance/dashboard', params(query))),
};

export const { getAccess, getAttendanceDashboard } = insightsApi;

export const insightsKeys = {
  access: ['insights', 'access'] as const,
  attendanceDashboard: (query: AttendanceDashboardQuery) => ['insights', 'attendance', 'dashboard', query] as const,
};
