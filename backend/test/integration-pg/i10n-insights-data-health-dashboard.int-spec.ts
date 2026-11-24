/**
 * Insights dashboard 10 (Data Health), Night Blue layout, against real PostgreSQL.
 *
 * Every KPI that shows a number is compared with a count-only SQL query on
 * the same rows for the same scope, and with the count worked out by hand.
 * Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). Company year 2026-2027.
 * Ended months: April to October (7). April is FINALIZED -> 6 of 7 not closed.
 *
 * People (all active; everyone covered by a company-wide manager assignment
 * and an attendance profile that needs no shift, so only the two gaps below count):
 *   ADM admin (Alpha) · HR employee with the HR flag (Alpha) · MGR manager (Alpha)
 *   E1 Alpha · E2 Alpha, NO JOINING DATE · E3 NO DEPARTMENT · E4 Beta · SYS system account (Alpha)
 *   People Missing Details = E2, E3 = 2.
 *
 * Tickets (a ticket belongs to its assignee, else its creator; complete = department, work type, estimate):
 *   T1 E1 OPEN complete                  T2 E1 IN_PROGRESS no estimate   -> missing
 *   T3 E3 OPEN no department -> missing  T4 no assignee, created by E2   -> missing (E2)
 *   T5 E1 DONE, nothing set (not open)   T6 SYS OPEN, nothing set (system: out)
 *   T7 E4 REVIEW complete, latest cycle undecided, started 3 days ago    -> review over 2 days
 *   T8 E4 REVIEW complete, latest cycle undecided, started 1 day ago     -> not over 2 days
 *   T14 E1 OPEN with no main assignee but a shared one, complete         -> not missing
 *   Open tickets = T1 T2 T3 T4 T7 T8 T14 = 7; Tickets Missing Fields = 3.
 * Review cycles (latest decides self-approval):
 *   T9  E1 CLOSED: c1 reviewer MGR (REWORK); c2 reviewer E1 = assignee, APPROVED 5 Oct   -> self-approval
 *   T10 E3 DONE:   c1 reviewer E3 (self); c2 reviewer MGR APPROVED                      -> not (latest is MGR)
 *   T11 E3 DONE:   c1 no cycle assignee, reviewer E3 = ticket assignee, APPROVED 2 Nov  -> self-approval (No department)
 *   T12 E1 DONE:   c1 reviewer E1, APPROVED 15 Mar 2026 (last year)                     -> not this year
 *   T13 E4 DONE:   c1 started 27 Oct, ended 3 Nov (open > 2 days at the end of October)
 *   Self-approvals = T9, T11 = 2.
 * Timers (ticket_time_logs):
 *   E1 ASSIGNEE running 11h (T2)                -> long-running
 *   E3 ASSIGNEE running exactly 10h (T3)        -> not (boundary)
 *   E4 ASSIGNEE running 20h, countsAsWork false -> not counted
 *   E2 REVIEWER running 30h                     -> not an assignee timer
 *   SYS ASSIGNEE running 15h                    -> system account: out
 *   MGR ASSIGNEE closed: 31 Oct 05:00Z to 1 Nov 02:00Z (13.5h by the end of October)
 *   Timers Over 10 Hours = 1.
 * Open Issues Trend, end of October (1 Nov 00:00 IST = 31 Oct 18:30Z): timers 1 (MGR), reviews 1 (T13).
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { DataHealthInsightsService } from '../../src/modules/platform/insights/data-health/data-health-insights.service';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const DA = 'd-i10n-a';
const DB = 'd-i10n-b';
const ADM = 'u-i10n-adm';
const HR = 'u-i10n-hr';
const MGR = 'u-i10n-mgr';
const E1 = 'u-i10n-e1';
const E2 = 'u-i10n-e2';
const E3 = 'u-i10n-e3';
const E4 = 'u-i10n-e4';
const SYS = 'u-i10n-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [E3]: 'EMPLOYEE', [E4]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string | null> = {
  [ADM]: DA, [HR]: DA, [MGR]: DA, [E1]: DA, [E2]: DA, [E3]: null, [E4]: DB, [SYS]: DA,
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });
const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

// ── Count-only SQL, written from the definitions, independent of the code under test ──

/** Columns are `timestamp` holding UTC: compare with UTC text, never a zoned value. */
const utc = (at: Date) => at.toISOString().slice(0, 23).replace('T', ' ');
const FY_START = utc(ist('2026-04-01', '00:00'));
const UNTIL_END = utc(ist('2026-11-20', '00:00'));

