/**
 * Insights dashboard 06 (People) in the Night Blue layout, against real
 * PostgreSQL: GET /insights/people/dashboard.
 *
 * Three kinds of check:
 *  - every KPI that shows a number equals a count-only SQL query over the
 *    same rows and the same scope (company, admin top-bar department, the
 *    Department / Person filters, "No department"), for Today, This month,
 *    Last month and This year;
 *  - empty groups: a person with no department and a person with no
 *    employment type form "No department" / "No type", counted and added in;
 *  - scope: the dashboard is HR and admins only (decision P13, registry F3),
 *    so a manager, a team lead and an employee are refused whatever filter
 *    they send; the filters only ever narrow the company view.
 *
 * The seed is the I6 seed (same synthetic people, "now" Thursday 2026-11-19
 * 11:30 IST) plus OLGA, who has no department. Names are invented;
 * addresses use @integration.invalid.
 *
 * OLGA also has manager access to Alpha (manager_dept_access), so an admin
 * whose top-bar department is Alpha sees her; with top-bar Beta she is
 * outside the view. Nobody's company numbers change.
 *
 * Hand-worked (company, today): headcount 15 (the I6 14 plus OLGA), joined
 * this month 2, left 1, serving notice 2, on probation 3 (1 not recorded:
 * GAURI); departments Alpha 10, Beta 4, No department 1; staff types
 * Contract 2 (OM, OLGA), Full-time 11, Intern 1, No type 1 (GAURI).
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { PeopleInsightsService } from '../../src/modules/platform/insights/people/people-insights.service';
import { OPEN_EXIT_STATES } from '../../src/modules/platform/insights/people/people.definitions';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const TODAY = '2026-11-19';
const DA = 'd-i6n-a';
const DB = 'd-i6n-b';

interface Seed {
  role: string;
  dept: string | null;
  name: string;
  isActive?: boolean;
  isHR?: boolean;
  system?: boolean;
  joiningDate?: string;
  lastWorkingDate?: string;
  employmentType?: string | null;
  employmentState?: string;
  /** [start, end|null, probation|null] */
  periods?: Array<[string, string | null, string | null]>;
}

