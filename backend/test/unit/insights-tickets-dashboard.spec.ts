import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService, type InsightsScope } from '../../src/modules/platform/insights/insights-scope.service';
import { LONG_RUNNING_TIMER_HOURS, NO_DEPARTMENT_FILTER, formatTrackedHours, isLongRunningTimer, longRunningTimersSubLabel } from '../../src/modules/platform/insights/insights-shared.definitions';
import { buildWorkDashboard, type WorkDashboardInput, type WorkLog } from '../../src/modules/platform/insights/tickets/tickets-dashboard';
import { TicketsInsightsController } from '../../src/modules/platform/insights/tickets/tickets-insights.controller';
import { TicketsInsightsService } from '../../src/modules/platform/insights/tickets/tickets-insights.service';
import {
  WORK_CHART_KEYS,
  WORK_DASHBOARD_CHARTS,
  WORK_DASHBOARD_NUMBERS,
  WORK_FLAG_RULES,
  WORK_KPI_KEYS,
  WORK_NOT_AVAILABLE,
  finishedAt,
  isPendingApproval,
  reworkRate,
  workFlags,
  workSeconds,
} from '../../src/modules/platform/insights/tickets/tickets.definitions';

const H = 3600;
const log = (userId: string, ticketId: string, startDate: string, seconds: number): WorkLog => ({ userId, ticketId, startDate, seconds });

const DEPT: Record<string, { id: string; name: string } | null> = { a1: { id: 'da', name: 'Alpha' }, b1: { id: 'db', name: 'Beta' }, x1: null };
const TYPE: Record<string, { id: string; name: string } | null> = { t1: { id: 'tt-design', name: 'Design' }, t2: { id: 'tt-copy', name: 'Copy' }, t3: null };

// "Now" Thu 19 Nov 2026; period This month (1-19 Nov); FY 2026-2027.
const FY_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
// The period's rows only (the service never loads rows outside the period).
const LOGS: WorkLog[] = [
  log('a1', 't1', '2026-11-02', 2 * H),
  log('a1', 't3', '2026-11-18', 1 * H),
  log('b1', 't2', '2026-11-19', 3 * H),
  log('x1', 't3', '2026-11-10', 30 * 60),
];

function input(over: Partial<WorkDashboardInput> = {}): WorkDashboardInput {
  return {
    period: { kind: 'month', key: '2026-11', from: '2026-11-01', to: '2026-11-30', until: '2026-11-19' },
    fy: { label: '2026-2027', from: '2026-04-01', to: '2027-03-31', months: FY_MONTHS, until: '2026-11-19' },
    logs: LOGS,
    longRunningTimers: 1,
    // Hours by Month comes from its own per-month totals; October is outside the period.
    monthSeconds: { '2026-10': 4 * H, '2026-11': 6.5 * H },
    workTypeOf: (id) => TYPE[id] ?? null,
    departmentOf: (id) => DEPT[id] ?? null,
    pendingApproval: 2,
    completed: [{ reworkCount: 0 }, { reworkCount: 2 }, { reworkCount: 0 }, { reworkCount: 1 }],
    filters: { departmentId: null, personId: null, departments: [], people: [] },
    ...over,
  };
}

