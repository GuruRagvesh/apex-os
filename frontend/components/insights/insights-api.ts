// Typed client for the read-only insights endpoints.
//
// Goes through the app's single authenticated client (@apex/shared-auth).
// No X-View-Scope header is sent: /insights is not a company-wide path, so an
// admin's top-bar department filter narrows these numbers like other pages.
import { api, unwrap as r } from '@apex/shared-auth';
import type { AttendanceDashboardData, AttendanceDashboardQuery, Availability, InsightsEnvelope } from './insights-types';

/** Only the parameters that are set; never an empty one. */
function params(query: object): { params: Record<string, string> } | undefined {
  const entries = Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '');
  return entries.length ? { params: Object.fromEntries(entries) } : undefined;
}

export const insightsApi = {
  getAvailability: () => r<Availability>(api.get('/insights/availability')),
  getAttendanceDashboard: (query: AttendanceDashboardQuery) =>
    r<InsightsEnvelope<AttendanceDashboardData>>(api.get('/insights/attendance/dashboard', params(query))),
};

export const { getAvailability, getAttendanceDashboard } = insightsApi;

/** 404 (switch off) and 403 (not for this role) both mean "Not available yet" on screen. */
export function isNotAvailableError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 404 || status === 403;
}

export const insightsKeys = {
  availability: ['insights', 'availability'] as const,
  attendanceDashboard: (query: AttendanceDashboardQuery) => ['insights', 'attendance', 'dashboard', query] as const,
};
