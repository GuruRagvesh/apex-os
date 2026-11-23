import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { EMPTY_GROUP_LABEL } from '../../src/modules/platform/insights/insights-shared.definitions';
import { LeaveInsightsService } from '../../src/modules/platform/insights/leave/leave-insights.service';
import { LeaveInsightsController } from '../../src/modules/platform/insights/leave/leave-insights.controller';
import { buildLeaveDashboard, type LeaveDashboardInput } from '../../src/modules/platform/insights/leave/leave-dashboard';
import {
  LEAVE_CHART_KEYS,
  LEAVE_DASHBOARD_CHARTS,
  LEAVE_DASHBOARD_NUMBERS,
  LEAVE_FLAG_RULES,
  LEAVE_KPI_KEYS,
  NO_DEPARTMENT_FILTER,
  approvalHours,
  leaveFlags,
  type LeaveFlagInput,
} from '../../src/modules/platform/insights/leave/leave.definitions';

const DEPT: Record<string, { id: string | null; name: string | null }> = {
  a1: { id: 'da', name: 'Alpha' },
  a2: { id: 'da', name: 'Alpha' },
  b1: { id: 'db', name: 'Beta' },
  n1: { id: null, name: null },
  gone: { id: null, name: null },
};

const MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];

function input(over: Partial<LeaveDashboardInput> = {}): LeaveDashboardInput {
  return {
    period: { kind: 'month', key: '2026-11', from: '2026-11-01', to: '2026-11-30', until: '2026-11-18' },
    today: '2026-11-19',
    nextWeek: { from: '2026-11-23', to: '2026-11-29' },
    fy: { label: '2026-2027', from: '2026-04-01', to: '2027-03-31', months: MONTHS },
    days: [
      { userId: 'a1', businessDate: '2026-11-10', paidLeave: 1, unpaidLeave: 0 },
      { userId: 'a2', businessDate: '2026-11-11', paidLeave: 0, unpaidLeave: 1 },
      { userId: 'a2', businessDate: '2026-11-12', paidLeave: 0, unpaidLeave: 0 },
      { userId: 'n1', businessDate: '2026-11-12', paidLeave: 0.5, unpaidLeave: 0 },
      { userId: 'gone', businessDate: '2026-11-03', paidLeave: 0, unpaidLeave: 1 },
      { userId: 'b1', businessDate: '2026-10-05', paidLeave: 1, unpaidLeave: 0 },
    ],
    people: ['a1', 'a2', 'b1', 'n1'].map((id) => ({ id, department: DEPT[id] })),
    departmentOf: (userId) => DEPT[userId] ?? { id: null, name: null },
    onLeaveToday: [{ userId: 'a1', cover: 1 }, { userId: 'n1', cover: 0.5 }],
    offNextWeek: ['b1'],
    pending: [
      { userId: 'a1', waitingFor: 'MANAGER', waitDays: 2 },
      { userId: 'n1', waitingFor: 'HR', waitDays: 1 },
      { userId: 'n1', waitingFor: 'PROOF', waitDays: 0 },
    ],
    approvals: [
      { userId: 'a1', approvedOn: '2026-11-05', hours: 10 },
      { userId: 'n1', approvedOn: '2026-11-15', hours: 20 },
      { userId: 'b1', approvedOn: '2026-10-02', hours: 60 },
    ],
    requests: [
      { kind: 'PLANNED', days: 2 },
      { kind: 'HALF_DAY', days: 0.5 },
      { kind: 'UNPAID', days: 1 },
      { kind: 'EMERGENCY', days: null },
    ],
    ...over,
  };
}

describe('leave Night Blue dashboard: words', () => {
  it('six KPIs and six charts, labels and titles exactly as the spec', () => {
    expect(LEAVE_KPI_KEYS).toHaveLength(6);
    expect(LEAVE_CHART_KEYS).toHaveLength(6);
    expect(LEAVE_DASHBOARD_NUMBERS.map((n) => n.label)).toEqual([
      'On Leave Today', 'Pending Requests', 'Leave Days', 'Unpaid Days', 'Off Next Week', 'Avg Approval Time',
    ]);
    expect(LEAVE_DASHBOARD_NUMBERS.map((n) => n.id)).toEqual([...LEAVE_KPI_KEYS]);
    expect(LEAVE_CHART_KEYS.map((k) => LEAVE_DASHBOARD_CHARTS[k].title)).toEqual([
      'Leave Days by Month',
      'Leave Days by Type',
      'Paid vs Unpaid Leave Days by Department',
      'Leave Days vs Headcount by Department',
      'Approval Time Trend',
      'Pending Requests by Department',
    ]);
  });
});

