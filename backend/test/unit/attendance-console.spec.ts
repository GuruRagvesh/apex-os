import { AttendanceConsoleService } from '../../src/modules/platform/attendance/console/attendance-console.service';
import { AttendanceConsoleController } from '../../src/modules/platform/attendance/console/attendance-console.controller';
import { TVAService } from '../../src/common/services/tva.service';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { MonthlyAttendanceReportService } from '../../src/modules/platform/attendance/console/export/monthly-attendance-report.service';

// HC-1. Real TVAService, mocked Prisma and a mocked evaluator, because the
// point of every test here is that the console READS stored results and
// OPERATES existing services — it must never compute an attendance answer.

const DATE = '2026-08-20';
const tvaOf = () => new TVAService({ get: () => undefined } as unknown as ConfigService);
const dateOnly = new Date(`${DATE}T00:00:00.000Z`);

const employee = (id: string, name = id) => ({
  id, name, email: `${id}@x.com`, employeeId: `E-${id}`,
  department: { id: 'dept-1', name: 'Ops' },
});

/** A stored day on a specific business date. */
const on = (userId: string, businessDate: string, over: any = {}) =>
  record(userId, { date: new Date(`${businessDate}T00:00:00.000Z`), ...over });

/** An IST wall-clock time on that business date, as the stored UTC instant. */
const ist = (businessDate: string, hhmmss: string) => {
  const [h, m, s] = hhmmss.split(':').map(Number);
  // IST is UTC+5:30 with no daylight saving, so one offset is exact all year.
  const secondsUtc = (h * 60 + m - 330) * 60 + s;
  return new Date(Date.parse(`${businessDate}T00:00:00.000Z`) + secondsUtc * 1000);
};

const record = (userId: string, over: any = {}) => ({
  id: `da-${userId}`, userId, date: dateOnly,
  status: 'PRESENT', evaluationState: 'CALCULATED',
  calculationReason: 'COMPLETE_WORKDAY', exceptionFlags: [],
  punchInAt: new Date(`${DATE}T04:30:00.000Z`),
  punchOutAt: new Date(`${DATE}T14:00:00.000Z`),
  workedMinutes: 510, breakMinutes: 30, lateMinutes: 0,
  leaveDeducted: 0, lwpDeducted: 0, revision: 0, locked: false,
  ...over,
});

interface Fixtures {
  isHr?: boolean;
  actorEmployeeId?: string | null;
  departmentId?: string | null;
  managedDepartments?: string[];
  reports?: any[];
  employees?: any[];
  records?: any[];
  regularizations?: any[];
  regularizationCount?: number;
  evaluateOutcome?: any;
  evaluateThrows?: Record<string, string>;
  /** Business dates the calendar reports as scheduled working days. */
  workingDates?: string[];
  /** Per-employee leave balance; a missing entry reads as unknown. */
  leaveBalances?: Record<string, number | null>;
  leaveBalanceThrows?: string[];
  /** How the calendar authorities resolved; NONE means unconfigured. */
  calendarResolution?: string;
  finalizeOutcome?: any;
  blockedFromLastRun?: any[] | null;
}

function rig(f: Fixtures = {}) {
  const audit: any[] = [];
  const employees = f.employees ?? [employee('emp-1'), employee('emp-2')];

  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'actor-1',
        employeeId: 'actorEmployeeId' in f ? f.actorEmployeeId : 'E-mgr',
        departmentId: 'departmentId' in f ? (f as any).departmentId : 'dept-1',
        role: { name: 'MANAGER' },
      }),
      findMany: jest.fn((args: any) => {
        // The scope query asks for reports; every other query asks for the
        // employee list the caller is allowed to see.
        // The monthly report's population query is the employee list too; it
        // always excludes system accounts, which the scope query never names.
        if (args?.where?.OR && args?.where?.isSystemAccount === undefined) return Promise.resolve(f.reports ?? [{ id: 'emp-1' }]);
        // The id filter is honoured here on purpose. A mock that returns every
        // employee whatever it is asked would let a scope leak pass as a pass.
        const ids: string[] | undefined = args?.where?.id?.in;
        return Promise.resolve(ids ? employees.filter((e: any) => ids.includes(e.id)) : employees);
      }),
      count: jest.fn().mockResolvedValue(employees.length),
      update: jest.fn(),
    },
    dailyAttendance: {
      findMany: jest.fn().mockResolvedValue(f.records ?? []),
      findUnique: jest.fn().mockResolvedValue((f.records ?? [])[0] ?? null),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    attendanceRegularization: {
      findMany: jest.fn().mockResolvedValue(f.regularizations ?? []),
      count: jest.fn().mockResolvedValue(f.regularizationCount ?? 0),
    },
    attendancePunchEvidence: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    workSession: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    leaveRequest: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    employeeAttendanceProfile: { findMany: jest.fn().mockResolvedValue([]) },
    compOffCredit: { findMany: jest.fn().mockResolvedValue([]) },
    department: { findUnique: jest.fn().mockResolvedValue({ name: 'Ops' }) },
  };
  // The monthly report reads inside one snapshot transaction.
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));

  const evaluator: any = {
    evaluateAndPersist: jest.fn(async (userId: string, businessDate: string) => {
      const key = `${userId}:${businessDate}`;
      if (f.evaluateThrows?.[key]) throw new Error(f.evaluateThrows[key]);
      return f.evaluateOutcome ?? { persisted: true, reason: 'WRITTEN' };
    }),
    finalize: jest.fn().mockResolvedValue(
      f.finalizeOutcome ?? { finalized: true, reason: 'FINALIZED', record: { id: 'da-1' } },
    ),
    evaluate: jest.fn(),
  };

  // The calendar is mocked here on purpose: which dates are working days is
  // BusinessCalendarService's decision and is proved in its own suite. What
  // these tests are about is what the register does with that answer.
  const working = new Set(f.workingDates ?? []);
  const calendar: any = {
    classifyMonth: jest.fn(async (year: number, month: number) => {
      const key = `${year}-${String(month).padStart(2, '0')}`;
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const days = [];
      for (let d = 1; d <= daysInMonth; d += 1) {
        const businessDate = `${key}-${String(d).padStart(2, '0')}`;
        days.push({
          businessDate,
          isWorkingDay: working.has(businessDate),
          reason: working.has(businessDate) ? 'WORKING' : 'SUNDAY',
          holidayName: null,
        });
      }
      return {
        month: key,
        workingDays: days.filter((d) => d.isWorkingDay).length,
        sources: {
          holidayCalendar: f.calendarResolution ?? 'COMPANY_DEFAULT',
          weeklyOffPolicy: f.calendarResolution ?? 'COMPANY_DEFAULT',
        },
        days,
      };
    }),
  };

  const leaveBalance: any = {
    getLeaveBalance: jest.fn(async (userId: string) => {
      if (f.leaveBalanceThrows?.includes(userId)) throw new Error('leave lookup failed');
      const balance = f.leaveBalances?.[userId];
      return balance === undefined ? { balance: 0 } : { balance };
    }),
  };

  const service = new AttendanceConsoleService(
    prisma,
    tvaOf(),
    {
      isHrOrAdmin: () => f.isHr === true,
      managedDepartmentIds: jest.fn().mockResolvedValue(f.managedDepartments ?? []),
    } as any,
    { isApproverFor: jest.fn().mockResolvedValue(true) } as any,
    { log: jest.fn((e: any) => { audit.push(e); return Promise.resolve(undefined); }) } as any,
    evaluator,
    // SS-1: blocked employees come from the last processing run. Null here
    // means "no run yet", which every pre-SS-1 case below assumes.
    { blockedFromLastRun: jest.fn().mockResolvedValue(f.blockedFromLastRun ?? null) } as any,
    calendar,
    leaveBalance,
  );

  // The Monthly Register, the workbook and the CSV package all come from this
  // one service and its canonical assembler.
  const reports = new MonthlyAttendanceReportService(
    prisma,
    tvaOf(),
    service,
    calendar,
    { log: jest.fn((e: any) => { audit.push(e); return Promise.resolve(undefined); }) } as any,
    { isHrOrAdmin: () => f.isHr === true } as any,
  );

  return { service, reports, prisma, evaluator, audit, calendar, leaveBalance };
}