const P: Record<string, Seed> = {
  ADM: { role: 'ADMIN', dept: DA, name: 'I6n Admin', periods: [['2024-01-01', null, 'CONFIRMED']] },
  HR: { role: 'EMPLOYEE', dept: DA, name: 'I6n Hr', isHR: true, periods: [['2025-06-01', null, 'CONFIRMED']] },
  RAVI: { role: 'MANAGER', dept: DA, name: 'Ravi I6n', periods: [['2024-01-01', null, 'CONFIRMED']] },
  QUINN: { role: 'TEAM_LEAD', dept: DB, name: 'Quinn I6n', periods: [['2025-01-01', null, 'CONFIRMED']] },
  ASHA: { role: 'EMPLOYEE', dept: DA, name: 'Asha I6n', periods: [['2026-11-03', null, 'PROBATION']] },
  BINA: { role: 'INTERN', dept: DB, name: 'Bina I6n', employmentType: 'Intern', periods: [['2026-11-19', null, 'PROBATION']] },
  CHETAN: { role: 'EMPLOYEE', dept: DB, name: 'Chetan I6n', isActive: false, employmentState: 'SCHEDULED_TO_JOIN', periods: [['2026-12-01', null, null]] },
  DEV: { role: 'EMPLOYEE', dept: DA, name: 'Dev I6n', isActive: false, lastWorkingDate: '2026-11-10', periods: [['2024-05-01', '2026-11-10', 'CONFIRMED']] },
  ESHA: { role: 'EMPLOYEE', dept: DB, name: 'Esha I6n', periods: [['2025-02-01', null, 'CONFIRMED']] },
  FARID: { role: 'EMPLOYEE', dept: DA, name: 'Farid I6n', periods: [['2025-03-01', null, 'CONFIRMED']] },
  GAURI: { role: 'EMPLOYEE', dept: DB, name: 'Gauri I6n', joiningDate: '2023-07-01', employmentType: null },
  HARI: { role: 'EMPLOYEE', dept: DA, name: 'Hari I6n' },
  INDU: { role: 'EMPLOYEE', dept: DA, name: 'Indu I6n', isActive: false, lastWorkingDate: '2026-09-30', periods: [['2024-01-01', '2026-09-30', 'CONFIRMED']] },
  JAI: { role: 'EMPLOYEE', dept: DB, name: 'Jai I6n', isActive: false, employmentState: 'DEACTIVATED', periods: [['2024-02-01', null, 'CONFIRMED']] },
  KAVYA: { role: 'EMPLOYEE', dept: DA, name: 'Kavya I6n', periods: [['2023-01-01', '2026-06-30', 'CONFIRMED'], ['2026-07-01', null, 'CONFIRMED']] },
  LALIT: { role: 'EMPLOYEE', dept: DA, name: 'Lalit I6n', periods: [['2022-01-01', '2026-05-15', 'CONFIRMED'], ['2026-10-20', null, 'PROBATION']] },
  MIRA: { role: 'EMPLOYEE', dept: DB, name: 'Mira I6n', isActive: false, lastWorkingDate: '2026-10-31', periods: [['2025-01-01', '2026-10-31', 'CONFIRMED']] },
  NIKHIL: { role: 'EMPLOYEE', dept: DA, name: 'Nikhil I6n', lastWorkingDate: '2026-12-10', periods: [['2025-08-01', null, 'CONFIRMED']] },
  OM: { role: 'EMPLOYEE', dept: DA, name: 'Om I6n', employmentType: 'Contract', periods: [['2024-09-01', null, 'CONFIRMED']] },
  PIA: { role: 'EMPLOYEE', dept: DA, name: 'Pia I6n', employmentType: ' full-time ', periods: [['2025-04-01', null, 'CONFIRMED']] },
  UMA: { role: 'EMPLOYEE', dept: DA, name: 'Uma I6n', isActive: false, employmentState: 'DEACTIVATED', periods: [['2023-03-01', null, 'CONFIRMED']] },
  VED: { role: 'EMPLOYEE', dept: DA, name: 'Ved I6n', isActive: false, employmentState: 'DEACTIVATED', lastWorkingDate: '2026-08-20', periods: [['2024-06-01', null, 'CONFIRMED']] },
  OLGA: { role: 'EMPLOYEE', dept: null, name: 'Olga I6n', employmentType: 'Contract', periods: [['2025-05-01', null, 'CONFIRMED']] },
  SYS: { role: 'EMPLOYEE', dept: DA, name: 'I6n System', system: true, periods: [['2024-01-01', null, null]] },
};
const id = (key: string) => `u-i6n-${key.toLowerCase()}`;
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const viewer = (key: string, extra: Record<string, unknown> = {}) => ({ id: id(key), role: { name: P[key].role }, departmentId: P[key].dept, isHR: P[key].isHR === true, ...extra });