describe('approval time', () => {
  const sent = new Date('2026-11-10T04:00:00Z');
  it('approvedAt minus createdAt, in hours, for approved requests only', () => {
    expect(approvalHours({ status: 'APPROVED', createdAt: sent, approvedAt: new Date('2026-11-11T10:00:00Z') })).toBe(30);
    expect(approvalHours({ status: 'APPROVED', createdAt: sent, approvedAt: null })).toBeNull();
    expect(approvalHours({ status: 'REJECTED', createdAt: sent, approvedAt: new Date('2026-11-11T10:00:00Z') })).toBeNull();
    expect(approvalHours({ status: 'APPROVED', createdAt: sent, approvedAt: new Date('2026-11-10T03:00:00Z') })).toBe(0);
  });
});

describe('leave flag rules: every boundary', () => {
  const quiet: LeaveFlagInput = {
    onLeaveToday: 0,
    offNextWeek: 0,
    headcount: 10,
    pendingOldestWaitDays: null,
    leaveDays: null,
    unpaidDays: null,
    avgApprovalHours: null,
    departments: null,
    trendHours: [],
    pendingByDepartment: [],
  };
  const r = LEAVE_FLAG_RULES;

  it('nothing known is never flagged', () => {
    expect(Object.values(leaveFlags(quiet)).every((f) => f === false)).toBe(true);
    expect(Object.keys(leaveFlags(quiet)).sort()).toEqual([...LEAVE_KPI_KEYS, ...LEAVE_CHART_KEYS].sort());
  });

  it('On Leave Today: exactly 20% of headcount is not flagged, just over is', () => {
    expect(leaveFlags({ ...quiet, onLeaveToday: 2 }).onLeaveToday).toBe(false);
    expect(leaveFlags({ ...quiet, onLeaveToday: 2.5 }).onLeaveToday).toBe(true);
    expect(leaveFlags({ ...quiet, onLeaveToday: 1, headcount: 0 }).onLeaveToday).toBe(false);
    expect(r.onLeaveTodayAboveShare).toBe(0.2);
  });

  it('Off Next Week: exactly 20% is not flagged, just over is', () => {
    expect(leaveFlags({ ...quiet, offNextWeek: 2 }).offNextWeek).toBe(false);
    expect(leaveFlags({ ...quiet, offNextWeek: 3 }).offNextWeek).toBe(true);
  });

  it('Pending Requests: oldest wait of exactly 3 days is not flagged, 4 is', () => {
    expect(leaveFlags({ ...quiet, pendingOldestWaitDays: 3 }).pendingRequests).toBe(false);
    expect(leaveFlags({ ...quiet, pendingOldestWaitDays: 4 }).pendingRequests).toBe(true);
  });

  it('Unpaid Days: exactly 25% of paid plus unpaid is not flagged, just over is', () => {
    expect(leaveFlags({ ...quiet, leaveDays: 3, unpaidDays: 1 }).unpaidDays).toBe(false);
    expect(leaveFlags({ ...quiet, leaveDays: 2.5, unpaidDays: 1 }).unpaidDays).toBe(true);
    expect(leaveFlags({ ...quiet, leaveDays: null, unpaidDays: 1 }).unpaidDays).toBe(false);
    expect(leaveFlags({ ...quiet, leaveDays: 0, unpaidDays: 0 }).unpaidDays).toBe(false);
  });

  it('Avg Approval Time: exactly 48 hours is not flagged, just over is', () => {
    expect(leaveFlags({ ...quiet, avgApprovalHours: 48 }).avgApprovalTime).toBe(false);
    expect(leaveFlags({ ...quiet, avgApprovalHours: 48.1 }).avgApprovalTime).toBe(true);
  });

  it('Paid vs Unpaid by Department: a department at exactly 25% unpaid is not flagged, just over is', () => {
    expect(leaveFlags({ ...quiet, departments: [{ paid: 3, unpaid: 1 }] }).paidVsUnpaidByDepartment).toBe(false);
    expect(leaveFlags({ ...quiet, departments: [{ paid: 3, unpaid: 1 }, { paid: 2.5, unpaid: 1 }] }).paidVsUnpaidByDepartment).toBe(true);
  });

  it('Approval Time Trend: the latest month with approvals decides; exactly 48 is not flagged', () => {
    expect(leaveFlags({ ...quiet, trendHours: [80, 48, null] }).approvalTimeTrend).toBe(false);
    expect(leaveFlags({ ...quiet, trendHours: [10, 48.5, null, null] }).approvalTimeTrend).toBe(true);
  });

  it('Pending by Department: a department waiting exactly 3 days is not flagged, 4 is', () => {
    expect(leaveFlags({ ...quiet, pendingByDepartment: [{ oldestWaitDays: 3 }, { oldestWaitDays: null }] }).pendingByDepartment).toBe(false);
    expect(leaveFlags({ ...quiet, pendingByDepartment: [{ oldestWaitDays: 4 }] }).pendingByDepartment).toBe(true);
  });
});

