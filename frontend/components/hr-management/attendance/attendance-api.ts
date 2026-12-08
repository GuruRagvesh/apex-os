// Attendance tab client: the four HR reads and the daily and monthly downloads.
// Every decision, transfer and "other approval" goes through the
// Attendance Console's OWN client functions (imported, not copied), so the
// endpoint, the body and the server's rules are the Console's exactly.
import { api, unwrap as r } from '@apex/shared-auth';
import { reportFileName } from '../../attendance/register-month';
import {
  decideUnifiedRequest,
  forwardUnifiedRequest,
  getForwardCandidates,
  getUnifiedReviewCounts,
  getUnifiedReviewQueue,
  reviewSystemAlert,
  type GrantedAttendanceStatus,
  type UnifiedReviewItem,
} from '../../attendance/review-queue-api';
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
  /** 'other': transfers, retention, legal holds, F&F, Sales CRM access and punch-evidence alerts (review queue). */
  kind: 'cor' | 'lv' | 'other' | 'all';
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
  /**
   * Other approvals: the Console's review queue (same endpoint, same scope rules), without the
   * corrections and leave the HR requests already list. Punch-evidence alerts come from the
   * system list, which the server gives only to people with the company view.
   */
  otherApprovals: async (): Promise<UnifiedReviewItem[]> => {
    const counts = await getUnifiedReviewCounts();
    const scope = counts.canViewCompany ? 'company' : 'team';
    const [list, system] = await Promise.all([
      getUnifiedReviewQueue(scope),
      counts.canViewCompany ? getUnifiedReviewQueue('company', 'system') : Promise.resolve({ items: [] as UnifiedReviewItem[] }),
    ]);
    return [...list.items.filter((i) => i.requestType !== 'ATTENDANCE_CORRECTION' && i.requestType !== 'LEAVE_REQUEST'), ...system.items];
  },
  /** HR and admins only; the server refuses everyone else. Authenticated, so not a plain link. */
  downloadDaily: async (f: AttendanceFilters, date: string) => {
    const blob = await r<Blob>(api.get('/hr-analytics/attendance/daily/export.xlsx', { params: params({ date, ...person(f) }), responseType: 'blob' }));
    await save(blob, `daily-register-${date}.xlsx`);
  },
  /**
   * The monthly report file (the Console's workbook or CSV package, same name) for exactly the
   * people the monthly register lists: HR scope and these filters (owner decision 7 Dec 2026).
   */
  downloadMonthlyReport: async (f: AttendanceFilters, month: string, format: 'xlsx' | 'zip' = 'xlsx') => {
    const blob = await r<Blob>(api.get('/hr-analytics/attendance/monthly/export', { params: params({ month, format, ...person(f) }), responseType: 'blob' }));
    await save(blob, reportFileName(month, format));
  },
  // ── decisions: the Console's review-queue endpoint for everything ──
  /**
   * Attendance correction. The server checks the reviewer (nobody decides their own), sends the
   * record fingerprint, and needs `grantedStatus` for an "incorrect attendance status" correction.
   */
  decideCorrection: (id: string, decision: 'APPROVE' | 'REJECT', reason: string, grantedStatus?: GrantedAttendanceStatus) =>
    decideUnifiedRequest({ requestType: 'ATTENDANCE_CORRECTION', id }, decision, reason || undefined, grantedStatus),
  /** Leave, as the Console decides it: routing to an eligible decider, the forward lock, no self-review. */
  decideLeave: (id: string, decision: 'APPROVE' | 'REJECT') => decideUnifiedRequest({ requestType: 'LEAVE_REQUEST', id }, decision),
  /** Any other review-queue item (transfer, retention, legal hold, F&F, Sales CRM access). */
  decideOther: (item: Pick<UnifiedReviewItem, 'requestType' | 'id'>, decision: 'APPROVE' | 'REJECT', reason: string) =>
    decideUnifiedRequest(item, decision, reason || undefined),
  /** Punch-evidence alert: Mark reviewed, or Dismiss with a reason. Attendance is never changed. */
  reviewAlert: (item: Pick<UnifiedReviewItem, 'requestType' | 'id'>, action: 'MARK_REVIEWED' | 'DISMISS', reason: string) =>
    reviewSystemAlert(item, action, reason || undefined),
  /** "Transfer to…": the Console's forward, with its candidate list. */
  forwardCandidates: getForwardCandidates,
  forward: forwardUnifiedRequest,
};

export const attendanceKeys = {
  all: ['hr-analytics', 'attendance'] as const,
  analytics: (f: AttendanceFilters) => ['hr-analytics', 'attendance', 'analytics', params({ ...f })] as const,
  daily: (f: AttendanceFilters, date: string) => ['hr-analytics', 'attendance', 'daily', date, params(person(f))] as const,
  monthly: (f: AttendanceFilters, month: string) => ['hr-analytics', 'attendance', 'monthly', month, params(person(f))] as const,
  requests: (f: AttendanceFilters, q: RequestFilters) => ['hr-analytics', 'attendance', 'requests', params({ ...q, ...person(f) })] as const,
};
