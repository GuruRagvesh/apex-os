/**
 * HR Management -> Assets "Next 30 days": what falls due between today and
 * today + 30, per day. Synthetic people and items only. No database.
 *
 * Today 2026-12-05, so the window is 2026-12-05 .. 2027-01-04.
 *   Asha  current, holds L-1 with a return date 2026-12-10        -> return due 12-10
 *   Bilal leaves 2026-12-20, holds M-1 and M-2 (no return date)    -> 2 returns due 12-20
 *   Chen  holds L-2 with a return date 2027-02-01 (after window)   -> nothing
 *   Dev   joins 2026-12-12, holds nothing                          -> joiner needs kit
 *   Ela   joins 2026-12-15, already holds L-3                      -> not counted (has kit)
 *   Faye  joins 2027-01-20 (after window)                          -> nothing
 *   L-4 warranty ends 2026-12-05 (today)  -> warranty ending
 *   M-3 warranty ends 2026-11-30 (passed) -> nothing
 *   R-1 rented, rent renews 2027-01-04    -> rent renewal (last day of the window)
 *   R-2 owned with a renewal date         -> still counted (the date is written down)
 *   L-5 in repair, expected back 2026-12-18 -> back from repair
 *   L-6 in repair, no expected date         -> nothing
 *   L-7 scrapped, warranty 2026-12-08       -> retired, nothing
 */
import { computeAssetsTab, type AllocIn, type AssetIn, type AssetWorld, type PersonIn, type RepairIn, type TabInput } from '../../src/modules/platform/hr-analytics/assets/hr-assets.compute';

const TODAY = '2026-12-05';
const person = (id: string, name: string, over: Partial<PersonIn> = {}): PersonIn => ({ id, name, departmentId: 'd1', departmentName: 'Dept One', leftOn: null, leavesOn: null, joinsOn: null, ...over });
const PEOPLE = [
  person('p1', 'Asha Test'),
  person('p2', 'Bilal Test', { leavesOn: '2026-12-20' }),
  person('p3', 'Chen Test'),
  person('p4', 'Dev Test', { joinsOn: '2026-12-12' }),
  person('p5', 'Ela Test', { joinsOn: '2026-12-15', departmentId: 'd2', departmentName: 'Dept Two' }),
  person('p6', 'Faye Test', { joinsOn: '2027-01-20' }),
];
const asset = (id: string, code: string, over: Partial<AssetIn> = {}): AssetIn => ({
  id, code, typeId: 't', typeName: 'Laptop', brandModel: 'Model', specification: null, serial: null, ownership: 'OWNED', vendor: null, acquiredOn: null, vendorReturnOn: null,
  cost: null, rent: null, status: 'AVAILABLE', chargerIncluded: false, notes: null, createdOn: '2026-01-01', updatedOn: '2026-01-01', ...over,
});
const ASSETS: AssetIn[] = [
  asset('a1', 'L-1', { status: 'ALLOCATED' }),
  asset('m1', 'M-1', { status: 'ALLOCATED' }),
  asset('m2', 'M-2', { status: 'ALLOCATED' }),
  asset('a2', 'L-2', { status: 'ALLOCATED' }),
  asset('a3', 'L-3', { status: 'ALLOCATED' }),
  asset('a4', 'L-4', { warrantyEndsOn: '2026-12-05' }),
  asset('m3', 'M-3', { warrantyEndsOn: '2026-11-30' }),
  asset('r1', 'R-1', { ownership: 'RENTED', rentRenewsOn: '2027-01-04' }),
  asset('r2', 'R-2', { rentRenewsOn: '2026-12-31' }),
  asset('a5', 'L-5', { status: 'IN_REPAIR' }),
  asset('a6', 'L-6', { status: 'IN_REPAIR' }),
  asset('a7', 'L-7', { status: 'SCRAPPED', warrantyEndsOn: '2026-12-08' }),
];
const alloc = (id: string, assetId: string, holderId: string, toDate: string | null = null): AllocIn => ({
  id, assetId, holderId, employeeName: PEOPLE.find((p) => p.id === holderId)!.name, fromDate: '2026-10-01', toDate, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT', conditionAtReturn: null, createdOn: '2026-10-01', updatedOn: '2026-10-01',
});
const WORLD: AssetWorld = {
  today: TODAY,
  assets: ASSETS,
  allocations: [alloc('x1', 'a1', 'p1', '2026-12-10'), alloc('x2', 'm1', 'p2'), alloc('x3', 'm2', 'p2'), alloc('x4', 'a2', 'p3', '2027-02-01'), alloc('x5', 'a3', 'p5')],
  people: PEOPLE,
  types: [{ id: 't', name: 'Laptop', codePrefix: 'L' }],
  departments: [{ id: 'd1', name: 'Dept One' }, { id: 'd2', name: 'Dept Two' }],
};
const REPAIRS: RepairIn[] = [
  { id: 'q5', assetId: 'a5', reportedOn: '2026-11-20', completedOn: null, cost: null, status: 'IN_PROGRESS', expectedOn: '2026-12-18' },
  { id: 'q6', assetId: 'a6', reportedOn: '2026-11-25', completedOn: null, cost: null, status: 'IN_PROGRESS', expectedOn: null },
  { id: 'q7', assetId: 'a1', reportedOn: '2026-06-01', completedOn: '2026-06-05', cost: null, status: 'COMPLETED', expectedOn: '2026-12-20' },
];
const tab = (over: Partial<TabInput> = {}) => computeAssetsTab({
  ...WORLD, fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12', filters: {}, can: { register: true, stockActions: true, adminActions: false },
  repairs: REPAIRS, rents: [], audit: [], generatedAt: 'x', ...over,
});

