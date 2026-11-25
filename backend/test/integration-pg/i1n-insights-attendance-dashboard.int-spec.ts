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
 * 2026-11-19 11:30 IST), plus one reporting line: EB reports to MGR, and two
 * people with no department on 20 Oct: ND_IN heads department B (so an admin
 * whose top bar is on B sees them), ND_OUT does not. Attendance profiles say
 * who is expected on a working day with no record (the report's rule): E1 and
 * MGR from 16 Nov; nobody else. Three people exist only in June 2026, for the
 * year view: X_EX (management exempt), X_NP (no profile at all, an absence
 * stored on a Saturday, a record before joining) and X_GONE (inactive, nothing
 * recorded: the report does not list them).
 * Names are invented; addresses use @integration.invalid.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAccessService } from '../../src/modules/platform/insights/insights-access.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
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
const ND_IN = 'u-i1-nd-in';
const ND_OUT = 'u-i1-nd-out';
const X_EX = 'u-i1-x-ex';
const X_NP = 'u-i1-x-np';
const X_GONE = 'u-i1-x-gone';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD',
  [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [EB]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
  [ND_IN]: 'EMPLOYEE', [ND_OUT]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string | null> = {
  [ADM]: DA, [HR]: DA, [MGR]: DB, [TL]: DA, [E1]: DA, [E2]: DA, [EB]: DB, [LEFT]: DA, [SYS]: DA,
  [ND_IN]: null, [ND_OUT]: null,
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
  /** The same service with attendance processing DISABLED (the setting itself is never written). */
  let disabled: AttendanceInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAccessService({ mode: async () => ({ mode: 'OFFICIAL' }) } as any);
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
    insights = new AttendanceInsightsService(prisma, tva, scopes, availability, calendar as any, compOff as any, policies as any);
    const processingOff = new InsightsAccessService({ mode: async () => ({ mode: 'DISABLED' }) } as any);
    disabled = new AttendanceInsightsService(prisma, tva, scopes, processingOff, calendar as any, compOff as any, policies as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        attendance_regularizations, daily_attendance, attendance_month_closes, leave_requests, manager_dept_access,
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
    await prisma.managerDeptAccess.create({ data: { managerId: ND_IN, departmentId: DB } as any });
    // Attendance applies to E1 and MGR from 16 Nov; before that, and for everyone else, a profile says it is not required.
    const notRequired = (userId: string, effectiveTo: Date | null = null) => ({
      userId, category: 'REGULAR_EMPLOYEE', attendanceRequired: false, effectiveFrom: ist('2025-04-01', '00:00'), effectiveTo,
    });
    await prisma.employeeAttendanceProfile.createMany({
      data: [
        notRequired(E1, ist('2026-11-15', '12:00')),
        notRequired(MGR, ist('2026-11-15', '12:00')),
        ...[ADM, HR, TL, E2, EB, LEFT, SYS, ND_IN, ND_OUT].map((id) => notRequired(id)),
        { userId: E1, category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveFrom: ist('2026-11-16', '00:00') },
        { userId: MGR, category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveFrom: ist('2026-11-16', '00:00') },
      ] as any,
    });
    // June-only people (seen by the year view): employed 1-30 Jun 2026, inactive since.
    for (const id of [X_EX, X_NP, X_GONE]) {
      await prisma.user.create({
        data: {
          id, roleId: roleIds.EMPLOYEE, name: id.replace('u-i1-', 'Person '), departmentId: DA,
          email: `${id}@integration.invalid`, password: 'x', isActive: false,
          joiningDate: id === X_GONE ? ist('2025-04-01', '00:00') : ist('2026-06-01', '00:00'),
          lastWorkingDate: id === X_GONE ? null : ist('2026-06-30', '00:00'),
        } as any,
      });
    }
    await prisma.employeeAttendanceProfile.create({
      data: { userId: X_EX, category: 'MANAGEMENT_EXEMPT', attendanceRequired: true, effectiveFrom: ist('2026-06-01', '00:00') } as any,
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
        day(ND_IN, '2026-10-20', { punchInAt: ist('2026-10-20', '09:00'), punchOutAt: ist('2026-10-20', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(ND_OUT, '2026-10-20', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(X_EX, '2026-06-10', { punchInAt: ist('2026-06-10', '09:00'), punchOutAt: ist('2026-06-10', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(X_NP, '2026-06-13', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }), // a Saturday: to review
        day(X_NP, '2026-05-29', { punchInAt: ist('2026-05-29', '09:00'), punchOutAt: ist('2026-05-29', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }), // before joining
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

  it('the June-only people follow the report: exempt, no profile, a record before joining, not listed', async () => {
    const month = async (personId: string, m = '2026-06') => (await insights.dashboard(viewer(ADM), { period: 'month', month: m, personId } as any)).data!.kpis;
    // Management exempt: only the stored day is expected.
    expect((await month(X_EX)).present).toMatchObject({ value: 1, of: 1, noResultDays: 0 });
    // No profile: all 22 June weekdays with no record are expected (unresolved in the report), plus the
    // Saturday absence, which is to review, never absent.
    const np = await month(X_NP);
    expect(np.present).toMatchObject({ value: 0, of: 23, noResultDays: 22 });
    expect(np.toReview).toBe(1);
    expect(np.absent).toBe(0);
    // 29 May is before joining: May shows nothing for them.
    expect((await month(X_NP, '2026-05')).present.of).toBeNull();
    // Inactive with nothing recorded: the report does not list them.
    expect((await month(X_GONE)).present.of).toBeNull();
  });

  // ── Count-only SQL, written from the console's rules (the monthly report's), not from the code ─

  const PRESENT_STATUSES = `('PRESENT','LATE','LATE_EXEMPTED')`;
  /**
   * A day under review: never present, late, absent or leave. Includes an absence
   * stored on a weekend (the test calendar's days off): the report holds it for review.
   */
  const REVIEW = `(da."evaluationState"::text = 'NEEDS_REVIEW' OR da.status::text IN ('MISSING_PUNCH','PENDING_REGULARIZATION','GEO_MISMATCH','FACE_MISSING')
    OR ((da.status::text = 'ABSENT' OR (da.status::text = 'LWP' AND COALESCE(da."calculationReason", '') <> 'APPROVED_UNPAID_LEAVE')) AND extract(isodow FROM da.date) >= 6))`;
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
  const local = (col: string) => `((${col}) AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date`;
  /** Inside employment on day D: the report counts nothing before joining or after the last working day. */
  const employed = (D: string) => `(u."joiningDate" IS NULL OR ${local('u."joiningDate"')} <= ${D})
        AND (u."lastWorkingDate" IS NULL OR ${local('u."lastWorkingDate"')} >= ${D})`;
  /** Listed by the report in D's month: active and employed in it, or a record in it, or an employment period overlapping it. */
  const listed = (D: string) => {
    const first = `date_trunc('month', ${D})::date`;
    const last = `(date_trunc('month', ${D}) + interval '1 month - 1 day')::date`;
    return `((u."isActive" AND (u."joiningDate" IS NULL OR ${local('u."joiningDate"')} <= ${last}) AND (u."lastWorkingDate" IS NULL OR ${local('u."lastWorkingDate"')} >= ${first}))
        OR EXISTS (SELECT 1 FROM daily_attendance y WHERE y."userId" = u.id AND y.date BETWEEN ${first} AND ${last})
        OR EXISTS (SELECT 1 FROM employment_periods ep WHERE ep."userId" = u.id AND ep."startDate" <= ${last} AND (ep."endDate" IS NULL OR ep."endDate" >= ${first})))`;
  };
  /** The profile in force on D (latest start covering D, business dates, both ends inclusive) does not exempt the day; no profile counts. */
  const expectedWithoutRecord = (D: string) => {
    const covers = (t: string) => `${t}."userId" = u.id AND ${local(`${t}."effectiveFrom"`)} <= ${D} AND (${t}."effectiveTo" IS NULL OR ${local(`${t}."effectiveTo"`)} >= ${D})`;
    return `NOT EXISTS (SELECT 1 FROM employee_attendance_profiles p WHERE ${covers('p')}
          AND (NOT p."attendanceRequired" OR p.category::text = 'MANAGEMENT_EXEMPT')
          AND NOT EXISTS (SELECT 1 FROM employee_attendance_profiles q WHERE ${covers('q')} AND q."effectiveFrom" > p."effectiveFrom"))`;
  };
  // Stored expected days: any non-off record inside employment.
  const expectedDays = (scope: string, from: string, to: string) =>
    `FROM daily_attendance da JOIN users u ON u.id = da."userId"
     WHERE ${scope} AND da.date BETWEEN '${from}' AND '${to}' AND da.status::text NOT IN ${OFF_STATUSES} AND ${employed('da.date')}`;
  // Present: a present status on a day not under review; no punch-in time needed.
  const present = `AND da.status::text IN ${PRESENT_STATUSES} AND NOT ${REVIEW}`;
  // Days with no result: weekdays (the test calendar's working days) up to and
  // including today, for a person the report lists that month, inside their
  // employment, whose profile in force does not exempt the day (no profile counts),
  // with no day record of any kind.
  const noResultDays = (scope: string, from: string, until: string) => {
    const last = until < '2026-11-19' ? until : '2026-11-19';
    return `FROM users u CROSS JOIN generate_series('${from}'::date, '${last}'::date, interval '1 day') g(day)
      WHERE ${scope} AND extract(isodow FROM g.day) < 6
        AND ${employed('g.day::date')} AND ${listed('g.day::date')} AND ${expectedWithoutRecord('g.day::date')}
        AND NOT EXISTS (SELECT 1 FROM daily_attendance x WHERE x."userId" = u.id AND x.date = g.day::date)`;
  };
  // Days off worked (the monthly report's "holiday worked", counted in its Present Days):
  // a punch-in or a started work session, inside employment, on a day stored as
  // HOLIDAY/WEEKLY_OFF (today only once settled), or on a weekend before today with
  // no record of any kind.
  const workedOffDays = (scope: string, from: string, until: string) => {
    const last = until < '2026-11-19' ? until : '2026-11-19';
    return `FROM users u CROSS JOIN generate_series('${from}'::date, '${last}'::date, interval '1 day') g(day)
      WHERE ${scope} AND ${employed('g.day::date')} AND ${listed('g.day::date')}
        AND (EXISTS (SELECT 1 FROM attendance_punch_evidence pe WHERE pe."userId" = u.id AND pe."businessDate" = g.day::date AND pe.type::text = 'PUNCH_IN')
             OR EXISTS (SELECT 1 FROM work_sessions ws WHERE ws."userId" = u.id AND ws.date = g.day::date AND ws."startWorkAt" IS NOT NULL))
        AND (EXISTS (SELECT 1 FROM daily_attendance x WHERE x."userId" = u.id AND x.date = g.day::date AND x.status::text IN ${OFF_STATUSES}
                     AND (g.day::date < '2026-11-19' OR (x."evaluationState"::text <> 'NEEDS_REVIEW' AND COALESCE(x."calculationReason", '') <> 'WORKDAY_IN_PROGRESS')))
             OR (extract(isodow FROM g.day) >= 6 AND g.day::date < '2026-11-19'
                 AND NOT EXISTS (SELECT 1 FROM daily_attendance x WHERE x."userId" = u.id AND x.date = g.day::date)))`;
  };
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

    it('Present (in, of expected; expected includes working days with no record)', async () => {
      const stored = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)}`);
      const missing = await n(`SELECT count(*) n ${noResultDays(c.scope, c.from, c.until)}`);
      const value = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} ${present}`);
      const worked = await n(`SELECT count(*) n ${workedOffDays(c.scope, c.from, c.until)}`);
      const of = stored + missing;
      // Value adds days off worked (as the report's Present Days); expected and the percentage are working days only.
      expect(kpis.present).toEqual(
        of || worked
          ? { value: value + worked, of, percent: of ? Math.round((value * 1000) / of) / 10 : null, noResultDays: missing, workedOff: worked }
          : { value: null, of: null, percent: null, noResultDays: 0, workedOff: 0 },
      );
    });

    it('Late', async () => {
      const late = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} ${present} AND da."punchInAt" IS NOT NULL AND da."lateMinutes" > 0`);
      expect(kpis.late).toBe(kpis.present.of == null ? null : late);
      // Share of present working days (days off worked are not in it).
      const presentWorking = kpis.present.value == null ? null : kpis.present.value - kpis.present.workedOff;
      expect(kpis.latePercent).toBe(presentWorking ? Math.round((late * 1000) / presentWorking) / 10 : null);
    });

    it('On Leave (a half day counts as half)', async () => {
      const leave = await n(
        `SELECT SUM(CASE WHEN da.status::text = 'HALF_DAY' THEN 0.5 ELSE 1 END) n ${expectedDays(c.scope, c.from, c.until)} AND NOT ${REVIEW}
           AND (da.status::text = 'LEAVE' OR (da.status::text = 'LWP' AND da."calculationReason" = 'APPROVED_UNPAID_LEAVE') OR (da.status::text = 'HALF_DAY' AND da."calculationReason" = 'APPROVED_HALF_DAY_LEAVE'))`,
      );
      expect(kpis.onLeave).toBe(kpis.present.of == null ? null : leave);
    });

    it('Absent (today: no word; longer: settled past days)', async () => {
      // Longer periods: settled ABSENT, or LWP that is not approved leave (the report's absent days).
      const settledAbsent = `AND NOT ${REVIEW} AND (da.status::text = 'ABSENT' OR (da.status::text = 'LWP' AND COALESCE(da."calculationReason", '') <> 'APPROVED_UNPAID_LEAVE'))`;
      const absent = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} ${c.today ? `${noWord} AND da."punchInAt" IS NULL` : settledAbsent}`);
      expect(kpis.absent).toBe(kpis.present.of == null ? null : absent);
    });

    it('Half days and To review (the report\'s Half Days; its Unresolved Days less the days with no record)', async () => {
      const half = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} AND da.status::text = 'HALF_DAY' AND NOT ${REVIEW}`);
      const review = await n(`SELECT count(*) n ${expectedDays(c.scope, c.from, c.until)} AND ${REVIEW}`);
      expect(kpis.halfDays).toBe(kpis.present.of == null ? null : half);
      expect(kpis.toReview).toBe(kpis.present.of == null ? null : review);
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
      const closed = `${expectedDays(c.scope, from, to)} ${present} AND da."punchInAt" IS NOT NULL AND da."punchOutAt" IS NOT NULL`;
      const days = await n(`SELECT count(*) n ${closed}`);
      const avg = days ? await n(`SELECT ROUND(AVG(da."workedMinutes")) n ${closed}`) : null;
      expect(kpis.avgHours.minutes).toBe(avg);
      expect(kpis.avgHours.days).toBe(days);
    });
  });

  describe('hand-worked numbers (the same rows as I1)', () => {
    it('company Today, with the console rules (MGR has no record yet today: not evaluated)', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'today' });
      expect(data!.kpis).toEqual({
        present: { value: 3, of: 6, percent: 50, noResultDays: 1, workedOff: 0 },
        late: 1,
        latePercent: 33.3,
        onLeave: 1,
        absent: 1,
        halfDays: 0,
        toReview: 0,
        pendingApprovals: { value: 2, fixRequests: 1, forgotPunchOut: 1 },
        // Console rule: EB's half day (18 Nov) is not a present day, so not a closed present day: (480 + 500) / 2.
        avgHours: { minutes: 490, days: 2, span: { from: '2026-11-18', to: '2026-11-18' } },
      });
      expect(data!.charts.todayByStatus.status).toEqual({ in: 2, inLate: 1, leave: 1, halfDay: 0, notIn: 1, toCheck: 0, notEvaluated: 1, expected: 6 });
      expect(data!.charts.presentVsExpected).toEqual([
        { id: DA, name: 'I1 Alpha', present: 3, expected: 4 },
        { id: DB, name: 'I1 Beta', present: 0, expected: 2 }, // EB on leave, MGR not evaluated yet
      ]);
      expect(data!.charts.byDay.rows[3]).toEqual({ key: '2026-11-19', present: 3, leave: 1, absent: 1, notEvaluated: 1 });
      expect(data!.asOf).toBe('11:21');
    });

    it('company This month: Absent equals the old month page "Absent days"', async () => {
      const { data } = await insights.dashboard(viewer(HR), { period: 'month' });
      expect(data!.kpis.absent).toBe(3); // E2 16, LEFT 4, and TL's settled absence today (counted as the report does)
      expect(data!.kpis.late).toBe(3);
      expect(data!.kpis.onLeave).toBe(1.5);
    });

    it('company This month: expected includes the 5 working days with no record, today included', async () => {
      const { data } = await insights.dashboard(viewer(HR), { period: 'month' });
      // MGR 16, 17, 18, 19 (today: no record yet, "not evaluated" as on the console) and E1 16 Nov.
      expect(data!.kpis.present.noResultDays).toBe(5);
      expect(data!.kpis.absent).toBe(3); // never absent: nobody checked those days
      const groups = data!.charts.presentVsExpected;
      expect(groups.reduce((t, g) => t + g.expected, 0)).toBe(data!.kpis.present.of);
      // EB 18 (half day: not present), EB 19 (leave) + MGR 16, 17, 18, 19 (no record).
      expect(groups.find((g) => g.id === DB)).toEqual({ id: DB, name: 'I1 Beta', present: 0, expected: 6 });
    });

    it('team lead This month: expected days per person equal the old month page (E1 4, E2 4)', async () => {
      const { data } = await insights.dashboard(viewer(TL), { period: 'month' });
      // E2 18 (missing punch, under review) is not present (console rule): 4 of 8.
      expect(data!.kpis.present).toEqual({ value: 4, of: 8, percent: 50, noResultDays: 1, workedOff: 0 });
    });

    it('a past Today with missing records shows them as "not evaluated" in the donut of that day', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'today', date: '2026-11-16' });
      // 16 Nov: E2 settled absent (stored); E1 and MGR have no record.
      expect(data!.kpis.present).toEqual({ value: 0, of: 3, percent: 0, noResultDays: 2, workedOff: 0 });
      expect(data!.charts.todayByStatus.status).toEqual({ in: 0, inLate: 0, leave: 0, halfDay: 0, notIn: 1, toCheck: 0, notEvaluated: 2, expected: 3 });
      // Coverage next to every rate: 1 of the 3 expected people has a record that day.
      expect(data!.coverage.kpis).toEqual({ recorded: 1, expected: 3 });
    });

    it('flags come from the server: Present 3 of 5 is under 80%', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'today' });
      expect(data!.flags.present).toBe(true);
      expect(data!.flags.pendingApprovals).toBe(false);
      expect(data!.flags.presentVsExpected).toBe(true);
    });
  });

  describe('processing DISABLED (owner decision, 24 Nov 2026): the same stored records, the same numbers', () => {
    const cases: Array<[string, any]> = [
      ['company Today', { period: 'today' }],
      ['company This month', { period: 'month' }],
      ['company This year', { period: 'year' }],
      ['a past Today with missing records', { period: 'today', date: '2026-11-16' }],
    ];
    it.each(cases)('%s: numbers are sent, equal to OFFICIAL mode, with coverage', async (_label, query) => {
      const [official, off] = await Promise.all([insights.dashboard(viewer(ADM), query), disabled.dashboard(viewer(ADM), query)]);
      expect(off.processing).toEqual({ mode: 'DISABLED', official: false });
      expect(off.data).not.toBeNull();
      const { generatedAt: _a, ...offData } = off.data as any;
      const { generatedAt: _b, ...officialData } = official.data as any;
      expect(offData).toEqual(officialData);
      expect(off.data.coverage.kpis).not.toBeNull();
    });

    it('This month: coverage says how many expected days have a record (the rest are not evaluated, never absent)', async () => {
      const { data } = await disabled.dashboard(viewer(HR), { period: 'month' });
      // present.of counts stored expected days plus the working days with no record (today included).
      expect(data.coverage.kpis).toEqual({ recorded: data.kpis.present.of! - data.kpis.present.noResultDays!, expected: data.kpis.present.of });
      expect(data.kpis.present.noResultDays).toBe(5);
      expect(data.kpis.absent).toBe(3);
    });

    it('an employee still sees only themselves ("myself" view)', async () => {
      const { audience, data } = await disabled.dashboard(viewer(E1), {});
      expect(audience.kind).toBe('SELF');
      expect(data.filters.people.map((p) => p.id)).toEqual([E1]);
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
      // Same as the old My attendance page: 3 days in of 4 (16 Nov has no record but attendance applied).
      expect(own.data!.kpis.present).toEqual({ value: 3, of: 4, percent: 75, noResultDays: 1, workedOff: 0 });
      const other = await insights.dashboard(viewer(E1), { period: 'month', personId: E2 });
      expect(other.data!.kpis.present).toEqual({ value: null, of: null, percent: null, noResultDays: 0, workedOff: 0 });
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
      expect(data!.kpis.present).toEqual({ value: null, of: null, percent: null, noResultDays: 0, workedOff: 0 });
      expect(data!.charts.presentVsExpected).toEqual([]);
    });

    it('the Department and Person filters narrow the company view', async () => {
      const dept = await insights.dashboard(viewer(ADM), { period: 'today', departmentId: DB });
      expect(dept.data!.kpis.present).toEqual({ value: 0, of: 2, percent: 0, noResultDays: 1, workedOff: 0 }); // EB on leave, MGR no record yet today
      expect(dept.data!.filters.departmentId).toBe(DB);
      const person = await insights.dashboard(viewer(ADM), { period: 'today', personId: E2 });
      expect(person.data!.kpis.present).toEqual({ value: 1, of: 1, percent: 100, noResultDays: 0, workedOff: 0 });
      expect(person.data!.kpis.late).toBe(1);
    });
  });

  describe('an admin with a top-bar department (B) plus page filters', () => {
    const topBarB = () => viewer(ADM, { viewDepartmentId: DB });

    it('the top bar narrows the company view to B: members, the head of B, plus the admin (as the old Today page did)', async () => {
      const { data, audience } = await insights.dashboard(topBarB(), { period: 'today' });
      expect(audience.departmentId).toBe(DB);
      // EB on leave, MGR no record yet today ("not evaluated", as on the console), ADM in.
      expect(data!.kpis.present).toEqual({ value: 1, of: 3, percent: 33.3, noResultDays: 1, workedOff: 0 });
      expect(data!.kpis.onLeave).toBe(1);
      expect(data!.filters.people.map((p) => p.id).sort()).toEqual([ADM, EB, MGR, ND_IN].sort());
      expect(data!.filters.noDepartment).toBe(true);
    });

    it('(a) a Department outside the top bar (A) adds nobody from A: only the admin themself is left', async () => {
      const { data } = await insights.dashboard(topBarB(), { period: 'today', departmentId: DA });
      expect(data!.kpis.present).toEqual({ value: 1, of: 1, percent: 100, noResultDays: 0, workedOff: 0 }); // ADM only, not E1, E2, TL
      expect(data!.kpis.pendingApprovals).toEqual({ value: 0, fixRequests: 0, forgotPunchOut: 0 }); // E1's request, E2's punch-out are in A
      expect(data!.charts.presentVsExpected.map((g) => g.id)).toEqual([DA]);
    });

    it('(b) a Person outside the top bar (E1) matches nobody', async () => {
      const { data } = await insights.dashboard(topBarB(), { period: 'month', personId: E1 });
      expect(data!.kpis.present).toEqual({ value: null, of: null, percent: null, noResultDays: 0, workedOff: 0 });
      expect(data!.kpis.pendingApprovals.value).toBe(0);
      expect(data!.charts.presentVsExpected).toEqual([]);
    });

    it('"No department" under the top bar: only people with no department who are inside the B view', async () => {
      const { data } = await insights.dashboard(topBarB(), { period: 'month', month: '2026-10', departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
      expect(data!.kpis.present).toEqual({ value: 1, of: 1, percent: 100, noResultDays: 0, workedOff: 0 }); // ND_IN, never ND_OUT
      expect(data!.kpis.absent).toBe(0);
      expect(data!.charts.presentVsExpected).toEqual([{ id: null, name: null, present: 1, expected: 1 }]);
    });
  });

  describe('"No department" filter', () => {
    it('the whole company: everyone in scope with no department, and only them', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month', month: '2026-10', departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.kpis.present).toEqual({ value: 1, of: 2, percent: 50, noResultDays: 0, workedOff: 0 }); // ND_IN in, ND_OUT absent
      expect(data!.kpis.absent).toBe(1);
      expect(data!.filters.noDepartment).toBe(true);
    });

    it('never widens: a team lead whose team all have a department gets nobody, and is not offered the choice', async () => {
      const { data } = await insights.dashboard(viewer(TL), { period: 'month', month: '2026-10', departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.kpis.present).toEqual({ value: null, of: null, percent: null, noResultDays: 0, workedOff: 0 });
      expect(data!.filters.noDepartment).toBe(false);
    });

    it('an employee choosing it sees nobody else', async () => {
      const { data } = await insights.dashboard(viewer(ND_OUT), { period: 'month', month: '2026-10', departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.kpis.present).toEqual({ value: 0, of: 1, percent: 0, noResultDays: 0, workedOff: 0 }); // themself only
    });
  });

  it('never writes', async () => {
    const before = [await prisma.dailyAttendance.count(), await prisma.attendanceRegularization.count(), await prisma.user.count()];
    for (const c of CASES) await insights.dashboard(c.viewer, c.query as any);
    expect([await prisma.dailyAttendance.count(), await prisma.attendanceRegularization.count(), await prisma.user.count()]).toEqual(before);
  });
});
