/**
 * Dashboard 09 (Business Overview) in the Night Blue layout: the pure payload
 * builder, every flag rule boundary, "No project" / "No department" groups and
 * the "No department" filter value. Names are invented.
 */
import { buildCompanyDashboard, type CompanyDashboardInput, type HoursLog, type ReviewTicket } from '../../src/modules/platform/insights/company/company-dashboard';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { mayRead } from '../../src/modules/platform/insights/insights-dashboards';
import { CompanyInsightsController } from '../../src/modules/platform/insights/company/company-insights.controller';
import {
  COMPANY_CHART_KEYS,
  COMPANY_FLAG_RULES,
  COMPANY_KPI_KEYS,
  DASHBOARD_CHARTS,
  DASHBOARD_NUMBERS,
  NOT_AVAILABLE,
  companyFlags,
  isOverWait,
  isPendingApproval,
  latestCycles,
  waitingSince,
} from '../../src/modules/platform/insights/company/company.definitions';
import { LONG_RUNNING_TIMER_HOURS } from '../../src/modules/platform/insights/insights-shared.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const elapsedSeconds = (start: Date) => Math.max(0, Math.floor((NOW.getTime() - start.getTime()) / 1000));

const P1 = { id: 'p1', name: 'Project Lark' };
const A = { id: 'da', name: 'Alpha' };
const B = { id: 'db', name: 'Beta' };
const NONE = { id: null, name: null };

const closed = (seconds: number, project: HoursLog['project']): HoursLog => ({
  startedAt: ago(30 * HOUR),
  endedAt: ago(29 * HOUR),
  durationSeconds: seconds,
  project,
});
const running = (startedAgoMs: number, project: HoursLog['project'] = null): HoursLog => ({
  startedAt: ago(startedAgoMs),
  endedAt: null,
  durationSeconds: null,
  project,
});
const review = (department: ReviewTicket['department'], waitedMs: number, latestCycle: ReviewTicket['latestCycle'] = null): ReviewTicket => ({
  status: 'REVIEW',
  reviewStartedAt: null,
  submittedAt: ago(waitedMs),
  latestCycle,
  department,
});

function input(over: Partial<CompanyDashboardInput> = {}): CompanyDashboardInput {
  return {
    period: { kind: 'month', key: '2026-11', from: '2026-11-01', to: '2026-11-30', until: '2026-11-19' },
    now: NOW,
    today: '2026-11-19',
    elapsedSeconds,
    projects: [],
    logs: [],
    reviewTickets: [],
    ...over,
  };
}

describe('Business Overview definitions', () => {
  it('six KPIs and six charts, each with a short label and an info line', () => {
    expect(COMPANY_KPI_KEYS).toHaveLength(6);
    expect(COMPANY_CHART_KEYS).toHaveLength(6);
    expect(DASHBOARD_NUMBERS.map((n) => n.id)).toEqual([...COMPANY_KPI_KEYS]);
    expect(DASHBOARD_NUMBERS.map((n) => n.label)).toEqual(['Businesses', 'Active Accounts', 'Active Projects', 'Total Hours', 'Outputs Delivered', 'Pending Approval']);
    expect(DASHBOARD_CHARTS.map((c) => c.id)).toEqual([...COMPANY_CHART_KEYS]);
    expect(DASHBOARD_CHARTS.map((c) => c.title)).toEqual([
      'Hours by Month and Business',
      'Hours by Business',
      'Hours by Department and Business',
      'Hours vs Outputs by Department',
      'Outputs Trend by Business',
      'Pending Approval by Department',
    ]);
    for (const d of [...DASHBOARD_NUMBERS, ...DASHBOARD_CHARTS]) expect(d.info.length).toBeGreaterThan(0);
  });

  it('Businesses, Accounts and outputs are not available, with the missing model named', () => {
    expect(Object.keys(NOT_AVAILABLE).sort()).toEqual(
      ['businesses', 'activeAccounts', 'outputsDelivered', 'hoursByMonthAndBusiness', 'hoursByBusiness', 'hoursByDepartmentAndBusiness', 'hoursVsOutputsByDepartment', 'outputsTrendByBusiness'].sort(),
    );
    for (const text of Object.values(NOT_AVAILABLE)) expect(text).toMatch(/^needs /);
  });
});

