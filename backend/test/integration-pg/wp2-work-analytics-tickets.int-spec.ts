/**
 * Work and Productivity -> Tickets against real PostgreSQL (PR 2).
 * Synthetic people and tickets only, ids prefixed wp2. Each number is checked
 * against a count-only SQL query written independently of the service.
 *
 * What the seed covers:
 *  - a meeting ticket and a ticket waiting for creation approval: never counted
 *  - a cancelled ticket (CLOSED, never DONE): started, not finished
 *  - CLOSED after DONE: finished, dated by its first DONE (history row)
 *  - a ticket owned by someone in the Testing department and one by a system account: never counted
 *  - an unowned open ticket: counted in the company view only (as the Kanban board does)
 *  - reviewer time, non-work rows and a running timer: never in Hours tracked
 *
 *   COMPANY    = ADM MGR TL E1 E2 E3                     (Testing and system accounts left out)
 *   TEAM (MGR) = E1 E2
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import { WorkAnalyticsService } from '../../src/modules/platform/work-analytics/work-analytics.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { ProductivityAnalyticsService } from '../../src/modules/platform/work-analytics/productivity/productivity-analytics.service';
import type {
  TicketsAnalyticsData,
  TicketsAttentionData,
  TicketsPeopleData,
  TicketsReviewsData,
} from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.types';
import { teamTodayOf } from './team-today-of';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-20T06:00:00.000Z'); // 20 Nov 2026, 11:30 IST
const DA = 'd-wp2-alpha';
const DB = 'd-wp2-beta';
const DT = 'd-wp2-testing';
const ADM = 'u-wp2-adm';
const MGR = 'u-wp2-mgr';
const TL = 'u-wp2-tl';
const E1 = 'u-wp2-e1';
const E2 = 'u-wp2-e2';
const E3 = 'u-wp2-e3';
const TST = 'u-wp2-tst';
const SYS = 'u-wp2-sys';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [E3]: 'EMPLOYEE', [TST]: 'EMPLOYEE', [SYS]: 'EMPLOYEE' };
const DEPT_OF: Record<string, string | null> = { [ADM]: null, [MGR]: DA, [TL]: DB, [E1]: DA, [E2]: DA, [E3]: DB, [TST]: DT, [SYS]: DA };
const viewer = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: false });

const H = 3600;
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const ts = (d: Date) => `TIMESTAMP '${d.toISOString().replace('T', ' ').replace('Z', '')}'`;
const QUERY = { from: '2026-10', to: '2026-11' };
const FROM = ist('2026-10-01', '00:00');
const TO = ist('2026-12-01', '00:00');

let seq = 0;
function ticket(id: string, owner: string | null, data: Record<string, unknown>) {
  seq += 1;
  return {
    id,
    ticketId: `WP2-${String(seq).padStart(3, '0')}`,
    title: `Synthetic ticket ${id}`,
    category: 'OPERATIONS',
    createdById: ADM,
    assignedToId: owner,
    departmentId: owner ? DEPT_OF[owner] : DA,
    createdAt: ist('2026-11-02'),
    taskTypeId: 'tt-wp2-design',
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

describe('WP2 Work and Productivity -> Tickets (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let views: WorkAnalyticsService;
  let ticketsService: TicketsAnalyticsService;
  let access: WorkAccessService;
  const n = async (sql: string) => Number(((await prisma.$queryRawUnsafe(sql)) as Array<{ n: unknown }>)[0].n ?? 0);
  const ids = async (sql: string) => ((await prisma.$queryRawUnsafe(sql)) as Array<{ id: string }>).map((r) => r.id).sort();

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const hierarchy = new OperationalHierarchyScopeService(prisma);
    access = new WorkAccessService(new FeatureFlagsService(prisma), hierarchy, new HrScopeService(hierarchy));
    ticketsService = new TicketsAnalyticsService(prisma, tva, new TicketTimingService(prisma, tva), access);
    const workdayService = new WorkdayAnalyticsService(prisma, tva, access);
    views = new WorkAnalyticsService(access, prisma, ticketsService, workdayService, teamTodayOf(prisma, tva, access, hierarchy, ticketsService, workdayService), new ProductivityAnalyticsService(prisma, tva, access, ticketsService), null as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        meetings, review_cycle_logs, ticket_time_logs, ticket_history, tickets, task_types, work_sessions,
        hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings, operational_events,
        users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'WP2 Alpha' }, { id: DB, name: 'WP2 Beta' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-wp2-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: { id, roleId: roleIds[ROLE_OF[id]], name: id.replace('u-wp2-', 'Person '), departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x', isSystemAccount: id === SYS } as any,
      });
    }
    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-wp2-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-wp2-e2', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E2, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-wp2-e3', scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: E3, assigneeUserId: TL, effectiveFrom: since },
      ] as any,
    });
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: { 'analytics.workProductivity': true, 'analytics.workProductivity.tickets': true } } as any });
    await prisma.taskType.createMany({
      data: [
        { id: 'tt-wp2-design', name: 'WP2 Design', departmentId: DA },
        { id: 'tt-wp2-general', name: 'General', departmentId: null, isGlobal: true },
      ] as any,
    });

    const done = (at: Date) => ({ status: 'DONE', actualCompletedAt: at, closedAt: at, resolvedAt: at });
    await prisma.ticket.createMany({
      data: [
        ticket('O1', E1, { status: 'OPEN', dueDate: ist('2026-11-18', '19:00'), taskTypeId: 'tt-wp2-general' }),
        ticket('O2', E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-03'), dueDate: ist('2026-11-30', '19:00') }),
        ticket('O3', E2, { status: 'REVIEW', reviewStartedAt: ist('2026-11-17') }),
        ticket('O4', E3, { status: 'REVIEW', reviewStartedAt: ist('2026-11-19') }),
        ticket('O5', null, { status: 'OPEN', departmentId: DA }),
        ticket('X1', E1, { status: 'PENDING_APPROVAL' }),
        ticket('X2', E1, { ...done(ist('2026-11-05')) }), // meeting ticket
        ticket('X3', TST, { status: 'OPEN' }),
        ticket('X4', SYS, { status: 'OPEN' }),
        ticket('X5', null, { status: 'OPEN', departmentId: DT }),
        ticket('F1', E1, { ...done(ist('2026-11-10')) }),
        ticket('F2', E2, { status: 'CLOSED', actualCompletedAt: ist('2026-11-12'), closedAt: ist('2026-11-12'), resolvedAt: ist('2026-11-12'), cancelledAt: ist('2026-11-14') }),
        ticket('F3', E3, { ...done(ist('2026-11-15')), createdAt: ist('2026-09-20') }), // reopened: first DONE in October
        ticket('C1', E2, { status: 'CLOSED', actualCompletedAt: ist('2026-11-06'), closedAt: ist('2026-11-06'), resolvedAt: ist('2026-11-06'), cancelledAt: ist('2026-11-06') }),
        ticket('S1', E1, { ...done(ist('2026-09-10')), createdAt: ist('2026-09-01') }), // before the dates
      ] as any,
    });
    await prisma.meeting.create({
      data: { id: 'm-wp2', topic: 'Synthetic meeting', meetingType: 'INTERNAL', timingMode: 'IMMEDIATE', organizerId: E1, organizerNameSnapshot: 'Person e1', counterpartyId: E2, counterpartyNameSnapshot: 'Person e2', ticketId: 'X2' } as any,
    });
    await prisma.ticketHistory.createMany({
      data: [
        { id: 'h-wp2-f3a', ticketId: 'F3', field: 'status', oldValue: 'IN_PROGRESS', newValue: 'DONE', changedById: E3, changedAt: ist('2026-10-28') },
        { id: 'h-wp2-f3b', ticketId: 'F3', field: 'status', oldValue: 'DONE', newValue: 'IN_PROGRESS', changedById: E3, changedAt: ist('2026-11-01') },
        { id: 'h-wp2-f3c', ticketId: 'F3', field: 'status', oldValue: 'IN_PROGRESS', newValue: 'DONE', changedById: E3, changedAt: ist('2026-11-15') },
      ] as any,
    });
    await prisma.ticketTimeLog.createMany({
      data: [
        log('l1', 'O2', E1, ist('2026-11-03'), 2 * H),
        log('l2', 'F1', E1, ist('2026-10-09'), 3 * H),
        log('l3', 'O3', E2, ist('2026-11-16'), 11 * H), // long timer
        log('l4', 'O3', E2, ist('2026-11-17'), 1 * H, { stage: 'REWORK' }),
        log('l5', 'O4', E3, ist('2026-11-18'), 4 * H),
        log('l6', 'O2', E1, ist('2026-11-20', '09:00'), null), // running: not in hours
        log('l7', 'O2', ADM, ist('2026-11-04'), 1 * H, { ownerType: 'REVIEWER', stage: 'REVIEW' }),
        log('l8', 'O2', E1, ist('2026-11-05'), 500, { countsAsWork: false }),
        log('l9', 'X3', TST, ist('2026-11-05'), 6 * H),
        log('l10', 'S1', E1, ist('2026-09-05'), 7 * H), // before the dates
      ] as any,
    });
    await prisma.reviewCycleLog.createMany({
      data: [
        { id: 'c-o3', ticketId: 'O3', cycleNo: 1, assigneeId: E2, reviewStartedAt: ist('2026-11-17') },
        { id: 'c-o4', ticketId: 'O4', cycleNo: 1, assigneeId: E3, reviewerId: E3, reviewStartedAt: ist('2026-11-19') },
        { id: 'c-f1', ticketId: 'F1', cycleNo: 1, assigneeId: E1, reviewerId: MGR, decision: 'APPROVED', reviewStartedAt: ist('2026-11-08'), reviewEndedAt: ist('2026-11-10') },
        { id: 'c-f3', ticketId: 'F3', cycleNo: 1, assigneeId: E3, reviewerId: E3, decision: 'APPROVED', reviewStartedAt: ist('2026-11-14'), reviewEndedAt: ist('2026-11-15') },
      ] as any,
    });
    await prisma.workSession.create({
      data: { id: 'ws-wp2-e3', userId: E3, date: new Date('2026-11-20T00:00:00Z'), startWorkAt: ist('2026-11-20', '09:30'), status: 'WORKING' } as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Independent count-only SQL ──────────────────────────────────────────
  const COUNTED = `t.status::text <> 'PENDING_APPROVAL' AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m."ticketId" = t.id)`;
  const OWNER_COMPANY = `(u."isSystemAccount" = false AND (u."departmentId" IS NULL OR u."departmentId" <> '${DT}'))`;
  const OWNED_COMPANY = `(t."assignedToId" IS NOT NULL AND ${OWNER_COMPANY})`;
  const UNOWNED_COMPANY = `(t."assignedToId" IS NULL AND (t."departmentId" IS NULL OR t."departmentId" <> '${DT}'))`;
  const TEAM_MGR = `t."assignedToId" IN ('${E1}', '${E2}')`;
  const openIds = (owner: string) =>
    ids(`SELECT t.id FROM tickets t LEFT JOIN users u ON u.id = t."assignedToId"
         WHERE ${COUNTED} AND t.status::text IN ('OPEN','IN_PROGRESS','REVIEW') AND (${owner})`);
  const hoursSql = (users: string) =>
    n(`SELECT COALESCE(SUM(l."durationSeconds"), 0) n FROM ticket_time_logs l JOIN users u ON u.id = l."userId"
       JOIN tickets t ON t.id = l."ticketId"
       WHERE ${users} AND ${COUNTED} AND l."ownerType" = 'ASSIGNEE' AND l.stage IN ('WORK','REWORK') AND l."countsAsWork" = true
         AND l."endedAt" IS NOT NULL AND l."startedAt" >= ${ts(FROM)} AND l."startedAt" < ${ts(TO)}`);

  const get = async <T>(who: string, view: string, query: Record<string, string> = QUERY) => (await views.wpView(viewer(who), 'tickets', view, query)) as any as { data: T; filters: any; options: any; state: string };

  it('company: Open now is the Kanban rule by ticket id (no meetings, no creation requests, no Testing, no system accounts)', async () => {
    const { data, state } = await get<TicketsAnalyticsData>(ADM, 'analytics');
    expect(state).toBe('ready');
    const expected = await openIds(`${OWNED_COMPANY} OR ${UNOWNED_COMPANY}`);
    expect(expected).toEqual(['O1', 'O2', 'O3', 'O4', 'O5']);
    expect(data.kpis.openNow.total).toBe(expected.length);
    expect(data.kpis.openNow.byStatus).toEqual({ OPEN: 2, IN_PROGRESS: 1, REVIEW: 2 });
    expect(data.charts.openByStatusAge.reduce((s, r) => s + r.buckets.reduce((a, b) => a + b, 0), 0)).toBe(expected.length);
  });

  it('company: Hours tracked equals the SQL sum of finished worker rows in the dates', async () => {
    const { data } = await get<TicketsAnalyticsData>(ADM, 'analytics');
    const seconds = await hoursSql(OWNER_COMPANY);
    expect(seconds).toBe(21 * H);
    expect(data.kpis.hoursTracked.hours).toBe(21);
    expect(data.charts.hoursByMonth).toEqual([
      { month: '2026-10', hours: 3, partial: false },
      { month: '2026-11', hours: 18, partial: true },
    ]);
  });

  it('company: finished counts DONE and CLOSED-after-DONE by first DONE; cancelled is started, not finished', async () => {
    const { data } = await get<TicketsAnalyticsData>(ADM, 'analytics');
    // Finished in Oct-Nov: F1 (10 Nov), F2 (CLOSED after DONE, 12 Nov), F3 (first DONE 28 Oct). Not C1 (cancelled), not X2 (meeting), not S1 (September).
    expect(data.kpis.finished.finished).toBe(3);
    const raised = await n(`SELECT count(*) n FROM tickets t LEFT JOIN users u ON u.id = t."assignedToId"
      WHERE ${COUNTED} AND (${OWNED_COMPANY} OR ${UNOWNED_COMPANY}) AND t."createdAt" >= ${ts(FROM)} AND t."createdAt" < ${ts(TO)}`);
    expect(data.kpis.finished.started).toBe(raised);
    expect(data.charts.startedFinishedByMonth.map((m) => m.finished)).toEqual([1, 2]);
  });

  it('company: reviews, self-approval, overdue, General and long timers', async () => {
    const { data } = await get<TicketsAnalyticsData>(ADM, 'analytics');
    expect(data.kpis.waitingForReview).toEqual({ total: 2, overTwoDays: 1, oldestDays: 3 });
    expect(data.kpis.selfApproved).toEqual({ value: 50, numerator: 1, denominator: 2 });
    // TicketTimingService: O1 is past its due date; O3 and O4 are past the 24-hour review SLA (MEDIUM).
    expect(data.kpis.overdueNow).toEqual({ total: 3, people: 3 });
    expect(data.kpis.general.numerator).toBe(1);
    expect(data.kpis.longTimers).toMatchObject({ count: 1, people: 1 });
    expect(data.charts.waitingByReviewer.find((r) => r.includesOwnWork)?.reviewer).toBe('Person e3');
  });

  it('manager: their team only, by the same SQL', async () => {
    const { data } = await get<TicketsPeopleData>(MGR, 'people');
    expect(data.rows.map((r) => r.userId).sort()).toEqual([E1, E2]);
    expect(data.kpis.openNow.total).toBe((await openIds(TEAM_MGR)).length);
    expect(data.kpis.hoursTracked.hours).toBe((await hoursSql(`u.id IN ('${E1}', '${E2}')`)) / H);
    expect(data.rows.find((r) => r.userId === E2)).toMatchObject({ hours: 12, waitingForReview: 1, longTimers: 1, reasons: ['1 long timer'] });
  });

  it('attention: overdue, review over 2 days, long timer and a workday with no ticket timer today', async () => {
    const { data } = await get<TicketsAttentionData>(ADM, 'attention');
    expect(data.rows.map((r) => [r.kind, r.ticket?.id ?? r.person])).toEqual([
      ['overdue', 'O3'], // most days late first
      ['overdue', 'O1'],
      ['overdue', 'O4'],
      ['review', 'O3'],
      ['longTimer', 'O3'],
      ['noTicketWork', 'Person e3'],
    ]);
  });

  it('reviews: oldest first with the reviewer, or "—" (null) when nobody picked it up', async () => {
    const { data } = await get<TicketsReviewsData>(ADM, 'reviews');
    expect(data.rows.map((r) => [r.ticket.id, r.reviewer, r.samePerson, r.hoursTracked])).toEqual([
      ['O3', null, false, 12],
      ['O4', 'Person e3', true, 4],
    ]);
    expect(data.tiles).toMatchObject({ waiting: 2, overTwoDays: 1, oldestDays: 3 });
  });

  it('approvalCounts (read-only, for Productivity) equals the people view\'s approval totals for the same scope and dates', async () => {
    const cases: Array<[string, Record<string, string>]> = [
      [ADM, QUERY],
      [MGR, QUERY],
      [ADM, { ...QUERY, departmentId: DB }],
      [ADM, { ...QUERY, q: 'e2' }],
      [ADM, { from: '2026-11', to: '2026-11' }],
      [ADM, { from: '2026-10', to: '2026-10' }],
    ];
    for (const [who, query] of cases) {
      const scope = await access.assertTab(viewer(who), 'tickets', 'people');
      const people = await ticketsService.view(scope, 'people', query);
      const counts = await ticketsService.approvalCounts(scope, query);
      const self = people.data.kpis.selfApproved;
      expect({ who, query, approvals: counts.approvals, selfApproved: counts.selfApproved }).toEqual({ who, query, approvals: self.denominator, selfApproved: self.numerator });
    }
  });

  it('filters narrow and never widen: department outside the scope and bad months are refused', async () => {
    await expect(get(MGR, 'analytics', { ...QUERY, departmentId: DB })).rejects.toBeInstanceOf(BadRequestException);
    await expect(get(ADM, 'analytics', { from: '2026-12', to: '2026-12' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(get(ADM, 'analytics', { from: '2026-11', to: '2026-10' })).rejects.toBeInstanceOf(BadRequestException);
    const beta = await get<TicketsAnalyticsData>(ADM, 'analytics', { ...QUERY, departmentId: DB });
    expect(beta.data.kpis.openNow.total).toBe(1); // O4 only; O5 belongs to Alpha
    const search = await get<TicketsPeopleData>(ADM, 'people', { ...QUERY, q: 'e2' });
    expect(search.data.rows.map((r) => r.userId)).toEqual([E2]);
    const general = await get<TicketsAnalyticsData>(ADM, 'analytics', { ...QUERY, workType: 'General' });
    expect(general.data.kpis.openNow.total).toBe(1);
  });

  it('employees are refused; the CSV carries the same rows; nothing is written', async () => {
    await expect(get(E1, 'analytics')).rejects.toBeInstanceOf(ForbiddenException);
    const before = await n(`SELECT (SELECT count(*) FROM tickets) + (SELECT count(*) FROM ticket_time_logs) + (SELECT count(*) FROM review_cycle_logs) + (SELECT count(*) FROM operational_events) n`);
    const csv = await views.ticketsPeopleCsv(viewer(MGR), QUERY);
    expect(csv.body.startsWith('﻿Person,Department')).toBe(true);
    expect(csv.body.trim().split('\r\n')).toHaveLength(3);
    for (const v of ['analytics', 'attention', 'people', 'reviews']) await get(ADM, v);
    expect(await n(`SELECT (SELECT count(*) FROM tickets) + (SELECT count(*) FROM ticket_time_logs) + (SELECT count(*) FROM review_cycle_logs) + (SELECT count(*) FROM operational_events) n`)).toBe(before);
  });
});