/** Tickets in scope: the owner (assignee, else creator) is a non-system person matching `people` (SQL on alias u). */
const OWNER_JOIN = `JOIN users u ON u.id = COALESCE(t."assignedToId", t."createdById") AND u."isSystemAccount" = false`;

async function count(prisma: PrismaService, sql: string, ...params: unknown[]): Promise<number> {
  const rows = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(sql, ...params);
  return Number(rows[0].n);
}

const sql = {
  openTickets: (people: string) => `
    SELECT count(*) AS n FROM tickets t ${OWNER_JOIN}
    WHERE t.status IN ('PENDING_APPROVAL','OPEN','IN_PROGRESS','REVIEW') AND ${people}`,
  ticketsMissingFields: (people: string) => `
    SELECT count(*) AS n FROM tickets t ${OWNER_JOIN}
    WHERE t.status IN ('PENDING_APPROVAL','OPEN','IN_PROGRESS','REVIEW') AND ${people}
      AND ((t."assignedToId" IS NULL AND NOT EXISTS (SELECT 1 FROM ticket_assignees a WHERE a."ticketId" = t.id))
        OR t."departmentId" IS NULL OR t."taskTypeId" IS NULL OR (t."estimatedMinutes" IS NULL AND t."estimatedTime" IS NULL))`,
  selfApprovals: (people: string) => `
    SELECT count(*) AS n FROM tickets t ${OWNER_JOIN}
    JOIN LATERAL (SELECT * FROM review_cycle_logs c WHERE c."ticketId" = t.id ORDER BY c."cycleNo" DESC LIMIT 1) c ON true
    WHERE ${people} AND c."reviewerId" = COALESCE(c."assigneeId", t."assignedToId")
      AND COALESCE(c."reviewEndedAt", c."reviewStartedAt", c."createdAt") >= $1::timestamp
      AND COALESCE(c."reviewEndedAt", c."reviewStartedAt", c."createdAt") < $2::timestamp`,
  longTimers: (people: string) => `
    SELECT count(*) AS n FROM ticket_time_logs l JOIN users u ON u.id = l."userId" AND u."isSystemAccount" = false
    WHERE ${people} AND l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true AND l."endedAt" IS NULL
      AND l."startedAt" < $1::timestamp - interval '10 hours'`,
  slowReviews: (people: string) => `
    SELECT count(*) AS n FROM tickets t ${OWNER_JOIN}
    LEFT JOIN LATERAL (SELECT * FROM review_cycle_logs c WHERE c."ticketId" = t.id ORDER BY c."cycleNo" DESC LIMIT 1) c ON true
    WHERE ${people} AND t.status = 'REVIEW' AND c.decision IS NULL
      AND COALESCE(c."reviewStartedAt", t."reviewStartedAt", t."submittedAt") < $1::timestamp - interval '2 days'`,
  /** Valid here because every person has a line, a profile and a probation status: only joining date and department can be missing. */
  peopleMissing: (people: string) => `
    SELECT count(*) AS n FROM users u
    WHERE u."isSystemAccount" = false AND u."isActive" = true AND ${people}
      AND (u."joiningDate" IS NULL OR u."departmentId" IS NULL)`,
  monthsClosed: `
    SELECT count(*) AS n FROM attendance_month_closes
    WHERE month >= '2026-04' AND month < '2026-11' AND status IN ('FINALIZED','SENT')`,
};