describe('Next 30 days: the lists', () => {
  const n = tab().next30;
  it('returns due: open allocations with a return date in the window, and every item of someone leaving', () => {
    expect(n.returns.map((r) => [r.code, r.dueOn, r.why, r.person.name])).toEqual([
      ['L-1', '2026-12-10', 'RETURN_DATE', 'Asha Test'],
      ['M-1', '2026-12-20', 'LEAVING', 'Bilal Test'],
      ['M-2', '2026-12-20', 'LEAVING', 'Bilal Test'],
    ]);
  });
  it('joiners needing kit: joining in the window and holding nothing', () => {
    expect(n.joiners.filter((j) => j.items === 0).map((j) => j.name)).toEqual(['Dev Test']);
    expect(n.joiners.map((j) => j.name)).toEqual(['Dev Test', 'Ela Test']);
  });
  it('warranties ending, rent renewals and back from repair (open repairs with an expected date)', () => {
    expect(n.warranties.map((w) => [w.code, w.endsOn])).toEqual([['L-4', '2026-12-05']]);
    expect(n.renewals.map((w) => [w.code, w.renewsOn])).toEqual([['R-2', '2026-12-31'], ['R-1', '2027-01-04']]);
    expect(n.backFromRepair.map((w) => [w.code, w.expectedOn])).toEqual([['L-5', '2026-12-18']]);
  });
});

describe('Next 30 days: the series, one point per day', () => {
  const days = tab().next30.days;
  const on = (d: string) => days.find((x) => x.day === d)!;
  it('covers today to today + 30', () => {
    expect(days).toHaveLength(31);
    expect([days[0].day, days[30].day]).toEqual(['2026-12-05', '2027-01-04']);
  });
  it('counts each kind on its day', () => {
    expect(on('2026-12-05')).toMatchObject({ returns: 0, joiners: 0, warranties: 1, renewals: 0, repairs: 0 });
    expect(on('2026-12-10')).toMatchObject({ returns: 1 });
    expect(on('2026-12-12')).toMatchObject({ joiners: 1 });
    expect(on('2026-12-15')).toMatchObject({ joiners: 0 }); // Ela already has kit
    expect(on('2026-12-18')).toMatchObject({ repairs: 1 });
    expect(on('2026-12-20')).toMatchObject({ returns: 2 });
    expect(on('2027-01-04')).toMatchObject({ renewals: 1 });
  });
  it('the totals match the lists', () => {
    const total = (k: 'returns' | 'joiners' | 'warranties' | 'renewals' | 'repairs') => days.reduce((s, d) => s + d[k], 0);
    expect([total('returns'), total('joiners'), total('warranties'), total('renewals'), total('repairs')]).toEqual([3, 1, 1, 2, 1]);
  });
  it('follows the filters', () => {
    const n = tab({ filters: { departmentId: 'd2' } }).next30;
    expect(n.returns).toEqual([]);
    expect(n.warranties).toEqual([]); // spare items have no department
    expect(n.joiners.map((j) => j.name)).toEqual(['Ela Test']);
  });
});
