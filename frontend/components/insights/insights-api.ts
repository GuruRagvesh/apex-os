// Typed client for the read-only insights endpoints.
//
// Goes through the app's single authenticated client (@apex/shared-auth).
// No X-View-Scope header is sent: /insights is not a company-wide path, so an
// admin's top-bar department filter narrows these numbers like other pages.
import { api, unwrap as r } from '@apex/shared-auth';
import type {
  Availability,
  InsightsEnvelope,
  MonthData,
  MyData,
  TodayData,
  YearData,
} from './insights-types';

function withParam(key: string, value?: string | null) {
  return value ? { params: { [key]: value } } : undefined;
}

export const insightsApi = {
  getAvailability: () => r<Availability>(api.get('/insights/availability')),
  getAttendanceToday: (date?: string | null) =>
    r<InsightsEnvelope<TodayData>>(api.get('/insights/attendance/today', withParam('date', date))),
  getAttendanceMonth: (month?: string | null) =>
    r<InsightsEnvelope<MonthData>>(api.get('/insights/attendance/month', withParam('month', month))),
  getAttendanceYear: (fy?: string | null) =>
    r<InsightsEnvelope<YearData>>(api.get('/insights/attendance/year', withParam('fy', fy))),
  getMyAttendance: (month?: string | null) =>
    r<InsightsEnvelope<MyData>>(api.get('/insights/attendance/me', withParam('month', month))),
};

export const { getAvailability, getAttendanceToday, getAttendanceMonth, getAttendanceYear, getMyAttendance } = insightsApi;

/** 404 (switch off) and 403 (not for this role) both mean "Not available yet" on screen. */
export function isNotAvailableError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 404 || status === 403;
}

export const insightsKeys = {
  availability: ['insights', 'availability'] as const,
  attendanceToday: (date: string | null) => ['insights', 'attendance', 'today', date ?? 'current'] as const,
  attendanceMonth: (month: string | null) => ['insights', 'attendance', 'month', month ?? 'current'] as const,
  attendanceYear: (fy: string | null) => ['insights', 'attendance', 'year', fy ?? 'current'] as const,
  myAttendance: (month: string | null) => ['insights', 'attendance', 'me', month ?? 'current'] as const,
};
