/**
 * HR Management -> Assets: the KPI cards' numbers, each against a hand count.
 * Synthetic people and items only. No database.
 *
 * Today 2026-12-05; dates picked Apr–Dec 2026.
 *   L-1 owned ₹50,000   in use, Asha (matched p1)
 *   L-2 owned ₹40,000   in use, Asha (matched p1)        -> same holder
 *   L-3 rented ₹2,000/m in use, "Ravi Test" (unmatched)
 *   M-5 owned ₹7,000    in use, " ravi   test " (unmatched, same name normalised)
 *   L-4 rented, no rent  spare since registration (2026-01-01)
 *   M-1 owned ₹10,000   spare since registration
 *   M-2 owned, no price  spare since registration
 *   M-3 rented ₹1,500/m in repair
 *   M-4 rented ₹500/m   scrapped (retired: never counted)
 * Repairs:
 *   r1 M-3 reported 2026-11-01, open, ₹3,000            -> 34 days out (to today)
 *   r2 L-1 reported 2026-06-01, back 2026-06-11, no cost -> 10 days
 *   r3 L-2 reported 2026-03-01 (before the dates)        -> not counted
 *   r4 M-1 reported 2026-08-01, back 2026-08-21, ₹1,200  -> 20 days
 *   r5 M-2 reported 2026-09-01, cancelled, ₹100           -> cost counted, not days
 *   r6 M-4 (retired) reported 2026-10-01, ₹900            -> not counted
 */
import { computeAssetsTab, registerRows, type AllocIn, type AssetIn, type AssetWorld, type RepairIn, type TabInput } from '../../src/modules/platform/hr-analytics/assets/hr-assets.compute';

const TODAY = '2026-12-05';
const asset = (id: string, code: string, over: Partial<AssetIn> = {}): AssetIn => ({
  id, code, typeId: code.startsWith('L') ? 'tl' : 'tm', typeName: code.startsWith('L') ? 'Laptop' : 'Monitor', brandModel: 'Model', specification: null, serial: null,
  ownership: 'OWNED', vendor: null, acquiredOn: null, vendorReturnOn: null, cost: null, rent: null, status: 'AVAILABLE', chargerIncluded: false, notes: null,
  createdOn: '2026-01-01', updatedOn: '2026-01-01', ...over,
});
const ASSETS: AssetIn[] = [
  asset('k1', 'L-1', { status: 'ALLOCATED', cost: 50000 }),
  asset('k2', 'L-2', { status: 'ALLOCATED', cost: 40000 }),
  asset('k3', 'L-3', { status: 'ALLOCATED', ownership: 'RENTED', rent: 2000 }),
  asset('k9', 'M-5', { status: 'ALLOCATED', cost: 7000 }),
  asset('k4', 'L-4', { ownership: 'RENTED' }),
  asset('k5', 'M-1', { cost: 10000 }),
  asset('k6', 'M-2'),
  asset('k7', 'M-3', { status: 'IN_REPAIR', ownership: 'RENTED', rent: 1500 }),
  asset('k8', 'M-4', { status: 'SCRAPPED', ownership: 'RENTED', rent: 500 }),
];
const alloc = (id: string, assetId: string, holderId: string | null, employeeName: string): AllocIn => ({
  id, assetId, holderId, employeeName, fromDate: '2026-11-01', toDate: null, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT', conditionAtReturn: null, createdOn: '2026-11-01', updatedOn: '2026-11-01',
});
const WORLD: AssetWorld = {
  today: TODAY,
  assets: ASSETS,
  allocations: [alloc('x1', 'k1', 'p1', 'Asha Test'), alloc('x2', 'k2', 'p1', 'Asha Test'), alloc('x3', 'k3', null, 'Ravi Test'), alloc('x9', 'k9', null, ' ravi   test ')],
  people: [{ id: 'p1', name: 'Asha Test', departmentId: 'd1', departmentName: 'Dept One', leftOn: null, leavesOn: null, joinsOn: null }],
  types: [{ id: 'tl', name: 'Laptop', codePrefix: 'L' }, { id: 'tm', name: 'Monitor', codePrefix: 'M' }],
  departments: [{ id: 'd1', name: 'Dept One' }],
};
const repair = (id: string, assetId: string, reportedOn: string, completedOn: string | null, cost: number | null, status = completedOn ? 'COMPLETED' : 'IN_PROGRESS'): RepairIn => ({ id, assetId, reportedOn, completedOn, cost, status });
const REPAIRS: RepairIn[] = [
  repair('r1', 'k7', '2026-11-01', null, 3000),
  repair('r2', 'k1', '2026-06-01', '2026-06-11', null),
  repair('r3', 'k2', '2026-03-01', '2026-03-05', 999),
  repair('r4', 'k5', '2026-08-01', '2026-08-21', 1200),
  repair('r5', 'k6', '2026-09-01', null, 100, 'CANCELLED'),
  repair('r6', 'k8', '2026-10-01', null, 900),
];
const tab = (over: Partial<TabInput> = {}) => computeAssetsTab({
  ...WORLD, fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12', filters: {}, can: { register: true, stockActions: true, adminActions: false },
  repairs: REPAIRS, rents: [{ assetId: 'k3', month: '2026-11', amount: 2000 }], audit: [], generatedAt: 'x', ...over,
});

