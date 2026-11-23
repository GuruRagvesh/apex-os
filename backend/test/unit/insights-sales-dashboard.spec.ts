import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { mayRead } from '../../src/modules/platform/insights/insights-dashboards';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { SalesInsightsService } from '../../src/modules/platform/insights/sales/sales-insights.service';
import { SalesInsightsController } from '../../src/modules/platform/insights/sales/sales-insights.controller';
import { buildSalesDashboard, sourceSlices, type DashboardLead } from '../../src/modules/platform/insights/sales/sales-dashboard';
import {
  DASHBOARD_NOT_AVAILABLE,
  SALES_DASHBOARD_CHARTS,
  SALES_DASHBOARD_KPIS,
  SALES_FLAG_RULES,
  followupDay,
  salesFlags,
  sourceLabel,
} from '../../src/modules/platform/insights/sales/sales.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

const owner = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  isActive: true,
  lastWorkingDate: null,
  department: { id: 'd-1', name: 'Sales' },
  ...extra,
});
const zara = owner('u-1', 'Zara Khan');
const arjun = owner('u-2', 'arjun Mehta', { isActive: false, department: null });
const L = (createdAt: Date, o: DashboardLead['owner'], leadSource: string | null = null): DashboardLead => ({ createdAt, leadSource, owner: o });
const F = (followupDate: string, o: { id: string } | null) => ({ followupDate, lead: { owner: o } });

function months(fyStart: number) {
  const keys = Array.from({ length: 12 }, (_, i) => {
    const m = ((3 + i) % 12) + 1;
    const y = fyStart + (m < 4 ? 1 : 0);
    return `${y}-${String(m).padStart(2, '0')}`;
  });
  return keys.map((key, i) => {
    const next = keys[i + 1] ?? `${fyStart + 1}-04`;
    return { key, start: ist(`${key}-01`, '00:00'), end: ist(`${next}-01`, '00:00') };
  });
}

const input = (leads: DashboardLead[], followups: ReturnType<typeof F>[] = []) => ({
  kind: 'month' as const,
  key: '2026-11',
  from: '2026-11-01',
  to: '2026-11-30',
  until: '2026-11-19',
  today: '2026-11-19',
  start: ist('2026-11-01', '00:00'),
  end: ist('2026-11-20', '00:00'),
  fy: { label: '2026-2027', from: '2026-04-01', to: '2027-03-31', months: months(2026) },
  leads,
  followups,
});

describe('sales dashboard definitions', () => {
  it('a follow-up date counts only when written yyyy-MM-dd and real; a source is trimmed text or none', () => {
    expect(followupDay('2026-11-19')).toBe('2026-11-19');
    expect(followupDay('19/11/2026')).toBeNull();
    expect(followupDay('2026-11-19T10:00:00Z')).toBeNull();
    expect(followupDay('2026-02-30')).toBeNull();
    expect(followupDay('')).toBeNull();
    expect(sourceLabel('  LinkedIn ')).toBe('LinkedIn');
    expect(sourceLabel('   ')).toBeNull();
  });

  it('the availability flag is true for admins only, so HR never gets the sidebar entry', () => {
    const users = [
      { role: { name: 'ADMIN' } },
      { role: { name: 'SUPER_ADMIN' } },
      { role: { name: 'ADMIN' }, viewDepartmentId: 'd-1' },
      { role: { name: 'EMPLOYEE' }, isHR: true },
      { role: { name: 'MANAGER' }, isHR: true },
      { role: { name: 'TEAM_LEAD' } },
      { role: { name: 'MANAGER' } },
      { role: { name: 'EMPLOYEE' } },
    ];
    expect(users.map((u) => mayRead(u, 'sales'))).toEqual([true, true, true, false, false, false, false, false]);
  });

  it('six KPIs and six charts with the SPEC labels, in slot order', () => {
    expect(SALES_DASHBOARD_KPIS.map((k) => k.label)).toEqual(['New Leads', 'Follow-ups Due', 'Follow-ups Missed', 'Open Deals', 'Deals Won', 'Value Won']);
    expect(SALES_DASHBOARD_CHARTS.map((c) => c.title)).toEqual([
      'Leads by Month',
      'Leads by Source',
      'Leads and Deals Won by Owner',
      'Follow-ups vs Deals Won by Owner',
      'Value Won Trend',
      'Open Deals by Stage',
    ]);
  });

  it('flag: Follow-ups Due needs one owner over 15 (15 is not flagged)', () => {
    const base = { newLeads: 0, noSourceLeads: 0, leadsWithLeaver: 0 };
    expect(SALES_FLAG_RULES.followupsDuePerOwnerAbove).toBe(15);
    expect(salesFlags({ ...base, followupsDueByOwner: [15, 15, 15] }).followupsDue).toBe(false);
    expect(salesFlags({ ...base, followupsDueByOwner: [3, 16] }).followupsDue).toBe(true);
    expect(salesFlags({ ...base, followupsDueByOwner: [] }).followupsDue).toBe(false);
  });

  it('flag: Leads by Source needs more than 25% with no source (exactly 25% is not flagged)', () => {
    const base = { followupsDueByOwner: [], leadsWithLeaver: 0 };
    expect(salesFlags({ ...base, newLeads: 4, noSourceLeads: 1 }).leadsBySource).toBe(false);
    expect(salesFlags({ ...base, newLeads: 100, noSourceLeads: 26 }).leadsBySource).toBe(true);
    expect(salesFlags({ ...base, newLeads: 0, noSourceLeads: 0 }).leadsBySource).toBe(false);
  });

  it('flag: Leads and Deals Won by Owner when any new lead belongs to someone who has left', () => {
    const base = { followupsDueByOwner: [], newLeads: 5, noSourceLeads: 0 };
    expect(salesFlags({ ...base, leadsWithLeaver: 0 }).leadsAndWonByOwner).toBe(false);
    expect(salesFlags({ ...base, leadsWithLeaver: 1 }).leadsAndWonByOwner).toBe(true);
  });

  it('parts that are not available are never flagged', () => {
    const flags = salesFlags({ followupsDueByOwner: [99], newLeads: 10, noSourceLeads: 10, leadsWithLeaver: 10 });
    for (const key of ['newLeads', 'followupsMissed', 'openDeals', 'dealsWon', 'valueWon', 'leadsByMonth', 'followupsVsWonByOwner', 'valueWonTrend', 'openDealsByStage'] as const) {
      expect(flags[key]).toBe(false);
    }
    expect(Object.keys(flags)).toHaveLength(12);
  });
});

