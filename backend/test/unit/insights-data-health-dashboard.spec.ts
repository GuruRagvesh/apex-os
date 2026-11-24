import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { LONG_RUNNING_TIMER_HOURS, NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import * as dataHealthDefinitions from '../../src/modules/platform/insights/data-health/data-health.definitions';
import { DataHealthInsightsService } from '../../src/modules/platform/insights/data-health/data-health-insights.service';
import { DataHealthInsightsController } from '../../src/modules/platform/insights/data-health/data-health-insights.controller';
import { buildDataHealthDashboard, monthEndPoints, nextMonth, type DataHealthDashboardInput } from '../../src/modules/platform/insights/data-health/data-health-dashboard';
import {
  DATA_HEALTH_CHART_KEYS,
  DATA_HEALTH_DASHBOARD_NUMBERS,
  DATA_HEALTH_FLAG_RULES,
  DATA_HEALTH_KPI_KEYS,
  REVIEW_WAIT_DAYS,
  dataHealthFlags,
  isSelfApproval,
  isSlowReview,
  ticketMissingFields,
  type DataHealthFlagInput,
} from '../../src/modules/platform/insights/data-health/data-health.definitions';

const HOUR = 3_600_000;
const NOW = new Date('2026-11-19T06:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('data health dashboard: rules', () => {
  const complete = { assignedToId: 'u-1', assigneeCount: 1, departmentId: 'd-1', taskTypeId: 't-1', estimatedMinutes: 60, estimatedTime: null };

  it('ticket fields: nothing for a complete ticket; each gap in a fixed order; a shared assignee or an hours estimate is enough', () => {
    expect(ticketMissingFields(complete)).toEqual([]);
    expect(ticketMissingFields({ assignedToId: null, assigneeCount: 0, departmentId: null, taskTypeId: null, estimatedMinutes: null, estimatedTime: null }))
      .toEqual(['ASSIGNEE', 'DEPARTMENT', 'WORK_TYPE', 'ESTIMATE']);
    expect(ticketMissingFields({ ...complete, assignedToId: null, assigneeCount: 2 })).toEqual([]);
    expect(ticketMissingFields({ ...complete, estimatedMinutes: null, estimatedTime: 1.5 })).toEqual([]);
  });

  it('self-approval: the latest cycle reviewer is the cycle assignee, else the ticket assignee; no reviewer is not one', () => {
    expect(isSelfApproval({ reviewerId: 'u-1', assigneeId: 'u-1' }, 'u-2')).toBe(true);
    expect(isSelfApproval({ reviewerId: 'u-1', assigneeId: 'u-2' }, 'u-1')).toBe(false);
    expect(isSelfApproval({ reviewerId: 'u-1', assigneeId: null }, 'u-1')).toBe(true);
    expect(isSelfApproval({ reviewerId: null, assigneeId: null }, null)).toBe(false);
    expect(isSelfApproval({ reviewerId: 'u-1', assigneeId: null }, null)).toBe(false);
  });

  it('reviews over 2 days: exactly 2 days is not, a second more is', () => {
    expect(REVIEW_WAIT_DAYS).toBe(2);
    expect(isSlowReview(ago(48 * HOUR), NOW)).toBe(false);
    expect(isSlowReview(ago(48 * HOUR + 1000), NOW)).toBe(true);
  });

  it('six KPI texts and six chart keys, labels as in the spec', () => {
    expect(DATA_HEALTH_KPI_KEYS).toHaveLength(6);
    expect(DATA_HEALTH_CHART_KEYS).toHaveLength(6);
    expect(DATA_HEALTH_DASHBOARD_NUMBERS.map((n) => n.label)).toEqual([
      'Tickets Missing Fields', 'Self-approvals', 'Timers Over 10 Hours', 'Reviews Over 2 Days', 'People Missing Details', 'Months Not Closed',
    ]);
  });
});

