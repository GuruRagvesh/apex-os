import { api, unwrap as r } from '@apex/shared-auth';
import { toParams, type AnalyticsQuery, type CompanyAttendanceAnalytics } from './analytics-types';

/**
 * Company Attendance Analytics transport.
 *
 * ONE REQUEST. Summary, time metrics, data quality, trend, departments and the
 * employee table arrive together, so every figure on the screen was computed
 * over the same population in the same pass. Eight separate requests would let
 * two cards disagree and give nobody a way to tell which was right.
 *
 * Scope is decided by the server on every call: the same endpoint answers HR
 * with the company and a manager with their team, and refuses everybody else.
 * Nothing here asks for a scope and nothing here may widen one.
 *
 * The shapes and toParams live in analytics-types.ts and are re-exported below,
 * so a pure module can reach them without this file's authenticated client.
 */

export * from './analytics-types';

export async function getCompanyAttendanceAnalytics(
  query: AnalyticsQuery,
): Promise<CompanyAttendanceAnalytics> {
  return r(api.get('/attendance/analytics/company', { params: toParams(query) }));
}