describe('Work and Output dashboard (Night Blue) payload', () => {
  it('six KPIs: Total Hours from timer rows started in the period; the output items are null ("—")', () => {
    const out = buildWorkDashboard(input());
    expect(out.kpis).toEqual({
      totalHours: { seconds: 6.5 * H, text: '6h 30m', longRunningTimers: 1, subLabel: 'includes 1 long-running timer' },
      outputsDelivered: null,
      avgHoursPerOutput: null,
      pendingApproval: 2,
      automatableHours: null,
      reworkRate: { percent: 50, reworked: 2, completed: 4 },
    });
    expect(out.flags.totalHours).toBe(true);
    expect(buildWorkDashboard(input({ longRunningTimers: 0 })).kpis.totalHours).toEqual({ seconds: 6.5 * H, text: '6h 30m', longRunningTimers: 0, subLabel: null });
  });

  it('chart 1: one bar per month of the financial year; months not reached are null, never 0', () => {
    const rows = buildWorkDashboard(input()).charts.hoursByMonth.rows;
    expect(rows.map((r) => r.key)).toEqual(FY_MONTHS);
    expect(rows[6]).toEqual({ key: '2026-10', seconds: 4 * H });
    expect(rows[7]).toEqual({ key: '2026-11', seconds: 6.5 * H });
    expect(rows[0]).toEqual({ key: '2026-04', seconds: 0 });
    expect(rows.slice(8).every((r) => r.seconds === null)).toBe(true);
  });

  it('empty groups are kept as "No type" and "No department", and totals equal the sum of the groups', () => {
    const out = buildWorkDashboard(input());
    expect(out.charts.hoursByWorkType).toEqual([
      { id: 'tt-copy', name: 'Copy', seconds: 3 * H },
      { id: 'tt-design', name: 'Design', seconds: 2 * H },
      { id: null, name: 'No type', seconds: 1.5 * H },
    ]);
    expect(out.charts.hoursByDepartment).toEqual([
      { id: 'da', name: 'Alpha', seconds: 3 * H, outputs: null },
      { id: 'db', name: 'Beta', seconds: 3 * H, outputs: null },
      { id: null, name: 'No department', seconds: 0.5 * H, outputs: null },
    ]);
    const total = out.kpis.totalHours.seconds;
    expect(out.charts.hoursByWorkType.reduce((s, g) => s + g.seconds, 0)).toBe(total);
    expect(out.charts.hoursByDepartment.reduce((s, g) => s + g.seconds, 0)).toBe(total);
  });

  it('Hours by Work Type keeps the 5 biggest types, folds the rest into "Other types" and keeps "No type"', () => {
    const logs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((t, i) => log('a1', t, '2026-11-05', (10 - i) * H)).concat(log('a1', 'none', '2026-11-05', H));
    const out = buildWorkDashboard(input({ logs, workTypeOf: (id) => (id === 'none' ? null : { id: `tt-${id}`, name: id.toUpperCase() }) }));
    expect(out.charts.hoursByWorkType.map((g) => [g.name, g.seconds / H])).toEqual([
      ['A', 10], ['B', 9], ['C', 8], ['D', 7], ['E', 6], ['Other types', 9], ['No type', 1],
    ]);
    expect(out.charts.hoursByWorkType.reduce((s, g) => s + g.seconds, 0)).toBe(out.kpis.totalHours.seconds);
  });

  it('charts 4, 5 and 6 are not available, and every not-available item names its missing field', () => {
    const out = buildWorkDashboard(input());
    expect(out.charts.hoursVsOutputsByPerson).toBeNull();
    expect(out.charts.hoursPerOutputTrend).toBeNull();
    expect(out.charts.hoursByAutomationRating).toBeNull();
    expect(Object.keys(out.notAvailable).sort()).toEqual(
      ['outputsDelivered', 'avgHoursPerOutput', 'automatableHours', 'hoursVsOutputsByPerson', 'hoursPerOutputTrend', 'hoursByAutomationRating'].sort(),
    );
    expect(Object.values(WORK_NOT_AVAILABLE).every((field) => typeof field === 'string' && field.length > 0)).toBe(true);
  });

  it('no rows: zero hours, no sub-label, Rework Rate "—"', () => {
    const out = buildWorkDashboard(input({ logs: [], longRunningTimers: 0, monthSeconds: {}, completed: [], pendingApproval: 0 }));
    expect(out.kpis.totalHours).toEqual({ seconds: 0, text: '0h', longRunningTimers: 0, subLabel: null });
    expect(out.kpis.reworkRate).toEqual({ percent: null, reworked: 0, completed: 0 });
    expect(out.charts.hoursByWorkType).toEqual([]);
    expect(Object.values(out.flags).some(Boolean)).toBe(false);
  });

  it('has one definition per KPI and chart, in slot order', () => {
    expect(WORK_DASHBOARD_NUMBERS.map((n) => n.id)).toEqual([...WORK_KPI_KEYS]);
    expect(WORK_DASHBOARD_NUMBERS.map((n) => n.label)).toEqual(['Total Hours', 'Outputs Delivered', 'Avg Hours per Output', 'Pending Approval', 'Automatable Hours', 'Rework Rate']);
    expect(WORK_DASHBOARD_CHARTS.map((c) => c.id)).toEqual([...WORK_CHART_KEYS]);
    expect(WORK_DASHBOARD_CHARTS.map((c) => c.title)).toEqual([
      'Hours by Month',
      'Hours by Work Type',
      'Hours and Outputs by Department',
      'Hours vs Outputs by Person',
      'Avg Hours per Output Trend',
      'Hours by Automation Rating',
    ]);
  });
});

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const ticketRow = (over: Record<string, unknown> = {}) =>
  ({ status: 'OPEN', isBlocked: false, scheduledStartAt: null, actualCompletedAt: null, resolvedAt: null, closedAt: null, cancelledAt: null, ...over }) as any;

