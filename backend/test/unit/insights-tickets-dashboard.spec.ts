import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService, type InsightsScope } from '../../src/modules/platform/insights/insights-scope.service';
import { LONG_RUNNING_TIMER_HOURS, isLongRunningTimer, longRunningTimersSubLabel } from '../../src/modules/platform/insights/insights-shared.definitions';
import { buildWorkDashboard, type WorkDashboardInput, type WorkLog } from '../../src/modules/platform/insights/tickets/tickets-dashboard';
import { TicketsInsightsService } from '../../src/modules/platform/insights/tickets/tickets-insights.service';
import {
  NO_DEPARTMENT_FILTER,
  WORK_CHART_KEYS,
  WORK_DASHBOARD_CHARTS,
  WORK_DASHBOARD_NUMBERS,
  WORK_FLAG_RULES,
  WORK_KPI_KEYS,
  WORK_NOT_AVAILABLE,
  isPendingApproval,
  reworkRate,
  workFlags,
  workSeconds,
} from '../../src/modules/platform/insights/tickets/tickets.definitions';

const H = 3600;
const log = (userId: string, ticketId: string, startDate: string, seconds: number, longRunning = false): WorkLog => ({ userId, ticketId, startDate, seconds, longRunning });

const DEPT: Record<string, { id: string; name: string } | null> = { a1: { id: 'da', name: 'Alpha' }, b1: { id: 'db', name: 'Beta' }, x1: null };
const TYPE: Record<string, { id: string; name: string } | null> = { t1: { id: 'tt-design', name: 'Design' }, t2: { id: 'tt-copy', name: 'Copy' }, t3: null };

// "Now" Thu 19 Nov 2026; period This month (1-19 Nov); FY 2026-2027.
const FY_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const LOGS: WorkLog[] = [
  log('a1', 't1', '2026-11-02', 2 * H),
  log('a1', 't3', '2026-11-18', 1 * H),
  log('b1', 't2', '2026-11-19', 3 * H, true),
  log('x1', 't3', '2026-11-10', 30 * 60),
  log('x1', 't1', '2026-10-15', 4 * H), // October: in the year chart, not in the period
];

function input(over: Partial<WorkDashboardInput> = {}): WorkDashboardInput {
  return {
    period: { kind: 'month', key: '2026-11', from: '2026-11-01', to: '2026-11-30', until: '2026-11-19' },
    fy: { label: '2026-2027', from: '2026-04-01', to: '2027-03-31', months: FY_MONTHS, until: '2026-11-19' },
    logs: LOGS,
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
      totalHours: { seconds: 6.5 * H, longRunningTimers: 1, subLabel: 'includes 1 long-running timer' },
      outputsDelivered: null,
      avgHoursPerOutput: null,
      pendingApproval: 2,
      automatableHours: null,
      reworkRate: { percent: 50, reworked: 2, completed: 4 },
    });
    expect(out.flags.totalHours).toBe(true);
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
    const out = buildWorkDashboard(input({ logs: [], completed: [], pendingApproval: 0 }));
    expect(out.kpis.totalHours).toEqual({ seconds: 0, longRunningTimers: 0, subLabel: null });
    expect(out.kpis.reworkRate).toEqual({ percent: null, reworked: 0, completed: 0 });
    expect(out.charts.hoursByWorkType).toEqual([]);
    expect(Object.values(out.flags).some(Boolean)).toBe(false);
  });

  it('a long-running timer started before the period is not in Total Hours and not counted in its sub-label', () => {
    const out = buildWorkDashboard(input({ logs: [log('a1', 't1', '2026-10-31', 20 * H, true), log('a1', 't1', '2026-11-03', H, true), log('a1', 't1', '2026-11-04', H, true)] }));
    expect(out.kpis.totalHours).toEqual({ seconds: 2 * H, longRunningTimers: 2, subLabel: 'includes 2 long-running timers' });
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

describe('Work and Output definitions', () => {
  const now = new Date('2026-11-19T06:00:00.000Z');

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

  it('Pending Approval: REVIEW with no finished review', () => {
    expect(isPendingApproval({ status: 'REVIEW', latestReviewEndedAt: null })).toBe(true);
    expect(isPendingApproval({ status: 'REVIEW', latestReviewEndedAt: undefined })).toBe(true);
    expect(isPendingApproval({ status: 'REVIEW', latestReviewEndedAt: now })).toBe(false);
    expect(isPendingApproval({ status: 'IN_PROGRESS', latestReviewEndedAt: null })).toBe(false);
  });

  it('Rework Rate: share of completed tickets with a rework count above zero', () => {
    expect(reworkRate([])).toEqual({ percent: null, reworked: 0, completed: 0 });
    expect(reworkRate([{ reworkCount: 0 }, { reworkCount: 0 }, { reworkCount: 3 }])).toEqual({ percent: 33, reworked: 1, completed: 3 });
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
  const service = new TicketsInsightsService({} as any, {} as any, scopes, {} as any, {} as any);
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

  it('the "No department" filter value is not an id', () => {
    expect(NO_DEPARTMENT_FILTER).toBe('none');
  });
});
