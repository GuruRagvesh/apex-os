import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { DataHealthInsightsService } from '../../src/modules/platform/insights/data-health/data-health-insights.service';
import { DataHealthInsightsController } from '../../src/modules/platform/insights/data-health/data-health-insights.controller';
import {
  DATA_HEALTH_NUMBERS,
  PROBLEMS,
  ageBucket,
  assetBatchRows,
  attendanceBatchHadErrors,
  attendanceBatchRows,
  attendanceBatchState,
  fixFirst,
  hasReportingLine,
  managerTextUnmatched,
  missingDetails,
} from '../../src/modules/platform/insights/data-health/data-health.definitions';

describe('data health rules', () => {
  const complete = {
    joiningDate: new Date('2025-04-01'),
    departmentId: 'd-1',
    hasReportingLine: true,
    managerTextUnmatched: false,
    hasAttendanceSetup: true,
    requiredWithoutShift: false,
  };

  it('missing details: nothing for a complete person; each gap in a fixed order', () => {
    expect(missingDetails(complete)).toEqual([]);
    expect(
      missingDetails({ joiningDate: null, departmentId: null, hasReportingLine: false, managerTextUnmatched: true, hasAttendanceSetup: false, requiredWithoutShift: true }),
    ).toEqual(['JOINING_DATE', 'DEPARTMENT', 'REPORTING_LINE', 'MANAGER_NOT_FOUND', 'SHIFT', 'ATTENDANCE_SETUP']);
    expect(missingDetails({ ...complete, requiredWithoutShift: true })).toEqual(['SHIFT']);
  });

  it('typed manager text: found by employee ID, email or name, case and spaces ignored; empty text is fine', () => {
    const known = new Set(['te-001', 'boss@integration.invalid', 'asha rao']);
    expect(managerTextUnmatched([' TE-001 ', null], known)).toBe(false);
    expect(managerTextUnmatched(['Boss@Integration.invalid'], known)).toBe(false);
    expect(managerTextUnmatched(['Asha Rao'], known)).toBe(false);
    expect(managerTextUnmatched(['', '  ', null, undefined], known)).toBe(false);
    expect(managerTextUnmatched(['TE-999'], known)).toBe(true);
    expect(managerTextUnmatched(['TE-001', 'Nobody'], known)).toBe(true);
  });

  it('reporting line: own, department or company assignment, an org line, or typed text naming an active person', () => {
    const p = { id: 'u-1', departmentId: 'd-1', teamLeadName: null, reportingManager: null };
    const none = new Set<string>();
    expect(hasReportingLine(p, [], none, none)).toBe(false);
    expect(hasReportingLine(p, [{ scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: 'u-1', departmentId: null }], none, none)).toBe(true);
    expect(hasReportingLine(p, [{ scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: 'u-2', departmentId: null }], none, none)).toBe(false);
    expect(hasReportingLine(p, [{ scope: 'DEPARTMENT', role: 'TEAM_LEAD', subjectUserId: null, departmentId: 'd-1' }], none, none)).toBe(true);
    expect(hasReportingLine({ ...p, departmentId: null }, [{ scope: 'DEPARTMENT', role: 'TEAM_LEAD', subjectUserId: null, departmentId: 'd-1' }], none, none)).toBe(false);
    expect(hasReportingLine(p, [{ scope: 'COMPANY', role: 'MANAGER', subjectUserId: null, departmentId: null }], none, none)).toBe(true);
    expect(hasReportingLine(p, [{ scope: 'COMPANY', role: 'TEAM_LEAD', subjectUserId: null, departmentId: null }], none, none)).toBe(false);
    expect(hasReportingLine(p, [], new Set(['u-1']), none)).toBe(true);
    expect(hasReportingLine({ ...p, reportingManager: 'TE-001' }, [], none, new Set(['TE-001']))).toBe(true);
    expect(hasReportingLine({ ...p, reportingManager: 'Asha Rao' }, [], none, new Set(['TE-001']))).toBe(false);
  });

  it('waiting buckets: today, 1 to 3 days, 4 to 7 days, more than a week', () => {
    expect(ageBucket('2026-11-19', '2026-11-19')).toBe('today');
    expect(ageBucket('2026-11-18', '2026-11-19')).toBe('oneToThree');
    expect(ageBucket('2026-11-16', '2026-11-19')).toBe('oneToThree');
    expect(ageBucket('2026-11-15', '2026-11-19')).toBe('fourToSeven');
    expect(ageBucket('2026-11-12', '2026-11-19')).toBe('fourToSeven');
    expect(ageBucket('2026-11-11', '2026-11-19')).toBe('overAWeek');
  });

  it('attendance uploads: errors from invalid, clashing or failed rows or the status; review-required is not a failure', () => {
    const base = { status: 'APPLIED', totalRows: 10, invalidRows: 0, conflictRows: 0, failedRows: 0 };
    expect(attendanceBatchHadErrors(base)).toBe(false);
    expect(attendanceBatchState(base)).toBe('WORKED');
    expect(attendanceBatchHadErrors({ ...base, status: 'HAS_ERRORS', invalidRows: 2 })).toBe(true);
    expect(attendanceBatchState({ ...base, status: 'HAS_ERRORS', invalidRows: 2 })).toBe('ERRORS');
    expect(attendanceBatchHadErrors({ ...base, status: 'PARTIALLY_APPLIED', failedRows: 1 })).toBe(true);
    expect(attendanceBatchHadErrors({ ...base, status: 'FAILED' })).toBe(true);
    expect(attendanceBatchHadErrors({ ...base, status: 'REVIEW_REQUIRED' })).toBe(false);
    expect(attendanceBatchState({ ...base, status: 'REVIEW_REQUIRED' })).toBe('CHECK_AGAIN');
    expect(attendanceBatchState({ ...base, status: 'READY_FOR_REVIEW' })).toBe('WAITING');
    expect(attendanceBatchState({ ...base, status: 'VALIDATING' })).toBe('IN_PROGRESS');
    expect(attendanceBatchState({ ...base, status: 'CANCELLED', invalidRows: 3 })).toBe('CANCELLED');
    expect(attendanceBatchHadErrors({ ...base, status: 'CANCELLED', invalidRows: 3 })).toBe(true);
    expect(attendanceBatchRows({ ...base, invalidRows: 2, conflictRows: 1 })).toEqual({ ok: 7, errors: 3 });
    expect(attendanceBatchRows({ ...base, status: 'UPLOADING' })).toEqual({ ok: null, errors: null });
  });

  it('asset uploads: rows read = the sheets\' rows; an unknown shape is "—"', () => {
    expect(assetBatchRows([{ name: 'Master', rows: 4 }, { name: 'Laptops', rows: 3 }])).toBe(7);
    expect(assetBatchRows([])).toBe(0);
    expect(assetBatchRows({ rows: 3 })).toBeNull();
    expect(assetBatchRows([{ name: 'Master' }])).toBeNull();
  });

  it('fix first: biggest count first, nothing for zero, unknown last', () => {
    const rows = fixFirst({ JOINING_DATE: 2, SHIFT: 5, DEPARTMENT: 0, DAYS_NO_RESULT: null, MONTHS_OPEN: 2 });
    expect(rows.map((r) => [r.key, r.count])).toEqual([['SHIFT', 5], ['JOINING_DATE', 2], ['MONTHS_OPEN', 2], ['DAYS_NO_RESULT', null]]);
    expect(rows[0]).toMatchObject({ problem: 'People with no shift', fixer: 'ADMIN', pages: ['Attendance', 'Workday'] });
  });

  it('six numbers; no banned words or percent signs in any text sent to the page', () => {
    expect(DATA_HEALTH_NUMBERS).toHaveLength(6);
    const text = JSON.stringify([DATA_HEALTH_NUMBERS, PROBLEMS]);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteams?\b/i);
  });
});