/**
 * Runs with the wall clock at a given instant. Only Date is faked: the code
 * under test awaits promises, never timers.
 */
async function atInstant<T>(iso: string, fn: () => Promise<T>): Promise<T> {
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'],
  });
  try {
    return await fn();
  } finally {
    jest.useRealTimers();
  }
}

const HR = { id: 'hr-1' };
const MANAGER = { id: 'actor-1' };
const EMPLOYEE = { id: 'emp-9' };

describe('HC-1 scoping', () => {
  it('1. HR and admin see the whole company', async () => {
    const { service } = rig({ isHr: true });
    const scope = await service.resolveScope(HR);

    expect(scope.isHr).toBe(true);
    expect(scope.userIds).toBeNull();
  });

  it('2. a manager is narrowed to their own reporting hierarchy', async () => {
    const { service, prisma } = rig({
      isHr: false,
      actorEmployeeId: 'E-mgr',
      reports: [{ id: 'emp-1' }],
    });

    const scope = await service.resolveScope(MANAGER);

    expect(scope.isHr).toBe(false);
    expect(scope.userIds).toEqual(['emp-1']);

    // Scoped by the hierarchy's own employeeId links and the managed
    // departments the access policy reports — never by department NAME.
    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual(
      expect.arrayContaining([{ reportingManager: 'E-mgr' }, { teamLeadName: 'E-mgr' }]),
    );
    expect(where.id).toEqual({ not: 'actor-1' });
  });

  it('3. someone with no hierarchy links and no department sees nobody', async () => {
    const { service } = rig({
      isHr: false,
      actorEmployeeId: null,
      departmentId: null,
      managedDepartments: [],
    });
    const scope = await service.resolveScope(EMPLOYEE);

    // An empty scope, not an unfiltered one. This is the failure mode that
    // would otherwise hand a plain employee the company roster.
    expect(scope.userIds).toEqual([]);
  });

  it('4. an ordinary employee cannot operate the console', async () => {
    const { service } = rig({
      isHr: false,
      actorEmployeeId: null,
      departmentId: null,
      managedDepartments: [],
    });
    const access = await service.canOperate(EMPLOYEE);

    expect(access.isHr).toBe(false);
    expect(access.hasTeam).toBe(false);
  });

  it('5. a manager naming an employee outside their scope gets nothing, not a leak', async () => {
    const { service } = rig({ isHr: false, reports: [{ id: 'emp-1' }] });

    const out = await service.roster(MANAGER, { businessDate: DATE, employeeId: 'emp-999' });

    expect(out.total).toBe(0);
    expect(out.rows).toEqual([]);
  });

  it('6. a manager cannot read a day detail outside their scope', async () => {
    const { service } = rig({ isHr: false, reports: [{ id: 'emp-1' }] });

    await expect(service.dayDetail(MANAGER, 'emp-999', DATE)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('7. every scoped query filters by user id before reading a row', async () => {
    const { service, prisma } = rig({ isHr: false, reports: [{ id: 'emp-1' }] });

    await service.todaySummary(MANAGER, DATE);

    const attendanceWhere = prisma.dailyAttendance.findMany.mock.calls[0][0].where;
    expect(attendanceWhere.userId).toEqual({ in: ['emp-1'] });
    // The users table has no userId column; scoping it by userId made Prisma throw (500).
    const userWheres = prisma.user.findMany.mock.calls.map((call: any) => call[0].where);
    expect(userWheres.some((where: any) => where.userId !== undefined)).toBe(false);
    expect(userWheres).toContainEqual(expect.objectContaining({ id: { in: ['emp-1'] } }));
  });
});

describe('HC-1 commands are HR-only and explicit', () => {
  it('8. an employee cannot run evaluation', async () => {
    const { service, evaluator } = rig({ isHr: false });

    await expect(service.runEvaluation(EMPLOYEE, { businessDate: DATE })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
  });

  it('9. a manager cannot run evaluation', async () => {
    const { service, evaluator } = rig({ isHr: false });

    await expect(service.runEvaluation(MANAGER, { businessDate: DATE })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
  });

  it('10. an employee cannot finalize', async () => {
    const { service, evaluator } = rig({ isHr: false });

    await expect(service.finalize(EMPLOYEE, 'emp-1', DATE)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(evaluator.finalize).not.toHaveBeenCalled();
  });

  it('11. HR evaluation goes through the existing persistence service', async () => {
    const { service, evaluator } = rig({ isHr: true, employees: [employee('emp-1')] });

    const out = await service.runEvaluation(HR, { businessDate: DATE });

    expect(evaluator.evaluateAndPersist).toHaveBeenCalledWith('emp-1', DATE);
    expect(out.evaluated).toBe(1);
    expect(out.requested).toBe(1);
  });

  it('12. the same run repeated is idempotent and reported as unchanged', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('emp-1')],
      evaluateOutcome: { persisted: false, reason: 'UNCHANGED' },
    });

    const out = await service.runEvaluation(HR, { businessDate: DATE });

    expect(out.evaluated).toBe(0);
    expect(out.unchanged).toBe(1);
  });

  it('13. one employee failing does not abandon the others', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('emp-1'), employee('emp-2'), employee('emp-3')],
      evaluateThrows: { [`emp-2:${DATE}`]: 'MISSING_SHIFT_ASSIGNMENT' },
    });

    const out = await service.runEvaluation(HR, { businessDate: DATE });

    expect(out.evaluated).toBe(2);
    expect(out.failed).toEqual([
      { userId: 'emp-2', businessDate: DATE, error: 'MISSING_SHIFT_ASSIGNMENT' },
    ]);
  });

  it('14. range bounds are enforced', async () => {
    const { service } = rig({ isHr: true });

    await expect(
      service.runEvaluation(HR, { startDate: '2026-01-01', endDate: '2026-12-31' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.runEvaluation(HR, { startDate: '2026-08-20', endDate: '2026-08-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('15. a batch too large is refused before any evaluation runs', async () => {
    const many = Array.from({ length: 200 }, (_, i) => employee(`emp-${i}`));
    const { service, evaluator } = rig({ isHr: true, employees: many });

    await expect(
      service.runEvaluation(HR, { startDate: '2026-08-01', endDate: '2026-08-31' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
  });

  it('16. an evaluation run is audited with counts only', async () => {
    const { service, audit } = rig({ isHr: true, employees: [employee('emp-1')] });

    await service.runEvaluation(HR, { businessDate: DATE });

    const entry = audit.find((e) => e.action === 'ATTENDANCE_EVALUATION_RUN');
    expect(entry).toBeDefined();
    expect(entry.metadata).toMatchObject({ from: DATE, to: DATE, employees: 1, evaluated: 1 });
    // No evidence, no coordinates, no photo keys reach the event stream.
    const serialised = JSON.stringify(entry);
    expect(serialised).not.toContain('latitude');
    expect(serialised).not.toContain('photo');
    expect(serialised).not.toContain('cloudinary');
  });

  it('17. HR finalization delegates to the existing finalize service', async () => {
    const { service, evaluator, audit } = rig({ isHr: true });

    const out = await service.finalize(HR, 'emp-1', DATE);

    expect(evaluator.finalize).toHaveBeenCalledWith('emp-1', DATE);
    expect(out.finalized).toBe(true);
    expect(audit.find((e) => e.action === 'ATTENDANCE_FINALIZED')).toBeDefined();
  });

  it('18. a day that needs review is not finalized, and not audited as if it were', async () => {
    const { service, audit } = rig({
      isHr: true,
      finalizeOutcome: { finalized: false, reason: 'NEEDS_REVIEW' },
    });

    const out = await service.finalize(HR, 'emp-1', DATE);

    expect(out.finalized).toBe(false);
    expect(out.reason).toBe('NEEDS_REVIEW');
    expect(audit.find((e) => e.action === 'ATTENDANCE_FINALIZED')).toBeUndefined();
  });

  it('19. no GET route can evaluate or finalize', async () => {
    const { reports, service, evaluator } = rig({ isHr: true, records: [record('emp-1')] });
    const controller = new AttendanceConsoleController(service, {} as any, {} as any, reports);

    await controller.access(HR);
    await controller.summary(HR, DATE);
    await controller.roster(HR, DATE);
    await controller.reviewQueue(HR, DATE, DATE);
    await controller.register(HR, '2026-08');
    await controller.detail(HR, 'emp-1', DATE);

    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
    expect(evaluator.finalize).not.toHaveBeenCalled();
  });

  it('20. reading never writes', async () => {
    const { reports, service, prisma } = rig({ isHr: true, records: [record('emp-1')] });

    await service.todaySummary(HR, DATE);
    await service.roster(HR, { businessDate: DATE });
    await reports.register(HR, { month: '2026-08' });
    await service.dayDetail(HR, 'emp-1', DATE);
    await service.reviewQueue(HR, { from: DATE, to: DATE });

    expect(prisma.dailyAttendance.upsert).not.toHaveBeenCalled();
    expect(prisma.dailyAttendance.update).not.toHaveBeenCalled();
    expect(prisma.attendancePunchEvidence.update).not.toHaveBeenCalled();
    expect(prisma.workSession.update).not.toHaveBeenCalled();
    expect(prisma.leaveRequest.update).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('HC-1 summary counts stored facts, never recalculates', () => {
  it('21. each status is counted once, from the stored classification', async () => {
    const { service, evaluator } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2'), employee('e3'), employee('e4')],
      records: [
        record('e1', { status: 'PRESENT' }),
        record('e2', { status: 'LEAVE' }),
        record('e3', { status: 'HOLIDAY' }),
        record('e4', { status: 'WEEKLY_OFF' }),
      ],
    });

    const s = await service.todaySummary(HR, DATE);

    expect(s.present).toBe(1);
    expect(s.leave).toBe(1);
    expect(s.holiday).toBe(1);
    expect(s.weeklyOff).toBe(1);
    expect(s.notEvaluated).toBe(0);
    // The console has no evaluator of its own to reach for.
    expect(evaluator.evaluate).not.toHaveBeenCalled();
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
  });

  it('22. a missing row is NOT_EVALUATED and is never counted as absence', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2'), employee('e3')],
      records: [record('e1')],
    });

    const s = await service.todaySummary(HR, DATE);

    expect(s.expectedEmployees).toBe(3);
    expect(s.notEvaluated).toBe(2);
    // The decisive assertion: unknown days do not silently become absences.
    expect(s.absent).toBe(0);
  });

  it('23. review is separated from every attendance status', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2')],
      records: [
        record('e1', { status: 'PRESENT', evaluationState: 'CALCULATED' }),
        record('e2', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW' }),
      ],
    });

    const s = await service.todaySummary(HR, DATE);

    expect(s.needsReview).toBe(1);
    expect(s.present).toBe(1);
    expect(s.absent).toBe(0);
  });

  it('24. exception counts come from the stored flags', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2')],
      regularizationCount: 3,
      records: [
        record('e1', { exceptionFlags: ['LOCATION_OUTSIDE_GEOFENCE', 'MISSING_PUNCH_OUT'] }),
        record('e2', { exceptionFlags: ['PARTIALLY_FUNDED_LEAVE'] }),
      ],
    });

    const s = await service.todaySummary(HR, DATE);

    expect(s.exceptions.outsideGeofence).toBe(1);
    expect(s.exceptions.missingPunchOut).toBe(1);
    expect(s.exceptions.partialLeaveFunding).toBe(1);
    expect(s.exceptions.regularizationPending).toBe(3);
  });

  it('25. a count the console cannot compute is reported unavailable, never as zero', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2')],
      records: [record('e1')],
    });

    const s = await service.todaySummary(HR, DATE);

    // A blocked context produces no DailyAttendance row, so this genuinely
    // cannot be counted here. Zero would read to HR as "nobody is blocked";
    // null reads as "not worked out yet", which is the truth.
    expect(s.exceptions.configurationBlocked).toBeNull();
    expect(s.exceptions.configurationBlocked).not.toBe(0);

    // The counts that ARE derivable from stored rows stay numeric, so the null
    // is a deliberate signal rather than a broken summary.
    expect(typeof s.exceptions.missingPunch).toBe('number');
    expect(typeof s.notEvaluated).toBe('number');
  });

  it('25b. once a processing run has happened, the blocked count is real', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2')],
      records: [record('e1')],
      blockedFromLastRun: [
        { userId: 'e2', blockingReasons: ['MISSING_SHIFT_ASSIGNMENT'] },
      ],
    });

    const s = await service.todaySummary(HR, DATE);
    expect(s.exceptions.configurationBlocked).toBe(1);
  });

  it('25c. a manager never sees blocked employees outside their scope', async () => {
    const { service } = rig({
      isHr: false,
      reports: [{ id: 'emp-1' }],
      employees: [employee('emp-1')],
      blockedFromLastRun: [
        { userId: 'emp-1', blockingReasons: ['MISSING_SHIFT_ASSIGNMENT'] },
        { userId: 'someone-else', blockingReasons: ['MISSING_SHIFT_ASSIGNMENT'] },
      ],
    });

    const s = await service.todaySummary(MANAGER, DATE);
    // Only their own report counts; the company-wide run is not a leak.
    expect(s.exceptions.configurationBlocked).toBe(1);
  });

  it('25. an invalid date is refused rather than silently defaulted', async () => {
    const { service } = rig({ isHr: true });
    await expect(service.todaySummary(HR, '20-08-2026')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('HC-1 roster and register report stored results', () => {
  it('26. an employee with no record is shown as NOT_EVALUATED with a null status', async () => {
    const { service } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2')],
      records: [record('e1')],
    });

    const out = await service.roster(HR, { businessDate: DATE });

    const missing = out.rows.find((r) => r.employee.id === 'e2')!;
    expect(missing.status).toBeNull();
    expect(missing.evaluationState).toBe('NOT_EVALUATED');
    expect(missing.workedMinutes).toBeNull();
  });

  it('27. the monthly register counts stored classifications and never re-runs the evaluator', async () => {
    const { reports, evaluator } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03', '2026-08-04', '2026-08-05'],
      records: [
        on('e1', '2026-08-03', { status: 'PRESENT' }),
        on('e1', '2026-08-04', { status: 'LEAVE' }),
        on('e1', '2026-08-05', { status: 'HALF_DAY' }),
        // A Sunday. Stored, and correctly outside every register figure.
        on('e1', '2026-08-02', { status: 'WEEKLY_OFF' }),
      ],
    });

    const out = await reports.register(HR, { month: '2026-08' });
    const row = out.employees[0];

    expect(row.daysPresent).toBe(1);
    expect(row.halfDays).toBe(1);
    expect(row.daysAbsent).toBe(0);
    expect(row.leaveDays).toBe(1);
    expect(evaluator.evaluate).not.toHaveBeenCalled();
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
  });

  it('28. a working day nobody evaluated is reported, never counted as absence', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03', '2026-08-04', '2026-08-05'],
      records: [on('e1', '2026-08-03', { status: 'PRESENT' })],
    });

    const out = await reports.register(HR, { month: '2026-08' });
    const row = out.employees[0];

    // Not evaluated is unresolved: counted, shown, and never an absence.
    expect(row.unresolvedDays).toBe(2);
    expect(row.daysAbsent).toBe(0);
    expect(row.attendanceCompletionPercentage).toBeNull();
    expect(row.provisional).toBe(true);
  });

  it('28b. a full-day absence is counted from the stored classification', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03', '2026-08-04'],
      records: [
        on('e1', '2026-08-03', { status: 'PRESENT' }),
        on('e1', '2026-08-04', { status: 'ABSENT' }),
      ],
    });

    const out = await reports.register(HR, { month: '2026-08' });
    expect(out.employees[0].daysAbsent).toBe(1);
  });

  it('29. a half day weighs half and a full day weighs one', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: [
        '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07',
        '2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14',
      ],
      records: [
        ...['03', '04', '05', '06', '07', '10', '11', '12'].map((d) =>
          on('e1', `2026-08-${d}`, { status: 'PRESENT' }),
        ),
        on('e1', '2026-08-13', { status: 'HALF_DAY' }),
        on('e1', '2026-08-14', { status: 'HALF_DAY' }),
      ],
    });

    const out = await reports.register(HR, { month: '2026-08' });

    // The brief's worked example: 8 full + 2 half over 10 eligible days = 90%.
    expect(out.employees[0].eligibleWorkingDays).toBe(10);
    expect(out.employees[0].attendanceCompletionPercentage).toBe(90);
  });

  it('29b. approved full-day leave leaves the denominator instead of counting against the employee', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06'],
      records: [
        on('e1', '2026-08-03', { status: 'PRESENT' }),
        on('e1', '2026-08-04', { status: 'PRESENT' }),
        on('e1', '2026-08-05', { status: 'PRESENT' }),
        on('e1', '2026-08-06', { status: 'LEAVE' }),
      ],
    });

    const out = await reports.register(HR, { month: '2026-08' });

    // 4 working days, 1 on sanctioned leave: measured against 3, and attended
    // all 3. Counting the leave day as a miss would report 75%.
    expect(out.employees[0].eligibleWorkingDays).toBe(3);
    expect(out.employees[0].attendanceCompletionPercentage).toBe(100);
  });

  it('30. an employee with no eligible working day has no percentage rather than zero', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: [],
      records: [],
    });

    const out = await reports.register(HR, { month: '2026-08' });

    // 0% would read as "never attended". Null reads as "we do not know yet".
    expect(out.employees[0].attendanceCompletionPercentage).toBeNull();
    expect(out.employees[0].eligibleWorkingDays).toBe(0);
  });

  it('30b. working days is the whole month; the percentage is measured on elapsed days only', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      // Twenty-two scheduled working days in the month, but the caller has
      // asked only as far as the 3rd.
      workingDates: Array.from({ length: 22 }, (_, i) =>
        `2026-08-${String(i + 3).padStart(2, '0')}`,
      ),
      records: [
        on('e1', '2026-08-03', { status: 'PRESENT' }),
        on('e1', '2026-08-04', { status: 'PRESENT' }),
      ],
    });

    // Today is 4 August: two working days have elapsed.
    const out = await atInstant('2026-08-04T12:00:00+05:30', () => reports.register(HR, { month: '2026-08' }));

    expect(out.workingDays).toBe(22);
    expect(out.elapsedWorkingDays).toBe(2);
    // Not 2/22 = 9%. The rest of the month has not happened.
    expect(out.employees[0].attendanceCompletionPercentage).toBe(100);
    expect(out.employees[0].daysAbsent).toBe(0);
  });

  it('30c. a stored day outside the elapsed working days never reaches the register', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03'],
      records: [
        on('e1', '2026-08-03', { status: 'PRESENT' }),
        // A stray row on a day the register does not cover. It must not be
        // able to put a fabricated absence against a real name.
        on('e1', '2026-08-20', { status: 'ABSENT' }),
      ],
    });

    const out = await reports.register(HR, { month: '2026-08' });
    expect(out.employees[0].daysAbsent).toBe(0);
    expect(out.employees[0].daysPresent).toBe(1);
    // Held for review rather than silently dropped or charged.
    expect(out.employees[0].unresolvedDays).toBe(1);
  });

  it('30d. late punch-ins use the evaluator policy result, not a hard-coded clock', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2')],
      workingDates: ['2026-08-03'],
      records: [
        on('e1', '2026-08-03', { punchInAt: ist('2026-08-03', '10:30:00'), lateMinutes: 0 }),
        on('e2', '2026-08-03', { punchInAt: ist('2026-08-03', '10:30:01'), lateMinutes: 1 }),
      ],
    });

    const out = await reports.register(HR, { month: '2026-08' });

    // The evaluator already resolved each employee's assigned shift and grace
    // period. The register consumes that answer instead of inventing one.
    expect(out.employees.find((e: any) => e.userId === 'e1')!.latePunchIns).toBe(0);
    expect(out.employees.find((e: any) => e.userId === 'e2')!.latePunchIns).toBe(1);
  });

  it('30e. a policy-exempted late arrival remains visible in the late-punch count', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03'],
      records: [on('e1', '2026-08-03', {
        status: 'LATE_EXEMPTED',
        punchInAt: ist('2026-08-03', '11:00:00'),
        lateMinutes: 30,
      })],
    });

    const out = await reports.register(HR, { month: '2026-08' });
    expect(out.employees[0].latePunchIns).toBe(1);
  });

  it('30f. a day with no punch in is never late', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03'],
      records: [on('e1', '2026-08-03', { status: 'ABSENT', punchInAt: null })],
    });

    const out = await reports.register(HR, { month: '2026-08' });
    expect(out.employees[0].latePunchIns).toBe(0);
  });

  it('30f2. missing and review-pending days suppress attendance percentage', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1')],
      workingDates: ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06'],
      records: [
        on('e1', '2026-08-03', { status: 'PRESENT', evaluationState: 'FINALIZED' }),
        on('e1', '2026-08-04', { status: 'HALF_DAY', evaluationState: 'FINALIZED' }),
        on('e1', '2026-08-05', { status: 'ABSENT', evaluationState: 'NEEDS_REVIEW' }),
        // 6 August deliberately has no stored row.
      ],
    });

    const out = await reports.register(HR, { month: '2026-08' });
    const row = out.employees[0];

    expect(row.daysPresent).toBe(1);
    expect(row.halfDays).toBe(1);
    expect(row.daysAbsent).toBe(0);
    // One NEEDS_REVIEW day plus one day with no stored row.
    expect(row.unresolvedDays).toBe(2);
    expect(row.provisional).toBe(true);
    expect(row.eligibleWorkingDays).toBe(2);
    // A partial set of facts must not look like a complete 75% score.
    expect(row.attendanceCompletionPercentage).toBeNull();
  });

  it('30g. leave balance comes from the leave service, and one failure does not blank the register', async () => {
    const { reports, leaveBalance } = rig({
      isHr: true,
      employees: [employee('e1'), employee('e2')],
      workingDates: ['2026-08-03'],
      records: [],
      leaveBalances: { e1: 7 },
      leaveBalanceThrows: ['e2'],
    });

    const out = await reports.register(HR, { month: '2026-08' });

    expect(leaveBalance.getLeaveBalance).toHaveBeenCalledWith('e1', 2026);
    expect(out.employees.find((e: any) => e.userId === 'e1')!.leaveBalance).toBe(7);
    // Unknown, not zero, and the other 33 employees still have a register.
    expect(out.employees.find((e: any) => e.userId === 'e2')!.leaveBalance).toBeNull();
    expect(out.employees).toHaveLength(2);
  });

  it('30h. the export renders the same result the screen was showing', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1', 'Anil Sampleson')],
      workingDates: ['2026-08-03', '2026-08-04'],
      records: [
        on('e1', '2026-08-03', { status: 'PRESENT' }),
        on('e1', '2026-08-04', { status: 'ABSENT' }),
      ],
      leaveBalances: { e1: 7 },
    });

    const filters = { month: '2026-08' };
    const onScreen = await reports.register(HR, filters);
    const csv = (await reports.exportLegacyRegisterCsv(HR, filters)).buffer.toString('utf8');

    const row = onScreen.employees[0];
    expect(row.daysPresent).toBe(1);
    expect(row.daysAbsent).toBe(1);

    // The same numbers, in the same order, in the file HR sends on.
    expect(csv).toContain(
      `Anil Sampleson,${row.daysPresent},${row.daysAbsent},${row.halfDays},${row.leaveBalance},${row.latePunchIns},50.00%`,
    );
  });

  it('30i. the file is named for the month, in both formats', async () => {
    const { reports } = rig({ isHr: true, workingDates: [], records: [] });
    const filters = { month: '2026-08' };

    expect((await reports.exportLegacyRegisterCsv(HR, filters)).filename).toBe(
      'Attendance_Register_August_2026.csv',
    );
    const xlsx = await reports.export(HR, filters, 'xlsx');
    expect(xlsx.filename).toBe('Attendance_Report_August_2026.xlsx');
    const zip = await reports.export(HR, filters, 'zip');
    expect(zip.filename).toBe('Attendance_Report_August_2026_CSV.zip');
    // A real XLSX is a ZIP; anything else means the workbook did not render.
    expect(xlsx.buffer.subarray(0, 2).toString('latin1')).toBe('PK');
  });

  it('30j. an export can never reach further than the screen it came from', async () => {
    // An ordinary employee: no reports, no managed department, no HR flag.
    const { reports, prisma } = rig({
      isHr: false,
      actorEmployeeId: null,
      departmentId: null,
      managedDepartments: [],
      employees: [employee('e1'), employee('e2')],
      workingDates: ['2026-08-03'],
      records: [on('e1', '2026-08-03', { status: 'PRESENT' })],
    });

    const csv = (
      await reports.exportLegacyRegisterCsv(EMPLOYEE, { month: '2026-08' })
    ).buffer.toString('utf8');

    // The header and nothing else. Scope is resolved before a row is read, so
    // the export cannot become a company-wide leak just by existing.
    expect(csv.split(/\r?\n/).filter(Boolean)).toHaveLength(1);
    expect(csv).not.toContain('e1');
  });

  it('30k. a manager exports their own reports, not the company', async () => {
    const { reports, prisma } = rig({
      isHr: false,
      reports: [{ id: 'emp-1' }],
      employees: [employee('emp-1')],
      workingDates: ['2026-08-03'],
      records: [on('emp-1', '2026-08-03', { status: 'PRESENT' })],
    });

    await reports.export(MANAGER, { month: '2026-08' }, 'xlsx');

    // Narrowed by id before any attendance row is read.
    const where = prisma.user.findMany.mock.calls.at(-1)[0].where;
    expect(where.id).toEqual({ in: ['emp-1'] });
  });

  it('30l. the leave balance is asked for a FINANCIAL year, not a calendar year', async () => {
    // Leave runs April to March. Nine months of the year the calendar year and
    // the financial-year start year are the same number, which is exactly why
    // reading the year off the date string survives casual testing and then
    // reports the wrong entitlement every January.
    const cases: Array<[string, number, string]> = [
      // register month     FY start   why
      ['2026-09', 2026, 'September 2026 sits in FY 2026-27'],
      ['2026-04', 2026, 'April opens FY 2026-27'],
      ['2026-12', 2026, 'December is still FY 2026-27'],
      ['2027-01', 2026, 'January belongs to the FY that began the previous April'],
      ['2027-03', 2026, 'March closes FY 2026-27'],
      ['2027-04', 2027, 'April opens the next one'],
    ];

    for (const [month, expected, because] of cases) {
      const { reports, leaveBalance } = rig({
        isHr: true,
        employees: [employee('e1')],
        workingDates: [],
        records: [],
      });

      await atInstant('2027-05-15T12:00:00+05:30', () => reports.register(HR, { month }));

      const [, yearArg] = leaveBalance.getLeaveBalance.mock.calls[0];
      expect([month, yearArg, because]).toEqual([month, expected, because]);
    }
  });

  it('30m. the register states which financial year the balance covers', async () => {
    const { reports } = rig({ isHr: true, workingDates: [], records: [] });

    // A number nobody can check without knowing its period is not a fact.
    const march = await atInstant('2027-05-15T12:00:00+05:30', () => reports.register(HR, { month: '2027-03' }));
    expect(march.leaveBalanceFinancialYear).toBe('2026-2027');

    const april = await atInstant('2027-05-15T12:00:00+05:30', () => reports.register(HR, { month: '2027-04' }));
    expect(april.leaveBalanceFinancialYear).toBe('2027-2028');
  });

  it('30n. the exported file carries the same balance as the screen', async () => {
    const { reports } = rig({
      isHr: true,
      employees: [employee('e1', 'Anil Sampleson')],
      workingDates: [],
      records: [],
      leaveBalances: { e1: 7 },
    });

    // March: the month where a calendar-year read would show next year's
    // entitlement. Screen and file must agree, and both must be FY 2026-27.
    const filters = { from: '2027-03-01', to: '2027-03-31' };
    const [screen, csv] = await atInstant('2027-05-15T12:00:00+05:30', async () => [
      await reports.register(HR, filters),
      (await reports.exportLegacyRegisterCsv(HR, filters)).buffer.toString('utf8'),
    ] as const);

    expect(screen.employees[0].leaveBalance).toBe(7);
    expect(csv).toContain('Anil Sampleson,0,0,0,7,0,—');
  });

  it('31. the register is exactly one whole, started month', async () => {
    const { reports } = rig({ isHr: true });
    await expect(
      reports.register(HR, { from: '2026-01-01', to: '2026-12-31' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      reports.register(HR, { from: '2026-08-01', to: '2026-08-05' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(reports.register(HR, { month: '2026-13' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      atInstant('2026-08-04T12:00:00+05:30', () => reports.register(HR, { month: '2026-09' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('HC-1 detail exposes facts, not evidence payloads', () => {
  it('32. the day detail never returns photo keys, hashes or coordinates', async () => {
    const { service, prisma } = rig({ isHr: true, records: [record('emp-1')] });
    prisma.attendancePunchEvidence.findMany.mockResolvedValue([
      {
        id: 'ev-1', type: 'PUNCH_IN', serverOccurredAt: new Date(),
        locationVerification: 'VERIFIED', photoVerification: 'CAPTURED',
        accuracyMeters: 12,
        // Present on the row, and deliberately not forwarded.
        photoObjectKey: 'cloudinary:authenticated:image:x:jpg',
        photoHash: 'a'.repeat(64), latitude: 18.5204, longitude: 73.8567,
      },
    ]);

    const detail = await service.dayDetail(HR, 'emp-1', DATE);
    const serialised = JSON.stringify(detail);

    expect(serialised).not.toContain('cloudinary');
    expect(serialised).not.toContain('a'.repeat(64));
    expect(serialised).not.toContain('18.5204');
    expect(detail.punchEvidence[0]).toMatchObject({
      locationVerification: 'VERIFIED',
      photoCaptured: true,
    });
  });

  it('33. the detail reports presence span and effective work as separate numbers', async () => {
    const { service, prisma } = rig({ isHr: true });
    prisma.dailyAttendance.findUnique.mockResolvedValue(
      record('emp-1', {
        punchInAt: new Date(`${DATE}T04:30:00.000Z`), // 10:00 IST
        punchOutAt: new Date(`${DATE}T14:00:00.000Z`), // 19:30 IST
        workedMinutes: 540, breakMinutes: 30,
      }),
    );

    const detail = await service.dayDetail(HR, 'emp-1', DATE);

    expect(detail.official!.presenceSpanMinutes).toBe(570);
    expect(detail.official!.effectiveWorkMinutes).toBe(540);
    expect(detail.official!.breakMinutes).toBe(30);
  });

  it('34. the detail carries the provenance needed to explain the result', async () => {
    const { service, prisma } = rig({ isHr: true });
    prisma.dailyAttendance.findUnique.mockResolvedValue(
      record('emp-1', {
        attendancePolicyId: 'ap-1', attendancePolicyVersion: 3,
        shiftPolicyId: 'shift-1', shiftPolicyVersion: 2,
        resolverVersion: 1, evaluatorVersion: 1, workSessionIds: ['ws-1'],
      }),
    );

    const detail = await service.dayDetail(HR, 'emp-1', DATE);

    expect(detail.official!.provenance).toMatchObject({
      attendancePolicyVersion: 3,
      shiftPolicyVersion: 2,
      evaluatorVersion: 1,
      workSessionIds: ['ws-1'],
    });
  });

  it('35. an employee can always read their own day', async () => {
    const { service } = rig({ isHr: false, reports: [] });

    // Scope is empty, but the subject is the caller.
    await expect(service.dayDetail({ id: 'emp-1' }, 'emp-1', DATE)).resolves.toBeDefined();
  });
});

describe('HC-1 review queue links back to existing sources', () => {
  it('36. queue items name the record they came from', async () => {
    const { service } = rig({
      isHr: true,
      records: [record('e1', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW' })],
      regularizations: [
        {
          id: 'reg-1', userId: 'e1', date: dateOnly, status: 'PENDING',
          requestType: 'MISSING_PUNCH', reason: 'Browser crashed',
          user: { id: 'e1', name: 'E One', email: 'e1@x.com' },
        },
      ],
    });

    const queue = await service.reviewQueue(HR, { from: DATE, to: DATE });

    expect(queue.attendance[0]).toMatchObject({
      source: 'DAILY_ATTENDANCE',
      id: 'da-e1',
      businessDate: DATE,
      status: 'MISSING_PUNCH',
    });
    expect(queue.regularizations[0]).toMatchObject({
      source: 'REGULARIZATION',
      id: 'reg-1',
      stage: 'PENDING',
    });
  });

  it('37. the queue is scoped like everything else', async () => {
    const { service, prisma } = rig({ isHr: false, reports: [{ id: 'emp-1' }] });

    await service.reviewQueue(MANAGER, { from: DATE, to: DATE });

    expect(prisma.dailyAttendance.findMany.mock.calls[0][0].where.userId).toEqual({
      in: ['emp-1'],
    });
    expect(prisma.attendanceRegularization.findMany.mock.calls[0][0].where.userId).toEqual({
      in: ['emp-1'],
    });
  });

  it('38. the console controller exposes exactly its attendance write routes plus the Phase 3 HR review commands', () => {
    const surface = Object.getOwnPropertyNames(AttendanceConsoleController.prototype).sort();
    expect(surface).toEqual([
      'access',
      'constructor',
      // Phase 3, HR/Admin only, each audited: correct an LWP decision with a
      // reason, record a reported absence, resolve a punch-review item. None
      // edits punch evidence; the LWP correction re-evaluates through the
      // ordinary evaluator.
      'correctUnreportedAbsence',
      'detail',
      // A read: one employee's rows of the same monthly report, for the
      // register's daily view.
      'employeeDays',
      'evaluate',
      // Phase 3: device sheet as CSV, a read of the same register result.
      'exportDevicesCsv',
      // Both exports are GETs that render what monthlyRegister() returned.
      // They read; they decide nothing.
      'exportRegisterCsv',
      'exportRegisterXlsx',
      'exportRegisterZip',
      'finalize',
      'punchReviews',
      'recordAbsenceReport',
      'register',
      'resolvePunchReview',
      'reviewQueue',
      'roster',
      'summary',
      'unreportedAbsence',
    ]);
  });
});


/**
 * WHO CAN READ THE MONTHLY REGISTER, AND HOW WIDE
 *
 * The REAL AccessPolicyService is used here, not the rig's stub. A mocked
 * access policy can only confirm that the console asks it a question; it can
 * never reveal what the answer actually is, and the answer is the whole point
 * of an authorization audit.
 *
 * The register carries leave balances and downloads as a file, so its scope is
 * more sensitive than the day roster that shares the same resolver.
 */
describe('HC-1 register authorization, measured against the real access policy', () => {
  const ROSTER = [
    { id: 'colleague-1' },
    { id: 'colleague-2' },
  ];

  function rigWithRealPolicy(actor: {
    role: string;
    isHR?: boolean;
    departmentId?: string | null;
    employeeId?: string | null;
  }) {
    const prisma: any = {
      managerDeptAccess: { findMany: jest.fn().mockResolvedValue([]) },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'actor-1',
          employeeId: actor.employeeId ?? null,
          departmentId: actor.departmentId ?? null,
          role: { name: actor.role },
        }),
        findMany: jest.fn((args: any) => {
          if (args?.where?.OR && args?.where?.isSystemAccount === undefined) return Promise.resolve(ROSTER);
          const ids: string[] | undefined = args?.where?.id?.in;
          const everyone = [employee('colleague-1'), employee('colleague-2')];
          return Promise.resolve(ids ? everyone.filter((e) => ids.includes(e.id)) : everyone);
        }),
        count: jest.fn().mockResolvedValue(2),
      },
      dailyAttendance: { findMany: jest.fn().mockResolvedValue([]) },
      attendanceRegularization: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      attendancePunchEvidence: { findMany: jest.fn().mockResolvedValue([]) },
      workSession: { findMany: jest.fn().mockResolvedValue([]) },
      leaveRequest: { findMany: jest.fn().mockResolvedValue([]) },
      employeeAttendanceProfile: { findMany: jest.fn().mockResolvedValue([]) },
      compOffCredit: { findMany: jest.fn().mockResolvedValue([]) },
    };
    prisma.$transaction = jest.fn((fn: any) => fn(prisma));

    const calendar: any = {
      classifyMonth: jest.fn().mockResolvedValue({
        month: '2026-09',
        workingDays: 22,
        sources: { holidayCalendar: 'COMPANY_DEFAULT', weeklyOffPolicy: 'COMPANY_DEFAULT' },
        days: [],
      }),
    };

    const service = new AttendanceConsoleService(
      prisma,
      tvaOf(),
      new AccessPolicyService(prisma),
      { isApproverFor: jest.fn().mockResolvedValue(true) } as any,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      { evaluate: jest.fn(), evaluateAndPersist: jest.fn(), finalize: jest.fn() } as any,
      { blockedFromLastRun: jest.fn().mockResolvedValue(null) } as any,
      calendar,
      { getLeaveBalance: jest.fn().mockResolvedValue({ balance: 5 }) } as any,
    );

    const reports = new MonthlyAttendanceReportService(
      prisma,
      tvaOf(),
      service,
      calendar,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      new AccessPolicyService(prisma),
    );

    return { service, reports, actorUser: { id: 'actor-1', isHR: actor.isHR === true, role: { name: actor.role } } };
  }

  const scopeOf = async (actor: any) => {
    const { service, actorUser } = rigWithRealPolicy(actor);
    return service.resolveScope(actorUser);
  };

  it('39. HR authority reads the whole company', async () => {
    const scope = await scopeOf({ role: 'EMPLOYEE', isHR: true, departmentId: 'dept-hr' });
    expect(scope.isHr).toBe(true);
    // null is unrestricted: no id filter is applied at all.
    expect(scope.userIds).toBeNull();
  });

  it('40. ADMIN and SUPER_ADMIN read the whole company', async () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      const scope = await scopeOf({ role, departmentId: 'dept-ops' });
      expect([role, scope.isHr, scope.userIds]).toEqual([role, true, null]);
    }
  });

  it('41. no ordinary role is ever company-wide', async () => {
    for (const role of ['MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN']) {
      const scope = await scopeOf({ role, departmentId: 'dept-ops' });
      expect([role, scope.isHr]).toEqual([role, false]);
      // An explicit id list, never the unrestricted null.
      expect(Array.isArray(scope.userIds)).toBe(true);
    }
  });

  it('42. an account with no department and no reports resolves to nothing', async () => {
    const scope = await scopeOf({ role: 'EMPLOYEE', departmentId: null, employeeId: null });
    expect(scope.userIds).toEqual([]);
  });

  /**
   * THE EXPOSURE THIS SUITE WAS WRITTEN TO FIND, NOW CLOSED.
   *
   * managedDepartmentIds() ends in a fallback returning the caller's OWN
   * department, reached by every role below TEAM_LEAD. resolveScope() read that
   * as "departments this person manages", so an ordinary EMPLOYEE or INTERN
   * with a department resolved to every active colleague in it -- and this
   * console hands out attendance, leave balances and a downloadable file.
   *
   * The shared policy is deliberately untouched; it is reused by tickets, leave
   * and users. The console gates on role first, so the fallback is never
   * reached from here.
   */
  it('43. an ordinary employee is refused, not handed their department', async () => {
    const { service, actorUser } = rigWithRealPolicy({
      role: 'EMPLOYEE',
      departmentId: 'dept-ops',
      employeeId: null,
    });

    const scope = await service.resolveScope(actorUser);
    expect(scope.eligible).toBe(false);
    expect(scope.userIds).toEqual([]);

    // And the screen never appears, so nobody has to discover the refusal.
    expect(await service.canOperate(actorUser)).toEqual({ isHr: false, hasTeam: false });
  });

  it('44. every console read refuses an employee, including both exports', async () => {
    const { reports, service, actorUser } = rigWithRealPolicy({
      role: 'EMPLOYEE',
      departmentId: 'dept-ops',
      employeeId: null,
    });
    const filters = { from: '2026-09-01', to: '2026-09-30' };

    // Daily Review, the register and both files answer with one policy. An
    // empty register would look to an employee like a working feature with no
    // data, which is not what happened.
    await expect(service.todaySummary(actorUser, '2026-09-01')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.roster(actorUser, { businessDate: '2026-09-01' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(reports.register(actorUser, filters)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(reports.export(actorUser, filters, 'xlsx')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(reports.exportLegacyRegisterCsv(actorUser, filters)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.dayDetail(actorUser, 'colleague-1', '2026-09-01')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reviewQueue(actorUser, {})).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('44b. canOperate defends itself if a scope ever arrives inconsistent', async () => {
    const { service, actorUser } = rigWithRealPolicy({ role: 'EMPLOYEE', departmentId: 'dept-ops' });

    // resolveScope() never produces this today: an ineligible actor always has
    // an empty population. The eligible check in canOperate() is defence in
    // depth against that invariant being broken later, and a defence nothing
    // exercises is decoration -- so it is exercised.
    jest
      .spyOn(service, 'resolveScope')
      .mockResolvedValue({ userIds: ['colleague-1'], isHr: false, eligible: false });

    expect(await service.canOperate(actorUser)).toEqual({ isHr: false, hasTeam: false });
  });

  it('45. an intern is refused exactly as an employee is', async () => {
    const { reports, service, actorUser } = rigWithRealPolicy({
      role: 'INTERN',
      departmentId: 'dept-ops',
      employeeId: null,
    });
    const filters = { from: '2026-09-01', to: '2026-09-30' };

    expect(await service.canOperate(actorUser)).toEqual({ isHr: false, hasTeam: false });
    await expect(reports.register(actorUser, filters)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(reports.export(actorUser, filters, 'xlsx')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(reports.exportLegacyRegisterCsv(actorUser, filters)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('46. a department is not management authority, even with reporting links absent', async () => {
    // The precise shape of the old hole: a department, no reports, no grant.
    for (const role of ['EMPLOYEE', 'INTERN']) {
      const { service, actorUser } = rigWithRealPolicy({ role, departmentId: 'dept-ops' });
      const scope = await service.resolveScope(actorUser);
      expect([role, scope.eligible, scope.userIds]).toEqual([role, false, []]);
    }
  });

  it('47. a role the ladder has not heard of is refused by default, not admitted', async () => {
    const { service, actorUser } = rigWithRealPolicy({
      role: 'CONTRACTOR',
      departmentId: 'dept-ops',
    });
    const scope = await service.resolveScope(actorUser);
    expect(scope.eligible).toBe(false);
  });

  it('48. a manager keeps their legitimate scope, and only that', async () => {
    const { service, actorUser } = rigWithRealPolicy({
      role: 'MANAGER',
      departmentId: 'dept-ops',
      employeeId: 'E-mgr',
    });

    const scope = await service.resolveScope(actorUser);
    expect(scope.eligible).toBe(true);
    expect(scope.isHr).toBe(false);
    // An explicit id list, never the unrestricted null.
    expect(scope.userIds).toEqual(['colleague-1', 'colleague-2']);
  });

  it('49. a team lead keeps their legitimate scope, and only that', async () => {
    const { service, actorUser } = rigWithRealPolicy({
      role: 'TEAM_LEAD',
      departmentId: 'dept-ops',
      employeeId: 'E-tl',
    });

    const scope = await service.resolveScope(actorUser);
    expect(scope.eligible).toBe(true);
    expect(scope.isHr).toBe(false);
    expect(scope.userIds).toEqual(['colleague-1', 'colleague-2']);
  });

  it('50. a manager with nobody yet is permitted and empty, not refused', async () => {
    // Permission and population are different questions. Collapsing them would
    // tell a real manager they have no authority because their team is new.
    const { reports, service, actorUser } = rigWithRealPolicy({
      role: 'MANAGER',
      departmentId: null,
      employeeId: null,
    });

    const scope = await service.resolveScope(actorUser);
    expect(scope.eligible).toBe(true);
    expect(scope.userIds).toEqual([]);

    const out = await reports.register(actorUser, { month: '2026-09' });
    expect(out.employees).toEqual([]);
    expect(await service.canOperate(actorUser)).toEqual({ isHr: false, hasTeam: false });
  });

  it('51. the export population equals the on-screen population for every allowed role', async () => {
    for (const actor of [
      { role: 'EMPLOYEE', isHR: true, departmentId: 'dept-hr' },
      { role: 'ADMIN', departmentId: 'dept-ops' },
      { role: 'SUPER_ADMIN', departmentId: 'dept-ops' },
      { role: 'MANAGER', departmentId: 'dept-ops', employeeId: 'E-mgr' },
      { role: 'TEAM_LEAD', departmentId: 'dept-ops', employeeId: 'E-tl' },
    ]) {
      const { reports, actorUser } = rigWithRealPolicy(actor);
      const filters = { from: '2026-09-01', to: '2026-09-30' };

      const screen = await reports.register(actorUser, filters);
      const csv = (await reports.exportLegacyRegisterCsv(actorUser, filters)).buffer.toString('utf8');

      // The export is a rendering of the register call, so it cannot widen by
      // construction -- this proves the construction has not been undone.
      const inFile = csv.split(/\r?\n/).filter(Boolean).slice(1);
      expect([actor.role, inFile.length]).toEqual([actor.role, screen.employees.length]);
      for (const e of screen.employees) expect(csv).toContain(`${e.name},`);
    }
  });
});
