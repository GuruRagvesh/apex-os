import { assembleMonthlyAttendanceReport, monthDates } from '../../src/modules/platform/attendance/console/export/report-assembler';
import type { ReportSourceFacts } from '../../src/modules/platform/attendance/console/export/report-model';
import { summarise, type DayFacts } from '../../src/modules/platform/attendance/reports/payroll-aggregation';
import {
  payrollCounts,
  reconcilePayrollWithRegister,
  registerCounts,
} from '../../src/modules/platform/attendance/reports/payroll-register-reconciliation';

// P1-8. The register and the payroll summary are two aggregators over the same
// stored days. These tests run BOTH real aggregators on one fixture month and
// record where they agree and where their rules differ today. Which rules
// payroll should follow is a business decision; nothing here changes either.

const MONTH = '2026-09';
const SUNDAYS = ['2026-09-06', '2026-09-13', '2026-09-20', '2026-09-27'];
const HOLIDAY = '2026-09-15';
const ist = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + (h * 60 + m - 330) * 60_000);
};
const calendar = monthDates(MONTH).map((d) => ({
  businessDate: d,
  isWorkingDay: !SUNDAYS.includes(d) && d !== HOLIDAY,
  reason: SUNDAYS.includes(d) ? 'SUNDAY' : d === HOLIDAY ? 'HOLIDAY' : 'WORKING',
  holidayName: d === HOLIDAY ? 'Founders Day' : null,
}));
const workingDates = calendar.filter((d) => d.isWorkingDay).map((d) => d.businessDate);

type Official = ReportSourceFacts['official'][number];
const official = (date: string, over: Partial<Official> = {}): Official => ({
  userId: 'u1', businessDate: date, status: 'PRESENT', evaluationState: 'FINALIZED', calculationReason: 'COMPLETE_WORKDAY',
  exceptionFlags: [], punchInAt: ist(date, '09:30'), punchOutAt: ist(date, '18:45'), workedMinutes: 525, breakMinutes: 30,
  lateMinutes: 0, leaveDeducted: 0, lwpDeducted: 0, revision: 0, lastRegularizationId: null, leaveRequestId: null,
  ...over,
});

function facts(days: Official[], leaves: ReportSourceFacts['leaves'] = []): ReportSourceFacts {
  return {
    month: MONTH, today: '2026-10-29', generatedAt: new Date('2026-10-29T06:00:00.000Z'), timezone: 'Asia/Kolkata',
    financialYear: '2026-2027', scope: 'COMPANY', departmentName: null, calendarResolved: true,
    employees: [{ userId: 'u1', employeeCode: 'TE-1', name: 'Ajay Singh', department: 'Operations', designation: 'Associate', employmentType: 'FULL_TIME', joiningDate: '2025-01-01', lastWorkingDate: null }],
    profiles: [], calendar, official: days, leaves, compOff: [], corrections: [], sessions: [], meetings: [], punches: [],
  };
}

/** The same stored rows as payroll reads them (payroll-report.service gather()). */
function payrollDays(days: Official[], leaves: ReportSourceFacts['leaves']): DayFacts[] {
  const typeById = new Map(leaves.map((l) => [l.id, l.type]));
  return days.map((o) => ({
    userId: o.userId, date: o.businessDate, status: o.status, evaluationState: o.evaluationState,
    punchInAt: o.punchInAt?.toISOString() ?? null, punchOutAt: o.punchOutAt?.toISOString() ?? null,
    punchInSource: null, punchOutSource: null, workedMinutes: o.workedMinutes, breakMinutes: o.breakMinutes,
    lateMinutes: o.lateMinutes, leaveDeducted: o.leaveDeducted, lwpDeducted: o.lwpDeducted,
    leaveType: o.leaveRequestId ? (typeById.get(o.leaveRequestId) ?? null) : null,
    exceptionFlags: o.exceptionFlags, regularizationId: o.lastRegularizationId, viaManualRecovery: false, sessionSpanMinutes: null,
  }));
}

function bothSides(days: Official[], leaves: ReportSourceFacts['leaves'] = []) {
  const report = assembleMonthlyAttendanceReport(facts(days, leaves));
  const v: any = report.monthlySummaryRows.find((r) => r.userId === 'u1')!.values;
  const register = registerCounts({ daysPresent: v.presentDays, daysAbsent: v.absentDays, halfDays: v.halfDays, leaveDays: v.leaveDays, unresolvedDays: v.unresolvedDays });
  const payroll = payrollCounts(summarise({ id: 'u1', employeeId: 'TE-1', name: 'Ajay Singh', department: 'Operations' }, payrollDays(days, leaves)));
  const reconciliation = reconcilePayrollWithRegister(
    [{ userId: 'u1', name: 'Ajay Singh', counts: register }],
    [{ userId: 'u1', name: 'Ajay Singh', counts: payroll }],
  );
  return { register, payroll, reconciliation };
}

