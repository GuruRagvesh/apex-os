import { api, unwrap as r } from '@apex/shared-auth';

// The attendance and leave rules (Settings › Attendance & leave rules), the
// recalculation of stored days, and one person's leave record. Every amount is
// exact text from the server ("0.33", "8.67"); nothing is added up here.

export type Funding = 'CASUAL' | 'EMERGENCY' | 'SALARY';

export interface AttendanceRuleSet {
  arrival: { standardUntil: string; flexibleUntil: string; lateUntil: string; halfDayUntil: string };
  /** Minutes. */
  hours: { fullDay: number; secondHalf: number; reducedAt: number; wholeDayBelow: number };
  cuts: { late: string; halfDay: string; shortHours: string; reducedHours: string; absent: string; dailyMaximum: string };
  leave: {
    casualDays: number;
    emergencyDays: number;
    proRataCasual: boolean;
    proRataEmergency: boolean;
    joinMonthCountsUntilDay: number;
    internMonthlyDays: number;
  };
  fundingOrder: Funding[];
}

export interface RuleVersion {
  id: string;
  version: number;
  effectiveFrom: string;
  rules: AttendanceRuleSet;
  reason: string;
  by: string;
  at: string;
}

export interface RulesOverview {
  started: boolean;
  current: { id: string; version: number; effectiveFrom: string; rules: AttendanceRuleSet } | null;
  defaults: AttendanceRuleSet;
  suggestedStart: string;
  year: { from: string; to: string };
  can: { change: boolean; recalculate: boolean };
  versions: RuleVersion[];
}

export interface RecalculationPreview {
  userId: string;
  year: number;
  changedDays: number;
  closedDays: number;
  before: { leave: string; salary: string };
  after: { leave: string; salary: string; left: string };
  days: Array<{ date: string; beforeStatus: string; afterStatus: string; before: string; after: string; reasons: Array<{ label: string; amount: string }> }>;
}

interface Pool { given: string; used: string; left: string }

export type LeaveRecord =
  | { active: false; year: number }
  | {
      active: true;
      year: number;
      from: string;
      to: string;
      person: { id: string; name: string; employeeId: string | null; intern: boolean; noSalary?: boolean; joinedOn: string | null };
      totals: { given: string; adjusted: string; lapsed: string; used: string; left: string; unpaid: string; overLeave?: string };
      /** HR's balance sheet decides up to this day. */
      startsFrom?: { date: string; left: string } | null;
      pools: { monthly?: Pool; casual?: Pool; emergency?: Pool };
      credits: Array<{ date: string; kind: 'CREDIT' | 'LAPSED' | 'ADJUSTMENT'; pool: string | null; amount: string; reason: string | null }>;
      days: Array<{
        date: string;
        status: string;
        punchInAt: string | null;
        punchOutAt: string | null;
        decidedBy: string | null;
        leaveType: string | null;
        needsReview: boolean;
        /** Already inside HR's balance figure. */
        inHrBalance?: boolean;
        reasons: Array<{ label: string; amount: string }>;
        cut: string;
        leave: string;
        salary: string;
        overLeave?: string;
      }>;
    };

const BASE = '/attendance/rules';
const LONG = { timeout: 120_000 };
const id = encodeURIComponent;

export const attendanceRulesKeys = {
  all: ['attendance-rules'] as const,
  overview: () => [...attendanceRulesKeys.all, 'overview'] as const,
  record: (userId: string, year?: number) => [...attendanceRulesKeys.all, 'record', userId, year ?? null] as const,
};

export const attendanceRulesApi = {
  overview: () => r<RulesOverview>(api.get(BASE)),
  save: (body: { rules: AttendanceRuleSet; effectiveFrom: string; reason: string }) => r<{ id: string; version: number }>(api.post(BASE, body)),
  people: () => r<{ year: number; people: Array<{ id: string; name: string; employeeId: string | null }> }>(api.get(`${BASE}/recalculation`)),
  preview: (userId: string, year: number) => r<RecalculationPreview>(api.get(`${BASE}/recalculation/${id(userId)}`, { params: { year }, ...LONG })),
  recalculate: (userId: string, year: number) => r<{ userId: string; changedDays: number }>(api.post(`${BASE}/recalculation/${id(userId)}`, { year }, LONG)),
  record: (userId: string, year?: number) => r<LeaveRecord>(api.get(`${BASE}/ledger/${id(userId)}`, { params: year ? { year } : {} })),
  adjust: (userId: string, body: { year: number; pool: string; days: string; date?: string; reason: string }) =>
    r<{ ok: boolean }>(api.post(`${BASE}/ledger/${id(userId)}/adjustments`, body)),
};
