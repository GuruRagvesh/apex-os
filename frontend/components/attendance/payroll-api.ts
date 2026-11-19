import { api, unwrap as r } from '@apex/shared-auth';

/**
 * Monthly attendance for payroll. HR and admin only, enforced server-side.
 *
 * There is no "send on month end" call here, because there is no such endpoint.
 * Finalising and sending are two deliberate human actions.
 */

export type MonthCloseStatus = 'OPEN' | 'REVIEWING' | 'FINALIZED' | 'SENT';

export interface PayrollSummaryRow {
  employeeId: string;
  name: string;
  department: string;
  workingDays: number;
  present: number;
  absent: number;
  casualLeave: number;
  emergencyLeave: number;
  compOff: number;
  halfDays: number;
  holidays: number;
  weeklyOffs: number;
  lateDays: number;
  needsReview: number;
  manualRecoveryDays: number;
  regularizedDays: number;
  unresolvedDays: number;
}

export interface PayrollPreview {
  month: string;
  status: MonthCloseStatus;
  totals: {
    employees: number;
    unresolvedDays: number;
    manualRecoveryDays: number;
    employeesWithUnresolved: number;
  };
  summaries: PayrollSummaryRow[];
  /**
   * SHA-256 of the canonical Attendance DATA this report was built from.
   *
   * NOT a checksum of the .xlsx. An XLSX is a ZIP whose entry headers carry
   * clock timestamps, so the same attendance rendered twice produces different
   * file bytes. What this identifies is the attendance itself.
   */
  reportDataFingerprint: string;
  /** Size of the actual workbook. This one is about the file. */
  reportByteSize: number;
  /** Phase 4. */
  reportRuleVersion?: string | null;
  unresolvedSetup?: UnresolvedSetup | null;
  employmentRecordReview?: Array<{ userId: string; name: string; employeeId: string | null; reasonCode: string; attendanceDays: number }>;
  unresolvedAckRequired?: boolean;
  /** P1-8: where the payroll summary and the monthly register count days differently. */
  registerReconciliation?: RegisterReconciliation | null;
}

export interface RegisterReconciliation {
  consistent: boolean;
  employeesCompared: number;
  onlyInRegister: string[];
  onlyInPayroll: string[];
  mismatches: Array<{ userId: string; name: string; field: 'present' | 'absent' | 'halfDays' | 'leave' | 'unresolved'; register: number; payroll: number }>;
}

/**
 * Approved leave days saved while leave setup (policy, calendar or balance) was
 * missing. They were NOT counted as paid or unpaid; nothing is invented.
 */
export interface UnresolvedSetup {
  employees: number;
  settlements: number;
  excludedDayUnits: number;
  statement: string;
  fingerprint: string;
  items: Array<{
    userId: string;
    name: string;
    employeeId: string | null;
    reasonCode: string;
    leaveRequestIds: string[];
    dates: string[];
    excludedDayUnits: number;
    missingSetup: Array<'POLICY' | 'CALENDAR' | 'BALANCE'>;
  }>;
}

export interface MonthClose {
  month: string;
  status: MonthCloseStatus;
  employeeCount: number | null;
  unresolvedDays: number | null;
  employeesWithUnresolved: number | null;
  finalizedAt: string | null;
  finalizedBy: { name: string } | null;
  recipientEmail: string | null;
  sentAt: string | null;
  deliveryStatus: string | null;
  /** Fingerprint of the finalized Attendance data. Not a file checksum. */
  reportDataFingerprint: string | null;
  /** Size of the workbook that was generated and sent. */
  reportByteSize: number | null;
}

export async function getPayrollPreview(month: string): Promise<PayrollPreview> {
  return r(api.get('/attendance/payroll/preview', { params: { month } }));
}

export async function getMonthClose(month: string): Promise<MonthClose | null> {
  return r(api.get(`/attendance/payroll/status/${month}`));
}

/** OPEN -> REVIEWING. Opening the preview no longer does this on its own. */
export async function startMonthReview(month: string): Promise<MonthClose> {
  return r(api.post('/attendance/payroll/start-review', { month }));
}

export async function finalizeMonth(month: string, acknowledgeUnresolvedFingerprint?: string): Promise<MonthClose> {
  return r(
    api.post('/attendance/payroll/finalize', {
      month,
      ...(acknowledgeUnresolvedFingerprint ? { acknowledgeUnresolved: { fingerprint: acknowledgeUnresolvedFingerprint } } : {}),
    }),
  );
}

export async function sendToFinance(month: string): Promise<MonthClose> {
  return r(api.post('/attendance/payroll/send', { month }));
}

/**
 * Who the finalized report goes to.
 *
 * One TO and several CC, because the parties have different jobs: the
 * accountant processes payroll from it, the head of finance reviews, HR owns
 * the attendance. Sending to all as TO would blur whose action is expected.
 */
export interface ReportRecipients {
  to: string;
  cc: string[];
}

export async function getFinanceRecipients(): Promise<{ recipients: ReportRecipients | null }> {
  return r(api.get('/attendance/payroll/recipient'));
}

export async function setFinanceRecipients(input: ReportRecipients) {
  return r(api.post('/attendance/payroll/recipient', input));
}

/**
 * Downloads the workbook through the AUTHENTICATED client.
 *
 * Not a plain <a href>. Auth is a Bearer token injected by an axios request
 * interceptor, and a browser-initiated navigation carries no such header — the
 * link would simply 401. So the bytes are fetched with the token attached and
 * handed to the browser as an object URL.
 *
 * The object URL is revoked immediately: it holds the whole workbook in memory
 * until it is, and this page may be left open all day.
 */
export async function downloadPayrollWorkbook(month: string): Promise<void> {
  const blob = await r<Blob>(
    api.get('/attendance/payroll/download', {
      params: { month },
      responseType: 'blob',
    }),
  );

  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = `apex-os-attendance-${month}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const STATUS_LABEL: Record<MonthCloseStatus, string> = {
  OPEN: 'Not started',
  REVIEWING: 'Under review',
  FINALIZED: 'Finalized — not yet sent',
  SENT: 'Sent to Finance',
};

/** The current month is rarely the one being closed. */
export function previousMonth(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
