import { CompanyAttendanceAnalyticsService } from '../../src/modules/platform/attendance/analytics/company-attendance-analytics.service';
import { createTvaDouble } from '../helpers/tva-double';

/**
 * The composition layer: who may ask, which table the answer comes from, and
 * what a filter is allowed to change.
 *
 * The arithmetic is already pinned under mutation by
 * company-attendance-analytics.spec.ts. This suite is about the parts that
 * could quietly go wrong without any number looking odd: a finalized month
 * re-derived from today's policy, a manager's scope widening to the company, a
 * day filter silently entering a denominator, or one query per employee.
 *
 * NOW is fixed at 2026-08-17 so "elapsed" and "still to come" are both
 * exercisable without the calendar moving under the suite.
 */

const NOW = new Date('2026-08-17T09:00:00.000Z'); // 14:30 IST

const HR = { id: 'hr-1' };
const MANAGER = { id: 'mgr-1' };
const EMPLOYEE = { id: 'emp-9' };

const WORKING_DAYS = [
  '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07',
  '2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14',
  '2026-08-17', '2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21',
];

const user = (over: any = {}) => ({
  id: 'emp-a',
  name: 'Asha Rao',
  employeeId: 'TE-0412',
  joiningDate: new Date('2023-11-09T00:00:00.000Z'),
  lastWorkingDate: null,
  reportingManager: 'TE-0100',
  teamLeadName: null,
  department: { id: 'dept-platform', name: 'Platform' },
  ...over,
});

const record = (over: any = {}) => ({
  userId: 'emp-a',
  date: new Date('2026-08-11T00:00:00.000Z'),
  status: 'PRESENT',
  evaluationState: 'CALCULATED',
  punchInAt: new Date('2026-08-11T04:47:00.000Z'), // 10:17 IST
  punchOutAt: new Date('2026-08-11T13:59:00.000Z'), // 19:29 IST
  workedMinutes: 511,
  breakMinutes: 41,
  lateMinutes: 0,
  leaveDeducted: 0,
  lwpDeducted: 0,
  exceptionFlags: [],
  locked: false,
  lastRegularizationId: null,
  ...over,
});

interface RigOptions {
  scope?: { userIds: string[] | null; isHr: boolean; eligible: boolean };
  users?: any[];
  profiles?: any[];
  records?: any[];
  closes?: any[];
  regularizationCount?: number;
  weeklyOffPolicy?: string;
}

function rig(opts: RigOptions = {}) {
  const prisma: any = {
    user: {
      findMany: jest.fn().mockResolvedValue(opts.users ?? [user()]),
      findUnique: jest.fn().mockResolvedValue({ employeeId: 'TE-0100' }),
    },
    employeeAttendanceProfile: {
      findMany: jest.fn().mockResolvedValue(
        opts.profiles ?? [
          {
            userId: 'emp-a', category: 'REGULAR_EMPLOYEE', attendanceRequired: true,
            assignedShiftId: 'shift-regular', effectiveFrom: new Date('2023-11-09T00:00:00.000Z'),
          },
        ],
      ),
    },
    dailyAttendance: { findMany: jest.fn().mockResolvedValue(opts.records ?? []) },
    attendanceRegularization: { count: jest.fn().mockResolvedValue(opts.regularizationCount ?? 0) },
    attendanceMonthClose: { findMany: jest.fn().mockResolvedValue(opts.closes ?? []) },
  };

  const consoleService: any = {
    resolveScope: jest.fn().mockResolvedValue(
      opts.scope ?? { userIds: null, isHr: true, eligible: true },
    ),
  };

  const businessCalendar: any = {
    classifyMonth: jest.fn().mockResolvedValue({
      month: '2026-08',
      workingDays: WORKING_DAYS.length,
      sources: {
        holidayCalendar: 'RESOLVED',
        weeklyOffPolicy: opts.weeklyOffPolicy ?? 'RESOLVED',
      },
      days: WORKING_DAYS.map((businessDate) => ({
        businessDate, isWorkingDay: true, reason: 'WORKING', holidayName: null,
      })),
    }),
  };

  const tva = createTvaDouble(NOW);
  const service = new CompanyAttendanceAnalyticsService(
    prisma, tva as any, consoleService, businessCalendar,
  );
  return { service, prisma, consoleService, businessCalendar };
}