describe('Work and Output definitions', () => {
  const now = new Date('2026-11-19T06:00:00.000Z');

  it('help text names no month: the year start is FINANCIAL_YEAR_START_MONTH, and the page shows the year the server sends', () => {
    const months = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/;
    for (const d of [...WORK_DASHBOARD_NUMBERS, ...WORK_DASHBOARD_CHARTS]) expect(JSON.stringify(d)).not.toMatch(months);
    expect(WORK_DASHBOARD_CHARTS.find((c) => c.id === 'hoursByMonth')?.info).toContain('financial year');
  });

  it('hours on a ticket: a closed row is its duration, a running row counts to now', () => {
    expect(workSeconds({ startedAt: new Date('2026-11-19T05:00:00Z'), endedAt: new Date('2026-11-19T05:30:00Z'), durationSeconds: 1200 }, now)).toBe(1200);
    expect(workSeconds({ startedAt: new Date('2026-11-19T05:00:00Z'), endedAt: new Date('2026-11-19T05:30:00Z'), durationSeconds: null }, now)).toBe(0);
    expect(workSeconds({ startedAt: new Date('2026-11-19T05:00:00.500Z'), endedAt: null, durationSeconds: null }, now)).toBe(3599);
  });

  it(`long-running timer: exactly ${LONG_RUNNING_TIMER_HOURS}h is not flagged, just over is`, () => {
    const exactly = new Date(now.getTime() - LONG_RUNNING_TIMER_HOURS * 3_600_000);
    expect(isLongRunningTimer(exactly, now)).toBe(false);
    expect(isLongRunningTimer(new Date(exactly.getTime() - 1), now)).toBe(true);
    expect(longRunningTimersSubLabel(0)).toBeNull();
    expect(longRunningTimersSubLabel(1)).toBe('includes 1 long-running timer');
    expect(longRunningTimersSubLabel(3)).toBe('includes 3 long-running timers');
  });

  it('Total Hours text: one shared formatter, whole minutes, "0m" left out', () => {
    expect(formatTrackedHours(0)).toBe('0h');
    expect(formatTrackedHours(59)).toBe('0h'); // under a minute
    expect(formatTrackedHours(60)).toBe('0h 1m'); // was "0h" on Work and Output and "0h 1m" on Business Overview
    expect(formatTrackedHours(600)).toBe('0h 10m');
    expect(formatTrackedHours(3600)).toBe('1h');
    expect(formatTrackedHours(3600 + 1799)).toBe('1h 29m'); // seconds are dropped, never rounded up
    expect(formatTrackedHours(3209 * 3600 + 2 * 60)).toBe('3209h 2m');
  });

  it('Pending Approval: REVIEW with no finished review', () => {
    expect(isPendingApproval({ status: 'REVIEW', latestReviewEndedAt: null })).toBe(true);
    expect(isPendingApproval({ status: 'REVIEW', latestReviewEndedAt: undefined })).toBe(true);
    expect(isPendingApproval({ status: 'REVIEW', latestReviewEndedAt: now })).toBe(false);
    expect(isPendingApproval({ status: 'IN_PROGRESS', latestReviewEndedAt: null })).toBe(false);
  });

  it('Rework Rate: share of completed tickets with a rework count above zero', () => {
    expect(reworkRate([])).toEqual({ percent: null, reworked: 0, completed: 0 });
    // One decimal, from the shared percentOf: the card never shows a rounded share that contradicts its flag.
    expect(reworkRate([{ reworkCount: 0 }, { reworkCount: 0 }, { reworkCount: 3 }])).toEqual({ percent: 33.3, reworked: 1, completed: 3 });
    const many = Array.from({ length: 2000 }, (_, i) => ({ reworkCount: i < 201 ? 1 : 0 }));
    expect(reworkRate(many).percent).toBe(10.1);
  });

  it('finished: DONE at the first of completed, resolved and closed', () => {
    const t1 = ist('2026-11-17', '10:00');
    const t2 = ist('2026-11-18', '10:00');
    expect(finishedAt(ticketRow({ status: 'DONE', actualCompletedAt: t2, resolvedAt: t2, closedAt: t1 }))).toEqual(t1);
    expect(finishedAt(ticketRow({ status: 'DONE', resolvedAt: t2 }))).toEqual(t2);
    // DONE with no time at all: finished, but cannot be placed on a day.
    expect(finishedAt(ticketRow({ status: 'DONE' }))).toBeNull();
    // Open work is never finished, whatever stamps it carries.
    expect(finishedAt(ticketRow({ status: 'IN_PROGRESS', actualCompletedAt: t1 }))).toBeNull();
  });

  it('closed: finished only when completed before it was closed; cancelled and refused tickets are not', () => {
    const done = ist('2026-11-17', '10:00');
    const closed = ist('2026-11-18', '10:00');
    expect(finishedAt(ticketRow({ status: 'CLOSED', actualCompletedAt: done, closedAt: done, resolvedAt: closed, cancelledAt: closed }))).toEqual(done);
    expect(finishedAt(ticketRow({ status: 'CLOSED', actualCompletedAt: closed, closedAt: closed, resolvedAt: closed, cancelledAt: closed }))).toBeNull();
    expect(finishedAt(ticketRow({ status: 'CLOSED' }))).toBeNull();
    expect(finishedAt(ticketRow({ status: 'CLOSED', actualCompletedAt: done }))).toBeNull();
  });
});

