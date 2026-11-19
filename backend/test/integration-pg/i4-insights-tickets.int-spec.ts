/**
 * Insights dashboard 04 (Tickets) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This week: Mon 16 to Sun
 * 22 Nov. Flow: the 14 days 6 to 19 Nov. Sent back: the 8 weeks from Mon 28 Sep.
 *
 * Stand-ins: the switch = on, processing mode = OFFICIAL. Everything else is
 * real: the Prisma client, the scope helper, OperationalHierarchyScopeService,
 * TicketTimingService (its settings read finds no `sla` rows here, so every
 * ticket below carries its own due time and the defaults never decide).
 *
 * People: ADM admin (A), HR employee with HR flag (A), MGR manager (A),
 * E1, E2 employees (A) under MGR, TL team lead (B), E3 employee (B) under TL,
 * LEFT inactive (A, owns nothing), SYS system account (A).
 *
 * Open tickets (owner, status, timing):
 *   T1  E1  IN_PROGRESS  due 19 Nov 09:00            -> overdue 150 min
 *   T2  E1  IN_PROGRESS  due 19 Nov 18:00, rework open -> due today, step "sent back"
 *   T3  E2  REVIEW       review due 18 Nov 10:00     -> overdue 1530 min, waiting for review
 *   T4  E2  OPEN         due date 20 Nov 12:00       -> not due today
 *   T5  E2  IN_PROGRESS  blocked, due 17 Nov         -> blocked: paused, not overdue
 *   T6  E3  OPEN         starts 19 Nov 15:00 (ahead) -> no due time yet
 *   T7  --  OPEN         nobody owns it, dept B, due date 18 Nov 12:00 -> overdue 1410 min
 *   T8  SYS IN_PROGRESS  due 18 Nov                  <- system account, never counted
 *   T9  E1  PENDING_APPROVAL                         <- not open work
 *   T10 ADM REVIEW       review due 19 Nov 20:00     -> due today, waiting for review
 *
 * Finished / closed tickets:
 *   F1  E1  DONE 17 Nov 10:00; plan 120 min, kind "I4 Design"; owner time 3600+5400 s
 *           (+ reviewer 1800 s and a non-work 999 s row, both not counted) = 150 min
 *   F2  E2  DONE 16 Nov 15:00 then CLOSED 18 Nov 10:00 -> finished 16 Nov; plan 60, "I4 Design", 3000 s = 50 min
 *   F3  E2  CLOSED straight from work 17 Nov 12:00 (every stamp equal) -> cancelled, not finished
 *   F4  E3  DONE 12 Nov 10:00 (last week); no plan
 *   F5  E1  DONE 18 Nov 10:00; plan 30, no kind; 2400 s = 40 min
 *   F6  E2  DONE 18 Nov 11:00; plan 45, "I4 Copy"; a timer row still running -> cannot be measured
 *   F7  SYS DONE 18 Nov                              <- never counted
 *   F9  E3  DONE 13 Nov 10:00; plan 90, "I4 Design"; no timer rows at all -> cannot be measured
 *   F8  E1  CLOSED, creation approval refused (no stamps) -> not finished, not new
 *
 * Review decisions: T2 REWORK 18 Nov (rework open); F1 REWORK 16 Nov then APPROVED 17 Nov;
 * T3 REWORK 10 Nov (last week), then a review still undecided; T1 WITHDRAWN 17 Nov (owner
 * took it back, not counted); T8 (SYS) REWORK 17 Nov (never counted).
 *
 * Whole company (admin, HR):
 *   1. open = T1 T2 T3 T4 T5 T6 T7 T10 = 8
 *   2. due today = T2, T10 = 2
 *   3. overdue = T3 (1530), T7 (1410), T1 (150) = 3, in that order
 *   4. finished this week = F1, F2, F5, F6 = 4
 *   5. waiting for review = T3, T10 = 2
 *   6. sent back this week = T2's, F1's = 2 (week 9-15 Nov: T3's = 1)
 *   steps: not started T4 T6 T7 = 3; in progress T1 = 1; waiting for review 2; sent back T2 = 1; blocked T5 = 1
 *   flow new: 10 Nov T1; 12 F1; 14 F2; 15 T2; 16 T3 F5 F6 = 3; 17 T10 F3 = 2; 18 T6; 19 T4 T7 = 2
 *   flow finished: 12 F4; 13 F9; 16 F2; 17 F1; 18 F5 F6 = 2
 *   departments: A people ADM HR MGR E1 E2 = 5, open T1 T2 T3 T4 T5 T10 = 6;
 *                B people TL E3 = 2, open T6 = 1; nobody owns: T7 = 1
 *   plan: "I4 Design" 2 tickets, 180 planned, 200 real; no kind 1 ticket, 30 planned, 40 real;
 *         without plan F4 = 1; cannot be measured F6 (timer running), F9 (no time) = 2
 *
 * Manager MGR (E1, E2): open T1..T5 = 5; due today T2 = 1; overdue T3, T1 = 2; finished F1 F2 F5 F6 = 4;
 *   waiting for review T3 = 1; sent back T2's, F1's = 2; department A: 2 people, 5 open.
 * Team lead TL (E3): open T6 = 1; due today 0; overdue 0; finished this week 0; waiting 0; sent back 0.
 * Admin with top-bar department B (E3, TL, plus the admin; nobody-owned tickets of B):
 *   open T6 T7 T10 = 3; overdue T7 = 1; nobody owns T7 = 1.
 * Employee E1: refused.
 * Earlier day 12 Nov (week 9-15 Nov, company): finished F4, F9 = 2 (the whole week 9-15 Nov); sent back T3's = 1; open-now numbers "—".
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { TicketsInsightsService } from '../../src/modules/platform/insights/tickets/tickets-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i4-a';
const DB = 'd-i4-b';
const ADM = 'u-i4-adm';
const HR = 'u-i4-hr';
const MGR = 'u-i4-mgr';
const TL = 'u-i4-tl';
const E1 = 'u-i4-e1';
const E2 = 'u-i4-e2';
const E3 = 'u-i4-e3';
const LEFT = 'u-i4-left';
const SYS = 'u-i4-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE',
  [E3]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string> = {
  [ADM]: DA, [HR]: DA, [MGR]: DA, [TL]: DB, [E1]: DA, [E2]: DA, [E3]: DB, [LEFT]: DA, [SYS]: DA,
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });

const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

let seq = 0;
function ticket(id: string, owner: string | null, data: Record<string, unknown>) {
  seq += 1;
  return {
    id,
    ticketId: `I4-${String(seq).padStart(3, '0')}-${id}`,
    title: `Synthetic ticket ${id}`,
    category: 'OPERATIONS',
    createdById: ADM,
    assignedToId: owner,
    departmentId: owner ? DEPT_OF[owner] : DB,
    ...data,
  };
}

function log(id: string, ticketId: string, userId: string, data: Record<string, unknown>) {
  return { id, ticketId, userId, stage: 'WORK', ownerType: 'ASSIGNEE', source: 'SYSTEM', startedAt: ist('2026-11-16', '10:00'), ...data };
}

describe('I4 insights tickets numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: TicketsInsightsService;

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
    insights = new TicketsInsightsService(prisma, tva, scopes, availability, new TicketTimingService(prisma, tva));

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        review_cycle_logs, ticket_time_logs, ticket_history, tickets, task_types,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I4 Alpha' }, { id: DB, name: 'I4 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i4-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i4-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: id !== LEFT,
          isSystemAccount: id === SYS,
        } as any,
      });
    }
    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-i4-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i4-e2', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E2, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i4-e3', scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: E3, assigneeUserId: TL, effectiveFrom: since },
      ] as any,
    });
    await prisma.taskType.createMany({
      data: [
        { id: 'tt-i4-design', name: 'I4 Design', departmentId: DA },
        { id: 'tt-i4-copy', name: 'I4 Copy', departmentId: DA },
      ] as any,
    });

    const f2Done = ist('2026-11-16', '15:00');
    const f2Closed = ist('2026-11-18', '10:00');
    const f3 = ist('2026-11-17', '12:00');
    const done = (at: Date) => ({ status: 'DONE', actualCompletedAt: at, closedAt: at, resolvedAt: at });
    await prisma.ticket.createMany({
      data: [
        ticket('T1', E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-18'), executionDueAt: ist('2026-11-19', '09:00'), createdAt: ist('2026-11-10', '10:00') }),
        ticket('T2', E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-16'), executionDueAt: ist('2026-11-19', '18:00'), createdAt: ist('2026-11-15', '10:00'), reworkCount: 1 }),
        ticket('T3', E2, { status: 'REVIEW', submittedAt: ist('2026-11-17', '10:00'), reviewStartedAt: ist('2026-11-17', '10:00'), reviewDueAt: ist('2026-11-18', '10:00'), createdAt: ist('2026-11-16', '10:00') }),
        ticket('T4', E2, { status: 'OPEN', dueDate: ist('2026-11-20', '12:00'), createdAt: ist('2026-11-19', '09:00') }),
        ticket('T5', E2, { status: 'IN_PROGRESS', isBlocked: true, blockedAt: ist('2026-11-16'), actualStartAt: ist('2026-11-03'), executionDueAt: ist('2026-11-17'), createdAt: ist('2026-11-01') }),
        ticket('T6', E3, { status: 'OPEN', scheduledStartAt: ist('2026-11-19', '15:00'), estimatedMinutes: 60, createdAt: ist('2026-11-18', '10:00') }),
        ticket('T7', null, { status: 'OPEN', dueDate: ist('2026-11-18', '12:00'), createdAt: ist('2026-11-19', '10:00') }),
        ticket('T8', SYS, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-17'), executionDueAt: ist('2026-11-18'), createdAt: ist('2026-11-19', '10:00') }),
        ticket('T9', E1, { status: 'PENDING_APPROVAL', approvalState: 'PENDING', createdAt: ist('2026-11-19', '10:00') }),
        ticket('T10', ADM, { status: 'REVIEW', submittedAt: ist('2026-11-19', '08:00'), reviewStartedAt: ist('2026-11-19', '08:00'), reviewDueAt: ist('2026-11-19', '20:00'), createdAt: ist('2026-11-17', '10:00') }),
        ticket('F1', E1, { ...done(ist('2026-11-17', '10:00')), estimatedMinutes: 120, taskTypeId: 'tt-i4-design', createdAt: ist('2026-11-12', '10:00') }),
        ticket('F2', E2, { status: 'CLOSED', actualCompletedAt: f2Done, closedAt: f2Done, resolvedAt: f2Closed, cancelledAt: f2Closed, estimatedMinutes: 60, taskTypeId: 'tt-i4-design', createdAt: ist('2026-11-14', '10:00') }),
        ticket('F3', E2, { status: 'CLOSED', actualCompletedAt: f3, closedAt: f3, resolvedAt: f3, cancelledAt: f3, estimatedMinutes: 30, createdAt: ist('2026-11-17', '10:00') }),
        ticket('F4', E3, { ...done(ist('2026-11-12', '10:00')), createdAt: ist('2026-11-05', '10:00') }),
        ticket('F5', E1, { ...done(ist('2026-11-18', '10:00')), estimatedMinutes: 30, createdAt: ist('2026-11-16', '10:00') }),
        ticket('F6', E2, { ...done(ist('2026-11-18', '11:00')), estimatedMinutes: 45, taskTypeId: 'tt-i4-copy', createdAt: ist('2026-11-16', '11:00') }),
        ticket('F7', SYS, { ...done(ist('2026-11-18', '10:00')), estimatedMinutes: 60, createdAt: ist('2026-11-18', '09:00') }),
        ticket('F9', E3, { ...done(ist('2026-11-13', '10:00')), estimatedMinutes: 90, taskTypeId: 'tt-i4-design', createdAt: ist('2026-11-03', '10:00') }),
        ticket('F8', E1, { status: 'CLOSED', approvalState: 'REJECTED', rejectedAt: ist('2026-11-18', '12:00'), createdAt: ist('2026-11-18', '10:00') }),
      ] as any,
    });

    await prisma.ticketTimeLog.createMany({
      data: [
        log('l-f1-a', 'F1', E1, { endedAt: ist('2026-11-16', '11:00'), durationSeconds: 3600 }),
        log('l-f1-b', 'F1', E1, { startedAt: ist('2026-11-17', '08:00'), endedAt: ist('2026-11-17', '09:30'), durationSeconds: 5400 }),
        log('l-f1-r', 'F1', ADM, { ownerType: 'REVIEWER', stage: 'REVIEW', endedAt: ist('2026-11-17', '10:30'), durationSeconds: 1800 }),
        log('l-f1-x', 'F1', E1, { countsAsWork: false, endedAt: ist('2026-11-16', '10:16'), durationSeconds: 999 }),
        log('l-f2', 'F2', E2, { endedAt: ist('2026-11-16', '10:50'), durationSeconds: 3000 }),
        log('l-f5', 'F5', E1, { endedAt: ist('2026-11-16', '10:40'), durationSeconds: 2400 }),
        log('l-f6', 'F6', E2, { startedAt: ist('2026-11-18', '10:00'), endedAt: null, durationSeconds: null }),
      ] as any,
    });

    const cycle = (id: string, ticketId: string, cycleNo: number, data: Record<string, unknown>) => ({ id, ticketId, cycleNo, ...data });
    await prisma.reviewCycleLog.createMany({
      data: [
        cycle('c-t2-1', 'T2', 1, { decision: 'REWORK', reviewEndedAt: ist('2026-11-18', '10:00'), reworkStartedAt: ist('2026-11-18', '10:00') }),
        cycle('c-f1-1', 'F1', 1, { decision: 'REWORK', reviewEndedAt: ist('2026-11-16', '12:00'), reworkStartedAt: ist('2026-11-16', '12:00'), reworkEndedAt: ist('2026-11-16', '15:00') }),
        cycle('c-f1-2', 'F1', 2, { decision: 'APPROVED', reviewEndedAt: ist('2026-11-17', '10:00') }),
        cycle('c-t3-1', 'T3', 1, { decision: 'REWORK', reviewEndedAt: ist('2026-11-10', '12:00'), reworkStartedAt: ist('2026-11-10', '12:00'), reworkEndedAt: ist('2026-11-11', '12:00') }),
        cycle('c-t3-2', 'T3', 2, { reviewStartedAt: ist('2026-11-17', '10:00') }),
        cycle('c-t1-1', 'T1', 1, { decision: 'WITHDRAWN', reviewEndedAt: ist('2026-11-17', '12:00') }),
        cycle('c-t8-1', 'T8', 1, { decision: 'REWORK', reviewEndedAt: ist('2026-11-17', '12:00'), reworkStartedAt: ist('2026-11-17', '12:00') }),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view (admin and HR): the six numbers', async () => {
    for (const id of [ADM, HR]) {
      const { data, audience } = await insights.overview(viewer(id));
      expect(audience.kind).toBe('COMPANY');
      expect(data!.numbers).toEqual({ open: 8, dueToday: 2, overdue: 3, finishedThisWeek: 4, waitingForReview: 2, sentBackThisWeek: 2 });
    }
  });

  it('company view: steps, overdue list, departments', async () => {
    const { data } = await insights.overview(viewer(ADM));
    expect(data!.steps).toEqual({ notStarted: 3, inProgress: 1, waitingForReview: 2, sentBack: 1, blocked: 1 });
    expect(data!.overdue!.map((t) => [t.id, t.overdueMinutes, t.owner?.id ?? null])).toEqual([
      ['T3', 1530, E2],
      ['T7', 1410, null],
      ['T1', 150, E1],
    ]);
    expect(data!.departments).toEqual([
      { id: DA, name: 'I4 Alpha', open: 6, people: 5 },
      { id: DB, name: 'I4 Beta', open: 1, people: 2 },
    ]);
    expect(data!.unassignedOpen).toBe(1);
  });

  it('company view: new and finished per day, sent back per week, planned against real', async () => {
    const { data } = await insights.overview(viewer(ADM));
    const created = Object.fromEntries(data!.flow.filter((f) => f.created).map((f) => [f.date, f.created]));
    const finished = Object.fromEntries(data!.flow.filter((f) => f.finished).map((f) => [f.date, f.finished]));
    expect(created).toEqual({ '2026-11-10': 1, '2026-11-12': 1, '2026-11-14': 1, '2026-11-15': 1, '2026-11-16': 3, '2026-11-17': 2, '2026-11-18': 1, '2026-11-19': 2 });
    expect(finished).toEqual({ '2026-11-12': 1, '2026-11-13': 1, '2026-11-16': 1, '2026-11-17': 1, '2026-11-18': 2 });
    expect(data!.sentBackByWeek.map((w) => w.count)).toEqual([0, 0, 0, 0, 0, 0, 1, 2]);
    expect(data!.sentBackByWeek[6]).toEqual({ from: '2026-11-09', to: '2026-11-15', count: 1 });
    expect(data!.plan).toEqual({
      from: '2026-09-28',
      to: '2026-11-22',
      rows: [
        { taskTypeId: 'tt-i4-design', name: 'I4 Design', tickets: 2, plannedMinutes: 180, realMinutes: 200 },
        { taskTypeId: null, name: null, tickets: 1, plannedMinutes: 30, realMinutes: 40 },
      ],
      withoutPlan: 1,
      unmeasured: 2,
    });
  });

  it('manager: only tickets owned by their people', async () => {
    const { data, audience } = await insights.overview(viewer(MGR));
    expect(audience.kind).toBe('TEAM');
    expect(data!.numbers).toEqual({ open: 5, dueToday: 1, overdue: 2, finishedThisWeek: 4, waitingForReview: 1, sentBackThisWeek: 2 });
    expect(data!.overdue!.map((t) => t.id)).toEqual(['T3', 'T1']);
    expect(data!.departments).toEqual([{ id: DA, name: 'I4 Alpha', open: 5, people: 2 }]);
    expect(data!.unassignedOpen).toBeNull();
  });

  it('team lead: only their one person', async () => {
    const { data } = await insights.overview(viewer(TL));
    expect(data!.numbers).toEqual({ open: 1, dueToday: 0, overdue: 0, finishedThisWeek: 0, waitingForReview: 0, sentBackThisWeek: 0 });
    expect(data!.steps).toEqual({ notStarted: 1, inProgress: 0, waitingForReview: 0, sentBack: 0, blocked: 0 });
  });

  it('admin with top-bar department B: its people, the admin, and its nobody-owned tickets', async () => {
    const { data } = await insights.overview(viewer(ADM, { viewDepartmentId: DB }));
    expect(data!.numbers.open).toBe(3);
    expect(data!.numbers.overdue).toBe(1);
    expect(data!.overdue!.map((t) => t.id)).toEqual(['T7']);
    expect(data!.unassignedOpen).toBe(1);
  });

  it('an employee is refused', async () => {
    await expect(insights.overview(viewer(E1))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an earlier day: that week\'s numbers, and "—" for what is open now', async () => {
    const { data } = await insights.overview(viewer(ADM), '2026-11-12');
    expect(data!.week).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(data!.numbers).toEqual({ open: null, dueToday: null, overdue: null, finishedThisWeek: 2, waitingForReview: null, sentBackThisWeek: 1 });
    expect(data!.steps).toBeNull();
  });
});