function build(opts: { enabled?: boolean; mode?: string } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ dataHealth: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: opts.mode ?? 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-11-19T06:00:00.000Z'));
  const where: Record<string, any[]> = {};
  const model = (name: string) => ({
    findMany: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return [];
    }),
    count: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return 0;
    }),
  });
  const names = [
    'user', 'hierarchyAssignment', 'organizationReportingLine', 'attendanceRegularization', 'leaveRequest', 'departmentTransfer',
    'punchEvidenceReview', 'userLegalHold', 'fnfAdjustmentRequest', 'retentionRuleProposal', 'userSetupIssue', 'policyHealthIssue',
    'attendanceImportBatch', 'assetImportBatch', 'attendanceMonthClose', 'dailyAttendance',
  ];
  const prisma = Object.fromEntries(names.map((n) => [n, model(n)]));
  const calendar = {
    classifyMonth: jest.fn(async () => ({ sources: { holidayCalendar: 'COMPANY_DEFAULT', weeklyOffPolicy: 'COMPANY_DEFAULT' }, days: [] })),
  };
  const service = new DataHealthInsightsService(prisma as any, tva, scopes, availability, calendar as any);
  const controller = new DataHealthInsightsController(service, availability);
  return { controller, prisma: prisma as any, where, calendar };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-9' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