// ════════════════════════════════════════════════════════════════════════════
describe('authority is the console’s, resolved before any row is read', () => {
  it('1. an employee is REFUSED, not handed an empty page', async () => {
    const { service, prisma } = rig({
      scope: { userIds: [], isHr: false, eligible: false },
    });
    await expect(service.company(EMPLOYEE, { from: '2026-08-01', to: '2026-08-17' }))
      .rejects.toThrow(/HR, administrators, and managers/);
    // And nothing was read. A refusal that still queried attendance would be a
    // leak waiting for the next refactor to expose it.
    expect(prisma.dailyAttendance.findMany).not.toHaveBeenCalled();
  });

  it('2. HR is unrestricted: no user id filter reaches the query', async () => {
    const { service, prisma } = rig();
    await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(prisma.user.findMany.mock.calls[0][0].where.id).toBeUndefined();
  });

  it('3. A MANAGER’S SCOPE NARROWS THE POPULATION BEFORE ANY ATTENDANCE IS READ', async () => {
    const { service, prisma } = rig({
      scope: { userIds: ['emp-a', 'emp-b'], isHr: false, eligible: true },
    });
    const out = await service.company(MANAGER, { from: '2026-08-01', to: '2026-08-17' });
    expect(prisma.user.findMany.mock.calls[0][0].where.id).toEqual({ in: ['emp-a', 'emp-b'] });
    expect(out.scope).toEqual({ isHr: false, restrictedToTeam: true });
  });

  it('4. the scope comes from the console resolver, not a second copy of the rule', async () => {
    const { service, consoleService } = rig();
    await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(consoleService.resolveScope).toHaveBeenCalledWith(HR);
  });

  it('5. AN EMPLOYEE FILTER CANNOT WIDEN A MANAGER’S SCOPE', async () => {
    // ASSERTED ON THE WHERE CLAUSE, NOT ON WHAT THE MOCK CHOSE TO RETURN.
    //
    // The first version of this test set the fixture's user query to answer
    // with nobody and then checked the result was empty -- which it was, for
    // every implementation including the broken one. The real code assigned
    // userWhere.id from the scope and then OVERWROTE it with the filter, so a
    // manager naming any id at all was answered for the whole company. Only
    // the query itself can tell the two apart.
    const { service, prisma } = rig({
      scope: { userIds: ['emp-a'], isHr: false, eligible: true },
    });
    await service.company(MANAGER, {
      from: '2026-08-01', to: '2026-08-17', employeeId: 'emp-outsider',
    });
    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(where.id).toEqual({ in: [] });
    expect(where.id).not.toBe('emp-outsider');
  });

  it('5b. a manager asking for somebody who IS theirs still gets them', async () => {
    const { service, prisma } = rig({
      scope: { userIds: ['emp-a', 'emp-b'], isHr: false, eligible: true },
    });
    await service.company(MANAGER, {
      from: '2026-08-01', to: '2026-08-17', employeeId: 'emp-a',
    });
    expect(prisma.user.findMany.mock.calls[0][0].where.id).toEqual({ in: ['emp-a'] });
  });

  it('5c. HR naming one employee is narrowed to that employee', async () => {
    const { service, prisma } = rig();
    await service.company(HR, {
      from: '2026-08-01', to: '2026-08-17', employeeId: 'emp-a',
    });
    expect(prisma.user.findMany.mock.calls[0][0].where.id).toBe('emp-a');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('finalized history is reported as it was sealed', () => {
  it('6. A FINALIZED MONTH’S STORED VALUES ARE REPORTED VERBATIM', async () => {
    // The stored row says PRESENT with zero late minutes, even though the
    // punch is at 10:17 -- which a 09:30 shift evaluated TODAY would call
    // late. Analytics must report what was sealed, not what current policy
    // would now decide.
    const { service } = rig({
      records: [record({ locked: true, status: 'PRESENT', lateMinutes: 0 })],
      closes: [{ month: '2026-08', status: 'FINALIZED', finalizedAt: new Date('2026-09-01T00:00:00.000Z') }],
    });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.summary.onTimeDays).toBe(1);
    expect(out.summary.lateDays).toBe(0);
    expect(out.employees[0].onTimeDays).toBe(1);
  });

  it('7. NO EVALUATOR IS REACHABLE FROM THIS SERVICE AT ALL', () => {
    // Structural, not behavioural: the constructor takes prisma, the time
    // authority, the console and the calendar. There is no evaluator to call
    // even by accident, which is a stronger guarantee than remembering not to.
    expect(CompanyAttendanceAnalyticsService.length).toBe(4);
  });

  it('8. period state reports the close row AND whether the rows are actually locked', async () => {
    const { service } = rig({
      records: [record({ locked: true }), record({ date: new Date('2026-08-12T00:00:00.000Z'), locked: true })],
      closes: [{ month: '2026-08', status: 'FINALIZED', finalizedAt: new Date('2026-09-01T00:00:00.000Z') }],
    });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.periodState).toEqual([
      expect.objectContaining({
        month: '2026-08', status: 'FINALIZED', recordedDays: 2, lockedDays: 2, sealed: true,
      }),
    ]);
  });

  it('9. A MONTH DECLARED FINALIZED WHOSE ROWS ARE NOT LOCKED IS NOT SEALED', async () => {
    // Two independent signals, reported rather than reconciled: HR's
    // declaration and what actually happened to the data.
    const { service } = rig({
      records: [record({ locked: false })],
      closes: [{ month: '2026-08', status: 'FINALIZED', finalizedAt: new Date('2026-09-01T00:00:00.000Z') }],
    });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.periodState[0].status).toBe('FINALIZED');
    expect(out.periodState[0].sealed).toBe(false);
  });

  it('10. a month with no close row is OPEN, not missing', async () => {
    const { service } = rig({ records: [record()] });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.periodState[0].status).toBe('OPEN');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the denominator stops at today', () => {
  it('11. DAYS THAT HAVE NOT HAPPENED ARE NEVER ELIGIBLE', async () => {
    const { service } = rig();
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-21' });
    // The fixture calendar offers working days through the 21st; today is the
    // 17th. Counting the rest would charge everybody with four absences they
    // have not had the chance to avoid.
    expect(out.calendar.elapsedWorkingDays).toBe(11);
    expect(out.range.elapsedThrough).toBe('2026-08-17');
  });

  it('12. the full working-day total is still reported, separately', async () => {
    const { service } = rig();
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-21' });
    expect(out.calendar.workingDaysInRange).toBe(15);
    expect(out.calendar.workingDaysInRange).not.toBe(out.calendar.elapsedWorkingDays);
  });

  it('13. an unresolved weekly-off policy is surfaced rather than trusted', async () => {
    const { service } = rig({ weeklyOffPolicy: 'AMBIGUOUS' });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.calendar.resolved).toBe(false);
    expect(out.dataQuality.calendarResolved).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('filters: population versus focus', () => {
  const twoPeople = {
    users: [
      user(),
      user({
        id: 'emp-b', name: 'Vikram Shah', employeeId: 'TE-0555',
        reportingManager: 'TE-0200',
        department: { id: 'dept-support', name: 'Support' },
      }),
    ],
    profiles: [
      { userId: 'emp-a', category: 'REGULAR_EMPLOYEE', attendanceRequired: true, assignedShiftId: 'shift-regular', effectiveFrom: new Date('2023-11-09T00:00:00.000Z') },
      { userId: 'emp-b', category: 'TEAM_LEADER', attendanceRequired: true, assignedShiftId: 'shift-tl', effectiveFrom: new Date('2024-01-05T00:00:00.000Z') },
    ],
    records: [
      record({ userId: 'emp-a' }),
      record({ userId: 'emp-b', status: 'LATE', lateMinutes: 23 }),
    ],
  };

  it('14. a department filter reaches the database, not a React array', async () => {
    const { service, prisma } = rig(twoPeople);
    await service.company(HR, { from: '2026-08-01', to: '2026-08-17', departmentId: 'dept-support' });
    expect(prisma.user.findMany.mock.calls[0][0].where.departmentId).toBe('dept-support');
  });

  it('15. an employment-category filter narrows the population', async () => {
    const { service } = rig(twoPeople);
    const out = await service.company(HR, {
      from: '2026-08-01', to: '2026-08-17', employmentCategory: 'TEAM_LEADER',
    });
    expect(out.employees.map((e: any) => e.userId)).toEqual(['emp-b']);
    expect(out.summary.employees).toBe(1);
  });

  it('16. a shift filter narrows the population', async () => {
    const { service } = rig(twoPeople);
    const out = await service.company(HR, {
      from: '2026-08-01', to: '2026-08-17', shiftId: 'shift-tl',
    });
    expect(out.employees.map((e: any) => e.userId)).toEqual(['emp-b']);
  });

  it('17. a manager filter matches on the label the employee record carries', async () => {
    const { service, prisma } = rig(twoPeople);
    prisma.user.findUnique.mockResolvedValue({ employeeId: 'TE-0200' });
    const out = await service.company(HR, {
      from: '2026-08-01', to: '2026-08-17', managerId: 'mgr-2',
    });
    expect(out.employees.map((e: any) => e.userId)).toEqual(['emp-b']);
  });

  it('18. A DAY FILTER NEVER ENTERS A DENOMINATOR', async () => {
    const { service } = rig(twoPeople);
    const all = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    const late = await service.company(HR, { from: '2026-08-01', to: '2026-08-17', late: true });
    // The late filter focuses the table on the one person who was late. It
    // does NOT recompute attendance over only their late days, which would
    // report a filtered numerator against an unfiltered population.
    expect(late.employees.map((e: any) => e.userId)).toEqual(['emp-b']);
    expect(late.summary.attendanceDenominator).toBe(all.summary.attendanceDenominator);
    expect(late.summary.onTimeDays).toBe(all.summary.onTimeDays);
    expect(late.dayFilter).toEqual({ applied: true, matchedDays: 1 });
  });

  it('18b. A DAY FILTER LEAVES THE TIME METRICS AND THE TREND ALONE TOO', async () => {
    // The KPI denominators are not the only thing a filtered row set could
    // quietly move. Averages and the trend are built from the same day array,
    // and narrowing it there would report the average presence OF LATE DAYS
    // under a heading that says average presence.
    const { service } = rig(twoPeople);
    const all = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    const late = await service.company(HR, { from: '2026-08-01', to: '2026-08-17', late: true });
    expect(late.timeMetrics).toEqual(all.timeMetrics);
    expect(late.trend).toEqual(all.trend);
    expect(late.dataQuality).toEqual(all.dataQuality);
  });

  it('19. with no day filter the response says so rather than implying one', async () => {
    const { service } = rig(twoPeople);
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.dayFilter).toEqual({ applied: false, matchedDays: null });
  });

  it('20. day filters combine: needs review AND a shortfall must both hold', async () => {
    const { service } = rig({
      ...twoPeople,
      records: [
        record({ userId: 'emp-a', evaluationState: 'NEEDS_REVIEW' }),
        record({ userId: 'emp-b', exceptionFlags: ['INSUFFICIENT_PRESENCE_SPAN'] }),
      ],
    });
    const out = await service.company(HR, {
      from: '2026-08-01', to: '2026-08-17', needsReview: true, shortfall: true,
    });
    expect(out.dayFilter.matchedDays).toBe(0);
    expect(out.employees).toEqual([]);
  });

  it('21. a missing-punch filter finds a day missing EITHER punch', async () => {
    const { service } = rig({
      ...twoPeople,
      records: [
        record({ userId: 'emp-a', punchOutAt: null }),
        record({ userId: 'emp-b' }),
      ],
    });
    const out = await service.company(HR, {
      from: '2026-08-01', to: '2026-08-17', missingPunch: true,
    });
    expect(out.dayFilter.matchedDays).toBe(1);
    expect(out.employees.map((e: any) => e.userId)).toEqual(['emp-a']);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the shape of the work it does', () => {
  it('22. ONE ATTENDANCE QUERY FOR THE WHOLE COMPANY, never one per employee', async () => {
    const { service, prisma } = rig({
      users: Array.from({ length: 12 }, (_, i) => user({ id: `emp-${i}` })),
      profiles: [],
    });
    await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(prisma.dailyAttendance.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.employeeAttendanceProfile.findMany).toHaveBeenCalledTimes(1);
  });

  it('23. one calendar classification per month touched, not per day', async () => {
    const { service, businessCalendar } = rig();
    await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(businessCalendar.classifyMonth).toHaveBeenCalledTimes(1);
  });

  it('24. an empty population skips the attendance query entirely', async () => {
    const { service, prisma } = rig({ users: [] });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(prisma.dailyAttendance.findMany).not.toHaveBeenCalled();
    expect(out.summary.employees).toBe(0);
  });

  it('25. the range is capped, and the cap is the console’s own', async () => {
    const { service } = rig();
    await expect(service.company(HR, { from: '2026-06-01', to: '2026-08-31' }))
      .rejects.toThrow(/limited to 62 days/);
  });

  it('26. an unparseable or reversed range is refused', async () => {
    const { service } = rig();
    await expect(service.company(HR, { from: 'August', to: '2026-08-17' }))
      .rejects.toThrow(/yyyy-MM-dd/);
    await expect(service.company(HR, { from: '2026-08-17', to: '2026-08-01' }))
      .rejects.toThrow(/must not be after/);
  });

  it('27. regularization counts are scoped to the population AND the range', async () => {
    const { service, prisma } = rig();
    await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    const where = prisma.attendanceRegularization.count.mock.calls[0][0].where;
    expect(where.userId).toEqual({ in: ['emp-a'] });
    expect(where.date.gte).toBeInstanceOf(Date);
    expect(prisma.attendanceRegularization.count).toHaveBeenCalledTimes(3);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('master data gaps reach the response rather than a denominator', () => {
  it('28. an employee with no joining date is unresolved, not absent for the month', async () => {
    const { service } = rig({ users: [user({ joiningDate: null })] });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.dataQuality.employeesMissingJoiningDate).toBe(1);
    expect(out.summary.absentDays).toBe(0);
    expect(out.summary.attendanceDenominator).toBe(0);
    expect(out.summary.attendancePercent).toBeNull();
  });

  it('29. a leaver’s days after their last working day are not absences', async () => {
    const { service } = rig({
      users: [user({ lastWorkingDate: new Date('2026-08-06T00:00:00.000Z') })],
      records: [record({ date: new Date('2026-08-04T00:00:00.000Z') })],
    });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.employees[0].eligibleDays).toBe(4); // the 3rd to the 6th
    expect(out.summary.absentDays).toBe(0);
  });

  it('30. AN EXEMPT EMPLOYEE IS NOT A MONTH OF MISSING ATTENDANCE', async () => {
    const { service } = rig({
      profiles: [{
        userId: 'emp-a', category: 'MANAGEMENT_EXEMPT', attendanceRequired: false,
        assignedShiftId: null, effectiveFrom: new Date('2023-11-09T00:00:00.000Z'),
      }],
    });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.summary.employeesNotApplicable).toBe(1);
    expect(out.dataQuality.noRecord).toBe(0);
    expect(out.summary.attendancePercent).toBeNull();
  });

  it('31. an employee with no attendance profile is category-unresolved', async () => {
    const { service } = rig({ profiles: [] });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.dataQuality.employeesEmploymentCategoryUnresolved).toBe(1);
  });

  it('31b. A MISSING PROFILE IS A CONFIGURATION GAP, NEVER AN EXEMPTION', async () => {
    // Defaulting attendanceRequired to false for an employee nobody has
    // configured would quietly remove them from every attendance figure and
    // report nothing wrong. A config mistake must not become an exemption --
    // the same rule the evaluator's UNRESOLVED coverage already enforces.
    const { service } = rig({ profiles: [], records: [record()] });
    const out = await service.company(HR, { from: '2026-08-01', to: '2026-08-17' });
    expect(out.summary.employeesNotApplicable).toBe(0);
    expect(out.summary.attendanceDenominator).toBeGreaterThan(0);
    expect(out.summary.presentDays).toBe(1);
  });
});
