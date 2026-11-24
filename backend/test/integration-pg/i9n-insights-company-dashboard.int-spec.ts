/**
 * Insights dashboard 09 (Business Overview) in the Night Blue layout, against
 * real PostgreSQL: CompanyInsightsService.dashboard (GET /insights/company/dashboard).
 *
 * Checks:
 *  - every KPI that shows a number (Active Projects, Total Hours, Pending
 *    Approval) equals a count-only SQL query over the same rows and scope, for
 *    the company, a manager and an employee, for This month and Today;
 *  - a seeded running timer over 10 hours flags Total Hours and is counted in
 *    its sub-label; one of exactly 10 hours is not;
 *  - "No project" and "No department" groups appear with the right counts,
 *    and "No department" works as a Department filter;
 *  - scope: a manager sees only the people below them, an employee only
 *    themself, and the Department / Person filters only ever narrow;
 *  - an admin with a top-bar department who picks a Department or Person
 *    outside it sees nobody; "No department" under a top-bar department is
 *    only the people with no department inside that view;
 *  - the same number as the other dashboards for the same reader, period and
 *    filters: Active Projects = 05, Total Hours = 04 = 05, Pending Approval = 04.
 *
 * Names are invented; addresses use @integration.invalid. "Now" is Thursday
 * 2026-11-19 11:30 IST (06:00Z).
 *
 * People (department):
 *   ADM admin (A); HR HR flag (A); MGR manager (B); E1, E2 employees (A);
 *   EB employee (B); ND employee with NO department; SYS system account (A);
 *   MA manager with NO department who heads A (manager_dept_access).
 *   Reporting lines: EB -> MGR, ND -> MGR.
 * Projects: P1 ACTIVE (A, member E1); P2 ACTIVE (B, member EB); P3 ON_HOLD (member E1);
 *   P4 ACTIVE starting 1 Dec (member EB); P5 ACTIVE, no department, no members;
 *   P6 ACTIVE (B, member E1: a project in B with a member from A).
 * Tickets in REVIEW:
 *   R1 E1, P1, cycle 1 open, review started 3 days ago      -> pending, over 2 days
 *   R2 EB, no project, no cycle, submitted 1 day ago         -> pending
 *   R3 ND, no project, no cycle, submitted 1 hour ago        -> pending ("No department")
 *   R4 E2, cycle 1 REWORK, cycle 2 APPROVED                  -> not pending (review finished)
 *   R5 E2, cycle 1 REWORK, cycle 2 open (1 hour)             -> pending
 *   R6 nobody, no department, submitted 1 hour ago           -> pending, company only ("No department")
 *   R7 SYS                                                   -> never counted
 *   R8 E1 IN_PROGRESS                                        -> not in review
 * Timer rows (ASSIGNEE, countsAsWork unless said):
 *   L1 E1 on R1 (P1) closed 3600s, 10 Nov     L2 EB on R2 closed 1800s, 12 Nov
 *   L3 ND on R3 RUNNING since now-11h          L4 E2 on R5 RUNNING since now-2h
 *   L9 HR on R1 (P1) RUNNING since now-10h exactly (not long-running)
 *   L5 E1 countsAsWork false; L6 E1 REVIEWER; L7 SYS; L8 E1 20 Oct (other month)
 *   L10 MA on R8 (no project) closed 600s, 13 Nov
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { CompanyInsightsService } from '../../src/modules/platform/insights/company/company-insights.service';
import { ProjectsInsightsService } from '../../src/modules/platform/insights/projects/projects-insights.service';
import { TicketsInsightsService } from '../../src/modules/platform/insights/tickets/tickets-insights.service';
import { NO_DEPARTMENT_FILTER, formatTrackedHours } from '../../src/modules/platform/insights/insights-shared.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const NOW_SQL = `TIMESTAMP '2026-11-19 06:00:00'`;
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

const DA = 'd-i9n-a';
const DB = 'd-i9n-b';
const ADM = 'u-i9n-adm';
const HR = 'u-i9n-hr';
const MGR = 'u-i9n-mgr';
const E1 = 'u-i9n-e1';
const E2 = 'u-i9n-e2';
const EB = 'u-i9n-eb';
const ND = 'u-i9n-nd';
const SYS = 'u-i9n-sys';
const MA = 'u-i9n-ma';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [EB]: 'EMPLOYEE', [ND]: 'EMPLOYEE', [SYS]: 'EMPLOYEE', [MA]: 'MANAGER',
};
const DEPT_OF: Record<string, string | null> = {
  [ADM]: DA, [HR]: DA, [MGR]: DB, [E1]: DA, [E2]: DA, [EB]: DB, [ND]: null, [SYS]: DA, [MA]: null,
};
const NAME_OF: Record<string, string> = {
  [ADM]: 'Asha Synthetic', [HR]: 'Hari Synthetic', [MGR]: 'Mira Synthetic', [E1]: 'Ekon Synthetic', [E2]: 'Esha Synthetic',
  [EB]: 'Bela Synthetic', [ND]: 'Nori Synthetic', [SYS]: 'System Synthetic', [MA]: 'Maya Synthetic',
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({
  id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra,
});

let seq = 0;
function ticket(id: string, owner: string | null, data: Record<string, unknown>) {
  seq += 1;
  return {
    id, ticketId: `I9N-${String(seq).padStart(3, '0')}-${id}`, title: `Synthetic ticket ${id}`, category: 'OPERATIONS',
    createdById: ADM, assignedToId: owner, departmentId: owner ? DEPT_OF[owner] : null, status: 'REVIEW', ...data,
  };
}
function log(id: string, ticketId: string, userId: string, data: Record<string, unknown>) {
  return { id, ticketId, userId, stage: 'EXECUTION', ownerType: 'ASSIGNEE', source: 'TIMER', countsAsWork: true, ...data };
}

describe('I9N insights Business Overview Night Blue dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let company: CompanyInsightsService;
  let projects: ProjectsInsightsService;
  let tickets: TicketsInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ company: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    projects = new ProjectsInsightsService(prisma, tva, scopes, availability, new TicketTimingService(prisma, tva), new AccessPolicyService(prisma));
    tickets = new TicketsInsightsService(prisma, tva, scopes, availability);
    company = new CompanyInsightsService(tva, scopes, availability, projects, prisma);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        review_cycle_logs, ticket_time_logs, ticket_history, tickets, task_types,
        project_stages, project_members, project_team_assignments, projects, manager_dept_access,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I9N Alpha' }, { id: DB, name: 'I9N Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i9n-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id, roleId: roleIds[ROLE_OF[id]], name: NAME_OF[id], departmentId: DEPT_OF[id], email: `${id}@integration.invalid`,
          password: 'x', isHR: id === HR, isActive: true, isSystemAccount: id === SYS, joiningDate: ist('2025-04-01', '00:00'),
        } as any,
      });
    }
    await prisma.organizationReportingLine.createMany({
      data: [
        { id: 'orl-i9n-eb', subjectUserId: EB, supervisorId: MGR, departmentId: DB },
        { id: 'orl-i9n-nd', subjectUserId: ND, supervisorId: MGR, departmentId: null },
      ] as any,
    });
    await prisma.managerDeptAccess.create({ data: { managerId: MA, departmentId: DA } as any });

    await prisma.project.createMany({
      data: [
        { id: 'P1', projectId: 'I9N-P1', name: 'Project Lark', departmentId: DA, status: 'ACTIVE' },
        { id: 'P2', projectId: 'I9N-P2', name: 'Project Wren', departmentId: DB, status: 'ACTIVE' },
        { id: 'P3', projectId: 'I9N-P3', name: 'Project Finch', departmentId: DA, status: 'ON_HOLD' },
        { id: 'P4', projectId: 'I9N-P4', name: 'Project Robin', departmentId: DB, status: 'ACTIVE', startDate: new Date('2026-12-01T00:00:00Z') },
        { id: 'P5', projectId: 'I9N-P5', name: 'Project Heron', departmentId: null, status: 'ACTIVE' },
        { id: 'P6', projectId: 'I9N-P6', name: 'Project Kite', departmentId: DB, status: 'ACTIVE' },
      ] as any,
    });
    await prisma.projectMember.createMany({
      data: [{ projectId: 'P1', userId: E1 }, { projectId: 'P2', userId: EB }, { projectId: 'P3', userId: E1 }, { projectId: 'P4', userId: EB }, { projectId: 'P6', userId: E1 }] as any,
    });

    await prisma.ticket.createMany({
      data: [
        ticket('R1', E1, { projectId: 'P1', submittedAt: ago(80 * HOUR) }),
        ticket('R2', EB, { submittedAt: ago(24 * HOUR) }),
        ticket('R3', ND, { submittedAt: ago(HOUR) }),
        ticket('R4', E2, { submittedAt: ago(30 * HOUR) }),
        ticket('R5', E2, { submittedAt: ago(30 * HOUR) }),
        ticket('R6', null, { submittedAt: ago(HOUR) }),
        ticket('R7', SYS, { submittedAt: ago(90 * HOUR) }),
        ticket('R8', E1, { status: 'IN_PROGRESS' }),
      ] as any,
    });
    await prisma.reviewCycleLog.createMany({
      data: [
        { ticketId: 'R1', cycleNo: 1, assigneeId: E1, reviewStartedAt: ago(72 * HOUR) },
        { ticketId: 'R4', cycleNo: 1, assigneeId: E2, reviewStartedAt: ago(30 * HOUR), reviewEndedAt: ago(29 * HOUR), decision: 'REWORK' },
        { ticketId: 'R4', cycleNo: 2, assigneeId: E2, reviewStartedAt: ago(5 * HOUR), reviewEndedAt: ago(4 * HOUR), decision: 'APPROVED' },
        { ticketId: 'R5', cycleNo: 1, assigneeId: E2, reviewStartedAt: ago(30 * HOUR), reviewEndedAt: ago(29 * HOUR), decision: 'REWORK' },
        { ticketId: 'R5', cycleNo: 2, assigneeId: E2, reviewStartedAt: ago(HOUR) },
      ] as any,
    });
    await prisma.ticketTimeLog.createMany({
      data: [
        log('L1', 'R1', E1, { startedAt: ist('2026-11-10'), endedAt: ist('2026-11-10', '11:00'), durationSeconds: 3600 }),
        log('L2', 'R2', EB, { startedAt: ist('2026-11-12'), endedAt: ist('2026-11-12', '10:30'), durationSeconds: 1800 }),
        log('L3', 'R3', ND, { startedAt: ago(11 * HOUR) }),
        log('L4', 'R5', E2, { startedAt: ago(2 * HOUR) }),
        log('L9', 'R1', HR, { startedAt: ago(10 * HOUR) }),
        log('L5', 'R1', E1, { startedAt: ist('2026-11-11'), endedAt: ist('2026-11-11', '13:00'), durationSeconds: 9999, countsAsWork: false }),
        log('L6', 'R1', E1, { startedAt: ist('2026-11-11'), endedAt: ist('2026-11-11', '12:00'), durationSeconds: 5000, ownerType: 'REVIEWER' }),
        log('L7', 'R7', SYS, { startedAt: ist('2026-11-11'), endedAt: ist('2026-11-11', '12:00'), durationSeconds: 4000 }),
        log('L8', 'R8', E1, { startedAt: ist('2026-10-20'), endedAt: ist('2026-10-20', '10:10'), durationSeconds: 600 }),
        log('L10', 'R8', MA, { startedAt: ist('2026-11-13'), endedAt: ist('2026-11-13', '10:10'), durationSeconds: 600 }),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Count-only SQL, written from the definitions, not from the code ──────

  const SCOPE = {
    company: `u."isSystemAccount" = false`,
    manager: `u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${MGR}')`,
    self: `u.id = '${E1}'`,
  };

  async function n(sql: string): Promise<number> {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: unknown }>>(sql);
    return r.n == null ? 0 : Number(r.n);
  }
  /** IST day bounds as UTC timestamps. */
  const bounds = (from: string, until: string) =>
    `l."startedAt" >= (TIMESTAMP '${from} 00:00:00' - INTERVAL '5 hours 30 minutes')
     AND l."startedAt" < (TIMESTAMP '${until} 00:00:00' + INTERVAL '1 day' - INTERVAL '5 hours 30 minutes')`;
  const hoursRows = (scope: string, from: string, until: string) =>
    `FROM ticket_time_logs l JOIN users u ON u.id = l."userId" JOIN tickets t ON t.id = l."ticketId"
     WHERE ${scope} AND l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true AND ${bounds(from, until)}`;
  const seconds = `SUM(CASE WHEN l."endedAt" IS NULL THEN FLOOR(EXTRACT(EPOCH FROM (${NOW_SQL} - l."startedAt"))) ELSE l."durationSeconds" END)`;
  const pendingRows = (scope: string, unowned: boolean) =>
    `FROM tickets t LEFT JOIN users u ON u.id = t."assignedToId"
     WHERE t.status::text = 'REVIEW'
       AND (${unowned ? `t."assignedToId" IS NULL OR ` : ''}(t."assignedToId" IS NOT NULL AND ${scope}))
       AND NOT EXISTS (
         SELECT 1 FROM review_cycle_logs c WHERE c."ticketId" = t.id AND c.decision IS NOT NULL
           AND c."cycleNo" = (SELECT MAX(c2."cycleNo") FROM review_cycle_logs c2 WHERE c2."ticketId" = t.id))`;
  /** Active Projects (05 P13, NB9-10), written out: a member among the people in view; admins and HR with nothing chosen every project. */
  const memberIn = (people: string) =>
    `EXISTS (SELECT 1 FROM project_members m JOIN users u ON u.id = m."userId" WHERE m."projectId" = p.id AND ${people})`;
  const PROJECTS = {
    company: 'true',
    manager: memberIn(SCOPE.manager),
    self: memberIn(SCOPE.self),
  };
  const runningProjects = (projectScope: string) =>
    `SELECT count(*) n FROM projects p WHERE p.status::text = 'ACTIVE' AND (p."startDate" IS NULL OR p."startDate" <= TIMESTAMP '2026-11-19 00:00:00')
     AND ${projectScope}`;

  interface Case {
    name: string;
    viewer: any;
    scope: string;
    projects: string;
    company: boolean;
    query: Record<string, string>;
    from: string;
  }
  const CASES: Case[] = [
    { name: 'company, This month', viewer: viewer(ADM), scope: SCOPE.company, projects: PROJECTS.company, company: true, query: { period: 'month' }, from: '2026-11-01' },
    { name: 'company (HR), Today', viewer: viewer(HR), scope: SCOPE.company, projects: PROJECTS.company, company: true, query: { period: 'today' }, from: '2026-11-19' },
    { name: 'manager, This month', viewer: viewer(MGR), scope: SCOPE.manager, projects: PROJECTS.manager, company: false, query: { period: 'month' }, from: '2026-11-01' },
    { name: 'employee (self), This month', viewer: viewer(E1), scope: SCOPE.self, projects: PROJECTS.self, company: false, query: { period: 'month' }, from: '2026-11-01' },
  ];

  describe.each(CASES)('every KPI that shows a number equals a count-only SQL query: $name', (c) => {
    let data: any;
    beforeAll(async () => {
      data = (await company.dashboard(c.viewer, c.query as any)).data;
    });

    it('Businesses, Active Accounts and Outputs Delivered are not available (null)', () => {
      expect(data.kpis.businesses).toBeNull();
      expect(data.kpis.activeAccounts).toBeNull();
      expect(data.kpis.outputsDelivered).toBeNull();
    });

    it("Active Projects (dashboard 05's project-access rule)", async () => {
      expect(data.kpis.activeProjects).toBe(await n(runningProjects(c.projects)));
    });

    it('Total Hours (Elapsed Hours; running timers to now) and long-running timers', async () => {
      expect(data.kpis.totalHours.seconds).toBe(await n(`SELECT ${seconds} n ${hoursRows(c.scope, c.from, '2026-11-19')}`));
      const long = await n(`SELECT count(*) n ${hoursRows(c.scope, c.from, '2026-11-19')} AND l."endedAt" IS NULL AND ${NOW_SQL} - l."startedAt" > INTERVAL '10 hours'`);
      expect(data.kpis.totalHours.longRunningTimers).toBe(long);
      expect(data.flags.totalHours).toBe(long > 0);
    });

    it('Pending Approval (REVIEW, latest review not finished)', async () => {
      expect(data.kpis.pendingApproval.value).toBe(await n(`SELECT count(*) n ${pendingRows(c.scope, c.company)}`));
      const groups = data.charts.pendingByDepartment.reduce((sum: number, d: any) => sum + d.waiting + d.overWait, 0);
      expect(groups).toBe(data.kpis.pendingApproval.value);
    });

    it('"No project" is a group of Total Hours, and the groups add up', async () => {
      const total = data.hoursByProject.reduce((sum: number, r: any) => sum + r.seconds, 0);
      expect(total).toBe(data.kpis.totalHours.seconds);
      const none = await n(`SELECT ${seconds} n ${hoursRows(c.scope, c.from, '2026-11-19')} AND t."projectId" IS NULL`);
      expect(data.hoursByProject.find((r: any) => r.id == null)?.seconds ?? 0).toBe(none);
    });
  });

  describe('hand-worked numbers', () => {
    it('company, This month', async () => {
      const { data } = await company.dashboard(viewer(ADM), { period: 'month' });
      expect(data!.kpis.activeProjects).toBe(4); // P1 P2 P5 P6
      expect(data!.kpis.totalHours).toEqual({ seconds: 3600 + 1800 + 39600 + 7200 + 36000 + 600, text: '24h 40m', longRunningTimers: 1, subLabel: 'includes 1 long-running timer' });
      expect(data!.kpis.pendingApproval).toEqual({ value: 5, overWait: 1 }); // R1 R2 R3 R5 R6; R1 over 2 days
      expect(data!.hoursByProject).toEqual([
        { id: null, name: null, seconds: 1800 + 39600 + 7200 + 600 },
        { id: 'P1', name: 'Project Lark', seconds: 3600 + 36000 },
      ]);
      expect(data!.charts.pendingByDepartment).toEqual([
        { id: DA, name: 'I9N Alpha', waiting: 1, overWait: 1 }, // R5, R1
        { id: null, name: null, waiting: 2, overWait: 0 }, // R3 (ND), R6 (nobody, no department)
        { id: DB, name: 'I9N Beta', waiting: 1, overWait: 0 }, // R2
      ]);
      expect(data!.flags.totalHours).toBe(true);
      expect(data!.flags.pendingApproval).toBe(true);
      expect(data!.flags.pendingByDepartment).toBe(true);
      expect(data!.notAvailable.hoursByBusiness).toMatch(/Business/);
    });

    it('a running timer of exactly 10 hours is counted in the hours but not as long-running', async () => {
      const { data } = await company.dashboard(viewer(ADM), { personId: HR });
      expect(data!.kpis.totalHours).toEqual({ seconds: 36000, text: '10h', longRunningTimers: 0, subLabel: null });
      expect(data!.flags.totalHours).toBe(false);
    });

    it('filter choices list "No department" (id null)', async () => {
      const { data } = await company.dashboard(viewer(ADM), {});
      expect(data!.filters.departments).toEqual([
        { id: DA, name: 'I9N Alpha' },
        { id: DB, name: 'I9N Beta' },
        { id: null, name: null },
      ]);
      expect(data!.filters.people.map((p) => p.id)).not.toContain(SYS);
    });

    it('the "No department" filter narrows to empty departments: people, unowned tickets and projects', async () => {
      const { data } = await company.dashboard(viewer(ADM), { departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
      expect(data!.kpis.totalHours.seconds).toBe(39600 + 600); // L3 (ND), L10 (MA)
      expect(data!.kpis.pendingApproval.value).toBe(2); // R3 (ND), R6 (nobody, no department)
      expect(data!.kpis.activeProjects).toBe(1); // P5 (no department)
    });
  });

  describe('scope: who sees whom', () => {
    it('a manager sees only the people below them', async () => {
      const { data, audience } = await company.dashboard(viewer(MGR), { period: 'month' });
      expect(audience.kind).toBe('TEAM');
      expect(data!.filters.people.map((p) => p.id).sort()).toEqual([EB, ND].sort());
      expect(data!.kpis.totalHours.seconds).toBe(1800 + 39600);
      expect(data!.kpis.pendingApproval.value).toBe(2); // R2, R3; never the unowned R6
      expect(data!.kpis.activeProjects).toBe(1); // P2: EB (below them) is a member; P6's only member E1 is not below them
    });

    it('a manager cannot reach a person outside their team through the Person or Department filter', async () => {
      const person = await company.dashboard(viewer(MGR), { personId: E1 });
      expect(person.data!.kpis).toMatchObject({ activeProjects: 0, totalHours: { seconds: 0 }, pendingApproval: { value: 0 } });
      const dept = await company.dashboard(viewer(MGR), { departmentId: DA });
      expect(dept.data!.kpis).toMatchObject({ activeProjects: 0, totalHours: { seconds: 0 }, pendingApproval: { value: 0 } });
    });

    it('an employee sees only themself, whatever filter they send', async () => {
      const own = await company.dashboard(viewer(E1), { period: 'month' });
      expect(own.audience.kind).toBe('SELF');
      expect(own.data!.filters.people.map((p) => p.id)).toEqual([E1]);
      expect(own.data!.kpis).toMatchObject({ activeProjects: 2, totalHours: { seconds: 3600 }, pendingApproval: { value: 1 } }); // P1 P6
      const other = await company.dashboard(viewer(E1), { personId: E2 });
      expect(other.data!.kpis).toMatchObject({ activeProjects: 0, totalHours: { seconds: 0 }, pendingApproval: { value: 0 } });
      const noDept = await company.dashboard(viewer(E1), { departmentId: NO_DEPARTMENT_FILTER });
      expect(noDept.data!.kpis).toMatchObject({ activeProjects: 0, totalHours: { seconds: 0 }, pendingApproval: { value: 0 } });
    });

    it('the Department and Person filters narrow the company view', async () => {
      const dept = await company.dashboard(viewer(ADM), { departmentId: DB });
      expect(dept.data!.kpis.totalHours.seconds).toBe(1800); // EB
      expect(dept.data!.kpis.pendingApproval.value).toBe(1); // R2
      const person = await company.dashboard(viewer(ADM), { personId: E2 });
      expect(person.data!.kpis.pendingApproval.value).toBe(1); // R5; unowned R6 not shown for a person
      expect(person.data!.kpis.totalHours.seconds).toBe(7200);
    });
  });

  describe('an admin with a top-bar department (Alpha)', () => {
    const topBar = () => viewer(ADM, { viewDepartmentId: DA });
    const NOBODY = { activeProjects: 0, totalHours: { seconds: 0, longRunningTimers: 0 }, pendingApproval: { value: 0 } };

    it('sees Alpha only', async () => {
      const { data, audience } = await company.dashboard(topBar(), { period: 'month' });
      expect(audience).toEqual({ kind: 'COMPANY', departmentId: DA, currentReportsOnly: false });
      expect(data!.kpis.totalHours.seconds).toBe(3600 + 7200 + 36000 + 600); // E1, E2, HR, MA (heads Alpha)
      expect(data!.kpis.pendingApproval.value).toBe(2); // R1, R5
      expect(data!.kpis.activeProjects).toBe(2); // P1 (Alpha) and P6 (Beta, E1 from Alpha is a member)
    });

    it('picking a Department outside it shows nobody', async () => {
      const { data } = await company.dashboard(topBar(), { period: 'month', departmentId: DB });
      expect(data!.kpis).toMatchObject(NOBODY);
    });

    it('picking a Person outside it shows nobody', async () => {
      const { data } = await company.dashboard(topBar(), { period: 'month', personId: EB });
      expect(data!.kpis).toMatchObject(NOBODY);
    });

    it('"No department" is only the people with no department inside the top-bar view', async () => {
      const { data } = await company.dashboard(topBar(), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
      expect(data!.kpis.totalHours.seconds).toBe(600); // MA heads Alpha and has no department; ND is outside Alpha
      expect(data!.kpis.pendingApproval.value).toBe(0); // R3 (ND) and R6 (nobody, no department) are outside Alpha
      expect(data!.kpis.activeProjects).toBe(0);
    });
  });

  describe('the same number as dashboards 04 and 05 for the same reader, period and filters', () => {
    const READERS: Array<{ name: string; viewer: () => any; query: Record<string, string> }> = [
      { name: 'admin', viewer: () => viewer(ADM), query: {} },
      { name: 'admin, Department Alpha (P6: a Beta project with an Alpha member)', viewer: () => viewer(ADM), query: { departmentId: DA } },
      { name: 'admin, Department Beta', viewer: () => viewer(ADM), query: { departmentId: DB } },
      { name: 'admin, Person E1', viewer: () => viewer(ADM), query: { personId: E1 } },
      { name: 'admin, No department', viewer: () => viewer(ADM), query: { departmentId: NO_DEPARTMENT_FILTER } },
      { name: 'admin, top bar Alpha, No department', viewer: () => viewer(ADM, { viewDepartmentId: DA }), query: { departmentId: NO_DEPARTMENT_FILTER } },
      { name: 'admin, top bar Alpha', viewer: () => viewer(ADM, { viewDepartmentId: DA }), query: {} },
      { name: 'admin, top bar Alpha, Department Alpha', viewer: () => viewer(ADM, { viewDepartmentId: DA }), query: { departmentId: DA } },
      { name: 'admin, top bar Beta, Department Alpha', viewer: () => viewer(ADM, { viewDepartmentId: DB }), query: { departmentId: DA } },
      { name: 'admin, top bar Alpha, Person EB', viewer: () => viewer(ADM, { viewDepartmentId: DA }), query: { personId: EB } },
      { name: 'HR', viewer: () => viewer(HR), query: {} },
      { name: 'manager', viewer: () => viewer(MGR), query: {} },
      { name: 'employee', viewer: () => viewer(E1), query: {} },
    ];
    const PERIODS = [{ period: 'today' }, { period: 'month' }, { period: 'year' }];
    const cases = READERS.flatMap((r) => PERIODS.map((p) => ({ ...r, query: { ...r.query, ...p }, label: `${r.name}, ${p.period}` })));

    it.each(cases)('$label', async (c) => {
      const [nine, four, five] = await Promise.all([
        company.dashboard(c.viewer(), c.query as any),
        tickets.dashboard(c.viewer(), c.query as any),
        projects.dashboard(c.viewer(), c.query as any),
      ]);
      expect(nine.data!.kpis.activeProjects).toBe(five.data!.kpis.activeProjects);
      expect(nine.data!.kpis.totalHours).toEqual(four.data!.kpis.totalHours);
      expect(nine.data!.kpis.totalHours).toEqual(five.data!.kpis.totalHours);
      // The text each card shows (the screens render totalHours.text as it is).
      expect(nine.data!.kpis.totalHours.text).toBe(formatTrackedHours(nine.data!.kpis.totalHours.seconds));
      expect(four.data!.kpis.totalHours.text).toBe(nine.data!.kpis.totalHours.text);
      expect(five.data!.kpis.totalHours.text).toBe(nine.data!.kpis.totalHours.text);
      expect(nine.data!.kpis.pendingApproval.value).toBe(four.data!.kpis.pendingApproval);
    });

    it('under an hour, all three cards show the same text (was "0h" on Work and Output, "0h 10m" here)', async () => {
      const v = () => viewer(ADM, { viewDepartmentId: DA });
      const q = { period: 'month', departmentId: NO_DEPARTMENT_FILTER } as any;
      const [nine, four, five] = await Promise.all([company.dashboard(v(), q), tickets.dashboard(v(), q), projects.dashboard(v(), q)]);
      expect(nine.data!.kpis.totalHours.seconds).toBe(600);
      expect([nine, four, five].map((d) => d.data!.kpis.totalHours.text)).toEqual(['0h 10m', '0h 10m', '0h 10m']);
    });

    it('Department Alpha: a Beta project with an Alpha member is counted (the old Business Overview rule, NB9-10)', async () => {
      const { data } = await company.dashboard(viewer(ADM), { departmentId: DA });
      expect(data!.kpis.activeProjects).toBe(2); // P1 (Alpha) and P6 (E1 from Alpha is a member)
    });
  });

  it('never writes', async () => {
    const counts = () => Promise.all([prisma.ticket.count(), prisma.ticketTimeLog.count(), prisma.reviewCycleLog.count(), prisma.project.count(), prisma.user.count()]);
    const before = await counts();
    for (const c of CASES) await company.dashboard(c.viewer, c.query as any);
    expect(await counts()).toEqual(before);
  });
});