describe('buildLeaveDashboard', () => {
  it('the six KPIs', () => {
    const built = buildLeaveDashboard(input());
    expect(built.kpis).toEqual({
      onLeaveToday: { value: 1.5, headcount: 4 },
      pendingRequests: { value: 3, oldestWaitDays: 2, manager: 1, hr: 1, proof: 1 },
      leaveDays: 1.5, // a1 1 + n1 0.5 (Oct row is outside the period)
      unpaidDays: 2, // a2 1 + gone 1
      offNextWeek: { value: 1, headcount: 4 },
      avgApprovalTime: { hours: 15, approvals: 2 }, // Nov approvals only
    });
  });

  it('charts 1 and 5 cover the whole year by month; months with nothing are null', () => {
    const built = buildLeaveDashboard(input());
    const byMonth = Object.fromEntries(built.charts.byMonth!.map((m) => [m.month, [m.paid, m.unpaid]]));
    expect(byMonth['2026-10']).toEqual([1, 0]);
    expect(byMonth['2026-11']).toEqual([1.5, 2]);
    expect(byMonth['2026-12']).toEqual([null, null]);
    const trend = Object.fromEntries(built.charts.approvalTimeTrend.map((m) => [m.month, [m.avgHours, m.approvals]]));
    expect(trend['2026-10']).toEqual([60, 1]);
    expect(trend['2026-11']).toEqual([15, 2]);
    expect(trend['2026-12']).toEqual([null, 0]);
  });

  it('chart 2: measured days per kind; an unmeasured request is counted, not guessed', () => {
    const { byType } = buildLeaveDashboard(input()).charts;
    expect(byType.slices.map((s) => [s.label, s.days])).toEqual([
      ['Planned leave', 2],
      ['Emergency leave', 0],
      ['Half days', 0.5],
      ['Comp off used', 0],
      ['Unpaid leave', 1],
    ]);
    expect(byType.unmeasured).toBe(1);
  });

  it('empty groups: "No department" appears in every department chart, last, and the groups add up to the KPI', () => {
    const built = buildLeaveDashboard(input());
    const none = EMPTY_GROUP_LABEL.department;
    expect(built.charts.paidVsUnpaidByDepartment).toEqual([
      { id: 'da', label: 'Alpha', paid: 1, unpaid: 1 },
      { id: null, label: none, paid: 0.5, unpaid: 1 }, // n1 and someone who has left with no department
    ]);
    const paid = built.charts.paidVsUnpaidByDepartment!.reduce((t, d) => t + d.paid, 0);
    const unpaid = built.charts.paidVsUnpaidByDepartment!.reduce((t, d) => t + d.unpaid, 0);
    expect([paid, unpaid]).toEqual([built.kpis.leaveDays, built.kpis.unpaidDays]);

    expect(built.charts.leaveVsHeadcount).toEqual([
      { id: 'da', label: 'Alpha', leaveDays: 2, headcount: 2 },
      { id: 'db', label: 'Beta', leaveDays: 0, headcount: 1 },
      { id: null, label: none, leaveDays: 1.5, headcount: 1 },
    ]);
    expect(built.charts.leaveVsHeadcount.reduce((t, d) => t + d.headcount, 0)).toBe(built.kpis.onLeaveToday.headcount);

    expect(built.charts.pendingByDepartment).toEqual([
      { id: 'da', label: 'Alpha', manager: 1, hr: 0, proof: 0, oldestWaitDays: 2 },
      { id: null, label: none, manager: 0, hr: 1, proof: 1, oldestWaitDays: 1 },
    ]);
    const pending = built.charts.pendingByDepartment.reduce((t, d) => t + d.manager + d.hr + d.proof, 0);
    expect(pending).toBe(built.kpis.pendingRequests.value);
  });

  it('day records not official: the day-record numbers are null, the rest still count', () => {
    const built = buildLeaveDashboard(input({ days: null }));
    expect(built.kpis.leaveDays).toBeNull();
    expect(built.kpis.unpaidDays).toBeNull();
    expect(built.charts.byMonth).toBeNull();
    expect(built.charts.paidVsUnpaidByDepartment).toBeNull();
    expect(built.charts.leaveVsHeadcount.every((d) => d.leaveDays === null)).toBe(true);
    expect(built.kpis.pendingRequests.value).toBe(3);
  });

  it('no day record in the period: Leave Days and Unpaid Days are null, never 0', () => {
    const built = buildLeaveDashboard(input({ period: { kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', until: '2026-11-18' } }));
    expect(built.kpis.leaveDays).toBeNull();
    expect(built.kpis.unpaidDays).toBeNull();
  });

  it('flags are decided here from the rules', () => {
    const built = buildLeaveDashboard(input());
    expect(built.flags.unpaidDays).toBe(true); // 2 of 3.5
    expect(built.flags.onLeaveToday).toBe(true); // 1.5 of 4
    expect(built.flags.pendingRequests).toBe(false); // oldest 2 days
    expect(built.flags.paidVsUnpaidByDepartment).toBe(true);
  });
});

// ── Service and controller: switch, roles and scope ─────────────────────────

function build(opts: { enabled?: boolean } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ leave: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-11-19T06:00:00.000Z'));
  const where: Record<string, any[]> = {};
  const model = (name: string) => ({
    findMany: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return [];
    }),
  });
  const prisma = {
    leaveRequest: model('leaveRequest'),
    leaveEvidence: model('leaveEvidence'),
    user: model('user'),
    dailyAttendance: model('dailyAttendance'),
  };
  const leaveBalance = { getLeaveBalance: jest.fn(), getDurationForRequest: jest.fn() };
  const service = new LeaveInsightsService(prisma as any, tva, scopes, availability, leaveBalance as any, { listVersions: jest.fn() } as any);
  const controller = new LeaveInsightsController(service, availability);
  return { controller, prisma, where, leaveBalance };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };

describe('leave dashboard endpoint: switch, roles and scope', () => {
  it('404 while the switch is off; 403 for an employee when it is on, whatever filter they send', async () => {
    const off = build();
    await expect(off.controller.dashboard(admin, {})).rejects.toBeInstanceOf(NotFoundException);
    const on = build({ enabled: true });
    await expect(on.controller.dashboard(employee, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(on.controller.dashboard(employee, { personId: 'e-2' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(on.prisma.leaveRequest.findMany).not.toHaveBeenCalled();
  });

  it('a team lead: every read is limited to their people; a Person filter outside the team leaves nobody', async () => {
    const { controller, where } = build({ enabled: true });
    await controller.dashboard(lead, { personId: 'x-9' });
    for (const w of [...where.leaveRequest, ...where.dailyAttendance]) expect(w.userId).toEqual({ in: [] });
    // the filter choices use the whole team; the headcount uses the narrowed one
    expect(where.user.map((w) => w.id)).toEqual(expect.arrayContaining([{ in: [] }, { in: ['e-1', 'e-2'] }]));
  });

  it('"No department" narrows every read to people with no department', async () => {
    const { controller, where } = build({ enabled: true });
    const { data } = await controller.dashboard(admin, { departmentId: NO_DEPARTMENT_FILTER });
    for (const w of [...where.leaveRequest, ...where.dailyAttendance]) expect(w.user).toEqual({ isSystemAccount: false, departmentId: null });
    expect(where.user).toContainEqual({ isSystemAccount: false, departmentId: null, isActive: true });
    expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
  });

  it('with nothing stored: request counts are 0, day-record numbers are "—", periods in company time', async () => {
    const { controller } = build({ enabled: true });
    const { data } = await controller.dashboard(admin, {});
    expect(data!.period).toEqual({ kind: 'month', key: '2026-11', from: '2026-11-01', to: '2026-11-30', until: '2026-11-18' });
    expect(data!.nextWeek).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(data!.fy).toEqual({ label: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
    expect(data!.kpis.leaveDays).toBeNull();
    expect(data!.kpis.pendingRequests.value).toBe(0);
    expect(data!.kpis.avgApprovalTime).toEqual({ hours: null, approvals: 0 });
    const week = await controller.dashboard(admin, { period: 'week' });
    expect(week.data!.period).toEqual({ kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', until: '2026-11-18' });
  });

  it('refuses a future period', async () => {
    const { controller } = build({ enabled: true });
    await expect(controller.dashboard(admin, { period: 'month', month: '2026-12' })).rejects.toThrow('future');
    await expect(controller.dashboard(admin, { period: 'week', date: '2026-11-25' })).rejects.toThrow('future');
  });

  it('never calls getLeaveBalance', async () => {
    const { controller, leaveBalance } = build({ enabled: true });
    await controller.dashboard(admin, {});
    expect(leaveBalance.getLeaveBalance).not.toHaveBeenCalled();
  });
});
