/**
 * Insights dashboard 04 (Work and Output, was Tickets) in the Night Blue
 * layout, against real PostgreSQL: GET /insights/tickets/dashboard.
 *
 * Three kinds of check:
 *  - every KPI that shows a number equals a count-only SQL query over the
 *    same rows and the same scope (company, manager, "No department" filter,
 *    employee; This month, This week, This year);
 *  - hand-worked numbers, including the long-running timer rule and the
 *    "No type" / "No department" groups;
 *  - scope: a manager sees only the people below them, an employee only
 *    themself, and the Department / Person filters only ever narrow.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This month: 1 to 19 Nov.
 * This week: Mon 16 to Thu 19 Nov. Financial year 2026-2027.
 * Names are invented; addresses use @integration.invalid.
 *
 * People: ADM admin (A), MGR manager (A), E1, E2 (A) and ND (no department)
 * report to MGR; TL team lead (B), E3 (B) reports to TL; SYS system account (A).
 * ND also heads department B (manager_dept_access), so an admin's top-bar
 * department B holds TL, E3, ND and the admin themself.
 *
 * Worker timer rows (ASSIGNEE, countsAsWork) in Nov:
 *   W1 E1 Design 2 Nov 2h | F1 E1 Design 9 Nov 3h | W2 E2 no type 17 Nov 1.5h
 *   W3 E2 Copy running since 18 Nov 18:00 = 17.5h (long-running)
 *   W4 E3 Design 19 Nov 1h, and running since 19 Nov 01:30 = exactly 10h (NOT long-running)
 *   W5 ND no type running since 19 Nov 09:00 = 2.5h
 * Not counted: W1 reviewer row 1h, W1 non-work row, SYS 5h. October: W5 ND 0.5h.
 *   Company total 37.5h; Design 16h, Copy 17.5h, No type 4h;
 *   Alpha 24h, Beta 11h, No department 2.5h.
 * Pending Approval (REVIEW, no finished review): W2 (cycle 2 open), W4 (no cycle),
 *   W6 (nobody owns, dept B). Not W3 (latest cycle ended), not W7 (SYS). Company 3.
 * Completed in Nov: F1 (rework 1), F2, F3 (DONE then CLOSED), F6 (ND). F4 closed
 *   straight from work = cancelled. F5 done in Oct. Company 4, reworked 1 = 25%.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { TicketsInsightsService } from '../../src/modules/platform/insights/tickets/tickets-insights.service';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i4n-a';
const DB = 'd-i4n-b';
const ADM = 'u-i4n-adm';
const MGR = 'u-i4n-mgr';
const TL = 'u-i4n-tl';
const E1 = 'u-i4n-e1';
const E2 = 'u-i4n-e2';
const E3 = 'u-i4n-e3';
const ND = 'u-i4n-nd';
const SYS = 'u-i4n-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [E3]: 'EMPLOYEE', [ND]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string | null> = { [ADM]: DA, [MGR]: DA, [TL]: DB, [E1]: DA, [E2]: DA, [E3]: DB, [ND]: null, [SYS]: DA };
const viewer = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: false });

const H = 3600;
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
/** A JS instant as a SQL timestamp literal (Prisma stores DateTime as UTC timestamp(3)). */
const ts = (d: Date) => `TIMESTAMP '${d.toISOString().replace('T', ' ').replace('Z', '')}'`;

let seq = 0;
function ticket(id: string, owner: string | null, data: Record<string, unknown>) {
  seq += 1;
  return {
    id,
    ticketId: `I4N-${String(seq).padStart(3, '0')}-${id}`,
    title: `Synthetic ticket ${id}`,
    category: 'OPERATIONS',
    createdById: ADM,
    assignedToId: owner,
    departmentId: owner ? DEPT_OF[owner] : DB,
    createdAt: ist('2026-10-01'),
    ...data,
  };
}
function log(id: string, ticketId: string, userId: string, startedAt: Date, seconds: number | null, data: Record<string, unknown> = {}) {
  return {
    id, ticketId, userId, stage: 'WORK', ownerType: 'ASSIGNEE', source: 'SYSTEM', startedAt,
    endedAt: seconds == null ? null : new Date(startedAt.getTime() + seconds * 1000),
    durationSeconds: seconds,
    ...data,
  };
}

