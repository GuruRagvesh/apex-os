/**
 * Insights dashboard 05 (Accounts and Projects) in the Night Blue layout,
 * against real PostgreSQL: GET /insights/projects/dashboard.
 *
 * Checks:
 *  - every KPI that shows a number equals a count-only SQL query over the
 *    same rows and the same scope (company, team lead, manager, employee;
 *    Today, This week, This month, This year);
 *  - empty groups: hours on tickets with no project are the "No project"
 *    group and people with no department the "No department" group, never
 *    dropped, and the groups add up to the totals;
 *  - long-running timers: a seeded timer running for 15.5 hours flags
 *    Total Hours and is still counted in it;
 *  - scope: a manager sees only the people below them, an employee only
 *    themself, and the Department / Person filters only ever narrow; an admin
 *    with a top-bar department who also picks a Department or Person outside
 *    it gets nobody from outside; "No department" only narrows;
 *  - Active Projects selection (owner, 23 Nov 2026): projects with a member
 *    among the people the reader can see (visibleUserIds for a manager), not
 *    the departments a manager heads: see "the manager example" at the end;
 *  - the switch: 404 while off, employees refused (ported from the removed
 *    GET /insights/projects overview tests).
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). Year April 2026 to March
 * 2027. Names are invented; addresses use @integration.invalid.
 *
 * People: ADM admin (A), HR employee with the HR flag (B), MGR manager (A),
 * TL team lead (B), E1 (A, reports to MGR), E2 (B), ND employee with no
 * department, LEFT inactive (A), SYS system account (A), NDM manager with no
 * department who heads B (manager_dept_access), so inside a top-bar view of B.
 *
 * Projects: the I5 projects P1..P8 (P1 behind: overdue K1; P2 behind: end
 * passed; P3 starts today; P4 starts 1 Dec; P5 on hold; P6 completed; P7
 * cancelled; P8 no department, no end). Created on: P2 2 Apr, P1 15 Jun,
 * P8 10 Nov (P3, P4 have start days).
 *
 * Timer rows (ASSIGNEE, countsAsWork, unless said):
 *   L1  E1  K1 (P1)  17 Nov 09:00-11:00 IST  7200 s
 *   L2  E1  N1 (none) 18 Nov 10:00-13:00     10800 s
 *   L3  E1  N1 (none) 18 Nov 20:00, RUNNING  15.5 h = 55800 s  (long-running)
 *   L4  E2  K7 (P2)  5 Oct                   3600 s
 *   L5  E2  N2 (none) 19 Nov 09:00, RUNNING  2.5 h = 9000 s
 *   L6  ND  N3 (none) 19 Nov 08:00-09:00     3600 s
 *   L7  MGR K3 (P1)  16 Nov                  1800 s
 *   L8  SYS K6 (P1)  18 Nov                  5000 s   system account: never counted
 *   L9  E1  K1 REVIEWER row                  999 s    not ASSIGNEE: never counted
 *   L10 E1  K1 countsAsWork = false          777 s    never counted
 *   L11 E1  N1 10 Nov 2025                   4000 s   last year
 *   L12 LEFT K2 (P1) 3 Nov                   600 s    has left: counted in the company view
 *   L13 NDM N3 (none) 10 Feb 2026            3000 s   last year; no department, inside top-bar B
 *   L14 ND  N3 (none) 11 Feb 2026            2000 s   last year; no department, outside top-bar B
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { ProjectsInsightsService } from '../../src/modules/platform/insights/projects/projects-insights.service';
import { ProjectsInsightsController } from '../../src/modules/platform/insights/projects/projects-insights.controller';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const NOW_SQL = `TIMESTAMP '2026-11-19 06:00:00'`;
const DA = 'd-i5n-a';
const DB = 'd-i5n-b';
const ADM = 'u-i5n-adm';
const HR = 'u-i5n-hr';
const MGR = 'u-i5n-mgr';
const TL = 'u-i5n-tl';
const E1 = 'u-i5n-e1';
const E2 = 'u-i5n-e2';
const ND = 'u-i5n-nd';
const LEFT = 'u-i5n-left';
const SYS = 'u-i5n-sys';
const NDM = 'u-i5n-ndm';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE',
  [ND]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE', [NDM]: 'MANAGER',
};
const DEPT_OF: Record<string, string | null> = {
  [ADM]: DA, [HR]: DB, [MGR]: DA, [TL]: DB, [E1]: DA, [E2]: DB, [ND]: null, [LEFT]: DA, [SYS]: DA, [NDM]: null,
};
const TOP_B = { viewDepartmentId: DB };
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });

const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const HOUR = 3600;

let seq = 0;
function ticket(id: string, projectId: string | null, owner: string | null, data: Record<string, unknown>) {
  seq += 1;
  return {
    id,
    ticketId: `I5N-${String(seq).padStart(3, '0')}-${id}`,
    title: `Synthetic ticket ${id}`,
    category: 'OPERATIONS',
    createdById: ADM,
    assignedToId: owner,
    departmentId: owner ? DEPT_OF[owner] ?? DA : DA,
    projectId,
    createdAt: ist('2026-11-01'),
    ...data,
  };
}

function project(id: string, code: string, name: string, departmentId: string | null, data: Record<string, unknown> = {}) {
  return { id, projectId: code, name, departmentId, status: 'ACTIVE', createdAt: ist('2026-04-01'), ...data };
}

function timer(id: string, userId: string, ticketId: string, startedAt: Date, seconds: number | null, data: Record<string, unknown> = {}) {
  return {
    id,
    ticketId,
    userId,
    stage: 'IN_PROGRESS',
    ownerType: 'ASSIGNEE',
    source: 'MANUAL',
    startedAt,
    endedAt: seconds == null ? null : new Date(startedAt.getTime() + seconds * 1000),
    durationSeconds: seconds,
    countsAsWork: true,
    ...data,
  };
}

describe('I5N insights Accounts and Projects Night Blue dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: ProjectsInsightsService;
  let controllerOn: ProjectsInsightsController;
  let controllerOff: ProjectsInsightsController;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ projects: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    insights = new ProjectsInsightsService(prisma, tva, scopes, availability, new TicketTimingService(prisma, tva), new AccessPolicyService(prisma));
    controllerOn = new ProjectsInsightsController(insights, availability);
    controllerOff = new ProjectsInsightsController(
      insights,
      new InsightsAvailabilityService({ get: async () => ({ projects: false }) } as any, { mode: async () => ({ mode: 'OFFICIAL' }) } as any),
    );

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        ticket_time_logs, tickets, project_stages, project_members, project_team_assignments, projects, manager_dept_access,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I5N Alpha' }, { id: DB, name: 'I5N Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i5n-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i5n-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: id !== LEFT,
          isSystemAccount: id === SYS,
        } as any,
      });
    }
    await prisma.organizationReportingLine.createMany({
      data: [{ id: 'orl-i5n-e1', subjectUserId: E1, supervisorId: MGR, departmentId: DA }] as any,
    });
    await prisma.managerDeptAccess.create({ data: { id: 'mda-i5n-ndm', managerId: NDM, departmentId: DB } as any });

    await prisma.project.createMany({
      data: [
        project('P1', 'I5N-P1', 'Alpha Apps', DA, { endDate: day('2026-11-25'), createdAt: ist('2026-06-15') }),
        project('P2', 'I5N-P2', 'Beta Build', DB, { endDate: day('2026-11-10'), createdAt: ist('2026-04-02') }),
        project('P3', 'I5N-P3', 'Cedar Core', DA, { startDate: day('2026-11-19'), endDate: day('2026-12-15') }),
        project('P4', 'I5N-P4', 'Delta Docs', DB, { startDate: day('2026-12-01'), endDate: day('2026-12-10') }),
        project('P5', 'I5N-P5', 'Echo Edit', DA, { status: 'ON_HOLD', endDate: day('2026-11-01') }),
        project('P6', 'I5N-P6', 'Fox Fin', DB, { status: 'COMPLETED', endDate: day('2026-10-01') }),
        project('P7', 'I5N-P7', 'Gale Grid', DA, { status: 'CANCELLED' }),
        project('P8', 'I5N-P8', 'Hub Home', null, { createdAt: ist('2026-11-10') }),
      ] as any,
    });
    await prisma.projectMember.createMany({
      data: [
        { projectId: 'P1', userId: MGR, role: 'OWNER' },
        { projectId: 'P1', userId: E1, role: 'MEMBER' },
        { projectId: 'P2', userId: TL, role: 'OWNER' },
        { projectId: 'P2', userId: E2, role: 'DEVELOPER' },
        { projectId: 'P3', userId: E1, role: 'MEMBER' },
        { projectId: 'P3', userId: ADM, role: 'REVIEWER' },
        { projectId: 'P8', userId: TL, role: 'OWNER' },
      ] as any,
    });

    const done = (at: Date) => ({ status: 'DONE', actualCompletedAt: at, closedAt: at, resolvedAt: at });
    await prisma.ticket.createMany({
      data: [
        ticket('K1', 'P1', E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-17'), executionDueAt: ist('2026-11-18', '09:00') }),
        ticket('K2', 'P1', E1, { status: 'OPEN', dueDate: ist('2026-11-25', '12:00') }),
        ticket('K3', 'P1', MGR, done(ist('2026-11-16', '10:00'))),
        ticket('K6', 'P1', SYS, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-17'), executionDueAt: ist('2026-11-18') }),
        ticket('K7', 'P2', E2, { status: 'REVIEW', submittedAt: ist('2026-11-19', '08:00'), reviewStartedAt: ist('2026-11-19', '08:00'), reviewDueAt: ist('2026-11-20', '10:00') }),
        ticket('K9', 'P3', E1, { status: 'IN_PROGRESS', isBlocked: true, blockedAt: ist('2026-11-16'), actualStartAt: ist('2026-11-03'), executionDueAt: ist('2026-11-17') }),
        ticket('K11', 'P4', E2, { status: 'OPEN', dueDate: ist('2026-11-18', '12:00') }),
        ticket('N1', null, E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-18') }),
        ticket('N2', null, E2, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-19') }),
        ticket('N3', null, ND, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-19') }),
      ] as any,
    });

    await prisma.ticketTimeLog.createMany({
      data: [
        timer('L1', E1, 'K1', ist('2026-11-17', '09:00'), 2 * HOUR),
        timer('L2', E1, 'N1', ist('2026-11-18', '10:00'), 3 * HOUR),
        timer('L3', E1, 'N1', ist('2026-11-18', '20:00'), null),
        timer('L4', E2, 'K7', ist('2026-10-05', '10:00'), 1 * HOUR),
        timer('L5', E2, 'N2', ist('2026-11-19', '09:00'), null),
        timer('L6', ND, 'N3', ist('2026-11-19', '08:00'), 1 * HOUR),
        timer('L7', MGR, 'K3', ist('2026-11-16', '10:00'), 1800),
        timer('L8', SYS, 'K6', ist('2026-11-18', '10:00'), 5000),
        timer('L9', E1, 'K1', ist('2026-11-17', '12:00'), 999, { ownerType: 'REVIEWER' }),
        timer('L10', E1, 'K1', ist('2026-11-17', '14:00'), 777, { countsAsWork: false }),
        timer('L11', E1, 'N1', ist('2025-11-10', '10:00'), 4000),
        timer('L12', LEFT, 'K2', ist('2026-11-03', '10:00'), 600),
        timer('L13', NDM, 'N3', ist('2026-02-10', '10:00'), 3000),
        timer('L14', ND, 'N3', ist('2026-02-11', '10:00'), 2000),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Count-only SQL, written from the definitions, not from the code ─────

  const TOP_BAR = `u."isSystemAccount" = false AND (u."departmentId" = '${DB}'
    OR u.id IN (SELECT "managerId" FROM manager_dept_access WHERE "departmentId" = '${DB}') OR u.id = '${ADM}')`;
  const SCOPE = {
    company: `u."isSystemAccount" = false`,
    // A team lead sees the active employees and interns of their home department, plus their reporting tree.
    team: `u."isActive" AND u."isSystemAccount" = false AND (
      (u."departmentId" = '${DB}' AND u."roleId" IN (SELECT id FROM roles WHERE name IN ('EMPLOYEE','INTERN')))
      OR u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${TL}'))`,
    manager: `u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${MGR}')`,
    self: `u.id = '${E1}'`,
    // Admin with top-bar department B: its members, the managers heading it, and the admin.
    topBar: TOP_BAR,
    topBarDeptA: `${TOP_BAR} AND u."departmentId" = '${DA}'`,
    topBarPersonE1: `${TOP_BAR} AND u.id = '${E1}'`,
    topBarNone: `${TOP_BAR} AND u."departmentId" IS NULL`,
    none: `u."isSystemAccount" = false AND u."departmentId" IS NULL`,
  };
  /** Projects with a member among the people of a SCOPE clause. */
  const withMember = (people: string) =>
    `p.id IN (SELECT pm."projectId" FROM project_members pm JOIN users u ON u.id = pm."userId" WHERE ${people})`;
  // Top bar B: a member among B's view (B's people, B's managers, the admin), or a project in B.
  const TOP_BAR_PROJECTS = `(p."departmentId" = '${DB}' OR ${withMember(TOP_BAR)})`;
  /**
   * Projects in view: a member among the people in view; a company reader with
   * nothing chosen every project, and with a department (no person) also that
   * department's projects. "No department" adds "project has none" on top.
   */
  const PROJECTS = {
    company: 'TRUE',
    team: withMember(SCOPE.team),
    manager: withMember(SCOPE.manager),
    self: withMember(SCOPE.self),
    topBar: TOP_BAR_PROJECTS,
    // Department A under top bar B: a member in B's view who is in A (the admin), or a project in both B and A (none).
    topBarDeptA: `(${withMember(SCOPE.topBarDeptA)} OR (p."departmentId" = '${DB}' AND p."departmentId" = '${DA}'))`,
    topBarPersonE1: 'FALSE', // E1 is outside the top-bar view: nothing
    topBarNone: `${TOP_BAR_PROJECTS} AND p."departmentId" IS NULL`,
    none: `p."departmentId" IS NULL`,
  };

  async function n(sql: string): Promise<number> {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: unknown }>>(sql);
    return r.n == null ? 0 : Number(r.n);
  }
  /** Company day boundaries as stored UTC timestamps (IST = UTC+5:30). */
  const istStart = (date: string) => `TIMESTAMP '${date} 00:00:00' - INTERVAL '5 hours 30 minutes'`;
  const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const seconds = `CASE WHEN l."endedAt" IS NULL THEN floor(extract(epoch FROM (${NOW_SQL} - l."startedAt"))) ELSE COALESCE(l."durationSeconds", 0) END`;
  const hoursRows = (scope: string, from: string, until: string) =>
    `FROM ticket_time_logs l JOIN users u ON u.id = l."userId" JOIN tickets t ON t.id = l."ticketId"
     WHERE ${scope} AND l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true
       AND l."startedAt" >= ${istStart(from)} AND l."startedAt" < ${istStart(nextDay(until))}`;
  const running = (projects: string) =>
    `FROM projects p WHERE ${projects} AND p.status::text = 'ACTIVE' AND (p."startDate" IS NULL OR p."startDate" <= DATE '2026-11-19')`;
  // Behind: planned end passed, or an open, not paused ticket past its due time (the seed carries every due time on the ticket).
  const behind = `AND (p."endDate" < DATE '2026-11-19' OR EXISTS (
      SELECT 1 FROM tickets k LEFT JOIN users o ON o.id = k."assignedToId"
      WHERE k."projectId" = p.id AND COALESCE(o."isSystemAccount", false) = false AND k."isBlocked" = false
        AND ((k.status::text = 'IN_PROGRESS' AND k."executionDueAt" < ${NOW_SQL})
          OR (k.status::text = 'OPEN' AND k."dueDate" < ${NOW_SQL})
          OR (k.status::text = 'REVIEW' AND k."reviewDueAt" < ${NOW_SQL}))))`;

  interface Case {
    name: string;
    viewer: any;
    scope: keyof typeof SCOPE;
    query: Record<string, string>;
    from: string;
    until: string;
  }

  const CASES: Case[] = [
    { name: 'company, This year', viewer: viewer(ADM), scope: 'company', query: { period: 'year' }, from: '2026-04-01', until: '2026-11-19' },
    { name: 'company (HR), This month', viewer: viewer(HR), scope: 'company', query: { period: 'month' }, from: '2026-11-01', until: '2026-11-19' },
    { name: 'company, This week', viewer: viewer(ADM), scope: 'company', query: { period: 'week' }, from: '2026-11-16', until: '2026-11-19' },
    { name: 'company, Today', viewer: viewer(ADM), scope: 'company', query: { period: 'today' }, from: '2026-11-19', until: '2026-11-19' },
    { name: 'team lead, This year', viewer: viewer(TL), scope: 'team', query: { period: 'year' }, from: '2026-04-01', until: '2026-11-19' },
    { name: 'manager, This month', viewer: viewer(MGR), scope: 'manager', query: { period: 'month' }, from: '2026-11-01', until: '2026-11-19' },
    { name: 'employee (self), This year', viewer: viewer(E1), scope: 'self', query: { period: 'year' }, from: '2026-04-01', until: '2026-11-19' },
    { name: 'admin with top-bar B, This year', viewer: viewer(ADM, TOP_B), scope: 'topBar', query: { period: 'year' }, from: '2026-04-01', until: '2026-11-19' },
    { name: 'admin with top-bar B picks Department A', viewer: viewer(ADM, TOP_B), scope: 'topBarDeptA', query: { period: 'year', departmentId: DA }, from: '2026-04-01', until: '2026-11-19' },
    { name: 'admin with top-bar B picks Person E1 (in A)', viewer: viewer(ADM, TOP_B), scope: 'topBarPersonE1', query: { period: 'year', personId: E1 }, from: '2026-04-01', until: '2026-11-19' },
    { name: 'admin with top-bar B picks No department, last year', viewer: viewer(ADM, TOP_B), scope: 'topBarNone', query: { period: 'year', fy: '2025-2026', departmentId: NO_DEPARTMENT_FILTER }, from: '2025-04-01', until: '2026-03-31' },
    { name: 'company, No department, last year', viewer: viewer(ADM), scope: 'none', query: { period: 'year', fy: '2025-2026', departmentId: NO_DEPARTMENT_FILTER }, from: '2025-04-01', until: '2026-03-31' },
  ];

  describe.each(CASES)('every KPI that shows a number equals a count-only SQL query: $name', (c) => {
    let data: any;
    beforeAll(async () => {
      data = (await insights.dashboard(c.viewer, c.query as any)).data;
    });

    it('Active Accounts and Outputs Delivered are not available ("—")', () => {
      expect(data.kpis.activeAccounts).toBeNull();
      expect(data.kpis.outputsDelivered).toBeNull();
    });

    it('Active Projects', async () => {
      expect(data.kpis.activeProjects).toBe(await n(`SELECT count(*) n ${running(PROJECTS[c.scope])}`));
    });

    it('Projects Behind', async () => {
      expect(data.kpis.projectsBehind).toMatchObject({
        value: await n(`SELECT count(*) n ${running(PROJECTS[c.scope])} ${behind}`),
        of: await n(`SELECT count(*) n ${running(PROJECTS[c.scope])}`),
      });
    });

    it('Total Hours (Elapsed Hours, running timers to now) and its long-running timers', async () => {
      expect(data.kpis.totalHours.seconds).toBe(await n(`SELECT COALESCE(SUM(${seconds}), 0) n ${hoursRows(SCOPE[c.scope], c.from, c.until)}`));
      const long = await n(
        `SELECT count(*) n ${hoursRows(SCOPE[c.scope], c.from, c.until)} AND l."endedAt" IS NULL AND ${NOW_SQL} - l."startedAt" > INTERVAL '10 hours'`,
      );
      expect(data.kpis.totalHours.longRunningTimers).toBe(long);
      expect(data.flags.totalHours).toBe(long > 0);
    });

    it('Unassigned Hours (tickets with no project)', async () => {
      expect(data.kpis.unassignedHours).toMatchObject({
        seconds: await n(`SELECT COALESCE(SUM(${seconds}), 0) n ${hoursRows(SCOPE[c.scope], c.from, c.until)} AND t."projectId" IS NULL`),
        ofSeconds: data.kpis.totalHours.seconds,
      });
    });

    it('Hours by Department: one row per department, "No department" included, adding up to Total Hours', async () => {
      const rows = await prisma.$queryRawUnsafe<Array<{ dept: string | null; project: unknown; none: unknown }>>(
        `SELECT u."departmentId" dept,
                COALESCE(SUM(${seconds}) FILTER (WHERE t."projectId" IS NOT NULL), 0) project,
                COALESCE(SUM(${seconds}) FILTER (WHERE t."projectId" IS NULL), 0) none
         ${hoursRows(SCOPE[c.scope], c.from, c.until)} GROUP BY u."departmentId"`,
      );
      const expected = rows.map((r) => [r.dept, Number(r.project), Number(r.none)]).sort();
      expect(data.charts.hoursByDepartment.map((d: any) => [d.id, d.projectSeconds, d.noProjectSeconds]).sort()).toEqual(expected);
      const sum = data.charts.hoursByDepartment.reduce((t: number, d: any) => t + d.projectSeconds + d.noProjectSeconds, 0);
      expect(sum).toBe(data.kpis.totalHours.seconds);
    });
  });

  describe('hand-worked numbers', () => {
    it('company This year: the six KPIs', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'year' });
      expect(data!.kpis).toEqual({
        activeAccounts: null,
        activeProjects: 4, // P1 P2 P3 P8
        totalHours: { seconds: 92400, text: '25h 40m', longRunningTimers: 1, subLabel: 'includes 1 long-running timer' },
        outputsDelivered: null,
        projectsBehind: { value: 2, of: 4, percent: 50 }, // P1 (K1 overdue), P2 (end passed)
        unassignedHours: { seconds: 79200, ofSeconds: 92400, percent: 85.7 }, // L2 L3 L5 L6
      });
      expect(data!.flags).toMatchObject({ totalHours: true, unassignedHours: true, projectsBehind: true, hoursByDepartment: true, projectsBehindByDepartment: true });
    });

    it('empty groups: "No project" in chart 1 and "No department" in charts 3 and 6, never dropped', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'year' });
      const c = data!.charts;
      expect(c.hoursByMonth.rows.find((r) => r.key === '2026-10')).toEqual({ key: '2026-10', projectSeconds: 3600, noProjectSeconds: 0 });
      expect(c.hoursByMonth.rows.find((r) => r.key === '2026-11')).toEqual({ key: '2026-11', projectSeconds: 9600, noProjectSeconds: 79200 });
      expect(c.hoursByMonth.rows.find((r) => r.key === '2026-12')).toEqual({ key: '2026-12', projectSeconds: null, noProjectSeconds: null });
      expect(c.hoursByDepartment).toEqual([
        { id: DA, name: 'I5N Alpha', label: 'I5N Alpha', projectSeconds: 9600, noProjectSeconds: 66600 },
        { id: DB, name: 'I5N Beta', label: 'I5N Beta', projectSeconds: 3600, noProjectSeconds: 9000 },
        { id: null, name: null, label: 'No department', projectSeconds: 0, noProjectSeconds: 3600 },
      ]);
      expect(c.projectsBehindByDepartment).toEqual([
        { id: DA, name: 'I5N Alpha', label: 'I5N Alpha', behind: 1, onTrack: 1 },
        { id: DB, name: 'I5N Beta', label: 'I5N Beta', behind: 1, onTrack: 0 },
        { id: null, name: null, label: 'No department', behind: 0, onTrack: 1 },
      ]);
      expect(c.hoursByAccount).toBeNull();
      expect(c.hoursVsOutputs).toBeNull();
    });

    it('Active Projects Trend by month: start day, else creation day; months not reached are gaps', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'year' });
      expect(data!.charts.activeProjectsTrend.rows.map((r) => r.active)).toEqual([1, 1, 2, 2, 2, 2, 2, 4, null, null, null, null]);
    });

    it('a timer running exactly at the threshold is not flagged; the 15.5 h one is', async () => {
      // Manager: E1 only (L1, L2, L3 this month).
      const mgr = await insights.dashboard(viewer(MGR), { period: 'month' });
      expect(mgr.data!.kpis.totalHours).toEqual({ seconds: 7200 + 10800 + 55800, text: '20h 30m', longRunningTimers: 1, subLabel: 'includes 1 long-running timer' });
      expect(mgr.data!.flags.totalHours).toBe(true);
      // Team lead: E2's 2.5 h timer only.
      const tl = await insights.dashboard(viewer(TL), { period: 'today' });
      expect(tl.data!.kpis.totalHours).toEqual({ seconds: 9000, text: '2h 30m', longRunningTimers: 0, subLabel: null });
      expect(tl.data!.flags.totalHours).toBe(false);
    });
  });

  describe('scope: who sees whom', () => {
    it('a manager sees only the people below them', async () => {
      const { data, audience } = await insights.dashboard(viewer(MGR), { period: 'year' });
      expect(audience.kind).toBe('TEAM');
      expect(data!.filters.people.map((p) => p.id)).toEqual([E1]);
      expect(data!.charts.hoursByDepartment.map((d) => d.id)).toEqual([DA]);
      // L4 (E2), L6 (ND), L7 (the manager's own) are not theirs.
      expect(data!.kpis.totalHours.seconds).toBe(7200 + 10800 + 55800);
    });

    it('an employee sees only themself, whatever filter they send', async () => {
      const own = await insights.dashboard(viewer(E1), { period: 'year' });
      expect(own.audience.kind).toBe('SELF');
      expect(own.data!.filters.people.map((p) => p.id)).toEqual([E1]);
      expect(own.data!.kpis.totalHours.seconds).toBe(7200 + 10800 + 55800);
      expect(own.data!.kpis.activeProjects).toBe(2); // P1 and P3, the projects E1 is in
      const other = await insights.dashboard(viewer(E1), { period: 'year', personId: E2 });
      expect(other.data!.kpis.totalHours.seconds).toBe(0);
      expect(other.data!.kpis.activeProjects).toBe(0);
      expect(other.data!.charts.hoursByDepartment).toEqual([]);
      const dept = await insights.dashboard(viewer(E1), { period: 'year', departmentId: DB });
      expect(dept.data!.kpis.totalHours.seconds).toBe(0);
      expect(dept.data!.kpis.activeProjects).toBe(0);
    });

    it('a manager cannot reach a person outside their team through the Person filter', async () => {
      const { data } = await insights.dashboard(viewer(MGR), { period: 'year', personId: E2 });
      expect(data!.kpis.totalHours.seconds).toBe(0);
      expect(data!.kpis.activeProjects).toBe(0);
      expect(data!.charts.projectsBehindByDepartment).toEqual([]);
    });

    it('the Department and Person filters narrow the company view', async () => {
      const dept = await insights.dashboard(viewer(ADM), { period: 'year', departmentId: DB });
      expect(dept.data!.kpis.totalHours.seconds).toBe(3600 + 9000);
      expect(dept.data!.kpis.activeProjects).toBe(2); // P2 (in B) and P8 (no department; TL, in B, is a member)
      expect(dept.data!.filters.departmentId).toBe(DB);
      const person = await insights.dashboard(viewer(ADM), { period: 'year', personId: E2 });
      expect(person.data!.kpis.totalHours.seconds).toBe(3600 + 9000);
      expect(person.data!.kpis.activeProjects).toBe(1); // P2, the only running project E2 is in
    });
  });

  describe('top-bar department plus page filters (admin with top-bar B)', () => {
    it('no filter: B\'s people; B\'s projects plus projects with a member in B\'s view', async () => {
      const { data, audience } = await insights.dashboard(viewer(ADM, TOP_B), { period: 'year' });
      expect(audience.departmentId).toBe(DB);
      expect(data!.kpis.activeProjects).toBe(3); // P2 (B), P3 (the admin is a member), P8 (TL, in B, is a member)
      expect(data!.filters.people.map((p) => p.id).sort()).toEqual([ADM, E2, HR, NDM, TL].sort());
    });

    it('a Department outside the top-bar view: nobody from outside', async () => {
      const { data } = await insights.dashboard(viewer(ADM, TOP_B), { period: 'year', departmentId: DA });
      expect(data!.kpis.totalHours.seconds).toBe(0); // E1, MGR, LEFT (all A) are outside B
      expect(data!.charts.hoursByDepartment).toEqual([]);
      expect(data!.kpis.activeProjects).toBe(1); // only P3: the admin (in A, inside B's view) is a member; P1's A members are outside B
    });

    it('a Person outside the top-bar view: nothing', async () => {
      const { data } = await insights.dashboard(viewer(ADM, TOP_B), { period: 'year', personId: E1 });
      expect(data!.kpis.totalHours.seconds).toBe(0);
      expect(data!.kpis.activeProjects).toBe(0);
      expect(data!.charts.hoursByDepartment).toEqual([]);
      expect(data!.charts.projectsBehindByDepartment).toEqual([]);
    });

    it('"No department" only narrows: people with no department inside the top-bar view', async () => {
      const q = { period: 'year' as const, fy: '2025-2026', departmentId: NO_DEPARTMENT_FILTER };
      const whole = await insights.dashboard(viewer(ADM), q);
      expect(whole.data!.kpis.totalHours.seconds).toBe(3000 + 2000); // NDM and ND
      expect(whole.data!.kpis.activeProjects).toBe(1); // P8, no department
      const top = await insights.dashboard(viewer(ADM, TOP_B), q);
      expect(top.data!.kpis.totalHours.seconds).toBe(3000); // NDM only: ND is outside B
      expect(top.data!.charts.hoursByDepartment).toEqual([{ id: null, name: null, label: 'No department', projectSeconds: 0, noProjectSeconds: 3000 }]);
      expect(top.data!.kpis.activeProjects).toBe(1); // P8: no department, and TL (inside B's view) is a member
      expect(top.data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
    });

    it('"No department" is offered when someone in scope has none', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'year' });
      expect(data!.filters.departments).toEqual([
        { id: DA, name: 'I5N Alpha' },
        { id: DB, name: 'I5N Beta' },
        { id: NO_DEPARTMENT_FILTER, name: 'No department' },
      ]);
      const mgr = await insights.dashboard(viewer(MGR), { period: 'year' });
      expect(mgr.data!.filters.departments).toEqual([{ id: DA, name: 'I5N Alpha' }]);
    });
  });

  describe('the switch (ported from the removed overview tests)', () => {
    it('404 while the projects switch is off, for every role', async () => {
      for (const id of [ADM, HR, MGR, TL, E1]) {
        await expect(controllerOff.dashboard(viewer(id), {} as any)).rejects.toBeInstanceOf(NotFoundException);
      }
    });

    it('an employee is refused when it is on', async () => {
      await expect(controllerOn.dashboard(viewer(E1), {} as any)).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  it('never writes', async () => {
    const counts = async () => [await prisma.ticketTimeLog.count(), await prisma.ticket.count(), await prisma.project.count(), await prisma.user.count()];
    const before = await counts();
    for (const c of CASES) await insights.dashboard(c.viewer, c.query as any);
    expect(await counts()).toEqual(before);
  });

  /**
   * The manager example (owner decision 23 Nov 2026). MGR is a manager whose
   * own department is A, with no manager_dept_access row. visibleUserIds
   * gives a manager only explicit scope (reporting lines, teams, hierarchy
   * and manager_dept_access grants); the home department is NOT a source. So:
   *   X: employee in A, reports to ADM, not below MGR  -> not in MGR's view.
   *   Y: employee in B, reports to MGR                 -> in MGR's view.
   *   P9: ACTIVE, department A, only member X.
   *   P10: ACTIVE, department B, only member Y.
   * Old 05 rule (projectWhereForUser: own department A or member): P9 yes, P10 no.
   * New rule (a member among the people MGR sees): P9 no, P10 yes.
   * NDM, a manager granted B through manager_dept_access, does see B's people.
   * Seeded here, after every other test, so the counts above are untouched.
   */
  describe('the manager example: a department project with nobody the manager sees is not counted', () => {
    const X = 'u-i5n-x';
    const Y = 'u-i5n-y';
    beforeAll(async () => {
      const employee = await prisma.role.findFirstOrThrow({ where: { name: 'EMPLOYEE' } });
      for (const [id, departmentId] of [[X, DA], [Y, DB]] as const) {
        await prisma.user.create({
          data: { id, roleId: employee.id, name: id.replace('u-i5n-', 'Person '), departmentId, email: `${id}@integration.invalid`, password: 'x', isActive: true } as any,
        });
      }
      await prisma.organizationReportingLine.createMany({
        data: [
          { id: 'orl-i5n-x', subjectUserId: X, supervisorId: ADM, departmentId: DA },
          { id: 'orl-i5n-y', subjectUserId: Y, supervisorId: MGR, departmentId: DB },
        ] as any,
      });
      await prisma.project.createMany({ data: [project('P9', 'I5N-P9', 'Iris Ink', DA), project('P10', 'I5N-P10', 'Jade Jet', DB)] as any });
      await prisma.projectMember.createMany({ data: [{ projectId: 'P9', userId: X, role: 'MEMBER' }, { projectId: 'P10', userId: Y, role: 'MEMBER' }] as any });
    });

    const ids = async (where: any) => (await prisma.project.findMany({ where, select: { id: true } })).map((p) => p.id).sort();

    it('visibleUserIds: X (in MGR\'s own department A, reporting elsewhere) is out; Y (in B, reporting to MGR) is in', async () => {
      const { userIds } = await new OperationalHierarchyScopeService(prisma).visibleUserIds(viewer(MGR));
      expect(userIds).not.toContain(X);
      expect(userIds).toContain(Y);
    });

    it('old 05 rule counted P9 and not P10; the new rule counts P10 and not P9', async () => {
      const old = await ids({ AND: [await new AccessPolicyService(prisma).projectWhereForUser(viewer(MGR) as any), { status: 'ACTIVE' }] });
      expect(old).toContain('P9');
      expect(old).not.toContain('P10');
      const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
      const base = await scopes.resolve(viewer(MGR));
      const now = await ids(await insights.activeProjectsWhere(viewer(MGR), base, base));
      expect(now).toEqual(['P1', 'P10', 'P3']); // E1 is in P1 and P3, Y in P10
      const { data } = await insights.dashboard(viewer(MGR), { period: 'year' });
      expect(data!.kpis.activeProjects).toBe(3);
      expect(data!.kpis.activeProjects).toBe(await n(`SELECT count(*) n ${running(PROJECTS.manager)}`));
    });

    it('a department granted through manager_dept_access does bring its people in: NDM (granted B) sees P2, P8 and P10 (TL, E2 and Y, in B, are members)', async () => {
      const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
      const base = await scopes.resolve(viewer(NDM));
      expect(await ids(await insights.activeProjectsWhere(viewer(NDM), base, base))).toEqual(['P10', 'P2', 'P8']);
    });
  });
});
