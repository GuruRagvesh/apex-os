import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { PeopleInsightsService } from '../../src/modules/platform/insights/people/people-insights.service';
import { PeopleInsightsController } from '../../src/modules/platform/insights/people/people-insights.controller';
import { buildPeopleDashboard, leftUpTo, type DashboardPerson, type PeopleDashboardInput } from '../../src/modules/platform/insights/people/people-dashboard';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import {
  PEOPLE_DASHBOARD_WORDS,
  PEOPLE_FLAG_RULES,
  peopleFlags,
  spansOf,
  type PeopleFlagInput,
} from '../../src/modules/platform/insights/people/people.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const TODAY = '2026-11-19';
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);

const DA = { id: 'd-a', name: 'Alpha' };
const DB = { id: 'd-b', name: 'Beta' };

function person(id: string, over: Partial<DashboardPerson> & { periods?: Array<[string, string | null, string | null]> } = {}): DashboardPerson {
  const employmentPeriods = (over.periods ?? [['2024-01-01', null, 'CONFIRMED']]).map(([s, e, p]) => ({ startDate: d(s), endDate: e ? d(e) : null, probationStatus: p }));
  return {
    id,
    isActive: over.isActive ?? true,
    department: over.department === undefined ? DA : over.department,
    employmentType: over.employmentType === undefined ? 'Full-time' : over.employmentType,
    employmentPeriods,
    spans: spansOf({ joiningDate: null, lastWorkingDate: null, employmentPeriods })!,
  };
}

const MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
const YEAR = { label: '2026-2027', from: '2026-04-01', to: '2027-03-31', months: MONTHS.map((month) => ({ month, from: `${month}-01`, to: lastDay(month) })) };

function input(people: DashboardPerson[], over: Partial<PeopleDashboardInput> = {}): PeopleDashboardInput {
  return { kind: 'month', key: '2026-11', from: '2026-11-01', to: '2026-11-30', until: TODAY, today: TODAY, year: YEAR, people, leftOutNoDates: 0, exits: [], ...over };
}