describe('Work and Output flag rules', () => {
  const base = { longRunningTimers: 0, pendingApproval: 0, reworkRate: { reworked: 0, completed: 0 } };

  it('flags Total Hours when one long-running timer is included', () => {
    expect(workFlags(base).totalHours).toBe(false);
    expect(workFlags({ ...base, longRunningTimers: 1 }).totalHours).toBe(true);
  });

  it(`flags Pending Approval over ${WORK_FLAG_RULES.pendingApprovalAbove}`, () => {
    expect(workFlags({ ...base, pendingApproval: 10 }).pendingApproval).toBe(false);
    expect(workFlags({ ...base, pendingApproval: 11 }).pendingApproval).toBe(true);
    expect(workFlags({ ...base, pendingApproval: null }).pendingApproval).toBe(false);
  });

  it('flags Rework Rate over 20% once at least 5 tickets were completed', () => {
    expect(workFlags({ ...base, reworkRate: { reworked: 1, completed: 5 } }).reworkRate).toBe(false); // exactly 20%
    expect(workFlags({ ...base, reworkRate: { reworked: 2, completed: 5 } }).reworkRate).toBe(true);
    expect(workFlags({ ...base, reworkRate: { reworked: 4, completed: 4 } }).reworkRate).toBe(false); // too few
  });

  it('never flags an item that is not available, and has a flag for every KPI and chart', () => {
    const flags = workFlags({ longRunningTimers: 9, pendingApproval: 99, reworkRate: { reworked: 9, completed: 9 } });
    expect(Object.keys(flags).sort()).toEqual([...WORK_KPI_KEYS, ...WORK_CHART_KEYS].sort());
    for (const key of Object.keys(WORK_NOT_AVAILABLE)) expect(flags[key as keyof typeof flags]).toBe(false);
  });
});

describe('Work and Output scope (tickets in scope)', () => {
  const scopes = new InsightsScopeService(new OperationalHierarchyScopeService({} as any));
  const service = new TicketsInsightsService({} as any, {} as any, scopes, {} as any);
  const team: InsightsScope = { audience: 'TEAM', viewerId: 'tl', userIds: ['e1', 'e2'], currentReportsOnly: true };
  const company: InsightsScope = { audience: 'COMPANY', viewerId: 'adm', departmentId: null };

  it('a team view counts only tickets its people own', () => {
    expect(service.workTicketWhere(team, false)).toEqual({ assignedTo: { id: { in: ['e1', 'e2'] } } });
  });

  it('"No department" keeps owners with no department, and nobody-owned tickets with no department', () => {
    expect(service.workTicketWhere(team, true)).toEqual({ assignedTo: { AND: [{ id: { in: ['e1', 'e2'] } }, { departmentId: null }] } });
    const where = service.workTicketWhere(company, true) as any;
    expect(where.OR[1]).toEqual({ AND: [{ assignedToId: null }, { departmentId: null }] });
  });

  it('a picked person leaves out nobody-owned tickets; an employee filtering for someone else sees nobody', () => {
    expect(service.workTicketWhere(scopes.narrow(company, { personId: 'p1' }), false)).toEqual({ assignedTo: { isSystemAccount: false, id: 'p1' } });
    const self: InsightsScope = { audience: 'SELF', viewerId: 'e1', userIds: ['e1'] };
    expect(service.workTicketWhere(scopes.narrow(self, { personId: 'e2' }), false)).toEqual({ assignedTo: { id: { in: [] } } });
  });

  it('"No department" is the shared filter value', () => {
    expect(NO_DEPARTMENT_FILTER).toBe('none');
  });
});

