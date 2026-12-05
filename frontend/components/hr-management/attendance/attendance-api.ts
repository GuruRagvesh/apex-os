// Attendance tab client: the four HR reads, the daily Excel download, and the
// EXISTING decision endpoints (unchanged) for Approve / Reject.
import { api, unwrap as r } from '@apex/shared-auth';
import { downloadPayrollWorkbook } from '../../attendance/payroll-api';
import type { EmploymentBucket } from '../people/people-types';
import type { AttendanceTabData, DailyRegisterData, MonthlyRegisterData, RequestsData } from './attendance-types';

export interface AttendanceFilters {
  from: string;
  to: string;
  departmentId: string;
  type: EmploymentBucket | '';
  search: string;
}

export interface RequestFilters {
  state: 'p' | 'a' | 'r' | 'all';
  kind: 'cor' | 'lv' | 'all';
  within: 'all' | '7' | '30' | '90';
  people: 'all' | 'team';
}

/** Only the parameters that are set. */
export function params(f: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === 'string' && v.trim() !== '').map(([k, v]) => [k, (v as string).trim()]));
}

const person = (f: AttendanceFilters) => ({ departmentId: f.departmentId, type: f.type, search: f.search });

async function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const attendanceApi = {
  analytics: (f: AttendanceFilters) => r<AttendanceTabData>(api.get('/hr-analytics/attendance', { params: params({ from: f.from, to: f.to, ...person(f) }) })),
  daily: (f: AttendanceFilters, date: string) => r<DailyRegisterData>(api.get('/hr-analytics/attendance/daily', { params: params({ date, ...person(f) }) })),
  monthly: (f: AttendanceFilters, month: string) => r<MonthlyRegisterData>(api.get('/hr-analytics/attendance/monthly', { params: params({ month, ...person(f) }) })),
  requests: (f: AttendanceFilters, q: RequestFilters) => r<RequestsData>(api.get('/hr-analytics/attendance/requests', { params: params({ ...q, ...person(f) }) })),
  /** HR and admins only; the server refuses everyone else. Authenticated, so not a plain link. */
  downloadDaily: async (f: AttendanceFilters, date: string) => {
    const blob = await r<Blob>(api.get('/hr-analytics/attendance/daily/export.xlsx', { params: params({ date, ...person(f) }), responseType: 'blob' }));
    await save(blob, `daily-register-${date}.xlsx`);
  },
  /** The existing monthly report download, unchanged (HR and admins only): the console's own helper. */
  downloadMonthlyReport: (month: string) => downloadPayrollWorkbook(month),
  // ── decisions: the existing endpoints, unchanged ──
  /**
   * Attendance correction: the Attendance Console's own decision endpoint. It checks the reviewer
   * (nobody decides their own), sends the record fingerprint, and uses the single-decision
   * workflow only when that is switched on; otherwise the current two-step rules apply.
   */
  decideCorrection: (id: string, decision: 'APPROVE' | 'REJECT', reason: string) =>
    r(api.patch(`/review-queue/ATTENDANCE_CORRECTION/${encodeURIComponent(id)}/decision`, { decision, ...(reason ? { reason } : {}) })),
  approveLeave: (id: string) => r(api.patch(`/leave/${encodeURIComponent(id)}/approve`)),
  rejectLeave: (id: string) => r(api.patch(`/leave/${encodeURIComponent(id)}/reject`)),
};

export const attendanceKeys = {
  all: ['hr-analytics', 'attendance'] as const,
  analytics: (f: AttendanceFilters) => ['hr-analytics', 'attendance', 'analytics', params({ ...f })] as const,
  daily: (f: AttendanceFilters, date: string) => ['hr-analytics', 'attendance', 'daily', date, params(person(f))] as const,
  monthly: (f: AttendanceFilters, month: string) => ['hr-analytics', 'attendance', 'monthly', month, params(person(f))] as const,
  requests: (f: AttendanceFilters, q: RequestFilters) => ['hr-analytics', 'attendance', 'requests', params({ ...q, ...person(f) })] as const,
};
