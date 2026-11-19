/**
 * Insights dashboard 01 (Attendance) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). Reporting week: Mon 16 to
 * Sun 22 November. Financial year 2026-2027.
 *
 * Stand-ins (existing services the pages only read through, replaced so the
 * test controls their answers): processing mode = OFFICIAL, the switch = on,
 * the company calendar = Monday to Friday working days, leave left (dashboard 02's read-only rule) = 10 of 12
 * days left of 12, comp off = 1 credit. Everything else is real: the Prisma
 * client, the scope helper, OperationalHierarchyScopeService and the rows.
 *
 * Seeded people (department A unless noted):
 *   ADM   admin, marks attendance (must count in the company view)
 *   HR    employee with the HR flag (company view), only a weekly off
 *   MGR   manager, department B; attendance required from 16 Nov, no rows at all
 *   TL    team lead; E1 and E2 report to TL
 *   E1    employee; attendance required from 16 Nov
 *   E2    employee
 *   EB    employee, department B, not under TL
 *   LEFT  former employee (inactive, last day 5 Nov)
 *   SYS   system account with a row (must never count)
 *
 * Rows (IST times):
 *   E1   17 PRESENT 09:00-18:00 480m
 *        18 PRESENT 09:15-18:15 480m, late 15  <- late day with a full punch pair
 *        19 PRESENT in 09:20, still open
 *   E2   16 ABSENT (settled)                     <- missed
 *        17 ABSENT, NEEDS_REVIEW                 <- still to check, not missed
 *        18 MISSING_PUNCH in 09:30, no out, NEEDS_REVIEW, flag MISSING_PUNCH_OUT
 *        19 PRESENT in 10:05, late 25, open
 *   EB   18 HALF_DAY, approved half-day paid leave, 13:30-18:00 240m
 *        19 LEAVE, approved paid leave
 *   TL   19 ABSENT (settled, today)
 *   ADM  18 PRESENT 09:00-18:20 500m
 *        19 PRESENT in 09:00, open
 *   LEFT 03 PRESENT 09:05-18:00 480m, late 5
 *        04 LWP, unreported absence              <- missed, not leave
 *   HR   15 WEEKLY_OFF
 *   SYS  18 PRESENT, 19 PRESENT                  <- never counted
 *   E1   2025-11-10 PRESENT, late 10             <- last financial year
 * Days with no row (never counted as missed): MGR 16, 17, 18; E1 16.
 * Fix requests: E1, 17 Nov, PENDING.
 * Month closes: 2026-04 FINALIZED, 2026-05 SENT, 2026-06 REVIEWING.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i1-a';
const DB = 'd-i1-b';
const ADM = 'u-i1-adm';
const HR = 'u-i1-hr';
const MGR = 'u-i1-mgr';
const TL = 'u-i1-tl';
const E1 = 'u-i1-e1';
const E2 = 'u-i1-e2';
const EB = 'u-i1-eb';
const LEFT = 'u-i1-left';
const SYS = 'u-i1-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD',
  [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [EB]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string> = {
  [ADM]: DA, [HR]: DA, [MGR]: DB, [TL]: DA, [E1]: DA, [E2]: DA, [EB]: DB, [LEFT]: DA, [SYS]: DA,
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({
  id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra,
});

const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000+05:30`);
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);

function day(userId: string, date: string, data: Record<string, unknown>) {
  return {
    userId,
    date: d(date),
    status: 'PRESENT',
    evaluationState: 'CALCULATED',
    workedMinutes: 0,
    lateMinutes: 0,
    leaveDeducted: 0,
    lwpDeducted: 0,
    exceptionFlags: [],
    evaluatedAt: ist(date, '11:20'),
    ...data,
  };
}

function weekdaysOf(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: string[] = [];
  for (let i = 1; i <= last; i += 1) {
    const date = `${month}-${String(i).padStart(2, '0')}`;
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(date);
  }
  return out;
}

describe('I1 insights attendance numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: AttendanceInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ attendanceEnabled: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    const calendar = {
      classifyMonth: async (year: number, month: number) => {
        const key = `${year}-${String(month).padStart(2, '0')}`;
        const working = new Set(weekdaysOf(key));
        const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
        return {
          month: key,
          workingDays: working.size,
          sources: { holidayCalendar: 'COMPANY_DEFAULT', weeklyOffPolicy: 'COMPANY_DEFAULT' },
          days: Array.from({ length: last }, (_, i) => {
            const businessDate = `${key}-${String(i + 1).padStart(2, '0')}`;
            return { businessDate, isWorkingDay: working.has(businessDate), reason: 'WORKING', holidayName: null };
          }),
        };
      },
    };
    const compOff = { listAvailable: async () => [{ id: 'c-1' }] };
    const policies = { listVersions: (_kind: string, where: any) => prisma.shiftPolicy.findMany({ where }) };
    const leaveInsights = { leaveLeftFor: async () => ({ balance: 10, allocation: 12 }) };
    insights = new AttendanceInsightsService(prisma, tva, scopes, availability, calendar as any, compOff as any, policies as any, leaveInsights as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        attendance_regularizations, daily_attendance, attendance_month_closes, leave_requests,
        employee_attendance_profiles, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I1 Alpha' }, { id: DB, name: 'I1 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i1-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i1-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: id !== LEFT,
          isSystemAccount: id === SYS,
          joiningDate: id === LEFT ? ist('2026-01-05', '00:00') : ist('2025-04-01', '00:00'),
          lastWorkingDate: id === LEFT ? ist('2026-11-05', '00:00') : null,
        } as any,
      });
    }
    await prisma.organizationReportingLine.createMany({
      data: [
        { id: 'orl-i1-e1', subjectUserId: E1, supervisorId: TL, departmentId: DA },
        { id: 'orl-i1-e2', subjectUserId: E2, supervisorId: TL, departmentId: DA },
      ] as any,
    });
    await prisma.employeeAttendanceProfile.createMany({
      data: [
        { userId: E1, category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveFrom: ist('2026-11-16', '00:00') },
        { userId: MGR, category: 'MANAGEMENT_EXEMPT', attendanceRequired: true, effectiveFrom: ist('2026-11-16', '00:00') },
      ] as any,
    });

    await prisma.dailyAttendance.createMany({
      data: [
        day(E1, '2026-11-17', { punchInAt: ist('2026-11-17', '09:00'), punchOutAt: ist('2026-11-17', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(E1, '2026-11-18', { punchInAt: ist('2026-11-18', '09:15'), punchOutAt: ist('2026-11-18', '18:15'), workedMinutes: 480, lateMinutes: 15, calculationReason: 'REFINED_FULL_DAY' }),
        day(E1, '2026-11-19', { punchInAt: ist('2026-11-19', '09:20'), workedMinutes: 120, calculationReason: 'WORKDAY_IN_PROGRESS' }),
        day(E2, '2026-11-16', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(E2, '2026-11-17', { status: 'ABSENT', evaluationState: 'NEEDS_REVIEW', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(E2, '2026-11-18', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', punchInAt: ist('2026-11-18', '09:30'), exceptionFlags: ['MISSING_PUNCH_OUT'], calculationReason: 'INCOMPLETE_PUNCH_PAIR' }),
        day(E2, '2026-11-19', { punchInAt: ist('2026-11-19', '10:05'), lateMinutes: 25, workedMinutes: 60, calculationReason: 'WORKDAY_IN_PROGRESS' }),
        day(EB, '2026-11-18', { status: 'HALF_DAY', punchInAt: ist('2026-11-18', '13:30'), punchOutAt: ist('2026-11-18', '18:00'), workedMinutes: 240, leaveDeducted: 0.5, calculationReason: 'APPROVED_HALF_DAY_LEAVE' }),
        day(EB, '2026-11-19', { status: 'LEAVE', leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(TL, '2026-11-19', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(ADM, '2026-11-18', { punchInAt: ist('2026-11-18', '09:00'), punchOutAt: ist('2026-11-18', '18:20'), workedMinutes: 500, calculationReason: 'REFINED_FULL_DAY' }),
        day(ADM, '2026-11-19', { punchInAt: ist('2026-11-19', '09:00'), workedMinutes: 140, calculationReason: 'WORKDAY_IN_PROGRESS', evaluatedAt: ist('2026-11-19', '11:21') }),
        day(LEFT, '2026-11-03', { punchInAt: ist('2026-11-03', '09:05'), punchOutAt: ist('2026-11-03', '18:00'), workedMinutes: 480, lateMinutes: 5, calculationReason: 'REFINED_FULL_DAY' }),
        day(LEFT, '2026-11-04', { status: 'LWP', lwpDeducted: 1, calculationReason: 'UNREPORTED_ABSENCE_LWP' }),
        day(HR, '2026-11-15', { status: 'WEEKLY_OFF', calculationReason: 'WEEKLY_OFF' }),
        day(SYS, '2026-11-18', { punchInAt: ist('2026-11-18', '08:00'), punchOutAt: ist('2026-11-18', '20:00'), workedMinutes: 700, lateMinutes: 30, calculationReason: 'REFINED_FULL_DAY' }),
        day(SYS, '2026-11-19', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(E1, '2025-11-10', { punchInAt: ist('2025-11-10', '09:10'), punchOutAt: ist('2025-11-10', '18:00'), workedMinutes: 470, lateMinutes: 10, calculationReason: 'REFINED_FULL_DAY' }),
      ] as any,
    });
    await prisma.attendanceRegularization.create({
      data: { userId: E1, date: d('2026-11-17'), requestType: 'LATE_CORRECTION', reason: 'synthetic', status: 'PENDING' } as any,
    });
    await prisma.attendanceMonthClose.createMany({
      data: [
        { month: '2026-04', status: 'FINALIZED' },
        { month: '2026-05', status: 'SENT' },
        { month: '2026-06', status: 'REVIEWING' },
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe('Today (19 Nov)', () => {
    it('company view: the six numbers, admins counted, system accounts never', async () => {
      const { data } = await insights.today(viewer(ADM));
      expect(data!.numbers).toEqual({
        in: { value: 3, of: 5 },            // E1, E2, ADM in; expected E1, E2, EB, TL, ADM
        late: 1,                            // E2
        leave: 1,                           // EB
        notIn: 1,                           // TL
        needOk: 2,                          // E1's fix request + E2's missing punch-out on 18 Nov
        // (E1 480 + EB 240 + ADM 500) / 3 = 406.7 -> 407. E2 has no punch-out; SYS never counts.
        workedYesterday: { minutes: 407, people: 3 },
      });
    });

    it('team lead sees only E1 and E2', async () => {
      const { data, audience } = await insights.today(viewer(TL));
      expect(audience).toEqual({ kind: 'TEAM', departmentId: null, currentReportsOnly: true });
      expect(data!.numbers).toEqual({
        in: { value: 2, of: 2 },
        late: 1,
        leave: 0,
        notIn: 0,
        needOk: 2,
        workedYesterday: { minutes: 480, people: 1 },
      });
      expect(data!.people.map((p) => p.userId)).toEqual([E1, E2]);
    });

    it('lists people A to Z and builds the visuals from the same rows', async () => {
      const { data } = await insights.today(viewer(ADM));
      expect(data!.people.map((p) => p.name)).toEqual(['Person adm', 'Person e1', 'Person e2', 'Person eb', 'Person tl']);
      expect(data!.whereNow).toEqual({ in: 2, inLate: 1, leave: 1, notIn: 1, toCheck: 0, expected: 5 });
      expect(data!.asOf).toBe('11:21');
      expect(data!.arrivals.buckets).toEqual([
        { from: '09:00', count: 2 },
        { from: '09:30', count: 0 },
        { from: '10:00', count: 1 },
      ]);
      expect(data!.departments).toEqual([
        { id: DA, name: 'I1 Alpha', in: 3, expected: 4 },
        { id: DB, name: 'I1 Beta', in: 0, expected: 1 },
      ]);
      expect(data!.week[3]).toEqual({ date: '2026-11-19', in: 3, leave: 1, notIn: 1 });
      expect(data!.week[4]).toEqual({ date: '2026-11-20', in: null, leave: null, notIn: null });
      expect(data!.waiting).toEqual({ fixRequests: 1, forgotPunchOut: 1, outsideOffice: 0, noShift: 2 });
    });

    it('an admin top-bar department narrows the company view (members plus the admin)', async () => {
      const { data } = await insights.today(viewer(ADM, { viewDepartmentId: DB }));
      // Department B: EB (on leave) and MGR (no row); plus the admin themself.
      expect(data!.numbers.in).toEqual({ value: 1, of: 2 });
      expect(data!.numbers.leave).toBe(1);
    });
  });

  describe('This month (November 2026)', () => {
    it('company view: the six numbers', async () => {
      const { data } = await insights.month(viewer(HR));
      expect(data!.numbers).toEqual({
        workingDaysDone: { value: 14, of: 21 },
        usualDay: { value: 1, of: 2 },  // past dates 3, 4, 16, 17, 18: in 6 / 5 days, expected 9 / 5 days
        late: 3,                         // E1 18 (full punch pair), E2 19, LEFT 3
        leave: 1.5,                      // EB half day + EB full day
        missed: 2,                       // E2 16, LEFT 4. Not E2 17 (to check), not TL 19 (today), not the no-row days
        toCheck: 6,                      // E2 17, E2 18 + no result: MGR 16, 17, 18 and E1 16
      });
      expect(data!.close).toEqual({
        daysNobodyChecked: 4,
        daysNeedDecision: 2,
        fixRequestsUnanswered: 1,
        peopleWithNoJoiningDate: 0,
        monthState: 'OPEN',
      });
    });

    it('team lead view: only E1 and E2, the no-row day still not missed', async () => {
      const { data } = await insights.month(viewer(TL));
      expect(data!.numbers).toMatchObject({ late: 2, leave: 0, missed: 1, toCheck: 3 });
      expect(data!.people).toEqual([
        { userId: E1, name: 'Person e1', department: { id: DA, name: 'I1 Alpha' }, daysIn: 3, expectedDays: 4, late: 1, leave: 0, missed: 0 },
        { userId: E2, name: 'Person e2', department: { id: DA, name: 'I1 Alpha' }, daysIn: 2, expectedDays: 4, late: 1, leave: 0, missed: 1 },
      ]);
    });

    it('the former employee counts in the company view for the days they worked', async () => {
      const { data } = await insights.month(viewer(ADM));
      const left = data!.people.find((p) => p.userId === LEFT);
      expect(left).toMatchObject({ daysIn: 1, late: 1, missed: 1, expectedDays: 2 });
      expect(data!.people.find((p) => p.userId === SYS)).toBeUndefined();
    });
  });

  describe('This year (2026-2027)', () => {
    it('company view: the six numbers', async () => {
      const { data } = await insights.year(viewer(ADM));
      expect(data!.numbers).toEqual({
        monthsClosed: { value: 2, of: 12 },      // April FINALIZED, May SENT; June REVIEWING is not closed
        usualDay: { value: 1, of: 2 },
        late: { value: 3, lastYearSameSpan: 1, change: 2 },
        paidLeave: 1.5,
        unpaidLeave: 0,
        unsettledLeave: 0,
        missed: 2,
      });
      expect(data!.months.slice(0, 3).map((m) => m.state)).toEqual(['FINALIZED', 'SENT', 'REVIEWING']);
      expect(data!.months[8].state).toBe('NOT_REACHED'); // December
      expect(data!.lateByMonth[7]).toEqual({ month: '2026-11', thisYear: 3, lastYear: 1 });
    });
  });

  describe('My attendance (E1)', () => {
    it('the six numbers, about E1 only', async () => {
      const { data, audience } = await insights.me(viewer(E1));
      expect(audience.kind).toBe('SELF');
      expect(data!.numbers).toEqual({
        cameIn: '09:20',
        workedToday: { minutes: 120, shiftMinutes: null },
        daysIn: { value: 3, of: 4 },    // 17, 18, 19 in; 16 has no row but attendance applied
        late: 1,
        leaveLeft: 10,                  // from the read-only leave calculation (stand-in here; proven in i2)
        toFix: 0,
      });
      expect(data!.calendar.find((c) => c.date === '2026-11-16')!.state).toBe('NO_RESULT');
      expect(data!.calendar.find((c) => c.date === '2026-11-18')).toEqual({ date: '2026-11-18', state: 'IN_LATE', lateMinutes: 15 });
      expect(data!.asked).toEqual({ waiting: 1, approvedThisMonth: 0, notApprovedThisMonth: 0 });
    });
  });

  it('never writes: row counts are unchanged after every page was read', async () => {
    const before = await prisma.dailyAttendance.count();
    await insights.today(viewer(ADM));
    await insights.month(viewer(ADM));
    await insights.year(viewer(ADM));
    await insights.me(viewer(E1));
    expect(await prisma.dailyAttendance.count()).toBe(before);
  });
});