describe('data health dashboard: flag rules (each boundary)', () => {
  const quiet: DataHealthFlagInput = {
    ticketsMissingFields: { value: 0, of: 0 },
    selfApprovals: 0,
    longTimers: 0,
    slowReviews: 0,
    peopleMissing: 0,
    headcountGaps: 0,
    monthsNotClosed: 0,
    departmentIssues: [],
    trendTotals: [],
    departmentSelfApprovals: [],
  };
  const flagged = (patch: Partial<DataHealthFlagInput>) =>
    Object.entries(dataHealthFlags({ ...quiet, ...patch })).filter(([, v]) => v).map(([k]) => k);
  const r = DATA_HEALTH_FLAG_RULES;

  it('nothing is flagged when all is quiet', () => {
    expect(flagged({})).toEqual([]);
  });

  it('tickets missing fields: over 10% of open tickets; exactly 10% is not; no open tickets is never flagged', () => {
    expect(r.ticketsMissingShareAbove).toBe(0.1);
    expect(flagged({ ticketsMissingFields: { value: 10, of: 100 } })).toEqual([]);
    expect(flagged({ ticketsMissingFields: { value: 11, of: 100 } })).toEqual(['ticketsMissingFields']);
    expect(flagged({ ticketsMissingFields: { value: 0, of: 0 } })).toEqual([]);
  });

  it('self-approvals and long timers: any one; reviews over 2 days: more than 5', () => {
    expect(flagged({ selfApprovals: 1 })).toEqual(['selfApprovals']);
    expect(flagged({ longTimers: 1 })).toEqual(['longTimers']);
    expect(flagged({ slowReviews: 5 })).toEqual([]);
    expect(flagged({ slowReviews: 6 })).toEqual(['slowReviews']);
  });

  it('people missing details: more than 10; months not closed: more than 1, unknown never', () => {
    expect(flagged({ peopleMissing: 10 })).toEqual([]);
    expect(flagged({ peopleMissing: 11 })).toEqual(['peopleMissing']);
    // A headcount gap (no joining date, no probation status, sign-in off with no end)
    // flags it at any count: moved here from People's Headcount and On Probation.
    expect(flagged({ peopleMissing: 1, headcountGaps: 1 })).toEqual(['peopleMissing']);
    expect(flagged({ peopleMissing: 1, headcountGaps: 0 })).toEqual([]);
    expect(flagged({ monthsNotClosed: 1 })).toEqual([]);
    expect(flagged({ monthsNotClosed: 2 })).toEqual(['monthsNotClosed']);
    expect(flagged({ monthsNotClosed: null })).toEqual([]);
  });

  it('charts: a department over 20 issues; a department over 2 self-approvals; the trend rising at the last reached point', () => {
    expect(flagged({ departmentIssues: [20, 3] })).toEqual([]);
    expect(flagged({ departmentIssues: [21] })).toEqual(['issuesByDepartment']);
    expect(flagged({ departmentSelfApprovals: [2] })).toEqual([]);
    expect(flagged({ departmentSelfApprovals: [3] })).toEqual(['selfApprovalsByDepartment']);
    expect(flagged({ trendTotals: [1, 2, null] })).toEqual(['openIssuesTrend']);
    expect(flagged({ trendTotals: [2, 2, null] })).toEqual([]);
    expect(flagged({ trendTotals: [3, 2] })).toEqual([]);
    expect(flagged({ trendTotals: [5] })).toEqual([]);
  });
});

