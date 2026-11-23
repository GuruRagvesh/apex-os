import { ForbiddenException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { AssetsInsightsService } from '../../src/modules/platform/insights/assets/assets-insights.service';
import { buildAssetsDashboard, type AssetsDashboardInput, type DashboardAsset, type DashboardPerson } from '../../src/modules/platform/insights/assets/assets-dashboard';
import {
  ASSETS_CHART_KEYS,
  ASSETS_FLAG_RULES,
  ASSETS_KPI_KEYS,
  DASHBOARD_CHARTS,
  DASHBOARD_NUMBERS,
  assetsFlags,
  holderHasLeft,
  holderLink,
  itemState,
  kindLabel,
  repairIsOpen,
  toPaise,
  type AssetsFlagInput,
} from '../../src/modules/platform/insights/assets/assets.definitions';

// "Today" Thursday 19 Nov 2026; year April 2026 - March 2027.
const TODAY = '2026-11-19';
const YEAR = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];

const person = (id: string, department: { id: string; name: string } | null, extra: Partial<DashboardPerson> = {}): DashboardPerson => ({
  id,
  employeeId: null,
  isActive: true,
  lastWorkingDate: null,
  department,
  ...extra,
});
const ALPHA = { id: 'da', name: 'Alpha' };
const BETA = { id: 'db', name: 'Beta' };
const PEOPLE = [person('a1', ALPHA), person('a2', ALPHA, { isActive: false }), person('b1', BETA), person('n1', null)];

let n = 0;
const asset = (status: string, typeName: string | null, ...holders: Array<string | null>): DashboardAsset => {
  n += 1;
  return { id: `x${n}`, status, typeName, allocations: holders.map((h, i) => ({ id: `al${n}-${i}`, employeeId: h, fromDate: `2026-06-0${i + 1}` })) };
};

function input(over: Partial<AssetsDashboardInput> = {}): AssetsDashboardInput {
  n = 0;
  return {
    today: TODAY,
    month: '2026-11',
    yearMonths: YEAR,
    wholeCompany: true,
    inView: new Set(),
    assets: [
      asset('ALLOCATED', 'LAPTOP', 'a1'), // Alpha, assigned
      asset('ALLOCATED', 'LAPTOP', 'a2'), // Alpha, assigned, holder left
      asset('ALLOCATED', null, 'n1'), // No department, no type
      asset('ALLOCATED', 'PHONE', null), // typed name -> Holder not in Apex
      asset('AVAILABLE', 'LAPTOP'), // spare -> Unassigned
      asset('IN_REPAIR', 'PHONE', 'b1'), // Beta, in repair
      asset('IN_REPAIR', 'MONITOR'), // Unassigned, in repair
      asset('RESERVED', 'MONITOR'), // needs review, Unassigned
      asset('SCRAPPED', 'LAPTOP'), // gone
    ],
    people: PEOPLE,
    waitingRequests: [
      { employeeId: 'a1', raised: '2026-11-12' }, // 7 days
      { employeeId: null, raised: '2026-11-18' },
    ],
    yearRequests: [
      { employeeId: 'a1', raised: '2026-04-02' },
      { employeeId: 'b1', raised: '2026-11-03' },
      { employeeId: 'a1', raised: '2026-11-12' },
    ],
    openRepairs: [{ assetId: 'x6', since: '2026-10-20' }], // 30 days
    rents: [
      { month: '2026-11', paise: 150050, paid: false },
      { month: '2026-11', paise: 99950, paid: true },
      { month: '2026-09', paise: 250000, paid: true },
    ],
    headcount: [{ department: ALPHA }, { department: BETA }, { department: BETA }, { department: null }],
    ...over,
  };
}

const flagInput = (over: Partial<AssetsFlagInput> = {}): AssetsFlagInput => ({
  heldByLeavers: 0,
  repairDays: [],
  requestWaitDays: [],
  unpaidShownPastMonth: null,
  unpaidPastInYear: null,
  needsReview: 0,
  repairByGroup: [],
  ...over,
});