describe('data health: switch, roles and scope', () => {
  it('answers 404 while the switch is off, for every role, and reads nothing', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, manager, lead, employee]) {
      await expect(controller.overview(user)).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('employee, team lead and manager get 403 when it is on, and nothing is read', async () => {
    const { controller, prisma } = build({ enabled: true });
    for (const user of [employee, lead, manager]) {
      await expect(controller.overview(user)).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('the service itself refuses a team view even if called directly', async () => {
    const { controller } = build({ enabled: true });
    await expect((controller as any).dataHealth.overview(manager)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('HR and admin: everyone who is not a system account', async () => {
    for (const user of [hr, admin]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user);
      expect(result.audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
      for (const w of [...where.attendanceRegularization, ...where.leaveRequest, ...where.departmentTransfer, ...where.dailyAttendance]) {
        expect(w.user).toEqual({ isSystemAccount: false });
      }
      expect(where.punchEvidenceReview[0].evidence).toEqual({ user: { isSystemAccount: false } });
      expect(where.user[0]).toEqual({ isSystemAccount: false, isActive: true });
      expect(where.user).toContainEqual({ isSystemAccount: false, isActive: false });
    }
  });

  it('an admin\'s top-bar department narrows every per-person source', async () => {
    const { controller, where } = build({ enabled: true });
    const result = await controller.overview(deptAdmin);
    expect(result.audience.departmentId).toBe('d-9');
    const dept = { OR: [{ departmentId: 'd-9' }, { managedDepts: { some: { departmentId: 'd-9' } } }, { id: 'a-2' }] };
    for (const w of [...where.attendanceRegularization, ...where.leaveRequest, ...where.dailyAttendance]) {
      expect(w.user).toEqual({ isSystemAccount: false, ...dept });
    }
    expect(where.user[0]).toEqual({ isSystemAccount: false, ...dept, isActive: true });
    // Sign-in-off people with no end date: the same narrowing.
    expect(where.user).toContainEqual({ isSystemAccount: false, ...dept, isActive: false });
    expect(where.userSetupIssue[0].OR).toEqual([{ userId: null }, { user: { isSystemAccount: false, ...dept } }]);
    // Company-level sources are not narrowed.
    expect(where.policyHealthIssue[0]).toEqual({ status: { in: ['OPEN', 'ACKNOWLEDGED'] } });
  });

  it('with nothing stored: counts are 0, nothing is invented, the trend is "not tracked"', async () => {
    const { controller } = build({ enabled: true });
    const { data } = await controller.overview(admin);
    expect(data!.numbers).toEqual({
      peopleMissing: 0,
      daysToCheck: 0,
      requestsWaiting: 0,
      uploadErrors: 0,
      // April to October have ended; none is closed.
      monthsOpen: { value: 7, of: 7 },
      setupProblems: 0,
    });
    expect(data!.trend).toBeNull();
    expect(data!.fixFirst).toEqual([expect.objectContaining({ key: 'MONTHS_OPEN', count: 7 })]);
    expect(data!.months.map((m) => m.state)).toEqual(['OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'NOT_REACHED', 'NOT_REACHED', 'NOT_REACHED', 'NOT_REACHED']);
  });

  it('attendance not official: days to check is "—" with a reason; the rest still shows', async () => {
    const { controller, prisma } = build({ enabled: true, mode: 'SHADOW' });
    const { data } = await controller.overview(admin);
    expect(data!.numbers.daysToCheck).toBeNull();
    expect(data!.daysToCheckNote).toMatch(/not switched on/);
    expect(data!.numbers.requestsWaiting).toBe(0);
    expect(prisma.dailyAttendance.findMany).not.toHaveBeenCalled();
  });

  it('a month whose calendar cannot be resolved makes days to check "—", never a smaller number', async () => {
    const { controller, calendar } = build({ enabled: true });
    calendar.classifyMonth.mockImplementationOnce(async () => ({ sources: { holidayCalendar: 'UNRESOLVED', weeklyOffPolicy: 'COMPANY_DEFAULT' }, days: [] }));
    const { data } = await controller.overview(admin);
    expect(data!.numbers.daysToCheck).toBeNull();
    expect(data!.daysToCheckNote).toMatch(/calendar/);
  });
});