describe('data health dashboard: payload', () => {
  const months = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
  const departments: Record<string, { id: string | null; name: string | null }> = {
    'u-a': { id: 'd-a', name: 'Alpha' },
    'u-b': { id: 'd-b', name: 'Beta' },
    'u-x': { id: null, name: null },
  };
  function input(patch: Partial<DataHealthDashboardInput> = {}): DataHealthDashboardInput {
    return {
      fy: { label: '2026-2027', from: '2026-04-01', to: '2027-03-31', until: '2026-11-19', months },
      now: NOW,
      dayOf: (at) => at.toISOString().slice(0, 10),
      monthPoints: months.map((month) =>
        month < '2026-11' ? { month, at: new Date(`${month === '2026-10' ? '2026-11' : month.slice(0, 5) + String(Number(month.slice(5)) + 1).padStart(2, '0')}-01T00:00:00.000Z`) }
          : month === '2026-11' ? { month, at: 'current' as const } : { month, at: null }),
      openTickets: [],
      latestCycles: [],
      pendingReviews: [],
      timers: [],
      reviewCycles: [],
      missingPeople: [],
      monthsNotClosed: { value: 7, of: 7 },
      departmentOf: (id) => departments[id] ?? { id: null, name: null },
      ...patch,
    };
  }

  it('timers over 10 hours use the shared threshold: exactly 10 hours is not counted, just over is', () => {
    expect(LONG_RUNNING_TIMER_HOURS).toBe(10);
    const built = buildDataHealthDashboard(input({
      timers: [
        { userId: 'u-a', startedAt: ago(10 * HOUR), endedAt: null },
        { userId: 'u-a', startedAt: ago(10 * HOUR + 1000), endedAt: null },
        { userId: 'u-a', startedAt: ago(20 * HOUR), endedAt: ago(1 * HOUR) }, // closed now: not a KPI timer
      ],
    }));
    expect(built.kpis.longTimers).toBe(1);
    expect(built.flags.longTimers).toBe(true);
  });

  it('empty groups: people with no department form "No department"; totals equal the sum of the groups', () => {
    const built = buildDataHealthDashboard(input({
      openTickets: [
        { personId: 'u-a', createdAt: new Date('2026-10-02T05:00:00Z'), missing: ['ESTIMATE'] },
        { personId: 'u-x', createdAt: new Date('2026-11-02T05:00:00Z'), missing: ['DEPARTMENT', 'WORK_TYPE'] },
        { personId: 'u-x', createdAt: new Date('2026-11-03T05:00:00Z'), missing: [] },
        { personId: 'u-b', createdAt: new Date('2026-11-04T05:00:00Z'), missing: [] },
      ],
      missingPeople: [{ userId: 'u-x', missing: ['DEPARTMENT'] }, { userId: 'u-x2', missing: ['DEPARTMENT'] }, { userId: 'u-b', missing: ['DEPARTMENT'] }],
    }));
    expect(built.kpis.ticketsMissingFields).toEqual({ value: 2, of: 4 });
    expect(built.kpis.peopleMissing).toBe(3);
    const none = built.charts.issuesByDepartment.find((d) => d.id == null)!;
    expect(none).toMatchObject({ name: null, ticketsMissingFields: 1, peopleMissing: 2, total: 3 });
    const sum = built.charts.issuesByDepartment.reduce((n, d) => n + d.total, 0);
    expect(sum).toBe(built.kpis.ticketsMissingFields.value + built.kpis.peopleMissing);
    // Sorted A to Z, "No department" last.
    expect(built.charts.issuesByDepartment.map((d) => d.name)).toEqual(['Alpha', 'Beta', null]);
    const scatter = built.charts.ticketsVsIssues.find((d) => d.id == null)!;
    expect(scatter).toEqual({ id: null, name: null, openTickets: 2, issues: 3 });
    expect(built.charts.ticketsVsIssues.reduce((n, d) => n + d.openTickets, 0)).toBe(4);
  });

  it('self-approvals: latest cycle only, dated in the year; by department, biggest first', () => {
    const built = buildDataHealthDashboard(input({
      latestCycles: [
        { personId: 'u-a', ticketAssigneeId: 'u-a', assigneeId: 'u-a', reviewerId: 'u-a', at: new Date('2026-06-10T05:00:00Z') },
        { personId: 'u-x', ticketAssigneeId: 'u-x', assigneeId: null, reviewerId: 'u-x', at: new Date('2026-07-10T05:00:00Z') },
        { personId: 'u-x', ticketAssigneeId: 'u-x', assigneeId: 'u-x', reviewerId: 'u-x', at: new Date('2026-07-11T05:00:00Z') },
        { personId: 'u-b', ticketAssigneeId: 'u-b', assigneeId: 'u-b', reviewerId: 'u-m', at: new Date('2026-07-12T05:00:00Z') },
        // Last year: out.
        { personId: 'u-a', ticketAssigneeId: 'u-a', assigneeId: 'u-a', reviewerId: 'u-a', at: new Date('2026-03-31T05:00:00Z') },
      ],
    }));
    expect(built.kpis.selfApprovals).toBe(3);
    expect(built.charts.selfApprovalsByDepartment).toEqual([
      { id: null, name: null, selfApprovals: 2 },
      { id: 'd-a', name: 'Alpha', selfApprovals: 1 },
    ]);
    expect(built.charts.issuesByMonth.find((r) => r.month === '2026-07')!.selfApprovals).toBe(2);
    expect(built.charts.issuesByMonth.find((r) => r.month === '2026-12')!.selfApprovals).toBeNull();
  });

  it('reviews over 2 days: Pending Approval only, from the review start; undated ones are not counted', () => {
    const built = buildDataHealthDashboard(input({
      pendingReviews: [
        { personId: 'u-a', since: ago(48 * HOUR) },
        { personId: 'u-a', since: ago(49 * HOUR) },
        { personId: 'u-b', since: null },
      ],
    }));
    expect(built.kpis.slowReviews).toBe(1);
  });

  it('open issues trend: month ends from the logs, the current month from the KPI rules, later months null', () => {
    const built = buildDataHealthDashboard(input({
      // Running across the end of October for 30 hours by then.
      timers: [{ userId: 'u-a', startedAt: new Date('2026-10-30T18:00:00Z'), endedAt: new Date('2026-11-01T02:00:00Z') }],
      reviewCycles: [
        { start: new Date('2026-10-25T00:00:00Z'), end: null },
        { start: new Date('2026-10-31T00:00:00Z'), end: null }, // 1 day by the month end: not slow
      ],
      pendingReviews: [{ personId: 'u-a', since: new Date('2026-10-25T00:00:00Z') }],
    }));
    const oct = built.charts.openIssuesTrend.find((p) => p.month === '2026-10')!;
    expect(oct).toEqual({ month: '2026-10', longTimers: 1, slowReviews: 1 });
    expect(built.charts.openIssuesTrend.find((p) => p.month === '2026-11')).toEqual({ month: '2026-11', longTimers: 0, slowReviews: 1 });
    expect(built.charts.openIssuesTrend.find((p) => p.month === '2026-12')).toEqual({ month: '2026-12', longTimers: null, slowReviews: null });
    // 2 at the end of October, 1 now: falling, not flagged.
    expect(built.flags.openIssuesTrend).toBe(false);
  });

  it('month-end points use calendar maths: December rolls to January, March of a past year is measured at 1 April 00:00 company time', () => {
    expect(nextMonth('2026-03')).toBe('2026-04');
    expect(nextMonth('2025-12')).toBe('2026-01');
    expect(nextMonth('2026-09')).toBe('2026-10');
    const tva = new TVAService({ get: () => undefined } as any);
    const past = ['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];
    const points = monthEndPoints(past, '2026-03-31', '2026-11-19', (day) => tva.companyInstantAt(day, '00:00') as Date);
    expect(points).toHaveLength(12);
    const at = (m: string) => points.find((p) => p.month === m)!.at;
    expect(at('2026-03')).toEqual(new Date('2026-04-01T00:00:00+05:30'));
    expect(at('2025-12')).toEqual(new Date('2026-01-01T00:00:00+05:30'));
    expect(at('2025-04')).toEqual(new Date('2025-05-01T00:00:00+05:30'));
    // This year: the month holding today is measured now; later months are not reached.
    const now = monthEndPoints(months, '2026-11-19', '2026-11-19', (day) => tva.companyInstantAt(day, '00:00') as Date);
    expect(now.find((p) => p.month === '2026-10')!.at).toEqual(new Date('2026-11-01T00:00:00+05:30'));
    expect(now.find((p) => p.month === '2026-11')!.at).toBe('current');
    expect(now.find((p) => p.month === '2026-12')!.at).toBeNull();
  });

  it('tickets missing fields: the share is sent from the server with one decimal (201 of 2,000 is 10.1%)', () => {
    const openTickets = Array.from({ length: 2000 }, (_, i) => ({
      personId: 'u-a', createdAt: new Date('2026-10-02T05:00:00Z'), missing: i < 201 ? (['ESTIMATE'] as const).slice() : [],
    }));
    const built = buildDataHealthDashboard(input({ openTickets: openTickets as any }));
    expect(built.kpis.ticketsMissingFields).toEqual({ value: 201, of: 2000 });
    expect(built.percents).toEqual({ ticketsMissingFields: 10.1 });
    expect(built.flags.ticketsMissingFields).toBe(true);
    expect(buildDataHealthDashboard(input()).percents).toEqual({ ticketsMissingFields: null });
  });

  it('People Missing Details: a person with no probation status flags it even when few miss details', () => {
    const calm = buildDataHealthDashboard(input({ missingPeople: [{ userId: 'u-a', missing: ['SHIFT'] }] }));
    expect(calm.flags.peopleMissing).toBe(false);
    const gap = buildDataHealthDashboard(input({ missingPeople: [{ userId: 'u-a', missing: ['PROBATION_STATUS'] }] }));
    expect(gap.flags.peopleMissing).toBe(true);
    const signInOff = buildDataHealthDashboard(input({ missingPeople: [{ userId: 'u-a', missing: ['SIGN_IN_OFF_NO_END'] }] }));
    expect(signInOff.flags.peopleMissing).toBe(true);
  });

  it('issues by type: the six KPI counts', () => {
    const built = buildDataHealthDashboard(input({ missingPeople: [{ userId: 'u-a', missing: ['SHIFT'] }] }));
    expect(built.charts.issuesByType).toEqual({
      ticketsMissingFields: 0, selfApprovals: 0, longTimers: 0, slowReviews: 0, peopleMissing: 1, monthsNotClosed: 7,
    });
  });
});

// ── Service: switch, roles, scope and filters ────────────────────────────────

function build(opts: { enabled?: boolean } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ dataHealth: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const where: Record<string, any[]> = {};
  const model = (name: string) => ({
    findMany: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return [];
    }),
    count: jest.fn(async () => 0),
  });
  const names = ['user', 'hierarchyAssignment', 'organizationReportingLine', 'ticket', 'reviewCycleLog', 'ticketTimeLog', 'attendanceMonthClose'];
  const prisma = Object.fromEntries(names.map((n) => [n, model(n)]));
  const service = new DataHealthInsightsService(prisma as any, tva, scopes, availability);
  const controller = new DataHealthInsightsController(service, availability);
  return { controller, prisma: prisma as any, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-9' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

describe('data health dashboard: switch, roles and scope', () => {
  it('404 while the switch is off for every role; nothing is read', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, manager, lead, employee]) {
      await expect(controller.dashboard(user, {})).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.ticket.findMany).not.toHaveBeenCalled();
  });

  it('employee, team lead and manager get 403 (company view only), with any filter; the service refuses them too', async () => {
    const { controller, prisma } = build({ enabled: true });
    for (const user of [employee, lead, manager]) {
      await expect(controller.dashboard(user, { departmentId: 'd-1', personId: 'e-2' })).rejects.toBeInstanceOf(ForbiddenException);
      await expect((controller as any).dataHealth.dashboard(user, {})).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(prisma.ticket.findMany).not.toHaveBeenCalled();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('HR and admin: tickets belong to the assignee, else the creator; timers to their user; everyone non-system', async () => {
    for (const user of [hr, admin]) {
      const { controller, where } = build({ enabled: true });
      const { data, audience } = await controller.dashboard(user, {});
      expect(audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
      const people = { isSystemAccount: false };
      for (const w of where.ticket) {
        expect(w.OR).toEqual([{ assignedToId: { not: null }, assignedTo: people }, { assignedToId: null, createdBy: people }]);
      }
      expect(where.ticketTimeLog[0]).toMatchObject({ user: people, ownerType: 'ASSIGNEE', countsAsWork: true });
      expect(data!.kpis.monthsNotClosed).toEqual({ value: 7, of: 7 });
      expect(data!.filters.years).toEqual(['2026-2027', '2025-2026']);
    }
  });

  it('Department and Person filters only narrow; an admin\'s top-bar department stays applied', async () => {
    const { controller, where } = build({ enabled: true });
    const result = await controller.dashboard(deptAdmin, { departmentId: 'd-1', personId: 'p-1' });
    const dept = { OR: [{ departmentId: 'd-9' }, { managedDepts: { some: { departmentId: 'd-9' } } }, { id: 'a-2' }] };
    const narrowed = { isSystemAccount: false, ...dept, departmentId: 'd-1', id: 'p-1' };
    expect(where.ticketTimeLog[0].user).toEqual(narrowed);
    expect(where.ticket[0].OR[0].assignedTo).toEqual(narrowed);
    expect(where.user).toContainEqual({ ...narrowed, isActive: true });
    // Filter choices come from the whole (unfiltered) scope.
    expect(where.user).toContainEqual({ isSystemAccount: false, ...dept, isActive: true });
    expect(result.data!.filters).toMatchObject({ departmentId: 'd-1', personId: 'p-1' });
  });

  it('"No department" (the shared NO_DEPARTMENT_FILTER) narrows to people with no department, on top of the scope', async () => {
    expect('NO_DEPARTMENT_FILTER' in dataHealthDefinitions).toBe(false);
    const { controller, where } = build({ enabled: true });
    const result = await controller.dashboard(admin, { departmentId: NO_DEPARTMENT_FILTER });
    expect(where.ticketTimeLog[0].user).toEqual({ AND: [{ isSystemAccount: false }, { departmentId: null }] });
    expect(result.data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
    // Under a top-bar department it is added with AND, never merged into the scope's keys.
    const narrowed = build({ enabled: true });
    await narrowed.controller.dashboard(deptAdmin, { departmentId: NO_DEPARTMENT_FILTER });
    const dept = { OR: [{ departmentId: 'd-9' }, { managedDepts: { some: { departmentId: 'd-9' } } }, { id: 'a-2' }] };
    expect(narrowed.where.ticketTimeLog[0].user).toEqual({ AND: [{ isSystemAccount: false, ...dept }, { departmentId: null }] });
  });

  it('self-approvals: only tickets with a review cycle dated in the chosen year are read (review end, else start, else created)', async () => {
    const { controller, where } = build({ enabled: true });
    await controller.dashboard(admin, {});
    const yearStart = new Date('2026-04-01T00:00:00+05:30');
    const untilEnd = new Date('2026-11-20T00:00:00+05:30');
    const inYear = { gte: yearStart, lt: untilEnd };
    const reviewed = where.ticket.find((w) => w.reviewCycles);
    expect(reviewed.reviewCycles).toEqual({
      some: {
        OR: [
          { reviewEndedAt: inYear },
          { reviewEndedAt: null, reviewStartedAt: inYear },
          { reviewEndedAt: null, reviewStartedAt: null, createdAt: inYear },
        ],
      },
    });
  });

  it('a future year is refused', async () => {
    const { controller } = build({ enabled: true });
    await expect(controller.dashboard(admin, { fy: '2030-2031' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