describe('Business Overview payload', () => {
  it('KPIs: not-available ones are null; Active Projects counts running projects only', () => {
    const built = buildCompanyDashboard(
      input({
        projects: [
          { status: 'ACTIVE', startDate: null, endDate: null },
          { status: 'ACTIVE', startDate: new Date('2026-11-19T00:00:00Z'), endDate: null }, // starts today: running
          { status: 'ACTIVE', startDate: new Date('2026-12-01T00:00:00Z'), endDate: null }, // not started yet
          { status: 'ON_HOLD', startDate: null, endDate: null },
        ],
      }),
    );
    expect(Object.keys(built.kpis)).toEqual([...COMPANY_KPI_KEYS]);
    expect(built.kpis.businesses).toBeNull();
    expect(built.kpis.activeAccounts).toBeNull();
    expect(built.kpis.outputsDelivered).toBeNull();
    expect(built.kpis.activeProjects).toBe(2);
    expect(built.notAvailable).toEqual(NOT_AVAILABLE);
  });

  it('Total Hours: closed rows count their duration, a running row counts to now; "No project" is its own group and the groups add up', () => {
    const built = buildCompanyDashboard(input({ logs: [closed(3600, P1), closed(1800, null), running(2 * HOUR, null), running(HOUR, P1)] }));
    expect(built.kpis.totalHours.seconds).toBe(3600 + 1800 + 7200 + 3600);
    expect(built.hoursByProject).toEqual([
      { id: null, name: null, seconds: 9000 },
      { id: 'p1', name: 'Project Lark', seconds: 7200 },
    ]);
    expect(built.hoursByProject.reduce((n, r) => n + r.seconds, 0)).toBe(built.kpis.totalHours.seconds);
  });

  it('Pending Approval: "No department" is its own group, and the groups add up to the KPI', () => {
    const built = buildCompanyDashboard(
      input({ reviewTickets: [review(A, HOUR), review(NONE, HOUR), review(NONE, 3 * 24 * HOUR), review(B, HOUR)] }),
    );
    expect(built.kpis.pendingApproval).toEqual({ value: 4, overWait: 1 });
    const none = built.charts.pendingByDepartment.find((d) => d.id == null);
    expect(none).toEqual({ id: null, name: null, waiting: 1, overWait: 1 });
    expect(built.charts.pendingByDepartment.reduce((n, d) => n + d.waiting + d.overWait, 0)).toBe(4);
    expect(built.charts.pendingByDepartment[0].id).toBeNull(); // most waiting first
  });

  it('a ticket in review whose latest review is finished is not pending; one sent back and resubmitted is', () => {
    const decided = review(A, HOUR, { cycleNo: 2, decision: 'APPROVED', reviewStartedAt: ago(HOUR) });
    const resubmitted = review(A, HOUR, { cycleNo: 2, decision: null, reviewStartedAt: ago(HOUR) });
    const built = buildCompanyDashboard(input({ reviewTickets: [decided, resubmitted, { ...review(A, HOUR), status: 'IN_PROGRESS' }] }));
    expect(built.kpis.pendingApproval.value).toBe(1);
  });
});

describe('Pending Approval rules', () => {
  it('REVIEW with no cycle, or a latest cycle with no decision', () => {
    expect(isPendingApproval('REVIEW', null)).toBe(true);
    expect(isPendingApproval('REVIEW', { cycleNo: 1, decision: null, reviewStartedAt: null })).toBe(true);
    expect(isPendingApproval('REVIEW', { cycleNo: 1, decision: 'REWORK', reviewStartedAt: null })).toBe(false);
    expect(isPendingApproval('DONE', null)).toBe(false);
  });

  it('only the latest cycle counts', () => {
    const latest = latestCycles([
      { ticketId: 't', cycleNo: 1, decision: 'REWORK', reviewStartedAt: null },
      { ticketId: 't', cycleNo: 2, decision: null, reviewStartedAt: null },
    ]);
    expect(latest.get('t')?.cycleNo).toBe(2);
  });

  it('waiting since: latest cycle start, else the ticket review start, else submit time', () => {
    const t = { reviewStartedAt: ago(2 * HOUR), submittedAt: ago(3 * HOUR) };
    expect(waitingSince({ cycleNo: 1, decision: null, reviewStartedAt: ago(HOUR) }, t)).toEqual(ago(HOUR));
    expect(waitingSince(null, t)).toEqual(ago(2 * HOUR));
    expect(waitingSince(null, { reviewStartedAt: null, submittedAt: ago(3 * HOUR) })).toEqual(ago(3 * HOUR));
    expect(waitingSince(null, { reviewStartedAt: null, submittedAt: null })).toBeNull();
  });
});