// Per-item rules the dashboard counts with (kept from the old overview's tests).
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);

describe('assets rules: where an item is', () => {
  it('maps status and open hand-outs to one state', () => {
    expect(itemState('AVAILABLE', 0)).toBe('SPARE');
    expect(itemState('available ', 0)).toBe('SPARE');
    expect(itemState('ALLOCATED', 1)).toBe('WITH_PERSON');
    expect(itemState('RETURN_PENDING', 1)).toBe('WITH_PERSON');
    expect(itemState('IN_REPAIR', 0)).toBe('IN_REPAIR');
    // A repair logged on an item someone still holds: in repair.
    expect(itemState('IN_REPAIR', 1)).toBe('IN_REPAIR');
    expect(itemState('SCRAPPED', 0)).toBe('GONE');
    expect(itemState('RETURNED_TO_VENDOR', 1)).toBe('GONE');
  });

  it('status and hand-out that disagree, unknown text, RESERVED or two holders: unclear', () => {
    expect(itemState('ALLOCATED', 0)).toBe('UNCLEAR');
    expect(itemState('AVAILABLE', 1)).toBe('UNCLEAR');
    expect(itemState('ALLOCATED', 2)).toBe('UNCLEAR');
    expect(itemState('RESERVED', 0)).toBe('UNCLEAR');
    expect(itemState('LOST?', 0)).toBe('UNCLEAR');
    expect(itemState('', 0)).toBe('UNCLEAR');
  });
});

describe('assets rules: who holds it', () => {
  const people = [
    { id: 'u-1', employeeId: 'TE-001' },
    { id: 'u-2', employeeId: null },
    { id: 'TE-009', employeeId: null },
    { id: 'u-9', employeeId: 'TE-009' },
  ];

  it('links only on an exact user id or employee code, never on a name', () => {
    expect(holderLink('u-1', people)).toEqual({ kind: 'LINKED', userId: 'u-1' });
    expect(holderLink('TE-001', people)).toEqual({ kind: 'LINKED', userId: 'u-1' });
    expect(holderLink(' u-2 ', people)).toEqual({ kind: 'LINKED', userId: 'u-2' });
    expect(holderLink(null, people)).toEqual({ kind: 'TYPED_NAME' });
    expect(holderLink('  ', people)).toEqual({ kind: 'TYPED_NAME' });
    expect(holderLink('Asha Rao', people)).toEqual({ kind: 'LINK_NOT_FOUND' });
    expect(holderLink('[deleted-user]', people)).toEqual({ kind: 'LINK_NOT_FOUND' });
    // One value pointing at two different people is not trusted.
    expect(holderLink('TE-009', people)).toEqual({ kind: 'LINK_NOT_FOUND' });
  });

  it('a holder has left when sign-in is off or the last working day has passed', () => {
    expect(holderHasLeft({ isActive: false, lastWorkingDate: null }, '2026-11-19')).toBe(true);
    expect(holderHasLeft({ isActive: true, lastWorkingDate: d('2026-11-18') }, '2026-11-19')).toBe(true);
    expect(holderHasLeft({ isActive: true, lastWorkingDate: d('2026-11-19') }, '2026-11-19')).toBe(false);
    expect(holderHasLeft({ isActive: true, lastWorkingDate: null }, '2026-11-19')).toBe(false);
  });
});

describe('assets rules: repairs, rent and kinds', () => {
  it('a repair is open until marked finished or given a finish date', () => {
    expect(repairIsOpen({ status: 'REPORTED', completedDate: null })).toBe(true);
    expect(repairIsOpen({ status: 'completed', completedDate: null })).toBe(false);
    expect(repairIsOpen({ status: 'REPORTED', completedDate: d('2026-11-01') })).toBe(false);
  });

  it('rent is added in whole paise', () => {
    expect(toPaise('1499.50')).toBe(149950);
    expect(toPaise('0.1')).toBe(10);
    expect(toPaise({ toString: () => '2000' })).toBe(200000);
    expect(toPaise(null)).toBe(0);
    expect(toPaise('abc')).toBe(0);
    expect(toPaise('0.1') + toPaise('0.2')).toBe(30);
  });

  it('labels kinds', () => {
    expect(kindLabel('LAPTOP')).toBe('Laptop');
    expect(kindLabel('MOBILE PHONE')).toBe('Mobile phone');
    expect(kindLabel(null)).toBeNull();
  });
});

