/**
 * HR Management -> Assets: the header filters (category, company, model,
 * status, owned or rented, year added, warranty, age) on a small hand-counted
 * set of synthetic items. No database.
 *
 * Today 2026-12-05, financial year starts in April.
 *   A1 L-1 Laptop  (Computers)  Company   "Dell 5420"  in use (Asha)   owned   bought 2025-06-01  warranty 2027-06-01
 *   A2 L-2 Laptop  (Computers)  VRN       "Dell 5420"  spare, damaged  rented  rented 2024-01-10  warranty 2026-12-20
 *   A3 M-1 Monitor (Displays)   none      "LG 24"      in repair       owned   no date (registered 2026-02-01), no warranty
 *   A4 M-2 Monitor (Displays)   Dot & Dash "LG 24"     spare, missing  owned   bought 2021-03-01  warranty 2024-01-01
 *   A5 P-1 Phone   (no category) Company  ""           with a leaver   owned   bought 2023-05-01  warranty 2027-01-15
 *   A6 L-3 Laptop  retired (scrapped): never in the stock filters
 */
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { computeAssetsTab, computeRegister, computeRequests, filterOptions, registerRows, type AllocIn, type AssetIn, type AssetWorld, type Filters, type PersonIn } from '../../src/modules/platform/hr-analytics/assets/hr-assets.compute';
import { AssetsQueryDto, AssetsRegisterQueryDto } from '../../src/modules/platform/hr-analytics/assets/hr-assets.dto';

const TODAY = '2026-12-05';
const person = (id: string, name: string, over: Partial<PersonIn> = {}): PersonIn => ({ id, name, departmentId: 'd1', departmentName: 'Dept One', leftOn: null, leavesOn: null, joinsOn: null, ...over });
const PEOPLE = [person('p1', 'Asha Test'), person('p2', 'Bilal Test', { leftOn: '2026-11-01' })];
const asset = (id: string, code: string, typeId: string, over: Partial<AssetIn> = {}): AssetIn => ({
  id, code, typeId, typeName: ({ tl: 'Laptop', tm: 'Monitor', tp: 'Phone' } as Record<string, string>)[typeId], brandModel: '', specification: null, serial: null, ownership: 'OWNED', vendor: null, acquiredOn: null, vendorReturnOn: null,
  cost: null, rent: null, status: 'AVAILABLE', chargerIncluded: false, notes: null, createdOn: '2026-01-01', updatedOn: '2026-01-01', ...over,
});
const ASSETS: AssetIn[] = [
  asset('a1', 'L-1', 'tl', { brandModel: 'Dell 5420', entityName: 'Company', status: 'ALLOCATED', acquiredOn: '2025-06-01', warrantyEndsOn: '2027-06-01' }),
  asset('a2', 'L-2', 'tl', { brandModel: 'Dell 5420 ', entityName: 'VRN', ownership: 'RENTED', condition: 'DAMAGED', acquiredOn: '2024-01-10', warrantyEndsOn: '2026-12-20' }),
  asset('a3', 'M-1', 'tm', { brandModel: 'LG 24', status: 'IN_REPAIR', createdOn: '2026-02-01' }),
  asset('a4', 'M-2', 'tm', { brandModel: 'lg 24', entityName: 'Dot & Dash', missingSince: '2026-11-20', acquiredOn: '2021-03-01', warrantyEndsOn: '2024-01-01' }),
  asset('a5', 'P-1', 'tp', { entityName: 'Company', status: 'ALLOCATED', acquiredOn: '2023-05-01', warrantyEndsOn: '2027-01-15' }),
  asset('a6', 'L-3', 'tl', { brandModel: 'Dell 5420', status: 'SCRAPPED', acquiredOn: '2020-01-01' }),
];
const alloc = (id: string, assetId: string, holderId: string, fromDate: string): AllocIn => ({
  id, assetId, holderId, employeeName: PEOPLE.find((p) => p.id === holderId)!.name, fromDate, toDate: null, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT', conditionAtReturn: null, createdOn: fromDate, updatedOn: fromDate,
});
const WORLD: AssetWorld = {
  today: TODAY,
  fyStartMonth: 4,
  assets: ASSETS,
  allocations: [alloc('x1', 'a1', 'p1', '2026-11-10'), alloc('x5', 'a5', 'p2', '2025-01-01')],
  people: PEOPLE,
  types: [
    { id: 'tl', name: 'Laptop', codePrefix: 'L', category: 'Computers' },
    { id: 'tm', name: 'Monitor', codePrefix: 'M', category: 'Displays' },
    { id: 'tp', name: 'Phone', codePrefix: 'P', category: null },
  ],
  departments: [{ id: 'd1', name: 'Dept One' }],
};
const codes = (f: Filters) => registerRows(WORLD, f).map((r) => r.code);
const CAN = { register: true, stockActions: true, adminActions: false };