describe('I6N insights people Night Blue dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: PeopleInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ people: true }) } as any,
      { mode: async () => ({ mode: 'SHADOW' }) } as any,
    );
    insights = new PeopleInsightsService(prisma, tva, scopes, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        department_transfer_impacts, department_transfers, fnf_adjustment_requests, fnf_settlements,
        exit_clearance_items, exit_cases, employment_periods,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I6n Alpha' }, { id: DB, name: 'I6n Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i6n-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [key, s] of Object.entries(P)) {
      await prisma.user.create({
        data: {
          id: id(key),
          roleId: roleIds[s.role],
          name: s.name,
          departmentId: s.dept,
          email: `${id(key)}@integration.invalid`,
          password: 'x',
          isHR: s.isHR === true,
          isActive: s.isActive ?? true,
          isSystemAccount: s.system === true,
          joiningDate: s.joiningDate ? day(s.joiningDate) : null,
          lastWorkingDate: s.lastWorkingDate ? day(s.lastWorkingDate) : null,
          ...(s.employmentType !== undefined ? { employmentType: s.employmentType } : {}),
          ...(s.employmentState ? { employmentState: s.employmentState } : {}),
        } as any,
      });
      for (const [i, [start, end, probation]] of (s.periods ?? []).entries()) {
        await prisma.employmentPeriod.create({
          data: {
            id: `ep-i6n-${key.toLowerCase()}-${i}`,
            userId: id(key),
            startDate: day(start),
            endDate: end ? day(end) : null,
            startReason: i === 0 ? 'NEW_HIRE' : 'REHIRE',
            endReason: end ? (key === 'KAVYA' ? 'OTHER' : 'RESIGNATION') : null,
            probationStatus: probation,
          } as any,
        });
      }
    }

    const admin = id('ADM');
    const exitCase = (key: string, state: string, lwd: string, extra: Record<string, unknown> = {}) => ({
      id: `ex-i6n-${key.toLowerCase()}`,
      userId: id(key),
      employmentPeriodId: `ep-i6n-${key.toLowerCase()}-0`,
      state,
      resignedOn: day('2026-09-01'),
      noticeDays: 30,
      noticeSource: 'POLICY_CONFIRMED',
      lastWorkingDay: day(lwd),
      ...extra,
    });
    const separated = { separatedAt: ist('2026-11-11', '00:01'), separatedById: admin };
    await prisma.exitCase.createMany({
      data: [
        exitCase('DEV', 'CLEARANCE_IN_PROGRESS', '2026-11-10', separated),
        exitCase('ESHA', 'NOTICE_RUNNING', '2026-12-05'),
        exitCase('FARID', 'NOTICE_RUNNING', '2026-11-19'),
        exitCase('INDU', 'COMPLETED', '2026-09-30', separated),
        exitCase('MIRA', 'CLEARED', '2026-10-31', separated),
        exitCase('PIA', 'WITHDRAWN', '2026-11-25', { withdrawnAt: ist('2026-10-10'), withdrawnById: id('PIA') }),
      ] as any,
    });
    // OLGA (no department) heads Alpha: inside a top-bar Alpha view, outside a top-bar Beta one.
    await prisma.managerDeptAccess.create({ data: { managerId: id('OLGA'), departmentId: DA } as any });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Count-only SQL, written from the definitions, not from the code ──────
  async function n(sql: string): Promise<number> {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: unknown }>>(sql);
    return r.n == null ? 0 : Number(r.n);
  }
  /** Employment spans per person (P1): periods (an open one ends on a later profile last working day), else profile dates. */
  const spans = (scope: string) => `WITH sp AS (
      SELECT u.id AS uid, u."isActive" AS active, p."startDate" AS s,
             COALESCE(p."endDate", CASE WHEN u."lastWorkingDate"::date >= p."startDate" THEN u."lastWorkingDate"::date END) AS e,
             p."probationStatus"::text AS probation
        FROM users u JOIN employment_periods p ON p."userId" = u.id WHERE ${scope}
      UNION ALL
      SELECT u.id, u."isActive", u."joiningDate"::date,
             CASE WHEN u."lastWorkingDate"::date >= u."joiningDate"::date THEN u."lastWorkingDate"::date END, NULL
        FROM users u WHERE ${scope} AND u."joiningDate" IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM employment_periods p WHERE p."userId" = u.id))`;
  /** Works here on D, sign-in off with no end date left out (P3). */
  const covers = (date: string) => `s <= DATE '${date}' AND (e IS NULL OR e >= DATE '${date}') AND (active OR e IS NOT NULL)`;
  const sql = {
    headcount: (scope: string, date: string) => `${spans(scope)} SELECT count(DISTINCT uid) AS n FROM sp WHERE ${covers(date)}`,
    // A start that follows straight on from an earlier span is a rehire, not a join.
    joined: (scope: string, from: string, to: string) => `${spans(scope)} SELECT count(*) AS n FROM sp a
       WHERE a.s BETWEEN DATE '${from}' AND DATE '${to}'
         AND NOT EXISTS (SELECT 1 FROM sp b WHERE b.uid = a.uid AND b.s < a.s AND (b.e IS NULL OR b.e >= a.s - 1))`,
    left: (scope: string, from: string, to: string) => `${spans(scope)} SELECT count(*) AS n FROM sp a
       WHERE a.e BETWEEN DATE '${from}' AND DATE '${to}'
         AND NOT EXISTS (SELECT 1 FROM sp b WHERE b.uid = a.uid AND b.s > a.s AND b.s <= a.e + 1)`,
    onProbation: (scope: string, date: string) => `${spans(scope)} SELECT count(DISTINCT uid) AS n FROM sp WHERE ${covers(date)} AND probation = 'PROBATION'`,
    servingNotice: (scope: string, date: string) => `SELECT count(DISTINCT x."userId") AS n FROM exit_cases x JOIN users u ON u.id = x."userId"
       WHERE ${scope} AND x.state::text IN (${OPEN_EXIT_STATES.map((s) => `'${s}'`).join(',')}) AND x."lastWorkingDay"::date >= DATE '${date}'`,
  };
  const SCOPE = {
    company: `u."isSystemAccount" = false`,
    // Admin top-bar department B: B's people, the managers heading B (none seeded) and the admin.
    adminB: `u."isSystemAccount" = false AND (u."departmentId" = '${DB}' OR u.id = '${id('ADM')}')`,
    // Admin top-bar department A: A's people, the managers heading A (OLGA) and the admin.
    adminA: `u."isSystemAccount" = false AND (u."departmentId" = '${DA}' OR u.id = '${id('ADM')}'
      OR EXISTS (SELECT 1 FROM manager_dept_access m WHERE m."managerId" = u.id AND m."departmentId" = '${DA}'))`,
    deptA: `u."isSystemAccount" = false AND u."departmentId" = '${DA}'`,
    noDepartment: `u."isSystemAccount" = false AND u."departmentId" IS NULL`,
    asha: `u."isSystemAccount" = false AND u.id = '${id('ASHA')}'`,
  };

  interface Case {
    name: string;
    viewer: any;
    scope: string;
    query: Record<string, string>;
    from: string;
    until: string;
    /** Last day counted for "left": the day before today when the period reaches today. */
    leftTo: string;
  }
  const CASES: Case[] = [
    { name: 'company, Today', viewer: viewer('ADM'), scope: SCOPE.company, query: { period: 'today' }, from: TODAY, until: TODAY, leftTo: '2026-11-18' },
    { name: 'company (HR), This month', viewer: viewer('HR'), scope: SCOPE.company, query: { period: 'month' }, from: '2026-11-01', until: TODAY, leftTo: '2026-11-18' },
    { name: 'company, Last month', viewer: viewer('ADM'), scope: SCOPE.company, query: { period: 'month', month: '2026-10' }, from: '2026-10-01', until: '2026-10-31', leftTo: '2026-10-31' },
    { name: 'company, This year', viewer: viewer('ADM'), scope: SCOPE.company, query: { period: 'year' }, from: '2026-04-01', until: TODAY, leftTo: '2026-11-18' },
    { name: 'admin top-bar department B, This month', viewer: viewer('ADM', { viewDepartmentId: DB }), scope: SCOPE.adminB, query: { period: 'month' }, from: '2026-11-01', until: TODAY, leftTo: '2026-11-18' },
    // Top-bar department plus a page filter: the filter only narrows the top-bar view.
    { name: 'admin top-bar B + Department filter A (outside it), Today', viewer: viewer('ADM', { viewDepartmentId: DB }), scope: `${SCOPE.adminB} AND u."departmentId" = '${DA}'`, query: { period: 'today', departmentId: DA }, from: TODAY, until: TODAY, leftTo: '2026-11-18' },
    { name: 'admin top-bar B + Person filter OM (outside it), Today', viewer: viewer('ADM', { viewDepartmentId: DB }), scope: `${SCOPE.adminB} AND u.id = '${id('OM')}'`, query: { period: 'today', personId: id('OM') }, from: TODAY, until: TODAY, leftTo: '2026-11-18' },
    { name: 'admin top-bar B + "No department", Today', viewer: viewer('ADM', { viewDepartmentId: DB }), scope: `${SCOPE.adminB} AND u."departmentId" IS NULL`, query: { period: 'today', departmentId: NO_DEPARTMENT_FILTER }, from: TODAY, until: TODAY, leftTo: '2026-11-18' },
    { name: 'admin top-bar A + "No department", Today', viewer: viewer('ADM', { viewDepartmentId: DA }), scope: `${SCOPE.adminA} AND u."departmentId" IS NULL`, query: { period: 'today', departmentId: NO_DEPARTMENT_FILTER }, from: TODAY, until: TODAY, leftTo: '2026-11-18' },
    { name: 'Department filter A, This year', viewer: viewer('HR'), scope: SCOPE.deptA, query: { period: 'year', departmentId: DA }, from: '2026-04-01', until: TODAY, leftTo: '2026-11-18' },
    { name: 'Department filter "No department", This month', viewer: viewer('HR'), scope: SCOPE.noDepartment, query: { period: 'month', departmentId: NO_DEPARTMENT_FILTER }, from: '2026-11-01', until: TODAY, leftTo: '2026-11-18' },
    { name: 'Person filter, This month', viewer: viewer('ADM'), scope: SCOPE.asha, query: { period: 'month', personId: id('ASHA') }, from: '2026-11-01', until: TODAY, leftTo: '2026-11-18' },
  ];

  describe.each(CASES)('every KPI equals a count-only SQL query: $name', (c) => {
    let data: any;
    beforeAll(async () => {
      data = (await insights.dashboard(c.viewer, c.query as any)).data;
    });

    it('Headcount', async () => {
      expect(data.kpis.headcount.value).toBe(await n(sql.headcount(c.scope, c.until)));
    });
    it('Joined', async () => {
      expect(data.kpis.joined).toBe(await n(sql.joined(c.scope, c.from, c.until)));
    });
    it('Left', async () => {
      expect(data.kpis.left).toBe(c.leftTo < c.from ? 0 : await n(sql.left(c.scope, c.from, c.leftTo)));
    });
    it('On Probation and Serving Notice (only when the period reaches today)', async () => {
      if (c.until !== TODAY) {
        expect(data.kpis.onProbation).toBeNull();
        expect(data.kpis.servingNotice).toBeNull();
        return;
      }
      expect(data.kpis.onProbation.value).toBe(await n(sql.onProbation(c.scope, TODAY)));
      expect(data.kpis.servingNotice).toBe(await n(sql.servingNotice(c.scope, TODAY)));
    });
    it('People on 3+ Accounts is not available', () => {
      expect(data.kpis.peopleOnThreePlusAccounts).toBeNull();
      expect(data.charts.accountsVsHoursByPerson).toBeNull();
      expect(data.charts.probationEndingByDepartment).toBeNull();
    });
    it('the department groups (empty group included) add up to the headcount', () => {
      if (!data.charts.headcountByDepartment) return;
      const groups = data.charts.headcountByDepartment.rows;
      expect(groups.reduce((t: number, r: any) => t + r.people, 0)).toBe(data.kpis.headcount.value);
      expect(data.charts.staffTypeByDepartment.rows.reduce((t: number, r: any) => t + r.total, 0)).toBe(data.kpis.headcount.value);
    });
  });

  describe('hand-worked numbers', () => {
    it('company today: the six KPIs and the flags', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'today' });
      expect(data!.kpis).toEqual({
        headcount: { value: 15, leftOutNoDates: 1, leftOutSignInOff: 2 },
        joined: 1, // BINA joins today; ASHA (3 Nov) is not in a one-day period
        left: 0,
        onProbation: { value: 3, notRecorded: 1 },
        servingNotice: 2,
        servingNoticePercent: 13.3, // 2 of 15, from the server
        peopleOnThreePlusAccounts: null,
      });
      expect(data!.flags).toEqual({
        headcount: false, // HARI (no dates), JAI and UMA are left out, but the flag moved to Data Health (24 Nov 2026)
        joined: false,
        left: false,
        onProbation: false, // GAURI has no probation status; the flag moved to Data Health (24 Nov 2026)
        servingNotice: true, // 2 of 15 is over 5%
        peopleOnThreePlusAccounts: false,
        joinersLeaversByMonth: false,
        headcountByDepartment: true, // OLGA has no department
        staffTypeByDepartment: true, // GAURI has no employment type
        accountsVsHoursByPerson: false,
        headcountTrend: false, // 15 at the end of October, 15 today
        probationEndingByDepartment: false,
      });
    });

    it('empty groups: "No department" and "No type" appear with the right counts', async () => {
      const { data } = await insights.dashboard(viewer('HR'), { period: 'month' });
      expect(data!.charts.headcountByDepartment).toEqual({
        total: 15,
        rows: [
          { id: DA, label: 'I6n Alpha', people: 10 },
          { id: DB, label: 'I6n Beta', people: 4 },
          { id: NO_DEPARTMENT_FILTER, label: 'No department', people: 1 },
        ],
      });
      expect(await n(`SELECT count(*) AS n FROM users u WHERE u."departmentId" IS NULL AND u."isSystemAccount" = false`)).toBe(1);
      const staff = data!.charts.staffTypeByDepartment!;
      expect(staff.types).toEqual([
        { key: 't0', label: 'Contract', people: 2 },
        { key: 't1', label: 'Full-time', people: 11 },
        { key: 't2', label: 'Intern', people: 1 },
        { key: 't3', label: 'No type', people: 1 },
      ]);
      expect(staff.rows.find((r) => r.id === NO_DEPARTMENT_FILTER)).toEqual({ id: NO_DEPARTMENT_FILTER, label: 'No department', total: 1, byType: { t0: 1, t1: 0, t2: 0, t3: 0 } });
      expect(staff.rows.find((r) => r.id === DB)!.byType).toEqual({ t0: 0, t1: 2, t2: 1, t3: 1 });
      // The filter offers "No department" too, last.
      expect(data!.filters.departments).toEqual([
        { id: DA, label: 'I6n Alpha' },
        { id: DB, label: 'I6n Beta' },
        { id: NO_DEPARTMENT_FILTER, label: 'No department' },
      ]);
      expect(data!.filters.people.find((p) => p.name === 'Olga I6n')!.departmentId).toBe(NO_DEPARTMENT_FILTER);
    });

    it('the months of the year: headcount at each month end, joined and left', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'year' });
      expect(data!.charts.headcountTrend.rows.map((r) => r.people)).toEqual([17, 16, 16, 16, 15, 15, 15, 15, null, null, null, null]);
      expect(data!.charts.joinersLeaversByMonth.rows.map((r) => [r.joined, r.left])).toEqual([
        [0, 0], [0, 1], [0, 0], [0, 0], [0, 1], [0, 1], [1, 1], [2, 1], [null, null], [null, null], [null, null], [null, null],
      ]);
      // The year span from TVAService; the screen formats it as "Apr 2026 – Mar 2027".
      expect(data!.charts.joinersLeaversByMonth.year).toEqual({ label: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
    });

    it('nothing personal leaves the server', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'today' });
      expect(JSON.stringify(data)).not.toMatch(/integration\.invalid|phone|salary|ctc|amount/i);
    });
  });

  describe('scope: who sees whom', () => {
    it('a manager, a team lead and an employee are refused, whatever filter they send', async () => {
      for (const key of ['RAVI', 'QUINN', 'ASHA']) {
        await expect(insights.dashboard(viewer(key), { period: 'month' })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(insights.dashboard(viewer(key), { period: 'month', personId: id('ESHA') })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(insights.dashboard(viewer(key), { period: 'month', departmentId: DB })).rejects.toBeInstanceOf(ForbiddenException);
      }
    });

    it('filters only narrow: a person outside the chosen department matches nobody', async () => {
      const { data } = await insights.dashboard(viewer('HR'), { period: 'month', departmentId: DA, personId: id('ESHA') });
      expect(data!.kpis.headcount.value).toBe(0);
      expect(data!.kpis.servingNotice).toBe(0);
    });

    it('an admin with top-bar department B cannot reach department A through the filters', async () => {
      const { data } = await insights.dashboard(viewer('ADM', { viewDepartmentId: DB }), { period: 'month', personId: id('OM') });
      expect(data!.kpis.headcount.value).toBe(0);
      // Choices come from the unfiltered scope: B's people and the admin only.
      expect(data!.filters.people.map((p) => p.name).sort()).toEqual(['Bina I6n', 'Esha I6n', 'Gauri I6n', 'I6n Admin', 'Quinn I6n']);
    });

    it('top-bar B + Department A: only the admin (inside the view by being the viewer); nobody else from A', async () => {
      const { data } = await insights.dashboard(viewer('ADM', { viewDepartmentId: DB }), { period: 'today', departmentId: DA });
      expect(data!.kpis.headcount.value).toBe(1);
      expect(data!.charts.headcountByDepartment!.rows).toEqual([{ id: DA, label: 'I6n Alpha', people: 1 }]);
      expect(data!.kpis.servingNotice).toBe(0); // FARID (A) is outside the view
    });

    it('top-bar department + "No department": only people with no department inside the top-bar view', async () => {
      // OLGA heads Alpha: inside a top-bar Alpha view, outside a top-bar Beta one.
      const inA = await insights.dashboard(viewer('ADM', { viewDepartmentId: DA }), { period: 'today', departmentId: NO_DEPARTMENT_FILTER });
      expect(inA.data!.kpis.headcount.value).toBe(1);
      expect(inA.data!.charts.headcountByDepartment!.rows).toEqual([{ id: NO_DEPARTMENT_FILTER, label: 'No department', people: 1 }]);
      const inB = await insights.dashboard(viewer('ADM', { viewDepartmentId: DB }), { period: 'today', departmentId: NO_DEPARTMENT_FILTER });
      expect(inB.data!.kpis.headcount.value).toBe(0);
      // Top-bar Beta: nobody without a department is offered either.
      expect(inB.data!.filters.departments.map((d) => d.id)).not.toContain(NO_DEPARTMENT_FILTER);
    });

    it('never writes', async () => {
      const before = [await prisma.user.count(), await prisma.employmentPeriod.count(), await prisma.exitCase.count()];
      for (const c of CASES) await insights.dashboard(c.viewer, c.query as any);
      expect([await prisma.user.count(), await prisma.employmentPeriod.count(), await prisma.exitCase.count()]).toEqual(before);
    });
  });
});