describe('insights assets Night Blue dashboard (pure)', () => {
  it('six KPIs and six charts are defined, each with a label and rule', () => {
    expect(ASSETS_KPI_KEYS).toHaveLength(6);
    expect(ASSETS_CHART_KEYS).toHaveLength(6);
    expect(DASHBOARD_NUMBERS.map((d) => d.id)).toEqual([...ASSETS_KPI_KEYS]);
    expect(DASHBOARD_NUMBERS.map((d) => d.label)).toEqual(['Total Assets', 'Assigned', 'Spare', 'In Repair', 'Pending Requests', 'Monthly Rent']);
    expect(DASHBOARD_CHARTS.map((c) => c.id)).toEqual([...ASSETS_CHART_KEYS]);
    expect(DASHBOARD_CHARTS.map((c) => c.title)).toEqual([
      'Rent by Month',
      'Assets by Status',
      'Assets by Department and Type',
      'Assets vs Headcount by Department',
      'Asset Requests Trend',
      'Assets in Repair by Department',
    ]);
  });

  it('help text names no month: the year start is FINANCIAL_YEAR_START_MONTH, and the page shows the span the server sends', () => {
    const months = /(January|February|March|April|May|June|July|August|September|October|November|December)/;
    for (const d of [...DASHBOARD_NUMBERS, ...DASHBOARD_CHARTS]) expect(d.rule).not.toMatch(months);
    for (const d of DASHBOARD_NUMBERS) expect(d.info).not.toMatch(months);
    expect(DASHBOARD_CHARTS.find((c) => c.id === 'rentByMonth')?.rule).toContain('financial year');
  });

  it('whole company: the six KPIs', () => {
    const d = buildAssetsDashboard(input());
    expect(d.kpis).toEqual({
      totalAssets: 8,
      assigned: 4,
      assignedPercent: 50,
      spare: 1,
      sparePercent: 12.5,
      inRepair: 2,
      pendingRequests: { value: 2, oldest: '2026-11-12' },
      monthlyRent: { rupees: 2500, records: 2, paid: 1 },
      heldByLeavers: 1,
      longestRepairDays: 30,
    });
    expect(Object.keys(d.flags).sort()).toEqual([...ASSETS_KPI_KEYS, ...ASSETS_CHART_KEYS].sort());
  });

  it('chart 2: the status slices add up to Total Assets', () => {
    const d = buildAssetsDashboard(input());
    expect(d.charts.assetsByStatus.map((s) => [s.label, s.count])).toEqual([['Assigned', 4], ['Spare', 1], ['In repair', 2], ['Needs review', 1]]);
    expect(d.charts.assetsByStatus.reduce((t, s) => t + s.count, 0)).toBe(d.kpis.totalAssets);
  });

  it('empty groups: No department, No type, Holder not in Apex and Unassigned are their own groups; totals add up', () => {
    const d = buildAssetsDashboard(input());
    const { types, rows } = d.charts.byDepartmentAndType;
    expect(types.map((t) => t.label)).toEqual(['Laptop', 'Monitor', 'Phone', 'No type']);
    expect(rows.map((r) => [r.label, r.total])).toEqual([
      ['Alpha', 2],
      ['Beta', 1],
      ['No department', 1],
      ['Holder not in Apex', 1],
      ['Unassigned', 3],
    ]);
    const noDept = rows.find((r) => r.label === 'No department')!;
    expect(noDept.counts[types.find((t) => t.label === 'No type')!.key]).toBe(1);
    expect(rows.reduce((t, r) => t + r.total, 0)).toBe(d.kpis.totalAssets);
    for (const r of rows) expect(Object.values(r.counts).reduce((a, b) => a + b, 0)).toBe(r.total);
    expect(d.charts.repairByDepartment.map((r) => [r.label, r.inRepair])).toEqual([['Beta', 1], ['Unassigned', 1]]);
  });

  it('chart 3: more than six kinds fold into "Other types"; "No type" is never folded', () => {
    const kinds = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const d = buildAssetsDashboard(input({ assets: [...kinds.map((k) => asset('AVAILABLE', k)), asset('AVAILABLE', null)] }));
    const { types, rows } = d.charts.byDepartmentAndType;
    expect(types).toHaveLength(6);
    expect(types.map((t) => t.label)).toEqual(['A', 'B', 'C', 'D', 'Other types', 'No type']);
    expect(rows[0].counts.other).toBe(3);
    expect(rows[0].total).toBe(8);
  });

  it('chart 4: one dot per department with headcount and items held; No department included, Unassigned not', () => {
    const d = buildAssetsDashboard(input());
    expect(d.charts.assetsVsHeadcount.map((r) => [r.label, r.headcount, r.assets])).toEqual([
      ['Alpha', 1, 2],
      ['Beta', 2, 1],
      ['No department', 1, 1],
    ]);
  });

  it('charts 1 and 5: by month over the financial year; months ahead are gaps, never 0', () => {
    const d = buildAssetsDashboard(input());
    expect(d.charts.rentByMonth!.map((m) => m.rupees)).toEqual([null, null, null, null, null, 2500, null, 2500, null, null, null, null]);
    expect(d.charts.requestsTrend.map((m) => m.raised)).toEqual([1, 0, 0, 0, 0, 0, 0, 2, null, null, null, null]);
  });

  it('a narrower view counts only items held by people in it; spare and rent are not shown', () => {
    const d = buildAssetsDashboard(input({ wholeCompany: false, inView: new Set(['a1', 'a2']) }));
    expect(d.kpis).toMatchObject({ totalAssets: 2, assigned: 2, assignedPercent: 100, spare: null, sparePercent: null, inRepair: 0, monthlyRent: null, pendingRequests: { value: 1, oldest: '2026-11-12' } });
    expect(d.charts.rentByMonth).toBeNull();
    expect(d.charts.byDepartmentAndType.rows.map((r) => r.label)).toEqual(['Alpha']);
    expect(d.charts.requestsTrend.slice(0, 8).map((m) => m.raised)).toEqual([1, 0, 0, 0, 0, 0, 0, 1]);
    expect(d.flags.monthlyRent).toBe(false);
    expect(d.flags.rentByMonth).toBe(false);
  });

  it('a view with nobody in it shows zeros, not other people', () => {
    const d = buildAssetsDashboard(input({ wholeCompany: false, inView: new Set() }));
    expect(d.kpis).toMatchObject({ totalAssets: 0, assigned: 0, assignedPercent: null, inRepair: 0, pendingRequests: { value: 0, oldest: null } });
    expect(d.charts.byDepartmentAndType.rows).toEqual([]);
  });

  it('percent sub-labels come from the server with one decimal (shared percentOf)', () => {
    // 1 of 3 items assigned: 33.3, never a browser-rounded 33.
    const d = buildAssetsDashboard(input({ assets: [asset('ALLOCATED', 'LAPTOP', 'a1'), asset('AVAILABLE', 'LAPTOP'), asset('AVAILABLE', 'LAPTOP')] }));
    expect(d.kpis.assignedPercent).toBe(33.3);
    expect(d.kpis.sparePercent).toBe(66.7);
  });

  it('flags from the payload: whole company', () => {
    const d = buildAssetsDashboard(input());
    expect(d.flags).toMatchObject({
      assigned: true, // a2 has left
      inRepair: false, // exactly 30 days
      pendingRequests: false, // exactly 7 days
      monthlyRent: false, // November is the current month
      rentByMonth: false, // September is paid
      assetsByStatus: true, // one needs review
      repairByDepartment: false,
    });
    const past = buildAssetsDashboard(input({ month: '2026-09', rents: [{ month: '2026-09', paise: 100, paid: false }] }));
    expect(past.flags.monthlyRent).toBe(true);
    expect(past.flags.rentByMonth).toBe(true);
  });
});