describe('each header filter narrows the stock rows', () => {
  it('no filter: every item in stock, retired left out', () => {
    expect(codes({})).toEqual(['L-1', 'L-2', 'M-1', 'M-2', 'P-1']);
  });
  it('category (the asset type category; "none" = type without a category)', () => {
    expect(codes({ category: 'Computers' })).toEqual(['L-1', 'L-2']);
    expect(codes({ category: 'Displays' })).toEqual(['M-1', 'M-2']);
    expect(codes({ category: 'none' })).toEqual(['P-1']);
  });
  it('company (entity; "none" = not recorded)', () => {
    expect(codes({ entity: 'Company' })).toEqual(['L-1', 'P-1']);
    expect(codes({ entity: 'VRN' })).toEqual(['L-2']);
    expect(codes({ entity: 'none' })).toEqual(['M-1']);
  });
  it('model (brand and model, trimmed, any case; "none" = not recorded)', () => {
    expect(codes({ model: 'Dell 5420' })).toEqual(['L-1', 'L-2']);
    expect(codes({ model: 'LG 24' })).toEqual(['M-1', 'M-2']);
    expect(codes({ model: 'none' })).toEqual(['P-1']);
  });
  it('status: where it is today, plus the damaged and missing flags', () => {
    expect(codes({ status: 'IN_USE' })).toEqual(['L-1']);
    expect(codes({ status: 'SPARE' })).toEqual(['L-2', 'M-2']);
    expect(codes({ status: 'IN_REPAIR' })).toEqual(['M-1']);
    expect(codes({ status: 'WITH_LEAVER' })).toEqual(['P-1']);
    expect(codes({ status: 'RESERVED' })).toEqual([]);
    expect(codes({ status: 'DAMAGED' })).toEqual(['L-2']);
    expect(codes({ status: 'MISSING' })).toEqual(['M-2']);
  });
  it('owned or rented', () => {
    expect(codes({ ownership: 'RENTED' })).toEqual(['L-2']);
    expect(codes({ ownership: 'OWNED' })).toEqual(['L-1', 'M-1', 'M-2', 'P-1']);
  });
  it('year added: the financial year of the date bought or rented, else of the day it was registered', () => {
    expect(codes({ year: 'fy2025' })).toEqual(['L-1', 'M-1']); // 2025-06-01; M-1 registered 2026-02-01 (FY 25–26)
    expect(codes({ year: 'fy2023' })).toEqual(['L-2', 'P-1']); // 2024-01-10 and 2023-05-01
    expect(codes({ year: 'fy2020' })).toEqual(['M-2']); // 2021-03-01
  });
  it('warranty: active (more than 60 days left), ending in 60 days, ended, not recorded', () => {
    expect(codes({ warranty: 'active' })).toEqual(['L-1']);
    expect(codes({ warranty: 'soon' })).toEqual(['L-2', 'P-1']); // 15 and 41 days left
    expect(codes({ warranty: 'ended' })).toEqual(['M-2']);
    expect(codes({ warranty: 'unknown' })).toEqual(['M-1']);
  });
  it('age from the date bought or rented (the Age profile buckets)', () => {
    expect(codes({ age: '1' })).toEqual(['L-1']); // 1.5 years
    expect(codes({ age: '2' })).toEqual(['L-2']);
    expect(codes({ age: '3' })).toEqual(['P-1']);
    expect(codes({ age: '4' })).toEqual(['M-2']);
    expect(codes({ age: 'unk' })).toEqual(['M-1']);
    expect(codes({ age: '0' })).toEqual([]);
  });
  it('filters combine with each other and with type, department and search', () => {
    expect(codes({ category: 'Computers', ownership: 'OWNED' })).toEqual(['L-1']);
    expect(codes({ model: 'LG 24', status: 'MISSING', warranty: 'ended' })).toEqual(['M-2']);
    expect(codes({ typeId: 'tl', entity: 'VRN' })).toEqual(['L-2']);
    expect(codes({ departmentId: 'd1', entity: 'Company' })).toEqual(['L-1', 'P-1']);
    expect(codes({ search: 'asha', entity: 'Company' })).toEqual(['L-1']);
    expect(codes({ category: 'Displays', entity: 'VRN' })).toEqual([]);
  });
  it('the retired toggle still applies the filters', () => {
    expect(registerRows(WORLD, { model: 'Dell 5420' }, true).map((r) => r.code)).toEqual(['L-1', 'L-2', 'L-3']);
  });
  it('"Returned to vendor" shows only those items, even with retired items hidden', () => {
    const world = { ...WORLD, assets: [...ASSETS, asset('a7', 'L-9', 'tl', { status: 'RETURNED_TO_VENDOR' })] };
    expect(registerRows(world, { status: 'RETURNED_TO_VENDOR' }).map((r) => r.code)).toEqual(['L-9']);
    expect(registerRows(world, {}).map((r) => r.code)).not.toContain('L-9');
  });
});