describe('people dashboard: the six KPIs', () => {
  const people = [
    person('ada'),
    person('ben', { periods: [['2026-11-03', null, 'PROBATION']] }), // joined this month
    person('cal', { periods: [['2025-01-01', '2026-11-10', 'CONFIRMED']], isActive: false }), // left this month
    person('dia', { periods: [['2025-01-01', TODAY, 'CONFIRMED']] }), // last day today: still here, not "left"
    person('eve', { periods: [['2025-01-01', null, null]], department: null, employmentType: null }), // no department, no type, probation not recorded
    person('fin', { periods: [['2023-01-01', null, 'CONFIRMED']], isActive: false }), // sign-in off, no end date: left out
  ];

  it('counts headcount, joined, left, probation and notice for a month reaching today', () => {
    const out = buildPeopleDashboard(input(people, { leftOutNoDates: 2, exits: [{ userId: 'dia', state: 'NOTICE_RUNNING', lastWorkingDay: d(TODAY) }, { userId: 'cal', state: 'WITHDRAWN', lastWorkingDay: d('2026-12-01') }] }));
    expect(out.reachesToday).toBe(true);
    expect(out.kpis).toEqual({
      headcount: { value: 4, leftOutNoDates: 2, leftOutSignInOff: 1 },
      joined: 1,
      left: 1,
      onProbation: { value: 1, notRecorded: 1 },
      servingNotice: 1,
      servingNoticePercent: 25, // 1 of 4, worked out on the server
      peopleOnThreePlusAccounts: null,
    });
    expect(out.charts.accountsVsHoursByPerson).toBeNull();
    expect(out.charts.probationEndingByDepartment).toBeNull();
    expect(Object.keys(out.notAvailable).sort()).toEqual(['accountsVsHoursByPerson', 'peopleOnThreePlusAccounts', 'probationEndingByDepartment']);
  });

  it('a past period counts to its last day, which is included in "left"; today-only items are null', () => {
    const october = buildPeopleDashboard(input([person('gus', { periods: [['2025-01-01', '2026-10-31', 'CONFIRMED']] }), person('hal', { periods: [['2026-10-20', null, 'PROBATION']] })], {
      key: '2026-10', from: '2026-10-01', to: '2026-10-31', until: '2026-10-31',
    }));
    expect(october.reachesToday).toBe(false);
    expect(october.kpis).toEqual({ headcount: { value: 2, leftOutNoDates: 0, leftOutSignInOff: 0 }, joined: 1, left: 1, onProbation: null, servingNotice: null, servingNoticePercent: null, peopleOnThreePlusAccounts: null });
    expect(october.charts.headcountByDepartment).toBeNull();
    expect(october.charts.staffTypeByDepartment).toBeNull();
    // November is after the last day counted: empty, never 0.
    expect(october.charts.headcountTrend.rows[7]).toEqual({ month: '2026-11', countedOn: null, people: null });
    expect(october.charts.joinersLeaversByMonth.rows[6]).toEqual({ month: '2026-10', joined: 1, left: 1 });
    // The year's span goes to the screen as sent (formatYearSpan reads its months off from/to).
    expect(october.charts.joinersLeaversByMonth.year).toEqual({ label: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
  });

  it('Serving Notice percent: one decimal, the same share the flag rule reads (201 of 2,000 is 10.1)', () => {
    const many = Array.from({ length: 3 }, (_, i) => person(`p${i}`));
    const out = buildPeopleDashboard(input(many, { exits: [{ userId: 'p0', state: 'NOTICE_RUNNING', lastWorkingDay: d('2026-12-01') }] }));
    expect(out.kpis.servingNoticePercent).toBe(33.3);
    expect(buildPeopleDashboard(input([])).kpis.servingNoticePercent).toBeNull(); // nobody counted
  });

  it('"left" stops the day before today, and includes a past last day', () => {
    expect(leftUpTo(TODAY, TODAY)).toBe('2026-11-18');
    expect(leftUpTo('2026-10-31', TODAY)).toBe('2026-10-31');
  });
});

describe('people dashboard: empty groups ("No department", "No type")', () => {
  const people = [
    person('a1'),
    person('a2', { employmentType: ' full-time ' }),
    person('a3', { employmentType: 'Contract' }),
    person('b1', { department: DB, employmentType: null }),
    person('n1', { department: null }),
    person('n2', { department: null, employmentType: '' }),
  ];
  const out = buildPeopleDashboard(input(people));

  it('people with no department form their own group, last; the groups add up to the headcount', () => {
    const byDept = out.charts.headcountByDepartment!;
    expect(byDept.rows).toEqual([
      { id: 'd-a', label: 'Alpha', people: 3 },
      { id: 'd-b', label: 'Beta', people: 1 },
      { id: NO_DEPARTMENT_FILTER, label: 'No department', people: 2 },
    ]);
    expect(byDept.total).toBe(6);
    expect(byDept.rows.reduce((n, r) => n + r.people, 0)).toBe(out.kpis.headcount.value);
  });

  it('people with no employment type form "No type", last; spellings are one type; every department adds up', () => {
    const staff = out.charts.staffTypeByDepartment!;
    expect(staff.types).toEqual([
      { key: 't0', label: 'Contract', people: 1 },
      { key: 't1', label: 'Full-time', people: 3 },
      { key: 't2', label: 'No type', people: 2 },
    ]);
    expect(staff.rows.map((r) => [r.label, r.total, r.byType])).toEqual([
      ['Alpha', 3, { t0: 1, t1: 2, t2: 0 }],
      ['Beta', 1, { t0: 0, t1: 0, t2: 1 }],
      ['No department', 2, { t0: 0, t1: 1, t2: 1 }],
    ]);
    for (const r of staff.rows) expect(Object.values(r.byType).reduce((n, v) => n + v, 0)).toBe(r.total);
    expect(staff.types.reduce((n, t) => n + t.people, 0)).toBe(out.kpis.headcount.value);
  });

  it('flags both charts when an empty group has people', () => {
    expect(out.flags.headcountByDepartment).toBe(true);
    expect(out.flags.staffTypeByDepartment).toBe(true);
    const clean = buildPeopleDashboard(input([person('a1'), person('b1', { department: DB })]));
    expect(clean.flags.headcountByDepartment).toBe(false);
    expect(clean.flags.staffTypeByDepartment).toBe(false);
  });
});

describe('people dashboard: flag rules (proposed) at their boundaries', () => {
  const base: PeopleFlagInput = { headcount: 100, leftOut: 0, joined: 3, left: 3, servingNotice: 5, probationNotRecorded: 0, noDepartment: 0, noType: 0, trend: [100, 100] };
  const flags = (over: Partial<PeopleFlagInput>) => peopleFlags({ ...base, ...over });

  it('nothing is flagged on a calm month', () => {
    expect(Object.values(flags({})).some(Boolean)).toBe(false);
  });

  it('headcount: flagged when anyone is left out', () => {
    expect(flags({ leftOut: 0 }).headcount).toBe(false);
    expect(flags({ leftOut: 1 }).headcount).toBe(true);
  });

  it('left: flagged only when more left than joined', () => {
    expect(flags({ joined: 3, left: 3 }).left).toBe(false);
    expect(flags({ joined: 3, left: 4 }).left).toBe(true);
  });

  it('serving notice: exactly 5% of headcount is not flagged, over it is; unknown is never flagged', () => {
    expect(PEOPLE_FLAG_RULES.servingNoticeAboveShare).toBe(0.05);
    expect(flags({ servingNotice: 5 }).servingNotice).toBe(false);
    expect(flags({ servingNotice: 6 }).servingNotice).toBe(true);
    expect(flags({ servingNotice: null }).servingNotice).toBe(false);
    expect(flags({ headcount: 0, servingNotice: 1 }).servingNotice).toBe(false);
  });

  it('on probation: flagged when anyone counted has no probation status', () => {
    expect(flags({ probationNotRecorded: 1 }).onProbation).toBe(true);
    expect(flags({ probationNotRecorded: null }).onProbation).toBe(false);
  });

  it('headcount trend: a drop of exactly 5% is not flagged, more is; months ahead are skipped', () => {
    expect(flags({ trend: [100, 95, null, null] }).headcountTrend).toBe(false);
    expect(flags({ trend: [100, 94, null, null] }).headcountTrend).toBe(true);
    expect(flags({ trend: [94, 100] }).headcountTrend).toBe(false);
    expect(flags({ trend: [100] }).headcountTrend).toBe(false);
  });

  it('not-available cards are never flagged', () => {
    const all = flags({ leftOut: 9, left: 99, servingNotice: 99, probationNotRecorded: 9, noDepartment: 9, noType: 9, trend: [100, 1] });
    expect(all.peopleOnThreePlusAccounts || all.accountsVsHoursByPerson || all.probationEndingByDepartment).toBe(false);
  });

  it('labels are exactly the spec labels', () => {
    expect(Object.values(PEOPLE_DASHBOARD_WORDS).map((w) => w.label)).toEqual([
      'Headcount', 'Joined', 'Left', 'On Probation', 'Serving Notice', 'People on 3+ Accounts',
      'Joiners and Leavers by Month', 'Headcount by Department', 'Staff Type by Department',
      'Accounts vs Hours by Person', 'Headcount Trend', 'Probation Ending by Department',
    ]);
  });

  it('help text names no month: the year start is FINANCIAL_YEAR_START_MONTH, and the page shows the span the server sends', () => {
    const months = /(January|February|March|April|May|June|July|August|September|October|November|December)/;
    for (const w of Object.values(PEOPLE_DASHBOARD_WORDS)) {
      expect(w.info).not.toMatch(months);
      expect(w.rule).not.toMatch(months);
    }
    expect(PEOPLE_DASHBOARD_WORDS.joinersLeaversByMonth.info).toContain('financial year');
    expect(PEOPLE_DASHBOARD_WORDS.headcountTrend.info).toContain('financial year');
  });
});

function build(opts: { enabled?: boolean } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ people: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'SHADOW' }) };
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
  });
  const prisma = { user: model('user'), exitCase: model('exitCase'), departmentTransfer: model('departmentTransfer'), department: model('department') };
  const service = new PeopleInsightsService(prisma as any, tva, scopes, availability);
  const controller = new PeopleInsightsController(service, availability);
  return { controller, prisma, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

describe('people dashboard endpoint: switch, roles, filters', () => {
  it('404 while the switch is off; 403 for employees, team leads and managers; nothing is read', async () => {
    const off = build();
    for (const user of [admin, hr, lead, manager, employee]) await expect(off.controller.dashboard(user, {})).rejects.toBeInstanceOf(NotFoundException);
    const on = build({ enabled: true });
    for (const user of [employee, lead, manager]) {
      await expect(on.controller.dashboard(user, { personId: user.id })).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(off.prisma.user.findMany).not.toHaveBeenCalled();
    expect(on.prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('HR: every non-system person; the filter choices come from the unfiltered scope', async () => {
    const { controller, where } = build({ enabled: true });
    const result = await controller.dashboard(hr, { period: 'month' });
    expect(result.audience.kind).toBe('COMPANY');
    expect(where.user).toEqual([{ isSystemAccount: false }, { isSystemAccount: false }]);
    expect(where.exitCase[0].user).toEqual({ isSystemAccount: false });
    expect(result.data!.period).toEqual({ kind: 'month', from: '2026-11-01', to: '2026-11-30', until: TODAY, key: '2026-11' });
  });

  it('the Department and Person filters narrow; "No department" keeps only people with none', async () => {
    const { controller, where } = build({ enabled: true });
    await controller.dashboard(admin, { departmentId: 'd-a', personId: 'p-1' });
    expect(where.user[0]).toEqual({ isSystemAccount: false, departmentId: 'd-a', id: 'p-1' });
    expect(where.exitCase[0].user).toEqual(where.user[0]);
    const none = build({ enabled: true });
    await none.controller.dashboard(admin, { departmentId: NO_DEPARTMENT_FILTER });
    expect(none.where.user[0]).toEqual({ AND: [{ isSystemAccount: false }, { departmentId: null }] });
    expect(NO_DEPARTMENT_FILTER).toBe('none');
  });

  it('"No department" under a top-bar department is added with AND, so the top-bar view is kept whole', async () => {
    const { controller, where } = build({ enabled: true });
    await controller.dashboard(deptAdmin, { departmentId: NO_DEPARTMENT_FILTER });
    const view = { isSystemAccount: false, OR: [{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }] };
    expect(where.user[0]).toEqual({ AND: [view, { departmentId: null }] });
    expect(where.exitCase[0].user).toEqual(where.user[0]);
    // The filter choices still come from the whole top-bar view.
    expect(where.user[1]).toEqual(view);
  });

  it('periods: last month counts to its last day and reads no exit cases; the future is refused', async () => {
    const { controller, prisma } = build({ enabled: true });
    const { data } = await controller.dashboard(admin, { period: 'month', month: '2026-10' });
    expect(data!.period.until).toBe('2026-10-31');
    expect(data!.reachesToday).toBe(false);
    expect(prisma.exitCase.findMany).not.toHaveBeenCalled();
    await expect(controller.dashboard(admin, { period: 'month', month: '2026-12' })).rejects.toThrow('future');
    await expect(controller.dashboard(admin, { period: 'today', date: '2026-11-20' })).rejects.toThrow('future');
    const year = await controller.dashboard(admin, { period: 'year' });
    expect(year.data!.period).toEqual({ kind: 'year', from: '2026-04-01', to: '2027-03-31', until: TODAY, key: '2026-2027' });
    const week = await controller.dashboard(admin, { period: 'week' });
    expect(week.data!.period).toEqual({ kind: 'week', from: '2026-11-16', to: '2026-11-22', until: TODAY, key: '2026-11-16' });
  });
});