/** The service against a fake database that records every query it is sent. */
function build(opts: { enabled?: boolean; periodRows?: any[]; runningRows?: any[] } = {}) {
  const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
  const settings = { get: jest.fn().mockResolvedValue({ tickets: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
  const calls = { logs: [] as any[], running: [] as any[], aggregate: [] as any[] };
  const prisma = {
    ticketTimeLog: {
      // The period's rows carry the ticket join; the running-rows query for Hours by Month does not.
      findMany: jest.fn(async (args: any) => {
        if (args.select?.ticket) {
          calls.logs.push(args);
          return opts.periodRows ?? [];
        }
        calls.running.push(args);
        return opts.runningRows ?? [];
      }),
      aggregate: jest.fn(async (args: any) => {
        calls.aggregate.push(args);
        return { _sum: { durationSeconds: null } };
      }),
    },
    ticket: { findMany: jest.fn(async () => []) },
    user: { findMany: jest.fn(async () => []) },
  };
  const service = new TicketsInsightsService(prisma as any, tva, scopes, availability);
  const controller = new TicketsInsightsController(service, availability);
  return { controller, service, prisma, calls };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };

describe('Work and Output endpoint: switch and roles', () => {
  it('answers 404 while the tickets switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, lead, employee]) {
      await expect(controller.dashboard(user, {} as any)).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.ticketTimeLog.findMany).not.toHaveBeenCalled();
  });

  it('an employee gets 403 when it is on', async () => {
    const { controller, prisma } = build({ enabled: true });
    await expect(controller.dashboard(employee, {} as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.ticketTimeLog.findMany).not.toHaveBeenCalled();
  });
});

describe('Work and Output queries stay bounded (review finding 6)', () => {
  const startedAtOf = (args: any) => args.where.AND.find((w: any) => w.startedAt)?.startedAt;

  it('Today loads only that day of timer rows with their joins; the year chart uses per-month totals', async () => {
    const { service, calls } = build({ enabled: true });
    const { data } = await service.dashboard(admin, { period: 'today' });
    expect(calls.logs).toHaveLength(1);
    expect(startedAtOf(calls.logs[0])).toEqual({ gte: ist('2026-11-19'), lt: ist('2026-11-20') });
    // One closed-rows total per month reached (April to November), never the rows themselves.
    expect(calls.aggregate.map((a) => startedAtOf(a))).toEqual([
      { gte: ist('2026-04-01'), lt: ist('2026-05-01') },
      { gte: ist('2026-05-01'), lt: ist('2026-06-01') },
      { gte: ist('2026-06-01'), lt: ist('2026-07-01') },
      { gte: ist('2026-07-01'), lt: ist('2026-08-01') },
      { gte: ist('2026-08-01'), lt: ist('2026-09-01') },
      { gte: ist('2026-09-01'), lt: ist('2026-10-01') },
      { gte: ist('2026-10-01'), lt: ist('2026-11-01') },
      { gte: ist('2026-11-01'), lt: ist('2026-11-20') },
    ]);
    for (const a of calls.aggregate) expect(a.where.AND).toContainEqual({ endedAt: { not: null } });
    // Running rows of the year: only the running ones, no joins.
    expect(calls.running).toHaveLength(1);
    expect(calls.running[0].where.AND).toContainEqual({ endedAt: null });
    expect(startedAtOf(calls.running[0])).toEqual({ gte: ist('2026-04-01'), lt: ist('2026-11-20') });
    expect(data!.charts.hoursByMonth.rows.map((r) => r.seconds)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, null, null, null, null]);
  });

  it('long-running timers are counted (shared countLongRunningTimers) from the period rows only', async () => {
    const NOW = new Date('2026-11-19T06:00:00.000Z');
    const running = (hoursAgo: number) => ({
      userId: 'e-1', ticketId: 't-1', startedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000), endedAt: null, durationSeconds: null, ticket: { taskType: null },
    });
    const { service } = build({ enabled: true, periodRows: [running(10.5), running(2)], runningRows: [running(10.5), running(2), running(40)] });
    const { data } = await service.dashboard(admin, { period: 'today' });
    expect(data!.kpis.totalHours).toEqual({ seconds: 12.5 * H, text: '12h 30m', longRunningTimers: 1, subLabel: 'includes 1 long-running timer' });
    // November in the year chart: every running row of the month counted to now (the 40h one started on 17 Nov).
    expect(data!.charts.hoursByMonth.rows[7]).toEqual({ key: '2026-11', seconds: 52.5 * H });
  });
});