describe('every endpoint honours the filters', () => {
  const tab = (filters: Filters) => computeAssetsTab({ ...WORLD, fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12', filters, can: CAN, repairs: [], rents: [], audit: [], generatedAt: 'x' });
  it('analytics cards and charts', () => {
    const t = tab({ category: 'Computers' });
    expect(t.kpis.total).toBe(2);
    expect(t.byType.map((b) => b.label)).toEqual(['Laptop']);
    expect(tab({ status: 'DAMAGED' }).kpis.needsAttention.damaged).toBe(1);
  });
  it('register (by asset and by person) and so the CSV', () => {
    const reg = computeRegister(WORLD, { entity: 'Company' }, 'person', false, CAN);
    expect(reg.assets.map((r) => r.code)).toEqual(['L-1', 'P-1']);
    expect(reg.people.map((p) => p.person.name).sort()).toEqual(['Asha Test', 'Bilal Test']);
  });
  it('movements on the requests view', () => {
    const d = computeRequests(WORLD, { requests: [], forms: [], can: CAN, filters: { ownership: 'RENTED' } });
    expect(d.movements).toEqual([]);
    const all = computeRequests(WORLD, { requests: [], forms: [], can: CAN, filters: { category: 'Computers' } });
    expect(all.movements.map((m) => m.code)).toEqual(['L-1']);
  });
  it('a filter that matches nothing gives an empty set, not invented numbers', () => {
    const t = tab({ category: 'Displays', entity: 'VRN' });
    expect(t.kpis.total).toBe(0);
    expect(t.kpis.healthRate.pct).toBeNull();
  });
});

describe('filter options come from the data', () => {
  const o = filterOptions(WORLD);
  it('categories, companies and models present in stock; "none" when some are not recorded', () => {
    expect(o.categories).toEqual([{ id: 'Computers', label: 'Computers' }, { id: 'Displays', label: 'Displays' }, { id: 'none', label: 'No category' }]);
    expect(o.entities).toEqual([{ id: 'Company', label: 'Company' }, { id: 'Dot & Dash', label: 'Dot & Dash' }, { id: 'VRN', label: 'VRN' }, { id: 'none', label: 'Company not recorded' }]);
    expect(o.models).toEqual([{ id: 'Dell 5420', label: 'Dell 5420' }, { id: 'LG 24', label: 'LG 24' }, { id: 'none', label: 'Model not recorded' }]);
  });
  it('years added, newest first, as financial years', () => {
    expect(o.years).toEqual([{ id: 'fy2025', label: 'Added FY 25–26' }, { id: 'fy2023', label: 'Added FY 23–24' }, { id: 'fy2020', label: 'Added FY 20–21' }]);
  });
  it('the fixed lists', () => {
    expect(o.statuses.map((s) => s.id)).toEqual(['IN_USE', 'SPARE', 'RESERVED', 'IN_REPAIR', 'DAMAGED', 'MISSING', 'WITH_LEAVER', 'RETURNED_TO_VENDOR']);
    expect(o.ownerships).toEqual([{ id: 'OWNED', label: 'Owned' }, { id: 'RENTED', label: 'Rented' }]);
    expect(o.warranties.map((w) => w.id)).toEqual(['active', 'soon', 'ended', 'unknown']);
    expect(o.ages.map((a) => a.id)).toEqual(['0', '1', '2', '3', '4', 'unk']);
  });
  it('a financial year starting in January reads as the calendar year', () => {
    expect(filterOptions({ ...WORLD, fyStartMonth: 1 }).years[0]).toEqual({ id: 'fy2026', label: 'Added 2026' });
  });
  it('the analytics response carries the options', () => {
    const t = computeAssetsTab({ ...WORLD, fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12', filters: {}, can: CAN, repairs: [], rents: [], audit: [], generatedAt: 'x' });
    expect(t.filters.categories.length).toBe(3);
    expect(t.filters.models.length).toBe(3);
  });
  it('lists only choices that match at least one item, so no choice leads to an empty page', () => {
    const t = computeAssetsTab({ ...WORLD, fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12', filters: {}, can: CAN, repairs: [], rents: [], audit: [], generatedAt: 'x' });
    const lists: Array<[keyof typeof t.filters, keyof Filters]> = [['departments', 'departmentId'], ['types', 'typeId'], ['categories', 'category'], ['entities', 'entity'], ['models', 'model'], ['statuses', 'status'], ['ownerships', 'ownership'], ['years', 'year'], ['warranties', 'warranty'], ['ages', 'age']];
    for (const [list, key] of lists) {
      for (const o of t.filters[list] as Array<{ id: string }>) expect([list, o.id, codes({ [key]: o.id } as Filters).length > 0]).toEqual([list, o.id, true]);
    }
    // Reserved: no item is reserved here, so it is not offered; nor is Age under 1 y (no item that new).
    expect(t.filters.statuses.map((s) => s.id)).not.toContain('RESERVED');
    expect(t.filters.ages.map((a) => a.id)).toEqual(['1', '2', '3', '4', 'unk']);
    // A type with no item in stock is not offered.
    const withEmptyType = computeAssetsTab({ ...WORLD, types: [...WORLD.types, { id: 'tx', name: 'Projector', codePrefix: 'X', category: null }], fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12', filters: {}, can: CAN, repairs: [], rents: [], audit: [], generatedAt: 'x' });
    expect(withEmptyType.filters.types.map((x) => x.label)).toEqual(['Laptop', 'Monitor', 'Phone']);
  });
});

describe('the dates picked narrow the items to those added in them', () => {
  it('added = date bought or rented, else the day registered; both ends count', () => {
    expect(codes({ addedFrom: '2025-01-01', addedTo: '2025-12-31' })).toEqual(['L-1']);
    expect(codes({ addedFrom: '2026-02-01', addedTo: '2026-02-28' })).toEqual(['M-1']);
    expect(codes({ addedFrom: '2021-01-01', addedTo: '2026-12-31' })).toEqual(['L-1', 'L-2', 'M-1', 'M-2', 'P-1']);
  });
  it('the cards count only those items, and say dates were picked', () => {
    const t = computeAssetsTab({ ...WORLD, fyStartMonth: 4, fromMonth: '2025-01', toMonth: '2025-12', filters: { addedFrom: '2025-01-01', addedTo: '2025-12-31' }, can: CAN, repairs: [], rents: [], audit: [], generatedAt: 'x' });
    expect(t.kpis.total).toBe(1);
    expect(t.range.datesPicked).toBe(true);
    expect(t.range.earliestMonth).toBe('2021-03');
    // The choices offered are those with items in the dates picked.
    expect(t.filters.types.map((x) => x.label)).toEqual(['Laptop']);
  });
});

describe('filter validation (the same pipe options as main.ts)', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const run = (metatype: any, value: any) => pipe.transform(value, { type: 'query', metatype });
  const bad = async (metatype: any, value: any) => {
    await expect(run(metatype, value)).rejects.toBeDefined();
  };
  it('accepts every valid value', async () => {
    const q = await run(AssetsQueryDto, { category: ' Computers ', entity: 'Dot & Dash', model: 'Dell 5420', status: 'MISSING', ownership: 'RENTED', year: 'fy2025', warranty: 'soon', age: 'unk' });
    expect(q).toMatchObject({ category: 'Computers', entity: 'Dot & Dash', model: 'Dell 5420', status: 'MISSING', ownership: 'RENTED', year: 'fy2025', warranty: 'soon', age: 'unk' });
    await expect(run(AssetsRegisterQueryDto, { entity: 'none', category: 'none', model: 'none', age: '4' })).resolves.toBeDefined();
  });
  it('rejects values outside the lists', async () => {
    await bad(AssetsQueryDto, { entity: 'Someone Else' });
    await bad(AssetsQueryDto, { status: 'LEFT' });
    await bad(AssetsQueryDto, { ownership: 'LEASED' });
    await bad(AssetsQueryDto, { year: '2025' });
    await bad(AssetsQueryDto, { warranty: 'forever' });
    await bad(AssetsQueryDto, { age: '9' });
    await bad(AssetsRegisterQueryDto, { category: 'x'.repeat(81) });
    await bad(AssetsRegisterQueryDto, { model: 'x'.repeat(201) });
    await bad(AssetsRegisterQueryDto, { colour: 'red' });
  });
});