describe('In use: held by N people', () => {
  it('counts distinct holders of items in use: by person, else by the name trimmed and in any case', () => {
    const k = tab().kpis;
    expect(k.inUse).toBe(4);
    expect(k.inUseHolders).toBe(2); // Asha (p1) and "Ravi Test"
  });
  it('no items in use: 0 holders', () => {
    expect(tab({ filters: { status: 'SPARE' } }).kpis.inUseHolders).toBe(0);
  });
});

describe('Monthly rent', () => {
  it('sums the monthly rent of rented items in stock; counts those with no rent', () => {
    expect(tab().kpis.monthlyRent).toMatchObject({ amount: 3500, items: 3, missing: 1 }); // 2,000 + 1,500; L-4 not recorded; M-4 retired
  });
  it('keeps the 6-month bars from the rent payments', () => {
    expect(tab().kpis.monthlyRent.bars.map((b) => b.amount)).toEqual([0, 0, 0, 0, 2000, 0]);
  });
  it('no rent recorded on any rented item: "—" (null), not 0', () => {
    expect(tab({ filters: { typeId: 'tl', ownership: 'RENTED', search: 'L-4' } }).kpis.monthlyRent).toMatchObject({ amount: null, items: 1, missing: 1 });
  });
  it('no rented items: null amount, 0 items', () => {
    expect(tab({ filters: { ownership: 'OWNED' } }).kpis.monthlyRent).toMatchObject({ amount: null, items: 0, missing: 0 });
  });
  it('the register can show just the rented items with no rent', () => {
    expect(registerRows(WORLD, { rent: 'missing' }).map((r) => r.code)).toEqual(['L-4']);
  });
});

describe('Unassigned 90+ days and spare: worth', () => {
  it('sums the purchase price of the owned items; counts the owned ones with no price; rented ones apart', () => {
    const k = tab().kpis;
    expect(k.unassigned90).toBe(3); // L-4, M-1, M-2
    expect(k.unassignedValue).toEqual({ amount: 10000, missing: 1, rented: 1 });
    expect(k.spareValue).toEqual({ amount: 10000, missing: 1, rented: 1 });
  });
  it('no price recorded on any of them: null', () => {
    expect(tab({ filters: { search: 'M-2' } }).kpis.unassignedValue).toEqual({ amount: null, missing: 1, rented: 0 });
  });
});

describe('Repair cost', () => {
  it('sums the final cost, else the estimate, of repairs reported in the dates on the items shown; counts those with no cost', () => {
    expect(tab().kpis.repairCost).toMatchObject({ amount: 4300, count: 4, missingCost: 1 }); // 3,000 + 1,200 + 100
  });
  it('average days out: back date (or today while open) minus the reported date; cancelled left out', () => {
    expect(tab().kpis.repairCost).toMatchObject({ avgDaysOut: 21.3, completed: 2, open: 1 }); // (34 + 10 + 20) / 3
  });
  it('repairs with no cost at all: null, never ₹0', () => {
    expect(tab({ repairs: [REPAIRS[1]] }).kpis.repairCost).toMatchObject({ amount: null, count: 1, missingCost: 1, avgDaysOut: 10 });
  });
  it('no repairs in the dates: ₹0 with count 0, and no average', () => {
    expect(tab({ repairs: [] }).kpis.repairCost).toMatchObject({ amount: 0, count: 0, missingCost: 0, avgDaysOut: null });
  });
  it('follows the filters', () => {
    expect(tab({ filters: { typeId: 'tl' } }).kpis.repairCost).toMatchObject({ amount: null, count: 1, missingCost: 1 });
  });
});

describe('rent filter validation', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('reflect-metadata');
  const { ValidationPipe } = require('@nestjs/common');
  const { AssetsRegisterQueryDto } = require('../../src/modules/platform/hr-analytics/assets/hr-assets.dto');
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const run = (value: any) => pipe.transform(value, { type: 'query', metatype: AssetsRegisterQueryDto });
  it('accepts rent=missing only', async () => {
    await expect(run({ rent: 'missing' })).resolves.toMatchObject({ rent: 'missing' });
    await expect(run({ rent: 'zero' })).rejects.toBeDefined();
  });
});