const allPresent = () => workingDates.map((d) => official(d));
const replace = (days: Official[], date: string, over: Partial<Official> | null) =>
  over === null ? days.filter((o) => o.businessDate !== date) : days.map((o) => (o.businessDate === date ? official(date, over) : o));

describe('register and payroll on the same month', () => {
  it('agree on a fully finalized, fully present month', () => {
    const { register, payroll, reconciliation } = bothSides(allPresent());
    expect(register).toEqual(payroll);
    expect(reconciliation).toMatchObject({ consistent: true, employeesCompared: 1, mismatches: [] });
  });

  it('agree on a finalized half day and a finalized absence', () => {
    let days = replace(allPresent(), '2026-09-07', { status: 'HALF_DAY', calculationReason: 'HALF_DAY' });
    days = replace(days, '2026-09-08', { status: 'ABSENT', calculationReason: 'NO_ATTENDANCE', punchInAt: null, punchOutAt: null, workedMinutes: 0 });
    const { register, payroll } = bothSides(days);
    expect(register.halfDays).toBe(payroll.halfDays);
    expect(register.absent).toBe(payroll.absent);
  });
});

describe('where their rules differ today (decisions needed, not changed here)', () => {
  it('a PRESENT day still under review: payroll counts it present, the register does not', () => {
    const { register, payroll, reconciliation } = bothSides(replace(allPresent(), '2026-09-09', { evaluationState: 'NEEDS_REVIEW' }));
    expect(payroll.present - register.present).toBe(1);
    expect(reconciliation.consistent).toBe(false);
    expect(reconciliation.mismatches).toContainEqual(expect.objectContaining({ field: 'present', register: register.present, payroll: payroll.present }));
  });

  it('a working day with no stored result: the register counts it unresolved, payroll never sees it', () => {
    const { register, payroll, reconciliation } = bothSides(replace(allPresent(), '2026-09-10', null));
    expect(register.unresolved).toBe(1);
    expect(payroll.unresolved).toBe(0);
    expect(reconciliation.mismatches).toContainEqual(expect.objectContaining({ field: 'unresolved', register: 1, payroll: 0 }));
  });

  it('an ANNUAL leave day: the register counts it as leave, the payroll summary has no column for it', () => {
    const leaves = [{ id: 'lv1', userId: 'u1', type: 'ANNUAL', status: 'APPROVED', approvalStage: 'COMPLETE', isHalfDay: false, dates: ['2026-09-11'] }];
    const days = replace(allPresent(), '2026-09-11', { status: 'LEAVE', calculationReason: 'APPROVED_LEAVE', leaveRequestId: 'lv1', leaveDeducted: 1, punchInAt: null, punchOutAt: null, workedMinutes: 0 });
    const { register, payroll, reconciliation } = bothSides(days, leaves);
    expect(register.leave).toBe(1);
    expect(payroll.leave).toBe(0);
    expect(reconciliation.mismatches).toContainEqual(expect.objectContaining({ field: 'leave', register: 1, payroll: 0 }));
  });

  it('CASUAL leave is counted by both', () => {
    const leaves = [{ id: 'lv1', userId: 'u1', type: 'CASUAL', status: 'APPROVED', approvalStage: 'COMPLETE', isHalfDay: false, dates: ['2026-09-11'] }];
    const days = replace(allPresent(), '2026-09-11', { status: 'LEAVE', calculationReason: 'APPROVED_LEAVE', leaveRequestId: 'lv1', leaveDeducted: 1, punchInAt: null, punchOutAt: null, workedMinutes: 0 });
    const { register, payroll } = bothSides(days, leaves);
    expect(register.leave).toBe(1);
    expect(payroll.leave).toBe(1);
  });
});

describe('reconcilePayrollWithRegister', () => {
  it('reports people found in only one of the two reports', () => {
    const c = { present: 1, absent: 0, halfDays: 0, leave: 0, unresolved: 0 };
    const out = reconcilePayrollWithRegister(
      [{ userId: 'a', name: 'A', counts: c }, { userId: 'b', name: 'B', counts: c }],
      [{ userId: 'a', name: 'A', counts: c }, { userId: 'c', name: 'C', counts: c }],
    );
    expect(out).toEqual({ consistent: false, employeesCompared: 1, onlyInRegister: ['b'], onlyInPayroll: ['c'], mismatches: [] });
  });
});