describe('I10N insights data health dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: DataHealthInsightsService;

  async function sqlKpis(people: string) {
    return {
      ticketsMissingFields: { value: await count(prisma, sql.ticketsMissingFields(people)), of: await count(prisma, sql.openTickets(people)) },
      selfApprovals: await count(prisma, sql.selfApprovals(people), FY_START, UNTIL_END),
      longTimers: await count(prisma, sql.longTimers(people), utc(NOW)),
      slowReviews: await count(prisma, sql.slowReviews(people), utc(NOW)),
      peopleMissing: await count(prisma, sql.peopleMissing(people)),
    };
  }

  async function rowCounts() {
    return Promise.all(['tickets', 'review_cycle_logs', 'ticket_time_logs', 'users', 'attendance_month_closes'].map((t) => count(prisma, `SELECT count(*) AS n FROM ${t}`)));
  }

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ dataHealth: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    insights = new DataHealthInsightsService(prisma, tva, scopes, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        ticket_time_logs, review_cycle_logs, ticket_assignees, tickets, task_types, attendance_month_closes,
        hierarchy_assignments, employee_attendance_profiles, organization_reporting_lines, manager_dept_access, employment_periods,
        users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I10N Alpha' }, { id: DB, name: 'I10N Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i10n-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i10n-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: true,
          isSystemAccount: id === SYS,
          joiningDate: id === E2 ? null : ist('2025-04-01', '00:00'),
        } as any,
      });
    }
    // Everyone has a manager line (company-wide manager) and an attendance setup that needs no shift.
    await prisma.hierarchyAssignment.create({
      data: { id: 'ha-i10n-co', scope: 'COMPANY', role: 'MANAGER', assigneeUserId: MGR, effectiveFrom: ist('2026-01-01', '00:00') } as any,
    });
    await prisma.employeeAttendanceProfile.createMany({
      data: Object.keys(ROLE_OF).map((userId) => ({ userId, category: 'REGULAR_EMPLOYEE', attendanceRequired: false, effectiveFrom: ist('2026-01-01', '00:00') })) as any,
    });
    // Everyone has an employment period with a recorded probation status, so "no probation
    // status" (moved here from People, 24 Nov 2026) is tested on its own below.
    await prisma.employmentPeriod.createMany({
      data: Object.keys(ROLE_OF).map((userId) => ({ id: `ep-${userId}`, userId, startDate: ist('2025-04-01', '00:00'), startReason: 'NEW_HIRE', probationStatus: 'CONFIRMED' })) as any,
    });
    // MGR also heads E1 directly (the manager's team would be E1; the page still refuses managers).
    await prisma.hierarchyAssignment.create({
      data: { id: 'ha-i10n-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: ist('2026-01-01', '00:00') } as any,
    });

    await prisma.taskType.create({ data: { id: 'tt-i10n', name: 'I10N Work', isGlobal: true } as any });
    const complete = { departmentId: DA, taskTypeId: 'tt-i10n', estimatedMinutes: 60 };
    const ticket = (id: string, data: Record<string, unknown>) => ({
      id, ticketId: `I10N-${id}`, title: `Ticket ${id}`, category: 'IT', createdById: ADM, createdAt: ist('2026-10-10'), ...data,
    });
    await prisma.ticket.createMany({
      data: [
        ticket('T1', { ...complete, assignedToId: E1, status: 'OPEN' }),
        ticket('T2', { ...complete, estimatedMinutes: null, assignedToId: E1, status: 'IN_PROGRESS', createdAt: ist('2026-11-02') }),
        ticket('T3', { ...complete, departmentId: null, assignedToId: E3, status: 'OPEN', createdAt: ist('2026-11-03') }),
        ticket('T4', { ...complete, assignedToId: null, createdById: E2, status: 'OPEN', createdAt: ist('2026-09-01') }),
        ticket('T5', { assignedToId: E1, status: 'DONE' }),
        ticket('T6', { assignedToId: SYS, status: 'OPEN' }),
        ticket('T7', { ...complete, departmentId: DB, assignedToId: E4, status: 'REVIEW' }),
        ticket('T8', { ...complete, departmentId: DB, assignedToId: E4, status: 'REVIEW' }),
        ticket('T9', { ...complete, assignedToId: E1, status: 'CLOSED' }),
        ticket('T10', { ...complete, assignedToId: E3, status: 'DONE' }),
        ticket('T11', { ...complete, assignedToId: E3, status: 'DONE' }),
        ticket('T12', { ...complete, assignedToId: E1, status: 'DONE' }),
        ticket('T13', { ...complete, departmentId: DB, assignedToId: E4, status: 'DONE' }),
        ticket('T14', { ...complete, assignedToId: null, createdById: ADM, status: 'OPEN' }),
      ] as any,
    });
    await prisma.ticketAssignee.create({ data: { ticketId: 'T14', userId: E1 } });
    const cycle = (ticketId: string, cycleNo: number, data: Record<string, unknown>) => ({ ticketId, cycleNo, ...data });
    await prisma.reviewCycleLog.createMany({
      data: [
        cycle('T7', 1, { assigneeId: E4, reviewStartedAt: ago(72 * HOUR) }),
        cycle('T8', 1, { assigneeId: E4, reviewStartedAt: ago(24 * HOUR) }),
        cycle('T9', 1, { assigneeId: E1, reviewerId: MGR, decision: 'REWORK', reviewStartedAt: ist('2026-09-20'), reviewEndedAt: ist('2026-09-22') }),
        cycle('T9', 2, { assigneeId: E1, reviewerId: E1, decision: 'APPROVED', reviewStartedAt: ist('2026-10-04'), reviewEndedAt: ist('2026-10-05') }),
        cycle('T10', 1, { assigneeId: E3, reviewerId: E3, decision: 'REWORK', reviewStartedAt: ist('2026-10-01'), reviewEndedAt: ist('2026-10-01', '12:00') }),
        cycle('T10', 2, { assigneeId: E3, reviewerId: MGR, decision: 'APPROVED', reviewStartedAt: ist('2026-10-06'), reviewEndedAt: ist('2026-10-07') }),
        cycle('T11', 1, { assigneeId: null, reviewerId: E3, decision: 'APPROVED', reviewStartedAt: ist('2026-11-01'), reviewEndedAt: ist('2026-11-02') }),
        cycle('T12', 1, { assigneeId: E1, reviewerId: E1, decision: 'APPROVED', reviewStartedAt: ist('2026-03-14'), reviewEndedAt: ist('2026-03-15') }),
        cycle('T13', 1, { assigneeId: E4, reviewerId: MGR, decision: 'APPROVED', reviewStartedAt: ist('2026-10-27'), reviewEndedAt: ist('2026-11-03') }),
      ] as any,
    });
    const log = (ticketId: string, userId: string, data: Record<string, unknown>) => ({
      ticketId, userId, stage: 'EXECUTION', ownerType: 'ASSIGNEE', source: 'TIMER', countsAsWork: true, ...data,
    });
    await prisma.ticketTimeLog.createMany({
      data: [
        log('T2', E1, { startedAt: ago(11 * HOUR) }),
        log('T3', E3, { startedAt: ago(10 * HOUR) }),
        log('T7', E4, { startedAt: ago(20 * HOUR), countsAsWork: false }),
        log('T4', E2, { startedAt: ago(30 * HOUR), ownerType: 'REVIEWER', stage: 'REVIEW' }),
        log('T6', SYS, { startedAt: ago(15 * HOUR) }),
        log('T1', MGR, { startedAt: new Date('2026-10-31T05:00:00Z'), endedAt: new Date('2026-11-01T02:00:00Z'), durationSeconds: 21 * 3600 }),
      ] as any,
    });
    await prisma.attendanceMonthClose.create({ data: { month: '2026-04', status: 'FINALIZED' } as any });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view (admin and HR): every KPI equals the hand count and the count-only SQL', async () => {
    const before = await rowCounts();
    for (const id of [ADM, HR]) {
      const { data } = await insights.dashboard(viewer(id), {});
      const k = data!.kpis;
      expect(k).toEqual({
        ticketsMissingFields: { value: 3, of: 7 },
        selfApprovals: 2,
        longTimers: 1,
        slowReviews: 1,
        peopleMissing: 2,
        monthsNotClosed: { value: 6, of: 7 },
      });
      const { monthsNotClosed, ...rest } = k;
      expect(rest).toEqual(await sqlKpis('true'));
      expect(monthsNotClosed.value).toBe(7 - (await count(prisma, sql.monthsClosed)));
      // People Missing Details: 2 is under the count threshold, but E2 has no joining date: a headcount gap flags it (moved from People, 24 Nov 2026).
      expect(data!.flags).toMatchObject({ ticketsMissingFields: true, selfApprovals: true, longTimers: true, slowReviews: false, peopleMissing: true, monthsNotClosed: true });
    }
    // Read-only: nothing was written.
    expect(await rowCounts()).toEqual(before);
  });

  it('no probation status: counted under People Missing Details and flags it (moved from People On Probation, 24 Nov 2026)', async () => {
    const before = (await insights.dashboard(viewer(ADM), { personId: E1 })).data!;
    expect(before.kpis.peopleMissing).toBe(0);
    expect(before.flags.peopleMissing).toBe(false);
    await prisma.employmentPeriod.update({ where: { id: `ep-${E1}` }, data: { probationStatus: null } as any });
    try {
      const after = (await insights.dashboard(viewer(ADM), { personId: E1 })).data!;
      expect(after.kpis.peopleMissing).toBe(1);
      expect(after.flags.peopleMissing).toBe(true);
    } finally {
      await prisma.employmentPeriod.update({ where: { id: `ep-${E1}` }, data: { probationStatus: 'CONFIRMED' } as any });
    }
  });

  it('long-running timer: the seeded 11-hour running timer is counted, the exactly-10-hour one is not', async () => {
    const { data } = await insights.dashboard(viewer(ADM), { personId: E3 });
    expect(data!.kpis.longTimers).toBe(0);
    const e1 = await insights.dashboard(viewer(ADM), { personId: E1 });
    expect(e1.data!.kpis.longTimers).toBe(1);
    expect(e1.data!.flags.longTimers).toBe(true);
  });

  it('empty groups: people with no department form "No department" with the right counts; totals equal the sum', async () => {
    const { data } = await insights.dashboard(viewer(ADM), {});
    const c = data!.charts;
    const none = c.issuesByDepartment.find((d) => d.id == null)!;
    // E3: T3 missing a department, T11 self-approval, E3 missing a department.
    expect(none).toMatchObject({ name: null, ticketsMissingFields: 1, selfApprovals: 1, longTimers: 0, slowReviews: 0, peopleMissing: 1, total: 3 });
    const k = data!.kpis;
    expect(c.issuesByDepartment.reduce((n, d) => n + d.total, 0)).toBe(k.ticketsMissingFields.value + k.selfApprovals + k.longTimers + k.slowReviews + k.peopleMissing);
    expect(c.ticketsVsIssues.reduce((n, d) => n + d.openTickets, 0)).toBe(k.ticketsMissingFields.of);
    expect(c.ticketsVsIssues.find((d) => d.id == null)).toEqual({ id: null, name: null, openTickets: 1, issues: 3 });
    expect(c.selfApprovalsByDepartment).toEqual([
      { id: DA, name: 'I10N Alpha', selfApprovals: 1 },
      { id: null, name: null, selfApprovals: 1 },
    ]);
    // "No department" is a filter choice, and it narrows to exactly that group.
    expect(data!.filters.departments).toContainEqual({ id: null, name: null });
    const only = await insights.dashboard(viewer(ADM), { departmentId: NO_DEPARTMENT_FILTER });
    expect(only.data!.kpis).toMatchObject({ ticketsMissingFields: { value: 1, of: 1 }, selfApprovals: 1, longTimers: 0, slowReviews: 0, peopleMissing: 1 });
    const { monthsNotClosed: _m, ...rest } = only.data!.kpis;
    expect(rest).toEqual(await sqlKpis('u."departmentId" IS NULL'));
  });

  it('charts: new issues by month and the open-issues trend at month ends', async () => {
    const { data } = await insights.dashboard(viewer(ADM), {});
    const month = (m: string) => data!.charts.issuesByMonth.find((r) => r.month === m)!;
    expect(month('2026-09')).toMatchObject({ ticketsMissingFields: 1 });            // T4
    expect(month('2026-10')).toMatchObject({ selfApprovals: 1 });                   // T9
    expect(month('2026-11')).toMatchObject({ ticketsMissingFields: 2, selfApprovals: 1, longTimers: 1, slowReviews: 1 });
    expect(month('2026-12')).toEqual({ month: '2026-12', ticketsMissingFields: null, selfApprovals: null, longTimers: null, slowReviews: null });
    const trend = (m: string) => data!.charts.openIssuesTrend.find((r) => r.month === m)!;
    expect(trend('2026-10')).toEqual({ month: '2026-10', longTimers: 1, slowReviews: 1 });
    expect(trend('2026-09')).toEqual({ month: '2026-09', longTimers: 0, slowReviews: 0 });
    expect(trend('2026-11')).toEqual({ month: '2026-11', longTimers: 1, slowReviews: 1 });
    expect(trend('2027-01')).toEqual({ month: '2027-01', longTimers: null, slowReviews: null });
  });

  it('filters narrow and match SQL: department Beta, person E1', async () => {
    const beta = await insights.dashboard(viewer(ADM), { departmentId: DB });
    expect(beta.data!.kpis).toMatchObject({ ticketsMissingFields: { value: 0, of: 2 }, selfApprovals: 0, longTimers: 0, slowReviews: 1, peopleMissing: 0 });
    const { monthsNotClosed: _b, ...betaRest } = beta.data!.kpis;
    expect(betaRest).toEqual(await sqlKpis(`u."departmentId" = '${DB}'`));

    const e1 = await insights.dashboard(viewer(ADM), { personId: E1 });
    // T1, T2, T14 (shared assignee only: owned by its creator ADM, so not E1's) -> T1, T2.
    expect(e1.data!.kpis).toMatchObject({ ticketsMissingFields: { value: 1, of: 2 }, selfApprovals: 1, longTimers: 1, slowReviews: 0, peopleMissing: 0 });
    const { monthsNotClosed: _e, ...e1Rest } = e1.data!.kpis;
    expect(e1Rest).toEqual(await sqlKpis(`u.id = '${E1}'`));
  });

  it('scope: managers and employees cannot open it (company view only), whatever filter they pass', async () => {
    for (const id of [MGR, E1, E4]) {
      await expect(insights.dashboard(viewer(id), {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(insights.dashboard(viewer(id), { departmentId: DA, personId: E1 })).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('scope: an admin narrowed to department Beta in the top bar cannot widen it with the Person filter', async () => {
    const narrowed = viewer(ADM, { viewDepartmentId: DB });
    const { data, audience } = await insights.dashboard(narrowed, {});
    expect(audience.departmentId).toBe(DB);
    // Beta members (E4), plus the admin themself (view-scope rule): T7, T8 and T14 (owned by its creator, the admin).
    expect(data!.kpis).toMatchObject({ ticketsMissingFields: { value: 0, of: 3 }, slowReviews: 1, peopleMissing: 0 });
    const outside = await insights.dashboard(narrowed, { personId: E1 });
    expect(outside.data!.kpis).toMatchObject({ ticketsMissingFields: { value: 0, of: 0 }, selfApprovals: 0, longTimers: 0, slowReviews: 0, peopleMissing: 0 });
    expect(outside.data!.filters.people.map((p) => p.id)).not.toContain(E1);
  });

  /*
   * Added after the checks above (they keep their own numbers). Extra rows:
   *   E5   active, NO DEPARTMENT, heads Beta (manager_dept_access), so inside a Beta
   *        top-bar view; owns T15 (OPEN, no department -> missing).
   *   OFF1 Alpha, sign-in off, open employment period         -> People Missing Details
   *   OFF2 Beta,  sign-in off, no period, joined 1 Apr 2025    -> People Missing Details
   *   OFF3 Alpha, sign-in off, period ended 31 Oct 2026        <- not counted
   * Last year (2025-2026), across the end of March (1 Apr 2026 00:00 IST):
   *   E1 ASSIGNEE timer on T5 from 31 Mar 10:00 to 2 Apr 10:00 IST (14 h by then) -> long-running at the March point
   *   T5 review cycle (reviewer MGR) from 28 Mar 09:00 to 3 Apr IST (over 2 days by then) -> slow at the March point
   */
  describe('with people outside the main seed', () => {
    const E5 = 'u-i10n-e5';
    const OFF1 = 'u-i10n-off1';
    const OFF2 = 'u-i10n-off2';
    const OFF3 = 'u-i10n-off3';
    /** People in an admin's Beta top-bar view (view-scope.ts): Beta members, managers heading Beta, the viewer. */
    const BETA_VIEW = `(u."departmentId" = '${DB}' OR u.id = '${ADM}' OR EXISTS (SELECT 1 FROM manager_dept_access m WHERE m."managerId" = u.id AND m."departmentId" = '${DB}'))`;
    const betaAdmin = () => viewer(ADM, { viewDepartmentId: DB });

    beforeAll(async () => {
      const employee = await prisma.role.findFirstOrThrow({ where: { name: 'EMPLOYEE' } });
      const person = (id: string, data: Record<string, unknown>) => ({
        id, roleId: employee.id, name: id.replace('u-i10n-', 'Person '), email: `${id}@integration.invalid`, password: 'x',
        joiningDate: ist('2025-04-01', '00:00'), ...data,
      });
      await prisma.user.createMany({
        data: [
          person(E5, { departmentId: null, isActive: true }),
          person(OFF1, { departmentId: DA, isActive: false }),
          person(OFF2, { departmentId: DB, isActive: false }),
          person(OFF3, { departmentId: DA, isActive: false }),
        ] as any,
      });
      await prisma.employeeAttendanceProfile.create({
        data: { userId: E5, category: 'REGULAR_EMPLOYEE', attendanceRequired: false, effectiveFrom: ist('2026-01-01', '00:00') } as any,
      });
      await prisma.managerDeptAccess.create({ data: { managerId: E5, departmentId: DB } });
      await prisma.employmentPeriod.createMany({
        data: [
          { id: 'ep-i10n-off1', userId: OFF1, startDate: new Date('2025-04-01T00:00:00Z'), endDate: null, startReason: 'NEW_HIRE' },
          { id: 'ep-i10n-off3', userId: OFF3, startDate: new Date('2025-04-01T00:00:00Z'), endDate: new Date('2026-10-31T00:00:00Z'), startReason: 'NEW_HIRE', endReason: 'RESIGNATION' },
        ] as any,
      });
      await prisma.ticket.create({
        data: {
          id: 'T15', ticketId: 'I10N-T15', title: 'Ticket T15', category: 'IT', createdById: ADM, createdAt: ist('2026-11-05'),
          assignedToId: E5, status: 'OPEN', taskTypeId: 'tt-i10n', estimatedMinutes: 60,
        } as any,
      });
      await prisma.ticketTimeLog.create({
        data: {
          ticketId: 'T5', userId: E1, stage: 'EXECUTION', ownerType: 'ASSIGNEE', source: 'TIMER', countsAsWork: true,
          startedAt: ist('2026-03-31', '10:00'), endedAt: ist('2026-04-02', '10:00'), durationSeconds: 48 * 3600,
        } as any,
      });
      await prisma.reviewCycleLog.create({
        data: { ticketId: 'T5', cycleNo: 1, assigneeId: E1, reviewerId: MGR, decision: 'APPROVED', reviewStartedAt: ist('2026-03-28'), reviewEndedAt: ist('2026-04-03') } as any,
      });
    });

    it('a past year: the March point is measured at 1 April 00:00 company time, matching SQL at that instant', async () => {
      const marchEnd = utc(ist('2026-04-01', '00:00'));
      const before = await rowCounts();
      const { data } = await insights.dashboard(viewer(ADM), { fy: '2025-2026' });
      expect(data!.period).toEqual({ fy: '2025-2026', from: '2025-04-01', to: '2026-03-31', until: '2026-03-31' });
      const trend = data!.charts.openIssuesTrend;
      expect(trend).toHaveLength(12);
      expect(trend.find((p) => p.month === '2026-03')).toEqual({ month: '2026-03', longTimers: 1, slowReviews: 1 });
      expect(trend.find((p) => p.month === '2026-02')).toEqual({ month: '2026-02', longTimers: 0, slowReviews: 0 });
      const timersAt = await count(prisma, `
        SELECT count(*) AS n FROM ticket_time_logs l JOIN users u ON u.id = l."userId" AND u."isSystemAccount" = false
        WHERE l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true
          AND l."startedAt" <= $1::timestamp AND (l."endedAt" IS NULL OR l."endedAt" > $1::timestamp)
          AND l."startedAt" < $1::timestamp - interval '10 hours'`, marchEnd);
      const reviewsAt = await count(prisma, `
        SELECT count(*) AS n FROM review_cycle_logs c JOIN tickets t ON t.id = c."ticketId" ${OWNER_JOIN}
        WHERE c."reviewStartedAt" <= $1::timestamp AND (c."reviewEndedAt" IS NULL OR c."reviewEndedAt" > $1::timestamp)
          AND c."reviewStartedAt" < $1::timestamp - interval '2 days'`, marchEnd);
      expect([timersAt, reviewsAt]).toEqual([1, 1]);
      expect(await rowCounts()).toEqual(before);
    });

    it('sign-in off with no end date counts under People Missing Details (ported from the old overview suite), narrowed by the top bar', async () => {
      // E2, E3, E5 (active, missing a detail) + OFF1, OFF2 (sign-in off, no end date); OFF3 has ended.
      expect((await insights.dashboard(viewer(ADM), {})).data!.kpis.peopleMissing).toBe(5);
      // Beta view: E5 (heads Beta, no department) + OFF2.
      expect((await insights.dashboard(betaAdmin(), {})).data!.kpis.peopleMissing).toBe(2);
    });

    it('top-bar department Beta plus a Department or Person outside it: nobody from outside is counted', async () => {
      // (a) Department Alpha under Beta: only the admin themself (always in their own view) is in both.
      const alpha = await insights.dashboard(betaAdmin(), { departmentId: DA });
      expect(alpha.data!.kpis).toMatchObject({ ticketsMissingFields: { value: 0, of: 1 }, selfApprovals: 0, longTimers: 0, slowReviews: 0, peopleMissing: 0 });
      const { monthsNotClosed: _a, ...alphaRest } = alpha.data!.kpis;
      expect(alphaRest).toEqual(await sqlKpis(`${BETA_VIEW} AND u."departmentId" = '${DA}'`));
      // (b) A person outside Beta, alone or with a department: nothing.
      for (const query of [{ personId: E1 }, { personId: E1, departmentId: DA }, { personId: E3, departmentId: NO_DEPARTMENT_FILTER }]) {
        const { data } = await insights.dashboard(betaAdmin(), query);
        expect(data!.kpis).toMatchObject({ ticketsMissingFields: { value: 0, of: 0 }, selfApprovals: 0, longTimers: 0, slowReviews: 0, peopleMissing: 0 });
      }
    });

    it('"No department" under top-bar Beta: only people with no department inside the Beta view (E5, not E3)', async () => {
      const { data } = await insights.dashboard(betaAdmin(), { departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
      expect(data!.kpis).toMatchObject({ ticketsMissingFields: { value: 1, of: 1 }, selfApprovals: 0, longTimers: 0, slowReviews: 0, peopleMissing: 1 });
      const { monthsNotClosed: _n, ...rest } = data!.kpis;
      expect(rest).toEqual(await sqlKpis(`${BETA_VIEW} AND u."departmentId" IS NULL`));
      expect(data!.percents).toEqual({ ticketsMissingFields: 100 });
      // The choice is offered: someone in the Beta view has no department.
      expect(data!.filters.departments).toContainEqual({ id: null, name: null });
    });
  });
});