describe('I4N insights Work and Output Night Blue dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: TicketsInsightsService;
  const n = async (sql: string) => Number(((await prisma.$queryRawUnsafe(sql)) as Array<{ n: unknown }>)[0].n ?? 0);

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ tickets: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    insights = new TicketsInsightsService(prisma, tva, scopes, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        review_cycle_logs, ticket_time_logs, ticket_history, tickets, task_types,
        hierarchy_assignments, organization_reporting_lines, manager_dept_access, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I4N Alpha' }, { id: DB, name: 'I4N Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i4n-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i4n-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isSystemAccount: id === SYS,
        } as any,
      });
    }
    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-i4n-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i4n-e2', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E2, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i4n-nd', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: ND, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i4n-e3', scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: E3, assigneeUserId: TL, effectiveFrom: since },
      ] as any,
    });
    await prisma.managerDeptAccess.create({ data: { id: 'mda-i4n-nd', managerId: ND, departmentId: DB } as any });
    await prisma.taskType.createMany({
      data: [
        { id: 'tt-i4n-design', name: 'I4N Design', departmentId: DA },
        { id: 'tt-i4n-copy', name: 'I4N Copy', departmentId: DA },
      ] as any,
    });

    const done = (at: Date) => ({ status: 'DONE', actualCompletedAt: at, closedAt: at, resolvedAt: at });
    await prisma.ticket.createMany({
      data: [
        ticket('W1', E1, { status: 'IN_PROGRESS', taskTypeId: 'tt-i4n-design' }),
        ticket('W2', E2, { status: 'REVIEW' }),
        ticket('W3', E2, { status: 'REVIEW', taskTypeId: 'tt-i4n-copy' }),
        ticket('W4', E3, { status: 'REVIEW', taskTypeId: 'tt-i4n-design' }),
        ticket('W5', ND, { status: 'IN_PROGRESS' }),
        ticket('W6', null, { status: 'REVIEW' }),
        ticket('W7', SYS, { status: 'REVIEW' }),
        ticket('F1', E1, { ...done(ist('2026-11-10')), reworkCount: 1, taskTypeId: 'tt-i4n-design' }),
        ticket('F2', E2, { ...done(ist('2026-11-12')) }),
        ticket('F3', E2, { status: 'CLOSED', actualCompletedAt: ist('2026-11-16'), closedAt: ist('2026-11-16'), resolvedAt: ist('2026-11-18'), cancelledAt: ist('2026-11-18') }),
        ticket('F4', E1, { status: 'CLOSED', actualCompletedAt: ist('2026-11-17'), closedAt: ist('2026-11-17'), resolvedAt: ist('2026-11-17'), cancelledAt: ist('2026-11-17'), reworkCount: 2 }),
        ticket('F5', E3, { ...done(ist('2026-10-25')), reworkCount: 1 }),
        ticket('F6', ND, { ...done(ist('2026-11-18')) }),
      ] as any,
    });

    await prisma.ticketTimeLog.createMany({
      data: [
        log('l-w1', 'W1', E1, ist('2026-11-02'), 2 * H),
        log('l-w1-r', 'W1', ADM, ist('2026-11-02', '13:00'), 1 * H, { ownerType: 'REVIEWER', stage: 'REVIEW' }),
        log('l-w1-x', 'W1', E1, ist('2026-11-03'), 999, { countsAsWork: false }),
        log('l-f1', 'F1', E1, ist('2026-11-09'), 3 * H),
        log('l-w2', 'W2', E2, ist('2026-11-17'), 1.5 * H),
        log('l-w3', 'W3', E2, ist('2026-11-18', '18:00'), null),
        log('l-w4', 'W4', E3, ist('2026-11-19', '00:00'), 1 * H),
        log('l-w4-run', 'W4', E3, ist('2026-11-19', '01:30'), null),
        log('l-w5', 'W5', ND, ist('2026-11-19', '09:00'), null),
        log('l-w5-oct', 'W5', ND, ist('2026-10-20'), 0.5 * H),
        log('l-w7', 'W7', SYS, ist('2026-11-05'), 5 * H),
      ] as any,
    });

    const cycle = (id: string, ticketId: string, cycleNo: number, data: Record<string, unknown>) => ({ id, ticketId, cycleNo, ...data });
    await prisma.reviewCycleLog.createMany({
      data: [
        cycle('c-w2-1', 'W2', 1, { decision: 'REWORK', reviewStartedAt: ist('2026-11-15'), reviewEndedAt: ist('2026-11-16') }),
        cycle('c-w2-2', 'W2', 2, { reviewStartedAt: ist('2026-11-18') }),
        cycle('c-w3-1', 'W3', 1, { decision: 'APPROVED', reviewStartedAt: ist('2026-11-17'), reviewEndedAt: ist('2026-11-18') }),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Count-only SQL for the same scope ────────────────────────────────────
  const COMPANY = `u."isSystemAccount" = false`;
  const MANAGER = `u.id IN ('${E1}', '${E2}', '${ND}')`;
  const NO_DEPT = `u."isSystemAccount" = false AND u."departmentId" IS NULL`;
  const SELF_E1 = `u.id = '${E1}'`;

  function totalSeconds(scope: string, from: Date, to: Date) {
    return n(`
      SELECT COALESCE(SUM(CASE WHEN l."endedAt" IS NULL THEN FLOOR(EXTRACT(EPOCH FROM (${ts(NOW)} - l."startedAt"))) ELSE COALESCE(l."durationSeconds", 0) END), 0) n
      FROM ticket_time_logs l JOIN users u ON u.id = l."userId"
      WHERE ${scope} AND l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true
        AND l."startedAt" >= ${ts(from)} AND l."startedAt" < ${ts(to)}`);
  }
  function longRunning(scope: string, from: Date, to: Date) {
    return n(`
      SELECT count(*) n FROM ticket_time_logs l JOIN users u ON u.id = l."userId"
      WHERE ${scope} AND l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true AND l."endedAt" IS NULL
        AND l."startedAt" >= ${ts(from)} AND l."startedAt" < ${ts(to)}
        AND ${ts(NOW)} - l."startedAt" > INTERVAL '10 hours'`);
  }
  /** Tickets whose owner is in scope, plus nobody-owned ones (company view, matching department). */
  const ticketScope = (scope: string, unowned: string | null) =>
    `((t."assignedToId" IS NOT NULL AND ${scope})${unowned ? ` OR (t."assignedToId" IS NULL AND ${unowned})` : ''})`;
  function pending(scope: string, unowned: string | null) {
    return n(`
      SELECT count(*) n FROM tickets t LEFT JOIN users u ON u.id = t."assignedToId"
      WHERE t.status::text = 'REVIEW' AND ${ticketScope(scope, unowned)}
        AND NOT EXISTS (
          SELECT 1 FROM review_cycle_logs r WHERE r."ticketId" = t.id AND r."reviewEndedAt" IS NOT NULL
            AND r."cycleNo" = (SELECT max(r2."cycleNo") FROM review_cycle_logs r2 WHERE r2."ticketId" = t.id))`);
  }
  function completed(scope: string, unowned: string | null, from: Date, to: Date, extra = '') {
    const at = `LEAST(t."actualCompletedAt", t."resolvedAt", t."closedAt")`;
    return n(`
      SELECT count(*) n FROM tickets t LEFT JOIN users u ON u.id = t."assignedToId"
      WHERE ${ticketScope(scope, unowned)} AND ${at} >= ${ts(from)} AND ${at} < ${ts(to)}
        AND (t.status::text = 'DONE' OR (t.status::text = 'CLOSED' AND t."actualCompletedAt" < t."cancelledAt")) ${extra}`);
  }

  interface Case { name: string; viewer: any; query: any; scope: string; unowned: string | null; from: Date; to: Date }
  const MONTH = { from: ist('2026-11-01', '00:00'), to: ist('2026-11-20', '00:00') };
  const CASES: Case[] = [
    { name: 'company, This month', viewer: viewer(ADM), query: { period: 'month' }, scope: COMPANY, unowned: 'true', ...MONTH },
    { name: 'company, This week', viewer: viewer(ADM), query: { period: 'week' }, scope: COMPANY, unowned: 'true', from: ist('2026-11-16', '00:00'), to: ist('2026-11-20', '00:00') },
    { name: 'company, This year', viewer: viewer(ADM), query: { period: 'year' }, scope: COMPANY, unowned: 'true', from: ist('2026-04-01', '00:00'), to: ist('2026-11-20', '00:00') },
    { name: 'company, Department "No department"', viewer: viewer(ADM), query: { period: 'month', departmentId: 'none' }, scope: NO_DEPT, unowned: 't."departmentId" IS NULL', ...MONTH },
    { name: 'company, Department Beta', viewer: viewer(ADM), query: { period: 'month', departmentId: DB }, scope: `${COMPANY} AND u."departmentId" = '${DB}'`, unowned: `t."departmentId" = '${DB}'`, ...MONTH },
    { name: 'manager, This month', viewer: viewer(MGR), query: { period: 'month' }, scope: MANAGER, unowned: null, ...MONTH },
    { name: 'employee (self), This month', viewer: viewer(E1), query: { period: 'month' }, scope: SELF_E1, unowned: null, ...MONTH },
  ];

  describe.each(CASES)('every KPI that shows a number equals a count-only SQL query: $name', (c) => {
    let data: any;
    beforeAll(async () => {
      data = (await insights.dashboard(c.viewer, c.query)).data;
    });

    it('Total Hours (and its long-running timers)', async () => {
      expect(data.kpis.totalHours.seconds).toBe(await totalSeconds(c.scope, c.from, c.to));
      expect(data.kpis.totalHours.longRunningTimers).toBe(await longRunning(c.scope, c.from, c.to));
    });

    it('Pending Approval', async () => {
      expect(data.kpis.pendingApproval).toBe(await pending(c.scope, c.unowned));
    });

    it('Rework Rate (reworked of completed)', async () => {
      const all = await completed(c.scope, c.unowned, c.from, c.to);
      const reworked = await completed(c.scope, c.unowned, c.from, c.to, 'AND t."reworkCount" > 0');
      expect(data.kpis.reworkRate).toEqual({ percent: all ? Math.round((reworked / all) * 100) : null, reworked, completed: all });
    });

    it('the output items stay "—"', () => {
      expect([data.kpis.outputsDelivered, data.kpis.avgHoursPerOutput, data.kpis.automatableHours]).toEqual([null, null, null]);
    });

    it('chart totals equal Total Hours, empty groups included', () => {
      const total = data.kpis.totalHours.seconds;
      expect(data.charts.hoursByWorkType.reduce((s: number, g: any) => s + g.seconds, 0)).toBe(total);
      expect(data.charts.hoursByDepartment.reduce((s: number, g: any) => s + g.seconds, 0)).toBe(total);
    });
  });

  describe('hand-worked numbers', () => {
    it('company This month', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month' });
      expect(data!.kpis).toEqual({
        totalHours: { seconds: 37.5 * H, text: '37h 30m', longRunningTimers: 1, subLabel: 'includes 1 long-running timer' },
        outputsDelivered: null,
        avgHoursPerOutput: null,
        pendingApproval: 3,
        automatableHours: null,
        reworkRate: { percent: 25, reworked: 1, completed: 4 },
      });
      expect(data!.flags.totalHours).toBe(true);
      expect(data!.flags.pendingApproval).toBe(false);
      expect(data!.flags.reworkRate).toBe(false);
    });

    it('a timer running exactly 10 hours is not long-running; one over 10 hours is', async () => {
      const { data } = await insights.dashboard(viewer(TL), { period: 'month' });
      // E3: 1h closed + the running row of exactly 10h. Nothing over 10h.
      expect(data!.kpis.totalHours).toEqual({ seconds: 11 * H, text: '11h', longRunningTimers: 0, subLabel: null });
      expect(data!.flags.totalHours).toBe(false);
    });

    it('"No type" and "No department" groups appear with the right hours', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month' });
      expect(data!.charts.hoursByWorkType).toEqual([
        { id: 'tt-i4n-copy', name: 'I4N Copy', seconds: 17.5 * H },
        { id: 'tt-i4n-design', name: 'I4N Design', seconds: 16 * H },
        { id: null, name: 'No type', seconds: 4 * H },
      ]);
      expect(data!.charts.hoursByDepartment).toEqual([
        { id: DA, name: 'I4N Alpha', seconds: 24 * H, outputs: null },
        { id: DB, name: 'I4N Beta', seconds: 11 * H, outputs: null },
        { id: null, name: 'No department', seconds: 2.5 * H, outputs: null },
      ]);
      expect(data!.filters.departments).toEqual([
        { id: DA, name: 'I4N Alpha' },
        { id: DB, name: 'I4N Beta' },
        { id: 'none', name: 'No department' },
      ]);
    });

    it('the "No department" filter keeps only people with no department', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month', departmentId: 'none' });
      expect(data!.filters.departmentId).toBe('none');
      expect(data!.kpis.totalHours.seconds).toBe(2.5 * H);
      expect(data!.charts.hoursByDepartment).toEqual([{ id: null, name: 'No department', seconds: 2.5 * H, outputs: null }]);
      expect(data!.kpis.reworkRate).toEqual({ percent: 0, reworked: 0, completed: 1 });
    });

    it('Hours by Month: the financial year, October and November filled, later months null', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month' });
      const rows = data!.charts.hoursByMonth.rows;
      expect(data!.charts.hoursByMonth.fy).toBe('2026-2027');
      expect(rows).toHaveLength(12);
      expect(rows.find((r) => r.key === '2026-10')!.seconds).toBe(0.5 * H);
      expect(rows.find((r) => r.key === '2026-11')!.seconds).toBe(37.5 * H);
      expect(rows.find((r) => r.key === '2026-12')!.seconds).toBeNull();
    });
  });

  describe('scope: who sees whom', () => {
    it('a manager sees only the people below them', async () => {
      const { data, audience } = await insights.dashboard(viewer(MGR), { period: 'month' });
      expect(audience.kind).toBe('TEAM');
      expect(data!.filters.people.map((p) => p.id).sort()).toEqual([E1, E2, ND].sort());
      expect(data!.kpis.totalHours.seconds).toBe(26.5 * H);
      expect(data!.kpis.pendingApproval).toBe(1); // W2; not W4 (E3), W6 (nobody owns), W7 (SYS)
    });

    it('a manager cannot reach a person outside their team through the Person filter', async () => {
      const { data } = await insights.dashboard(viewer(MGR), { period: 'month', personId: E3 });
      expect(data!.kpis.totalHours.seconds).toBe(0);
      expect(data!.kpis.pendingApproval).toBe(0);
      expect(data!.charts.hoursByDepartment).toEqual([]);
    });

    it('a manager filtering on another department sees nobody', async () => {
      const { data } = await insights.dashboard(viewer(MGR), { period: 'month', departmentId: DB });
      expect(data!.kpis.totalHours.seconds).toBe(0);
    });

    it('an employee sees only themself, whatever filter they send', async () => {
      const own = await insights.dashboard(viewer(E1), { period: 'month' });
      expect(own.audience.kind).toBe('SELF');
      expect(own.data!.filters.people.map((p) => p.id)).toEqual([E1]);
      expect(own.data!.kpis.totalHours.seconds).toBe(5 * H);
      expect(own.data!.kpis.reworkRate).toEqual({ percent: 100, reworked: 1, completed: 1 });
      const other = await insights.dashboard(viewer(E1), { period: 'month', personId: E2 });
      expect(other.data!.kpis.totalHours.seconds).toBe(0);
      expect(other.data!.kpis.pendingApproval).toBe(0);
      const dept = await insights.dashboard(viewer(E1), { period: 'month', departmentId: DB });
      expect(dept.data!.kpis.totalHours.seconds).toBe(0);
    });

    it('the Person filter narrows the company view and leaves out nobody-owned tickets', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month', personId: E2 });
      expect(data!.kpis.totalHours.seconds).toBe(19 * H);
      expect(data!.kpis.pendingApproval).toBe(1); // W2 only
    });
  });

  describe('admin with a top-bar department (viewDepartmentId) plus page filters', () => {
    const topBar = (departmentId: string) => ({ ...viewer(ADM), viewDepartmentId: departmentId });
    const nobody = (data: any) => {
      expect(data.kpis.totalHours).toEqual({ seconds: 0, text: '0h', longRunningTimers: 0, subLabel: null });
      expect(data.kpis.pendingApproval).toBe(0);
      expect(data.kpis.reworkRate).toEqual({ percent: null, reworked: 0, completed: 0 });
      expect(data.charts.hoursByDepartment).toEqual([]);
      expect(data.charts.hoursByWorkType).toEqual([]);
      expect(data.charts.hoursByMonth.rows.every((r: any) => r.seconds === null || r.seconds === 0)).toBe(true);
    };

    it('top-bar B alone: its people (E3, ND as its head) and its nobody-owned ticket', async () => {
      const { data, audience } = await insights.dashboard(topBar(DB), { period: 'month' });
      expect(audience.departmentId).toBe(DB);
      expect(data!.kpis.totalHours.seconds).toBe(13.5 * H); // E3 11h + ND 2.5h
      expect(data!.kpis.pendingApproval).toBe(2); // W4 (E3), W6 (nobody owns, dept B)
    });

    it('picking a Department outside the top-bar department shows nobody from outside', async () => {
      const { data } = await insights.dashboard(topBar(DB), { period: 'month', departmentId: DA });
      nobody(data);
    });

    it('picking a Person outside the top-bar department shows nobody', async () => {
      const { data } = await insights.dashboard(topBar(DB), { period: 'month', personId: E1 });
      nobody(data);
    });

    it('"No department" under a top-bar department: only people with no department inside that view', async () => {
      const inside = await insights.dashboard(topBar(DB), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(inside.data!.kpis.totalHours.seconds).toBe(2.5 * H); // ND, head of B
      expect(inside.data!.charts.hoursByDepartment).toEqual([{ id: null, name: 'No department', seconds: 2.5 * H, outputs: null }]);
      expect(inside.data!.kpis.pendingApproval).toBe(0); // W6 is in B, not "No department"
      expect(inside.data!.kpis.reworkRate).toEqual({ percent: 0, reworked: 0, completed: 1 }); // F6 (ND)
      // ND is not in top-bar A's view: "No department" there finds nobody.
      const outside = await insights.dashboard(topBar(DA), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      nobody(outside.data);
    });
  });

  it('never writes', async () => {
    const counts = async () => [await prisma.ticket.count(), await prisma.ticketTimeLog.count(), await prisma.reviewCycleLog.count(), await prisma.user.count()];
    const before = await counts();
    for (const c of CASES) await insights.dashboard(c.viewer, c.query);
    expect(await counts()).toEqual(before);
  });
});