describe('flag rules (proposed thresholds)', () => {
  const days = COMPANY_FLAG_RULES.reviewWaitDays;

  it('Pending Approval: exactly 2 days is not flagged, just over is', () => {
    expect(days).toBe(2);
    expect(isOverWait(ago(days * 24 * HOUR), NOW)).toBe(false);
    expect(isOverWait(ago(days * 24 * HOUR + 1), NOW)).toBe(true);
    expect(isOverWait(null, NOW)).toBe(false);
    const at = buildCompanyDashboard(input({ reviewTickets: [review(A, days * 24 * HOUR)] }));
    expect(at.flags.pendingApproval).toBe(false);
    expect(at.flags.pendingByDepartment).toBe(false);
    const over = buildCompanyDashboard(input({ reviewTickets: [review(A, days * 24 * HOUR + 1000)] }));
    expect(over.flags.pendingApproval).toBe(true);
    expect(over.flags.pendingByDepartment).toBe(true);
  });

  it(`Total Hours: a running timer of exactly ${LONG_RUNNING_TIMER_HOURS}h is not long-running, just over is`, () => {
    expect(LONG_RUNNING_TIMER_HOURS).toBe(10);
    const at = buildCompanyDashboard(input({ logs: [running(10 * HOUR)] }));
    expect(at.kpis.totalHours.longRunningTimers).toBe(0);
    expect(at.kpis.totalHours.subLabel).toBeNull();
    expect(at.flags.totalHours).toBe(false);
    const over = buildCompanyDashboard(input({ logs: [running(10 * HOUR + 1000)] }));
    expect(over.kpis.totalHours.longRunningTimers).toBe(1);
    expect(over.kpis.totalHours.subLabel).toBe('includes 1 long-running timer');
    expect(over.flags.totalHours).toBe(true);
    // A closed row longer than 10 hours is not a running timer.
    expect(buildCompanyDashboard(input({ logs: [closed(12 * 3600, null)] })).flags.totalHours).toBe(false);
    const two = buildCompanyDashboard(input({ logs: [running(11 * HOUR), running(20 * HOUR, P1)] }));
    expect(two.kpis.totalHours.subLabel).toBe('includes 2 long-running timers');
  });

  it('not-available parts and Active Projects are never flagged', () => {
    const flags = companyFlags({ longRunningTimers: 3, pendingOverWait: 3, pendingByDepartment: [{ overWait: 3 }] });
    expect(Object.keys(flags).sort()).toEqual([...COMPANY_KPI_KEYS, ...COMPANY_CHART_KEYS].sort());
    for (const key of [...Object.keys(NOT_AVAILABLE), 'activeProjects']) expect(flags[key as keyof typeof flags]).toBe(false);
  });
});

describe('Business Overview controller (ported from the old overview route)', () => {
  const ADMIN = { id: 'u-adm', role: { name: 'ADMIN' }, departmentId: null };
  const HR = { id: 'u-hr', role: { name: 'EMPLOYEE' }, isHR: true };
  const LEAD = { id: 'u-lead', role: { name: 'TEAM_LEAD' } };
  const availability = (switches: Record<string, boolean>) =>
    new InsightsAvailabilityService({ get: async () => switches } as any, { mode: async () => ({ mode: 'OFFICIAL' }) } as any);
  const service = { dashboard: async () => ({ data: {} }) } as any;

  it('404 while the switch is off, 403 for HR and team leads, answers admins', async () => {
    expect(mayRead(ADMIN, 'company')).toBe(true);
    expect(mayRead({ role: 'SUPER_ADMIN' }, 'company')).toBe(true);
    expect(mayRead(HR, 'company')).toBe(false);
    expect(mayRead(LEAD, 'company')).toBe(false);
    await expect(new CompanyInsightsController(service, availability({})).dashboard(ADMIN, {} as any)).rejects.toBeInstanceOf(NotFoundException);
    // Other dashboards' switches on, company off: still 404.
    await expect(new CompanyInsightsController(service, availability({ attendance: true, leave: true })).dashboard(ADMIN, {} as any)).rejects.toBeInstanceOf(NotFoundException);
    const on = new CompanyInsightsController(service, availability({ company: true }));
    await expect(on.dashboard(HR, {} as any)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(on.dashboard(ADMIN, {} as any)).resolves.toHaveProperty('data');
  });

  it('the old overview route is gone', () => {
    expect((CompanyInsightsController.prototype as any).overview).toBeUndefined();
  });
});