describe('sales dashboard: counting (pure)', () => {
  it('the payload: KPIs, the year by month, the period by source and owner, deal parts null', () => {
    const data = buildSalesDashboard(
      input(
        [
          L(ist('2026-11-01', '00:30'), zara, 'LinkedIn'), // this month (31 Oct UTC)
          L(ist('2026-10-31', '23:30'), zara, 'LinkedIn'), // last month
          L(ist('2026-11-18'), arjun, null), // no source, owner has left
          L(ist('2026-11-19'), zara, ' Website '),
          L(ist('2026-04-02'), arjun, 'Website'), // April
          L(ist('2026-11-19', '09:00'), null, '  '), // no owner, no source
        ],
        [F('2026-11-19', zara), F('2026-11-19', null), F('2026-11-18', zara), F('19/11/2026', zara), F('2026-11-20', zara)],
      ),
    );
    expect(data.kpis).toEqual({ newLeads: 4, followupsDue: 2, followupsMissed: null, openDeals: null, dealsWon: null, valueWon: null });
    expect(data).not.toHaveProperty('leftOutFollowups');
    expect(data.charts.leadsByMonth).toMatchObject({ fy: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
    const byMonth = Object.fromEntries(data.charts.leadsByMonth.rows.map((r) => [r.key, r.leads]));
    expect(byMonth).toMatchObject({ '2026-04': 1, '2026-05': 0, '2026-10': 1, '2026-11': 4, '2026-12': null, '2027-03': null });
    expect(data.charts.leadsByMonth.rows).toHaveLength(12);
    expect(data.charts.leadsBySource).toEqual([
      { source: 'LinkedIn', label: 'LinkedIn', leads: 1 },
      { source: 'Website', label: 'Website', leads: 1 },
      { source: null, label: 'No source', leads: 2 },
    ]);
    expect(data.charts.leadsAndWonByOwner.map((o) => [o.name, o.leads, o.hasLeft, o.department.name])).toEqual([
      ['arjun Mehta', 1, true, null],
      ['Zara Khan', 2, false, 'Sales'],
      ['No owner', 1, false, null],
    ]);
    expect(data.charts.followupsVsWonByOwner).toBeNull();
    expect(data.charts.valueWonTrend).toBeNull();
    expect(data.charts.openDealsByStage).toBeNull();
    expect(data.notAvailable).toEqual(DASHBOARD_NOT_AVAILABLE);
    // 2 of 4 have no source (50% > 25%); one new lead belongs to someone who has left.
    expect(data.shares.noSource).toBe(50);
    expect(data.flags.leadsBySource).toBe(true);
    expect(data.flags.leadsAndWonByOwner).toBe(true);
    expect(data.flags.followupsDue).toBe(false);
  });

  it('empty groups: totals equal the sum of the groups, "No source" and "No owner" included', () => {
    const data = buildSalesDashboard(input([L(ist('2026-11-03'), null, null), L(ist('2026-11-04'), null, null), L(ist('2026-11-05'), zara, 'Referral')]));
    const sum = (rows: Array<{ leads: number }>) => rows.reduce((t, r) => t + r.leads, 0);
    expect(sum(data.charts.leadsBySource)).toBe(data.kpis.newLeads);
    expect(sum(data.charts.leadsAndWonByOwner)).toBe(data.kpis.newLeads);
    expect(data.charts.leadsBySource.find((r) => r.source === null)).toEqual({ source: null, label: 'No source', leads: 2 });
    expect(data.charts.leadsAndWonByOwner.find((r) => r.userId === null)).toMatchObject({ name: 'No owner', leads: 2 });
  });

  it('more than six sources: the smallest named ones are added up, "No source" stays its own slice', () => {
    const counts = new Map<string | null, number>([['A', 9], ['B', 8], ['C', 7], ['D', 6], ['E', 2], ['F', 1], [null, 3]]);
    const rows = sourceSlices(counts);
    expect(rows.map((r) => [r.label, r.leads])).toEqual([['A', 9], ['B', 8], ['C', 7], ['D', 6], ['Other sources', 3], ['No source', 3]]);
    expect(rows.reduce((t, r) => t + r.leads, 0)).toBe(36);
    const six = sourceSlices(new Map([['A', 1], ['B', 1], ['C', 1], ['D', 1], ['E', 1], ['F', 1]]));
    expect(six.map((r) => r.label)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });

  it('the no-source share is sent with one decimal, so the card never rounds it under the flag', () => {
    const leads = Array.from({ length: 2000 }, (_, i) => L(ist('2026-11-05'), zara, i < 501 ? null : 'Web'));
    const data = buildSalesDashboard(input(leads));
    expect(data.shares.noSource).toBe(25.1);
    expect(data.flags.leadsBySource).toBe(true);
    expect(buildSalesDashboard(input([])).shares.noSource).toBeNull();
  });

  it('follow-ups due: one owner with 16 set for today flags the KPI', () => {
    const due = Array.from({ length: 16 }, () => F('2026-11-19', zara));
    expect(buildSalesDashboard(input([], due)).flags.followupsDue).toBe(true);
    expect(buildSalesDashboard(input([], due.slice(1))).flags.followupsDue).toBe(false);
  });
});

// ── Service and controller, with an in-memory Prisma ───────────────────────

function build(opts: { enabled?: boolean; leads?: any[]; owners?: any[]; followups?: any[]; config?: Record<string, string> } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ sales: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'SHADOW' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const scopes = new InsightsScopeService({ visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1'] }) } as any);
  const tva = new TVAService({ get: (key: string) => opts.config?.[key] } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const prisma = {
    lead: { findMany: jest.fn(async (args: any) => (args.distinct ? opts.owners ?? [] : opts.leads ?? [])) },
    followUp: { findMany: jest.fn(async () => opts.followups ?? []) },
    deal: { findMany: jest.fn(), count: jest.fn(), aggregate: jest.fn() },
  };
  const service = new SalesInsightsService(prisma as any, tva, scopes, availability);
  return { controller: new SalesInsightsController(service, availability), prisma };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

describe('GET /insights/sales/dashboard', () => {
  it('404 while the switch is off; 403 for anyone but admins; nothing is read', async () => {
    const off = build();
    await expect(off.controller.dashboard(admin, {})).rejects.toBeInstanceOf(NotFoundException);
    const on = build({ enabled: true });
    for (const user of [employee, manager, hr]) {
      await expect(on.controller.dashboard(user, {})).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(on.prisma.lead.findMany).not.toHaveBeenCalled();
    expect(on.prisma.followUp.findMany).not.toHaveBeenCalled();
  });

  it('whole company: every stored lead; deals are never read; the year April to March', async () => {
    const { controller, prisma } = build({ enabled: true });
    const { data } = await controller.dashboard(admin, {});
    const calls = prisma.lead.findMany.mock.calls.map((c: any[]) => c[0]);
    const period = calls.find((c: any) => !c.distinct);
    expect(period.where).toEqual({ createdAt: { gte: ist('2026-04-01', '00:00'), lt: ist('2027-04-01', '00:00') } });
    expect(calls.find((c: any) => c.distinct).where).toEqual({});
    // Only follow-ups set for today are read (indexed followupDate), never every waiting one ever made.
    expect((prisma.followUp.findMany.mock.calls[0] as any[])[0].where).toEqual({ status: 'Pending', followupDate: '2026-11-19', lead: {} });
    expect(prisma.deal.findMany).not.toHaveBeenCalled();
    expect(prisma.deal.count).not.toHaveBeenCalled();
    expect(prisma.deal.aggregate).not.toHaveBeenCalled();
    expect(data!.period).toEqual({ kind: 'month', key: '2026-11', from: '2026-11-01', to: '2026-11-30', until: '2026-11-19' });
    expect(data!.charts.leadsByMonth).toMatchObject({ fy: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
    expect(data!.charts.leadsByMonth.rows[0].key).toBe('2026-04');
  });

  it('the year follows the company financial-year setting, not a fixed April start', async () => {
    const { controller, prisma } = build({ enabled: true, config: { FINANCIAL_YEAR_START_MONTH: '12' } });
    const { data } = await controller.dashboard(admin, {});
    // 19 Nov 2026 with a December start falls in December 2025 to November 2026.
    expect(data!.charts.leadsByMonth).toMatchObject({ fy: '2025-2026', from: '2025-12-01', to: '2026-11-30' });
    expect(data!.charts.leadsByMonth.rows.map((r) => r.key)).toEqual([
      '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11',
    ]);
    const period = prisma.lead.findMany.mock.calls.map((c: any[]) => c[0]).find((c: any) => !c.distinct);
    expect(period.where.createdAt).toEqual({ gte: ist('2025-12-01', '00:00'), lt: ist('2026-12-01', '00:00') });
  });

  it('"No department" (the shared value) adds "owner has no department" on top of the scope; offered only when an owner has none', async () => {
    const { controller, prisma } = build({ enabled: true, owners: [{ owner: zara }, { owner: arjun }] });
    const { data } = await controller.dashboard(deptAdmin, { departmentId: NO_DEPARTMENT_FILTER });
    const calls = prisma.lead.findMany.mock.calls.map((c: any[]) => c[0]);
    const where = calls.find((c: any) => !c.distinct).where.owner;
    expect(where.AND).toHaveLength(2);
    expect(where.AND[0]).not.toHaveProperty('departmentId');
    expect(where.AND[0].OR).toEqual([{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }]);
    expect(where.AND[1]).toEqual({ departmentId: null });
    expect((prisma.followUp.findMany.mock.calls[0] as any[])[0].where.lead).toEqual({ owner: where });
    expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
    expect(data!.filters.departments).toEqual([{ id: 'd-1', name: 'Sales' }, { id: NO_DEPARTMENT_FILTER, name: 'No department' }]);
    const noneWithout = await build({ enabled: true, owners: [{ owner: zara }] }).controller.dashboard(admin, {});
    expect(noneWithout.data!.filters.departments).toEqual([{ id: 'd-1', name: 'Sales' }]);
  });

  it('the Person and Department filters narrow through the scope helper; the choices keep the whole scope', async () => {
    const { controller, prisma } = build({
      enabled: true,
      owners: [{ owner: zara }, { owner: arjun }],
    });
    const { data } = await controller.dashboard(deptAdmin, { departmentId: 'd-9', personId: 'u-1' });
    const calls = prisma.lead.findMany.mock.calls.map((c: any[]) => c[0]);
    const narrowed = calls.find((c: any) => !c.distinct).where.owner;
    // The top-bar department still applies; the filters only add to it.
    expect(narrowed).toMatchObject({ isSystemAccount: false, departmentId: 'd-9', id: 'u-1' });
    expect(narrowed.OR).toEqual([{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }]);
    expect(calls.find((c: any) => c.distinct).where.owner).not.toHaveProperty('id');
    expect(data!.filters.people.map((p) => p.name)).toEqual(['arjun Mehta', 'Zara Khan']);
    expect(data!.filters.departments).toEqual([{ id: 'd-1', name: 'Sales' }, { id: NO_DEPARTMENT_FILTER, name: 'No department' }]);
    expect(data!.filters).toMatchObject({ departmentId: 'd-9', personId: 'u-1' });
  });

  it('periods: a future month or date is refused; a year is April to March', async () => {
    const { controller } = build({ enabled: true });
    await expect(controller.dashboard(admin, { period: 'month', month: '2026-12' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.dashboard(admin, { period: 'today', date: '2026-11-20' })).rejects.toBeInstanceOf(BadRequestException);
    const year = await controller.dashboard(admin, { period: 'year' });
    expect(year.data!.period).toMatchObject({ kind: 'year', from: '2026-04-01', to: '2027-03-31', until: '2026-11-19' });
    const week = await controller.dashboard(admin, { period: 'week' });
    expect(week.data!.period).toMatchObject({ from: '2026-11-16', to: '2026-11-22', until: '2026-11-19' });
  });
});