describe('assets flag rules: boundaries', () => {
  const r = ASSETS_FLAG_RULES;
  it('Assigned: any item with a leaver', () => {
    expect(assetsFlags(flagInput({ heldByLeavers: r.heldByLeaversAbove })).assigned).toBe(false);
    expect(assetsFlags(flagInput({ heldByLeavers: r.heldByLeaversAbove + 1 })).assigned).toBe(true);
  });
  it('In Repair: more than 30 days', () => {
    expect(assetsFlags(flagInput({ repairDays: [r.repairDaysAbove] })).inRepair).toBe(false);
    expect(assetsFlags(flagInput({ repairDays: [3, r.repairDaysAbove + 1] })).inRepair).toBe(true);
  });
  it('Pending Requests: waiting more than 7 days', () => {
    expect(assetsFlags(flagInput({ requestWaitDays: [r.requestWaitingDaysAbove] })).pendingRequests).toBe(false);
    expect(assetsFlags(flagInput({ requestWaitDays: [r.requestWaitingDaysAbove + 1] })).pendingRequests).toBe(true);
  });
  it('Monthly Rent and Rent by Month: unpaid past records; unknown is never flagged', () => {
    expect(assetsFlags(flagInput({ unpaidShownPastMonth: 0, unpaidPastInYear: 0 }))).toMatchObject({ monthlyRent: false, rentByMonth: false });
    expect(assetsFlags(flagInput({ unpaidShownPastMonth: 1, unpaidPastInYear: 1 }))).toMatchObject({ monthlyRent: true, rentByMonth: true });
    expect(assetsFlags(flagInput({ unpaidShownPastMonth: null, unpaidPastInYear: null }))).toMatchObject({ monthlyRent: false, rentByMonth: false });
  });
  it('Assets by Status: any item needing review', () => {
    expect(assetsFlags(flagInput({ needsReview: r.needsReviewAbove })).assetsByStatus).toBe(false);
    expect(assetsFlags(flagInput({ needsReview: r.needsReviewAbove + 1 })).assetsByStatus).toBe(true);
  });
  it('Assets in Repair by Department: a group over 3', () => {
    expect(assetsFlags(flagInput({ repairByGroup: [r.departmentRepairAbove, 1] })).repairByDepartment).toBe(false);
    expect(assetsFlags(flagInput({ repairByGroup: [r.departmentRepairAbove + 1] })).repairByDepartment).toBe(true);
  });
  it('the other cards have no rule and are never flagged', () => {
    const all = assetsFlags(flagInput({ heldByLeavers: 9, repairDays: [99], requestWaitDays: [99], unpaidShownPastMonth: 9, unpaidPastInYear: 9, needsReview: 9, repairByGroup: [9] }));
    expect([all.totalAssets, all.spare, all.byDepartmentAndType, all.assetsVsHeadcount, all.requestsTrend]).toEqual([false, false, false, false, false]);
  });
});

describe('assets dashboard service: HR and admins only', () => {
  it('refuses employees, team leads and managers itself, before reading anything', async () => {
    const prisma = new Proxy({}, { get: () => { throw new Error('the database must not be read'); } });
    const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1'] }) };
    const tva = new TVAService({ get: () => undefined } as any);
    const availability = { processing: jest.fn() };
    const service = new AssetsInsightsService(prisma as any, tva, new InsightsScopeService(hierarchy as any), availability as any);
    for (const role of ['EMPLOYEE', 'INTERN', 'TEAM_LEAD', 'MANAGER']) {
      await expect(service.dashboard({ id: 'u-1', role: { name: role }, isHR: false })).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(availability.processing).not.toHaveBeenCalled();
  });
});
