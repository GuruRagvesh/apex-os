/**
 * Insights dashboard 01 (Attendance) in the Night Blue layout, against real
 * PostgreSQL: GET /insights/attendance/dashboard.
 *
 * Two kinds of check:
 *  - every KPI that shows a number equals a count-only SQL query over the
 *    same rows and the same scope, for the company, team, manager and
 *    employee views and for Today, This week, This month and This year;
 *  - scope: a manager sees only the people below them, an employee only
 *    themself, and the Department / Person filters only ever narrow.
 *
 * The seed is the I1 seed (same synthetic people and rows, "now" Thursday
 * 2026-11-19 11:30 IST), plus one reporting line: EB reports to MGR.
 * Names are invented; addresses use @integration.invalid.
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

describe('I1N insights attendance Night Blue dashboard (PostgreSQL)', () => {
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
        { id: 'orl-i1-eb', subjectUserId: EB, supervisorId: MGR, departmentId: DB },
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

  // ── Count-only SQL, written from the words table, not from the code ─────

  const IN_STATUSES = `('PRESENT','LATE','LATE_EXEMPTED','HALF_DAY','MISSING_PUNCH')`;
  const OFF_STATUSES = `('HOLIDAY','WEEKLY_OFF')`;
  const LEAVE_REASONS = `('APPROVED_PAID_LEAVE','APPROVED_UNPAID_LEAVE','APPROVED_HALF_DAY_LEAVE','APPROVED_PARTIALLY_FUNDED_LEAVE','APPROVED_LEAVE_SETTLEMENT_PENDING')`;
  const OPEN_FIX = `('PENDING','STALE_REVIEW_REQUIRED','MANAGER_APPROVED')`;
  const SCOPE = {
    company: `u."isSystemAccount" = false`,
    // A team lead sees the active employees and interns of their home department, plus their reporting tree.
    team: `u."isActive" AND u."isSystemAccount" = false AND (
      (u."departmentId" = '${DA}' AND u."roleId" IN (SELECT id FROM roles WHERE name IN ('EMPLOYEE','INTERN')))
      OR u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${TL}'))`,
    manager: `u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${MGR}')`,
    self: `u.id = '${E1}'`,
  };

  async function n(sql: string): Promise<number> {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: unknown }>>(sql);
    return r.n == null ? 0 : Number(r.n);
  }
  const expectedDays = (scope: string, from: string, to: string) =>
    `FROM daily_attendance da JOIN users u ON u.id = da."userId"
     WHERE ${scope} AND da.date BETWEEN '${from}' AND '${to}' AND da.status::text NOT IN ${OFF_STATUSES}`;
  const punchedIn = `AND da."punchInAt" IS NOT NULL AND da.status::text IN ${IN_STATUSES}`;
  const noWord = `AND da.status::text IN ('ABSENT','LWP') AND COALESCE(da."calculationReason", '') NOT IN ${LEAVE_REASONS}`;

  interface Case {
    name: string;
    viewer: any;
    scope: string;
    query: Record<string, string>;
    from: string;
    until: string;
    today: boolean;
  }

  const CASES: Case[] = [
    { name: 'company, Today', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'today' }, from: '2026-11-19', until: '2026-11-19', today: true },
    { name: 'team lead, Today', viewer: viewer(TL), scope: SCOPE.team, query: { period: 'today' }, from: '2026-11-19', until: '2026-11-19', today: true },
    { name: 'company, This week', viewer: viewer(HR), scope: SCOPE.company, query: { period: 'week' }, from: '2026-11-16', until: '2026-11-19', today: false },
    { name: 'company, This month', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'month' }, from: '2026-11-01', until: '2026-11-19', today: false },
    { name: 'team lead, This month', viewer: viewer(TL), scope: SCOPE.team, query: { period: 'month' }, from: '2026-11-01', until: '2026-11-19', today: false },
    { name: 'manager, This month', viewer: viewer(MGR), scope: SCOPE.manager, query: { period: 'month' }, from: '2026-11-01', until: '2026-11-19', today: false },
    { name: 'company, This year', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'year' }, from: '2026-04-01', until: '2026-11-19', today: false },
    { name: 'employee (self), This month', viewer: viewer(E1), scope: SCOPE.self, query: { period: 'month' }, from: '2026-11-01', until: '2026-11-19', today: false },
  ];

  describe.each(CASES)('every KPI equals a count-only SQL query: $name', (c) => {
    let kpis: any;
    beforeAll(async () => {
      const { data } = await insights.dashboard(c.viewer, c.query as any);
      kpis = data!.kpis;
    });

    it('Present (in, of expected)', async () => {
      const of = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)}`);
      const value = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} ${punchedIn}`);
      expect(kpis.present).toEqual(of ? { value, of } : { value: null, of: null });
    });

    it('Late', async () => {
      const late = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} ${punchedIn} AND da."lateMinutes" > 0`);
      expect(kpis.late).toBe(kpis.present.of == null ? null : late);
    });

    it('On Leave (a half day counts as half)', async () => {
      const leave = await n(
        `SELECT SUM(CASE WHEN da.status::text = 'HALF_DAY' THEN 0.5 ELSE 1 END) n ${expectedDays(c.scope, c.from, c.until)} AND da."calculationReason" IN ${LEAVE_REASONS}`,
      );
      expect(kpis.onLeave).toBe(kpis.present.of == null ? null : leave);
    });

    it('Absent (today: no word; longer: settled past days)', async () => {
      const settled = c.today ? '' : `AND da."evaluationState"::text <> 'NEEDS_REVIEW' AND da.date < '2026-11-19'`;
      const absent = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} ${noWord} ${settled}`);
      expect(kpis.absent).toBe(kpis.present.of == null ? null : absent);
    });

    it('Pending Approvals (open fix requests, not the company reader\'s own, plus missing punch-outs this month)', async () => {
      const notOwn = c.scope === SCOPE.company ? `AND r."userId" <> '${c.viewer.id}'` : '';
      const fix = await n(
        `SELECT count(*) n FROM attendance_regularizations r JOIN users u ON u.id = r."userId" WHERE ${c.scope} AND r.status::text IN ${OPEN_FIX} ${notOwn}`,
      );
      const forgot = await n(
        `SELECT count(*) n FROM daily_attendance da JOIN users u ON u.id = da."userId"
         WHERE ${c.scope} AND da.date BETWEEN '2026-11-01' AND '${c.until}'
           AND da."evaluationState"::text = 'NEEDS_REVIEW' AND 'MISSING_PUNCH_OUT' = ANY(da."exceptionFlags")`,
      );
      expect(kpis.pendingApprovals).toEqual({ value: fix + forgot, fixRequests: fix, forgotPunchOut: forgot });
    });

    it('Avg Hours Worked (closed days; Today means yesterday)', async () => {
      const [from, to] = c.today ? ['2026-11-18', '2026-11-18'] : [c.from, c.until];
      const closed = `${expectedDays(c.scope, from, to)} ${punchedIn} AND da."punchOutAt" IS NOT NULL AND da.status::text <> 'MISSING_PUNCH'`;
      const days = await n(`SELECT count(*) n ${closed}`);
      const avg = days ? await n(`SELECT ROUND(AVG(da."workedMinutes")) n ${closed}`) : null;
      expect(kpis.avgHours.minutes).toBe(avg);
      expect(kpis.avgHours.days).toBe(days);
    });
  });

  describe('hand-worked numbers (the same rows as I1)', () => {
    it('company Today equals the old Today page numbers', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'today' });
      expect(data!.kpis).toEqual({
        present: { value: 3, of: 5 },
        late: 1,
        onLeave: 1,
        absent: 1,
        pendingApprovals: { value: 2, fixRequests: 1, forgotPunchOut: 1 },
        avgHours: { minutes: 407, days: 3, span: { from: '2026-11-18', to: '2026-11-18' } },
      });
      expect(data!.charts.todayByStatus.status).toEqual({ in: 2, inLate: 1, leave: 1, notIn: 1, toCheck: 0, expected: 5 });
      expect(data!.charts.presentVsExpected).toEqual([
        { id: DA, name: 'I1 Alpha', present: 3, expected: 4 },
        { id: DB, name: 'I1 Beta', present: 0, expected: 1 },
      ]);
      expect(data!.charts.byDay.rows[3]).toEqual({ key: '2026-11-19', present: 3, leave: 1, absent: 1 });
      expect(data!.asOf).toBe('11:21');
    });

    it('company This month: Absent equals the old month page "Absent days"', async () => {
      const { data } = await insights.dashboard(viewer(HR), { period: 'month' });
      expect(data!.kpis.absent).toBe(2); // E2 16, LEFT 4
      expect(data!.kpis.late).toBe(3);
      expect(data!.kpis.onLeave).toBe(1.5);
    });

    it('flags come from the server: Present 3 of 5 is under 80%', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'today' });
      expect(data!.flags.present).toBe(true);
      expect(data!.flags.pendingApprovals).toBe(false);
      expect(data!.flags.presentVsExpected).toBe(true);
    });
  });

  describe('scope: who sees whom', () => {
    it('a manager sees only the people below them', async () => {
      const { data, audience } = await insights.dashboard(viewer(MGR), { period: 'month' });
      expect(audience.kind).toBe('TEAM');
      expect(data!.filters.people.map((p) => p.id)).toEqual([EB]);
      expect(data!.charts.presentVsExpected.map((d) => d.id)).toEqual([DB]);
      expect(data!.kpis.onLeave).toBe(1.5); // EB only
    });

    it('a team lead sees their reports and the employees of their home department, nobody else', async () => {
      const { data } = await insights.dashboard(viewer(TL), { period: 'month' });
      // E1, E2 report to TL; HR is an employee of TL's home department. Not EB, MGR, ADM, LEFT (inactive) or SYS.
      expect(data!.filters.people.map((p) => p.id).sort()).toEqual([E1, E2, HR].sort());
    });

    it('an employee sees only themself, whatever filter they send', async () => {
      const own = await insights.dashboard(viewer(E1), { period: 'month' });
      expect(own.audience.kind).toBe('SELF');
      expect(own.data!.filters.people.map((p) => p.id)).toEqual([E1]);
      expect(own.data!.kpis.present).toEqual({ value: 3, of: 3 });
      const other = await insights.dashboard(viewer(E1), { period: 'month', personId: E2 });
      expect(other.data!.kpis.present).toEqual({ value: null, of: null });
      expect(other.data!.kpis.pendingApprovals.value).toBe(0);
    });

    it('"view=me" gives a manager their own numbers only', async () => {
      const { data, audience } = await insights.dashboard(viewer(TL), { period: 'today', view: 'me' });
      expect(audience.kind).toBe('SELF');
      expect(data!.kpis.absent).toBe(1); // TL's own settled-absent today
      expect(data!.filters.people.map((p) => p.id)).toEqual([TL]);
    });

    it('a team lead cannot reach a person outside their team through the Person filter', async () => {
      const { data } = await insights.dashboard(viewer(TL), { period: 'month', personId: EB });
      expect(data!.kpis.present).toEqual({ value: null, of: null });
      expect(data!.charts.presentVsExpected).toEqual([]);
    });

    it('the Department and Person filters narrow the company view', async () => {
      const dept = await insights.dashboard(viewer(ADM), { period: 'today', departmentId: DB });
      expect(dept.data!.kpis.present).toEqual({ value: 0, of: 1 }); // EB on leave
      expect(dept.data!.filters.departmentId).toBe(DB);
      const person = await insights.dashboard(viewer(ADM), { period: 'today', personId: E2 });
      expect(person.data!.kpis.present).toEqual({ value: 1, of: 1 });
      expect(person.data!.kpis.late).toBe(1);
    });
  });

  it('never writes', async () => {
    const before = [await prisma.dailyAttendance.count(), await prisma.attendanceRegularization.count(), await prisma.user.count()];
    for (const c of CASES) await insights.dashboard(c.viewer, c.query as any);
    expect([await prisma.dailyAttendance.count(), await prisma.attendanceRegularization.count(), await prisma.user.count()]).toEqual(before);
  });
});
