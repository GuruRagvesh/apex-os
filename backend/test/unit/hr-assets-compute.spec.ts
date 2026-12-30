/**
 * HR Management -> Assets: the counting rules on a small hand-counted set of
 * synthetic people and items. No database.
 *
 * Today Saturday 2026-12-05, financial year starts in April (range Apr–Dec 2026).
 *   P1 Asha  Dept One  current          holds L-1
 *   P2 Bilal Dept One  current          returned M-1 in Aug ("Screen scratched")
 *   P3 Chen  Dept Two  left 2026-11-30  still holds L-2
 *   P4 Dev   Dept Two  joins 2026-12-20
 *   P5 Ela   Dept One  leaves 2026-12-15, holds M-3 (unclear record)
 *   L-3 rented, in repair since 2026-11-01; M-2 spare, never given; L-4 scrapped.
 */
import {
  computeAssetsTab,
  computeRegister,
  computeRequests,
  computeStory,
  registerCsv,
  registerRows,
  safeCell,
  requestForm,
  stateOf,
  type AllocIn,
  type AssetIn,
  type AssetWorld,
  type PersonIn,
  type TabInput,
} from '../../src/modules/platform/hr-analytics/assets/hr-assets.compute';

const TODAY = '2026-12-05';
const D1 = { id: 'd1', name: 'Dept One' };
const D2 = { id: 'd2', name: 'Dept Two' };
const person = (id: string, name: string, dep: typeof D1, over: Partial<PersonIn> = {}): PersonIn => ({ id, name, departmentId: dep.id, departmentName: dep.name, leftOn: null, leavesOn: null, joinsOn: null, ...over });
const PEOPLE: PersonIn[] = [
  person('p1', 'Asha', D1),
  person('p2', 'Bilal', D1),
  person('p3', 'Chen', D2, { leftOn: '2026-11-30' }),
  person('p4', 'Dev', D2, { joinsOn: '2026-12-20' }),
  person('p5', 'Ela', D1, { leavesOn: '2026-12-15' }),
];
const asset = (id: string, code: string, typeId: string, over: Partial<AssetIn> = {}): AssetIn => ({
  id, code, typeId, typeName: typeId === 'tl' ? 'Laptop' : 'Monitor', brandModel: typeId === 'tl' ? 'Dell Latitude' : 'LG 24', specification: null, serial: null,
  ownership: 'OWNED', vendor: null, acquiredOn: null, vendorReturnOn: null, cost: null, rent: null, status: 'AVAILABLE', chargerIncluded: false, notes: null,
  createdOn: '2026-01-01', updatedOn: '2026-01-01', ...over,
});
const ASSETS: AssetIn[] = [
  asset('a1', 'L-1', 'tl', { status: 'ALLOCATED', cost: 60000, acquiredOn: '2025-06-01', vendor: 'Dell India', serial: 'SN1', specification: 'i5 · 16 GB' }),
  asset('a2', 'L-2', 'tl', { status: 'ALLOCATED', cost: 50000, acquiredOn: '2022-01-01', vendor: 'dell india', specification: 'i5 · 16 GB' }),
  asset('a3', 'L-3', 'tl', { status: 'IN_REPAIR', ownership: 'RENTED', rent: 2000, acquiredOn: '2026-05-01', serial: 'SN3' }),
  asset('a4', 'M-1', 'tm', { cost: 10000, acquiredOn: '2024-03-01' }),
  asset('a5', 'M-2', 'tm', { createdOn: '2026-11-20' }),
  asset('a6', 'L-4', 'tl', { status: 'SCRAPPED', acquiredOn: '2021-01-01', updatedOn: '2026-07-01' }),
  asset('a7', 'M-3', 'tm', { status: 'ALLOCATED', cost: 8000, acquiredOn: '2023-12-01' }),
];
const alloc = (id: string, assetId: string, holderId: string | null, fromDate: string, over: Partial<AllocIn> = {}): AllocIn => ({
  id, assetId, holderId, employeeName: PEOPLE.find((p) => p.id === holderId)?.name ?? 'Unknown', fromDate, toDate: null, returned: false,
  workflowStatus: 'ACTIVE_ASSIGNMENT', conditionAtReturn: null, createdOn: fromDate, updatedOn: fromDate, ...over,
});
const ALLOCS: AllocIn[] = [
  alloc('x1', 'a1', 'p1', '2026-04-10'),
  alloc('x2', 'a2', 'p3', '2025-01-01'),
  alloc('x4', 'a4', 'p2', '2026-02-01', { returned: true, toDate: '2026-08-01', conditionAtReturn: 'Screen scratched' }),
  alloc('x7', 'a7', 'p5', '2026-12-01', { workflowStatus: 'CHECK_WITH_HR' }),
];
const WORLD: AssetWorld = {
  today: TODAY,
  assets: ASSETS,
  allocations: ALLOCS,
  people: PEOPLE,
  types: [{ id: 'tl', name: 'Laptop', codePrefix: 'L' }, { id: 'tm', name: 'Monitor', codePrefix: 'M' }],
  departments: [D1, D2],
};
const CAN = { register: true, stockActions: true, adminActions: false };
const tab = (over: Partial<TabInput> = {}) =>
  computeAssetsTab({
    ...WORLD,
    fyStartMonth: 4,
    fromMonth: '2026-04',
    toMonth: '2026-12',
    filters: {},
    can: CAN,
    repairs: [
      { id: 'r1', assetId: 'a3', reportedOn: '2026-11-01', completedOn: null, cost: 3000, status: 'IN_PROGRESS' },
      { id: 'r2', assetId: 'a1', reportedOn: '2026-03-15', completedOn: '2026-03-20', cost: 1500, status: 'COMPLETED' },
    ],
    rents: [{ assetId: 'a3', month: '2026-11', amount: 2000 }, { assetId: 'a3', month: '2026-12', amount: 2000 }],
    audit: [
      { actor: 'Admin One', action: 'CREATE', entityType: 'ASSET_ALLOCATION', entityId: 'x1', on: '2026-04-10' },
      { actor: 'Admin One', action: 'RETURN', entityType: 'ASSET_ALLOCATION', entityId: 'x4', on: '2026-08-01' },
      { actor: 'Admin One', action: 'CREATE', entityType: 'ASSET_REPAIR', entityId: 'r1', on: '2026-11-01' },
      { actor: 'Admin One', action: 'CREATE', entityType: 'ASSET_ALLOCATION', entityId: 'old', on: '2026-01-01' },
    ],
    generatedAt: '2026-12-05T06:00:00.000Z',
    ...over,
  });

describe('where each item is today', () => {
  const people = new Map(PEOPLE.map((p) => [p.id, p]));
  it('classifies every state', () => {
    const states = Object.fromEntries(registerRows(WORLD, {}, true).map((r) => [r.code, r.state]));
    expect(states).toEqual({ 'L-1': 'IN_USE', 'L-2': 'WITH_LEAVER', 'L-3': 'IN_REPAIR', 'L-4': 'LEFT', 'M-1': 'SPARE', 'M-2': 'SPARE', 'M-3': 'IN_USE' });
  });
  it('RESERVED with no holder is reserved; an unmatched holder still counts as in use', () => {
    expect(stateOf(asset('z', 'Z', 'tl', { status: 'RESERVED' }), undefined, people)).toBe('RESERVED');
    expect(stateOf(asset('z', 'Z', 'tl', { status: 'ALLOCATED' }), alloc('zz', 'z', null, '2026-01-01'), people)).toBe('IN_USE');
  });
  it('left items are not stock', () => {
    expect(registerRows(WORLD, {}).map((r) => r.code)).not.toContain('L-4');
  });
});

describe('the cards', () => {
  const k = tab().kpis;
  it('total, in use, spare', () => {
    expect([k.total, k.inUse, k.spare, k.joinersNext30]).toEqual([6, 2, 2, 1]);
    expect(k.byOwnership).toEqual({ owned: 5, rented: 1 });
  });
  it('needs attention = in repair + with leavers + unclear (+ damaged + missing, none here)', () => {
    expect(k.needsAttention).toEqual({ count: 3, inRepair: 1, withLeavers: 1, unclear: 1, longRepairs: 1, damaged: 0, missing: 0, alert: true });
  });
  it('health rate and unassigned 90+ days', () => {
    expect(k.healthRate).toEqual({ pct: 50, healthy: 3, total: 6 });
    expect(k.unassigned90).toBe(1); // M-1, idle since 1 Aug; M-2 registered 15 days ago
  });
  it('monthly rent from the rent rows; repair cost of the dates picked', () => {
    expect(k.monthlyRent.amount).toBe(2000);
    expect(k.monthlyRent.bars.map((b) => [b.month, b.amount])).toEqual([['2026-07', 0], ['2026-08', 0], ['2026-09', 0], ['2026-10', 0], ['2026-11', 2000], ['2026-12', 2000]]);
    expect(k.repairCost.amount).toBe(3000); // the March repair is before April
  });
  it('monthly rent is the rent written on the rented items, whatever the payments (the bars follow the payments)', () => {
    expect(tab({ rents: [] }).kpis.monthlyRent.amount).toBe(2000);
    expect(tab({ rents: [] }).kpis.monthlyRent.bars.every((b) => b.amount === 0)).toBe(true);
  });
  it('no rent written on any rented item: "—", not 0', () => {
    expect(tab({ assets: ASSETS.map((a) => (a.id === 'a3' ? { ...a, rent: null } : a)) }).kpis.monthlyRent).toMatchObject({ amount: null, items: 1, missing: 1 });
  });
  it('rented items with no rent written down: rent a year is "—", not 0', () => {
    const t = tab({ assets: ASSETS.map((a) => (a.id === 'a3' ? { ...a, rent: null } : a)) });
    expect(t.money.rentVsBuy.rented).toEqual({ items: 1, rentYear: null });
    expect(t.money.valueByType.find((v) => v.type === 'Laptop')?.rentYear).toBeNull();
    expect(t.money.valueByType.find((v) => v.type === 'Monitor')?.rentYear).toBeNull();
  });
});

describe('analytics', () => {
  const t = tab();
  it('next 30 days: joiners, and leavers who still hold items', () => {
    expect(t.next30.joiners.map((j) => [j.name, j.joinsOn, j.items])).toEqual([['Dev', '2026-12-20', 0]]);
    expect(t.next30.leavers.map((j) => [j.name, j.leavesOn, j.items])).toEqual([['Ela', '2026-12-15', 1]]);
  });
  it('by type and by department', () => {
    expect(t.byType.map((x) => [x.label, x.total, x.inUse, x.spare, x.inRepair, x.withLeavers])).toEqual([['Laptop', 3, 1, 0, 1, 1], ['Monitor', 3, 1, 2, 0, 0]]);
    expect(t.byDepartment.map((x) => [x.label, x.items, x.people, x.perPerson, x.withLeavers])).toEqual([['Dept One', 2, 2, 1, 0], ['Dept Two', 1, 1, 1, 1]]);
  });
  it('available stock: check first when the last return noted damage', () => {
    expect(t.available).toEqual([{ type: 'Monitor', ready: 1, checkFirst: 1 }]);
  });
  it('needing attention, longest first', () => {
    expect(t.attention.map((x) => [x.code, x.reason, x.days])).toEqual([['L-3', 'IN_REPAIR', 34], ['L-2', 'WITH_LEAVER', 5], ['M-3', 'UNCLEAR', 4]]);
  });
  it('age by type and repairs per 10 by age', () => {
    expect(t.ageByType).toEqual([{ type: 'Laptop', buckets: [1, 1, 0, 0, 1, 0] }, { type: 'Monitor', buckets: [0, 0, 1, 1, 0, 1] }]);
    expect(t.repairsPer10ByAge.slice(0, 2)).toEqual([{ bucket: 'Under 1 y', items: 1, repairs: 1, per10: 10 }, { bucket: '1–2 y', items: 1, repairs: 1, per10: 10 }]);
    expect(t.repairsPer10ByAge[5]).toEqual({ bucket: 'Unknown', items: 1, repairs: 0, per10: 0 });
  });
  it('configurations from brand/model and the text spec', () => {
    expect(t.configurations.slice(0, 2)).toEqual([{ type: 'Monitor', config: 'LG 24', count: 3 }, { type: 'Laptop', config: 'Dell Latitude · i5 · 16 GB', count: 2 }]);
  });
  it('lifecycle: came in and left by year, why items left, moves by month', () => {
    expect(t.lifecycle.byYear).toEqual([
      { year: '2021', bought: 1, rented: 0, left: 0 },
      { year: '2022', bought: 1, rented: 0, left: 0 },
      { year: '2023', bought: 1, rented: 0, left: 0 },
      { year: '2024', bought: 1, rented: 0, left: 0 },
      { year: '2025', bought: 1, rented: 0, left: 0 },
      { year: '2026', bought: 1, rented: 1, left: 1 },
    ]);
    expect(t.lifecycle.whyLeft).toEqual([{ reason: 'Scrapped', count: 1 }]);
    const moves = Object.fromEntries(t.lifecycle.movesByMonth.filter((m) => m.given || m.returned).map((m) => [m.month, [m.given, m.returned]]));
    expect(moves).toEqual({ '2026-04': [1, 0], '2026-08': [0, 1], '2026-12': [1, 0] });
  });
  it('money: rent vs buying and by vendor (names merged ignoring case)', () => {
    expect(t.money.rentVsBuy).toEqual({ rented: { items: 1, rentYear: 24000 }, owned: { items: 5, value: 128000 } });
    expect(t.money.byVendor).toEqual([{ vendor: 'No vendor', bought: 3, rented: 1 }, { vendor: 'Dell India', bought: 2, rented: 0 }]);
  });
  it('handled by admin counts only the dates picked', () => {
    expect(t.handledByAdmin).toEqual([{ actor: 'Admin One', given: 1, taken: 1, repairs: 1 }]);
  });
  it('data completeness', () => {
    expect(Object.fromEntries(t.completeness.map((c) => [c.field, `${c.filled}/${c.total}`]))).toEqual({ type: '6/6', serial: '2/6', acquiredOn: '5/6', vendor: '2/6', price: '5/6', holder: '6/6' });
  });
  it('no part waits for a schema change any more (company, problem and specs are recorded fields)', () => {
    expect(t.needsSchema).toEqual([]);
  });
});

describe('filters', () => {
  it('department = the holder\'s department; spare items have none', () => {
    expect(registerRows(WORLD, { departmentId: 'd1' }).map((r) => r.code)).toEqual(['L-1', 'M-3']);
  });
  it('type and search', () => {
    expect(registerRows(WORLD, { typeId: 'tm' }).map((r) => r.code)).toEqual(['M-1', 'M-2', 'M-3']);
    expect(registerRows(WORLD, { search: 'chen' }).map((r) => r.code)).toEqual(['L-2']);
  });
  it('the cards follow the filters', () => {
    expect(tab({ filters: { typeId: 'tm' } }).kpis.total).toBe(3);
  });
});

describe('register', () => {
  it('by person groups open items; a leaver is marked; needs attention filters', () => {
    const r = computeRegister(WORLD, {}, 'person', false, CAN);
    expect(r.people.map((p) => [p.person.name, p.left, p.items.map((i) => i.code)])).toEqual([['Asha', false, ['L-1']], ['Chen', true, ['L-2']], ['Ela', false, ['M-3']]]);
    const att = computeRegister(WORLD, {}, 'asset', true, CAN);
    expect([att.attentionCount, att.total, att.assets.map((a) => a.code)]).toEqual([3, 6, ['L-2', 'L-3', 'M-3']]);
  });
  it('by person carries the job title when recorded, null when not', () => {
    const world = { ...WORLD, people: WORLD.people.map((p) => (p.id === 'p1' ? { ...p, designation: 'Trainer' } : p)) };
    const r = computeRegister(world, {}, 'person', false, CAN);
    expect(r.people.map((p) => [p.person.name, p.person.designation, p.person.department])).toEqual([['Asha', 'Trainer', 'Dept One'], ['Chen', null, 'Dept Two'], ['Ela', null, 'Dept One']]);
  });
  it('CSV: one row per item, formula-safe', () => {
    const rows = registerRows({ ...WORLD, assets: [asset('q', 'Q-1', 'tl', { brandModel: '=HYPERLINK("x")' })], allocations: [] }, {});
    const csv = registerCsv(rows);
    expect(csv.split('\r\n')).toHaveLength(3);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(safeCell('+1')).toBe("'+1");
  });
});

describe('requests and movements', () => {
  const data = computeRequests(WORLD, {
    can: CAN,
    filters: {},
    requests: [
      { id: 'q1', code: 'AR-1', kind: 'NEW', employeeId: 'p1', employeeName: 'Asha', department: null, items: 'Laptop', reason: 'New joiner kit', raisedOn: '2026-11-28', status: 'SUBMITTED', decision: null, ticketId: 't1' },
      { id: 'q2', code: 'AR-2', kind: 'RETURN', employeeId: null, employeeName: 'Old Name', department: 'Dept Two', items: 'Monitor', reason: 'Leaving', raisedOn: '2026-10-01', status: 'APPROVED', decision: 'APPROVED', ticketId: null },
    ],
    forms: [{ id: 'f1', code: 'AF-1', purpose: 'ASSIGN', status: 'SENT', recipient: 'Asha', department: null, sentOn: '2026-12-01', items: 1 }],
  });
  it('open first, waiting days, decide route', () => {
    expect(data.requests.map((r) => [r.code, r.open, r.waitingDays, r.via, r.person.department])).toEqual([['AR-1', true, 7, 'ticket', 'Dept One'], ['AR-2', false, 0, 'legacy', 'Dept Two']]);
  });
  it('photo count per request (Block 7 item 3b): 0 when none or not given', () => {
    expect(data.requests.map((r) => r.photos)).toEqual([0, 0]);
    const d = computeRequests(WORLD, { can: CAN, filters: {}, requests: [{ id: 'q9', code: 'AR-9', kind: 'NEW', employeeId: 'p1', employeeName: 'Asha', department: null, items: 'Laptop', reason: 'x', raisedOn: '2026-12-01', status: 'SUBMITTED', decision: null, ticketId: 't9', photos: 2 }], forms: [] });
    expect(d.requests[0].photos).toBe(2);
  });
  it('movements of the last 4 months', () => {
    expect(data.movements.map((m) => [m.code, m.kind, m.on])).toEqual([['M-3', 'GIVEN', '2026-12-01']]);
  });
  it('movements carry the holder department; forms keep the department recorded on the form', () => {
    expect(data.movements.map((m) => [m.code, m.department])).toEqual([['M-3', 'Dept One']]);
    const d = computeRequests(WORLD, { can: CAN, filters: {}, requests: [], forms: [
      { id: 'f2', code: 'AF-2', purpose: 'ASSIGN', status: 'SENT', recipient: 'Asha', department: 'Dept One', sentOn: '2026-12-02', items: 1 },
      { id: 'f3', code: 'AF-3', purpose: 'ASSIGN', status: 'SENT', recipient: 'Bilal', department: null, sentOn: '2026-12-01', items: 1 },
    ] });
    expect(d.forms.map((f) => [f.code, f.department])).toEqual([['AF-2', 'Dept One'], ['AF-3', null]]);
  });
  it('kind label, the next step and the header counts (Block 7 item 3a)', () => {
    const base = { employeeId: 'p1', employeeName: 'Asha', department: null, items: 'L-1 Laptop', reason: 'x', raisedOn: '2026-12-01', ticketId: 't' };
    const d = computeRequests(WORLD, {
      can: CAN,
      filters: {},
      requests: [
        { ...base, id: 'w', code: 'AR-W', kind: 'ASSET_REQUEST', status: 'SUBMITTED', decision: null },
        { ...base, id: 't1', code: 'AR-T1', kind: 'GIVE_TO_COLLEAGUE', status: 'ACCEPTED', decision: 'ACCEPTED', transferTo: 'Bilal', transferForms: ['HANDOVER', 'ASSIGN'] },
        { ...base, id: 't2', code: 'AR-T2', kind: 'GIVE_TO_COLLEAGUE', status: 'ACCEPTED', decision: 'ACCEPTED', transferTo: 'Bilal', readyOn: '2026-12-02' },
        { ...base, id: 't3', code: 'AR-T3', kind: 'GIVE_TO_COLLEAGUE', status: 'COMPLETED', decision: 'ACCEPTED', transferTo: null, readyOn: '2026-12-02', handedOverOn: '2026-12-03' },
        { ...base, id: 'l1', code: 'AR-L1', kind: 'LOST_OR_STOLEN', status: 'COMPLETED', decision: 'ACCEPTED', lostOn: '2026-11-30', lostPlace: 'Client office' },
        { ...base, id: 'c1', code: 'AR-C1', kind: 'ASSET_REPLACEMENT', status: 'CANCELLED', decision: null, cancelledOn: '2026-12-02', cancelReason: 'Not needed' },
        { ...base, id: 'n1', code: 'AR-N1', kind: 'ASSET_REQUEST', status: 'COMPLETED', decision: 'ACCEPTED' },
        { ...base, id: 'g1', code: 'AR-G1', kind: 'ASSET_REQUEST', status: 'FULFILLED', decision: null, ticketId: null },
      ],
      forms: [],
    });
    const by = new Map(d.requests.map((r) => [r.code, r]));
    expect(['AR-W', 'AR-T1', 'AR-T2', 'AR-T3', 'AR-L1', 'AR-C1', 'AR-N1', 'AR-G1'].map((c) => [c, by.get(c)!.kindLabel, by.get(c)!.next])).toEqual([
      ['AR-W', 'New item', 'decide'],
      // Its two forms move it, so no Ready button; it still counts as to hand over.
      ['AR-T1', 'Give to a colleague', null],
      ['AR-T2', 'Give to a colleague', 'handover'],
      ['AR-T3', 'Give to a colleague', null],
      ['AR-L1', 'Lost or stolen', null],
      ['AR-C1', 'Replacement', null],
      ['AR-N1', 'New item', null],
      ['AR-G1', 'New item', null],
    ]);
    expect(by.get('AR-T1')!.form).toEqual({ kind: 'send', purposes: ['HANDOVER', 'ASSIGN'], together: true });
    expect(by.get('AR-T1')).toMatchObject({ transferTo: 'Bilal', readyOn: null, handedOverOn: null });
    // A colleague who is gone shows as not recorded, never a made-up name.
    expect(by.get('AR-T3')!.transferTo).toBeNull();
    expect(by.get('AR-L1')).toMatchObject({ lostOn: '2026-11-30', lostPlace: 'Client office' });
    expect(by.get('AR-C1')).toMatchObject({ open: false, cancelledOn: '2026-12-02', cancelReason: 'Not needed' });
    expect(d.counts).toEqual({ waiting: 1, toHandOver: 2 });
    // The rows with a button first.
    expect(d.requests.slice(0, 3).map((r) => r.code).sort()).toEqual(['AR-T1', 'AR-T2', 'AR-W']);
  });
  it('waiting for the manager (Block 7 item 8): no HR button yet, not counted as waiting for HR, says who', () => {
    const base = { employeeId: 'p1', employeeName: 'Asha', department: null, items: 'Laptop', reason: 'x', raisedOn: '2026-12-01', ticketId: 't', status: 'SUBMITTED', decision: null };
    const d = computeRequests(WORLD, {
      can: CAN,
      filters: {},
      requests: [
        { ...base, id: 'm1', code: 'AR-M1', kind: 'ASSET_REQUEST', waitingForManager: 'Mira Testname' },
        { ...base, id: 'm2', code: 'AR-M2', kind: 'ASSET_REPLACEMENT', waitingForManager: null },
        { ...base, id: 'r1', code: 'AR-R1', kind: 'ASSET_REPAIR' },
      ],
      forms: [],
    });
    const by = new Map(d.requests.map((r) => [r.code, r]));
    expect(by.get('AR-M1')).toMatchObject({ next: null, open: true, waitingForManager: 'Mira Testname' });
    expect(by.get('AR-M2')).toMatchObject({ next: 'decide', waitingForManager: null });
    expect(by.get('AR-R1')).toMatchObject({ kindLabel: 'Repair or damage', next: 'decide' });
    expect(d.counts.waiting).toBe(2);
  });
  it('a form went out without an item: Form opens that form until it is done, then sends the next one', () => {
    const row = (status: string, stillToGive: boolean) => requestForm({ kind: 'ASSET_REQUEST', status: 'ACCEPTED', decision: 'ACCEPTED', ticketId: 't', employeeId: 'p1', formPurposes: ['ASSIGN'], linkedForm: { id: 'form-1', code: 'AF-7', status }, stillToGive } as any).kind;
    expect(row('SENT', true)).toBe('open');
    expect(row('COMPLETED', true)).toBe('send');
    expect(row('COMPLETED', false)).toBe('open');
  });
  it('the Form button per row: open the linked form, send one when it fits, or say why not', () => {
    const base = { employeeId: 'p1', employeeName: 'Asha', department: null, items: 'Laptop', reason: 'x', raisedOn: '2026-12-01', ticketId: 't' };
    const ok = { status: 'ACCEPTED', decision: 'ACCEPTED' };
    const d = computeRequests(WORLD, {
      can: CAN,
      filters: {},
      requests: [
        { ...base, ...ok, id: 'f1', code: 'AR-F1', kind: 'ASSET_REQUEST', formPurposes: ['ASSIGN'], linkedForm: { id: 'form-1', code: 'AF-7', status: 'SENT' } },
        { ...base, ...ok, id: 'f2', code: 'AR-F2', kind: 'ASSET_REQUEST', formPurposes: ['ASSIGN'] },
        { ...base, ...ok, id: 'f3', code: 'AR-F3', kind: 'ASSET_REPLACEMENT', formPurposes: ['ASSIGN', 'HANDOVER'] },
        { ...base, ...ok, id: 'f4', code: 'AR-F4', kind: 'GIVE_TO_COLLEAGUE', formPurposes: [] },
        { ...base, id: 'f5', code: 'AR-F5', kind: 'ASSET_REQUEST', status: 'SUBMITTED', decision: null, formPurposes: ['ASSIGN'], waitingForManager: 'Mira Testname' },
        { ...base, id: 'f6', code: 'AR-F6', kind: 'ASSET_REQUEST', status: 'SUBMITTED', decision: null, formPurposes: ['ASSIGN'] },
        { ...base, id: 'f7', code: 'AR-F7', kind: 'ASSET_REQUEST', status: 'REJECTED', decision: 'REJECTED', formPurposes: ['ASSIGN'] },
        { ...base, id: 'f8', code: 'AR-F8', kind: 'ASSET_REQUEST', status: 'CANCELLED', decision: null, cancelledOn: '2026-12-02', formPurposes: ['ASSIGN'] },
        { ...base, id: 'f9', code: 'AR-F9', kind: 'ASSET_REQUEST', status: 'APPROVED', decision: 'APPROVED', ticketId: null },
        { ...base, ...ok, id: 'f10', code: 'AR-F10', kind: 'ASSET_REQUEST', employeeId: null, formPurposes: ['ASSIGN'] },
        { ...base, ...ok, id: 'f11', code: 'AR-F11', kind: 'ASSET_REQUEST', status: 'COMPLETED', formPurposes: ['ASSIGN'] },
        { ...base, id: 'f12', code: 'AR-F12', kind: 'ASSET_REQUEST', status: 'SUBMITTED', decision: null, formPurposes: ['ASSIGN'], waitingForManager: 'Not recorded' },
      ],
      forms: [],
    });
    const form = new Map(d.requests.map((r) => [r.code, r.form]));
    expect(form.get('AR-F1')).toEqual({ kind: 'open', id: 'form-1', code: 'AF-7', status: 'SENT' });
    expect(form.get('AR-F2')).toEqual({ kind: 'send', purposes: ['ASSIGN'] });
    expect(form.get('AR-F3')).toEqual({ kind: 'send', purposes: ['ASSIGN', 'HANDOVER'] });
    expect(form.get('AR-F4')).toEqual({ kind: 'none', why: 'No asset form for Give to a colleague: Handed over moves the item' });
    expect(form.get('AR-F5')).toEqual({ kind: 'none', why: 'Waiting for Mira Testname (manager) first' });
    expect(form.get('AR-F6')).toEqual({ kind: 'none', why: 'Approve the request first' });
    expect(form.get('AR-F7')).toEqual({ kind: 'none', why: 'Not approved: no form' });
    expect(form.get('AR-F8')).toEqual({ kind: 'none', why: 'Cancelled: no form' });
    expect(form.get('AR-F9')).toEqual({ kind: 'none', why: 'Old Inventory request: use + New asset forms' });
    expect(form.get('AR-F10')).toEqual({ kind: 'none', why: 'The employee is not an active Apex user' });
    expect(form.get('AR-F11')).toEqual({ kind: 'none', why: 'Request complete' });
    expect(form.get('AR-F12')).toEqual({ kind: 'none', why: 'Waiting for the manager first' });
  });
  it('department filter on requests', () => {
    const d2 = computeRequests(WORLD, { can: CAN, filters: { departmentId: 'd2' }, requests: [{ id: 'q1', code: 'AR-1', kind: 'NEW', employeeId: 'p1', employeeName: 'Asha', department: null, items: 'Laptop', reason: 'x', raisedOn: '2026-11-28', status: 'SUBMITTED', decision: null, ticketId: 't1' }], forms: [] });
    expect(d2.requests).toHaveLength(0);
  });
});

describe('one item\'s story', () => {
  it('registered, given, returned, in date order', () => {
    const s = computeStory(WORLD, 'a4', [], [])!;
    expect(s.events.map((e) => [e.on, e.kind, e.text])).toEqual([
      ['2024-03-01', 'REGISTERED', 'Bought'],
      ['2026-02-01', 'GIVEN', 'Given to Bilal'],
      ['2026-08-01', 'RETURNED', 'Returned by Bilal · Screen scratched'],
    ]);
  });
  it('a transfer from a request is written in the story', () => {
    const s = computeStory(WORLD, 'a1', [], [{ actor: 'HR One', action: 'TRANSFERRED', entityType: 'ASSET', entityId: 'a1', on: '2026-12-04', after: { holder: 'Bilal' } }])!;
    expect(s.events.find((e) => e.on === '2026-12-04')).toEqual({ on: '2026-12-04', kind: 'CHANGE', text: 'Given to Bilal (Give to a colleague)', by: 'HR One' });
  });
  it('unknown id gives null', () => {
    expect(computeStory(WORLD, 'nope', [], [])).toBeNull();
  });
});

describe('register fields on register rows and the story', () => {
  const world: AssetWorld = {
    ...WORLD,
    types: [{ id: 'tl', name: 'Laptop', codePrefix: 'L', hasSpecs: true }, { id: 'tm', name: 'Monitor', codePrefix: 'M' }],
    assets: [
      asset('r1', 'L-9', 'tl', {
        brandModel: 'Acme Book 14', brand: 'Acme', model: 'Book 14', serial: 'SN-TEST-9', specs: { cpu: 'Core X5', ramGb: '16' },
        warrantyEndsOn: '2027-03-31', condition: 'FAIR', entityName: 'Company',
      }),
      asset('r2', 'M-9', 'tm'),
    ],
    allocations: [],
  };
  it('carries brand, model, specs, warranty, condition, entity and whether the type has specs', () => {
    const [laptop, monitor] = computeRegister(world, {}, 'asset', false, CAN).assets;
    expect(laptop).toMatchObject({
      hasSpecs: true, brandModel: 'Acme Book 14', brand: 'Acme', model: 'Book 14', serial: 'SN-TEST-9', specs: { cpu: 'Core X5', ramGb: '16' },
      warrantyEndsOn: '2027-03-31', condition: 'FAIR', entityName: 'Company',
    });
    // Not recorded stays null (the page shows "—" / "Not recorded"), never 0 or empty text.
    expect(monitor).toMatchObject({ hasSpecs: false, brand: null, model: null, specs: null, warrantyEndsOn: null, condition: null, entityName: null });
  });
  it('lists which types have specs for the Add form', () => {
    expect(computeRegister(world, {}, 'asset', false, CAN).types).toEqual([
      { id: 'tl', label: 'Laptop', codePrefix: 'L', hasSpecs: true },
      { id: 'tm', label: 'Monitor', codePrefix: 'M', hasSpecs: false },
    ]);
  });
  it('the story carries the same fields', () => {
    expect(computeStory(world, 'r1', [], [])!.asset).toMatchObject({ serial: 'SN-TEST-9', condition: 'FAIR', warrantyEndsOn: '2027-03-31' });
  });
  it('search finds the serial number', () => {
    expect(computeRegister(world, { search: 'sn-test-9' }, 'asset', false, CAN).assets.map((r) => r.code)).toEqual(['L-9']);
  });
});

/**
 * Asset health by company (brand), repairs by problem, the configuration
 * explorer and the two holder figures. Hand-counted on the set above, with:
 *   Laptop (has specs): L-1 Dell in use {i5, 16, 512}, L-2 " dell " with a leaver {16 GB}, L-3 HP in repair (no specs), L-4 Dell scrapped (left out)
 *   Monitor: M-1 no brand, spare; M-2 LG damaged; M-3 LG missing
 *   Repairs in Apr–Dec: r1 L-3 "Battery" 3000, r3 L-1 "battery " 500, r4 M-1 no problem, no cost (r2 in March is outside)
 */
describe('asset health, problems, configurations and holders', () => {
  const HEALTH_ASSETS: AssetIn[] = ASSETS.map((a) => {
    const over: Record<string, Partial<AssetIn>> = {
      a1: { brand: 'Dell', specs: { cpu: 'i5', ramGb: '16', storageGb: '512' } },
      a2: { brand: ' dell ', specs: { ramGb: '16 GB' } },
      a3: { brand: 'HP' },
      a6: { brand: 'Dell' },
      a5: { brand: 'LG', condition: 'DAMAGED' },
      a7: { brand: 'LG', missingSince: '2026-12-02' },
    };
    return { ...a, ...(over[a.id] ?? {}) };
  });
  const healthTab = (over: Partial<TabInput> = {}) => tab({
    assets: HEALTH_ASSETS,
    types: [{ id: 'tl', name: 'Laptop', codePrefix: 'L', hasSpecs: true }, { id: 'tm', name: 'Monitor', codePrefix: 'M' }],
    repairs: [
      { id: 'r1', assetId: 'a3', reportedOn: '2026-11-01', completedOn: null, cost: 3000, status: 'IN_PROGRESS', problemCategory: 'Battery' },
      { id: 'r2', assetId: 'a1', reportedOn: '2026-03-15', completedOn: '2026-03-20', cost: 1500, status: 'COMPLETED', problemCategory: 'Screen' },
      { id: 'r3', assetId: 'a1', reportedOn: '2026-06-10', completedOn: '2026-06-12', cost: 500, status: 'COMPLETED', problemCategory: 'battery ' },
      { id: 'r4', assetId: 'a4', reportedOn: '2026-07-01', completedOn: null, cost: null, status: 'IN_PROGRESS', problemCategory: null },
    ],
    ...over,
  }).health;

  it('health by company: one row per type and company, each item in one state, no brand = "Not recorded" (never dropped)', () => {
    const rows = healthTab().byCompany.map((r) => [r.type, r.brand, r.items, r.healthy, r.inRepair, r.damaged, r.missing, r.withLeavers]);
    expect(rows).toEqual([
      ['Laptop', 'Dell', 2, 1, 0, 0, 0, 1],
      ['Laptop', 'HP', 1, 0, 1, 0, 0, 0],
      ['Monitor', 'LG', 2, 0, 0, 1, 1, 0],
      ['Monitor', null, 1, 1, 0, 0, 0, 0],
    ]);
  });

  it('repair rate by company: repairs in the dates picked per 10 items', () => {
    const rate = Object.fromEntries(healthTab().byCompany.map((r) => [`${r.type}|${r.brand ?? 'none'}`, [r.repairs, r.per10]]));
    expect(rate).toEqual({ 'Laptop|Dell': [1, 5], 'Laptop|HP': [1, 10], 'Monitor|LG': [0, 0], 'Monitor|none': [1, 10] });
  });

  it('health follows the page filters', () => {
    expect(healthTab({ filters: { typeId: 'tm' } }).byCompany.map((r) => r.brand)).toEqual(['LG', null]);
    expect(healthTab({ filters: { departmentId: 'd1' } }).byCompany.map((r) => [r.brand, r.items])).toEqual([['Dell', 1], ['LG', 1]]);
  });

  it('repairs by problem: in the dates picked, same text in any case grouped, null = "Not recorded"; cost null when none is written', () => {
    const p = healthTab().byProblem;
    expect(p.types).toEqual(['Laptop', 'Monitor']);
    expect(p.rows).toEqual([
      { problem: 'Battery', repairs: 2, byType: [2, 0], cost: 3500 },
      { problem: null, repairs: 1, byType: [0, 1], cost: null },
    ]);
    expect(healthTab({ fromMonth: '2026-12', toMonth: '2026-12' }).byProblem.rows).toEqual([]);
  });

  it('configuration explorer: spec types only, values as recorded, missing specs counted, never dropped', () => {
    const c = healthTab().configurations;
    expect(c.map((t) => [t.type, t.items, t.specsRecorded])).toEqual([['Laptop', 3, 2]]);
    const dim = (key: string) => c[0].dims.find((d) => d.key === key)!.values.map((v) => [v.value, v.items, v.attention]);
    expect(dim('ramGb')).toEqual([['16 GB', 2, 1], ['Specs not recorded', 1, 1]]);
    expect(dim('storageGb')).toEqual([['512 GB', 1, 0], ['Not recorded', 1, 1], ['Specs not recorded', 1, 1]]);
    expect(dim('cpu')).toEqual([['i5', 1, 0], ['Not recorded', 1, 1], ['Specs not recorded', 1, 1]]);
  });

  it('no laptop or PC: current people (not leavers, not future joiners) with no open laptop or desktop allocation', () => {
    const h = healthTab().holders;
    // Current: Asha (holds L-1), Bilal (nothing), Ela (a monitor only). Chen left, Dev has not joined.
    expect([h.activePeople, h.noComputer, h.noComputerWhy]).toEqual([3, 2, null]);
    // Whatever type is picked, the count looks at every item the person holds.
    expect(healthTab({ filters: { typeId: 'tm' } }).holders.noComputer).toBe(2);
    expect(healthTab({ filters: { departmentId: 'd2' } }).holders).toMatchObject({ activePeople: 0, noComputer: null });
    expect(healthTab({ filters: { departmentId: 'd2' } }).holders.noComputerWhy).toMatch(/no current employees/i);
  });

  it('items per holder: in-use items with a holder ÷ distinct holders, 1 decimal; "—" with a reason when nobody holds one', () => {
    expect(healthTab().holders).toMatchObject({ inUseItems: 2, holders: 2, itemsPerHolder: 1, itemsPerHolderWhy: null });
    const more = healthTab({ allocations: [...ALLOCS, alloc('x5', 'a5', 'p1', '2026-11-01')] }).holders;
    expect(more).toMatchObject({ inUseItems: 3, holders: 2, itemsPerHolder: 1.5 });
    const none = healthTab({ allocations: [] }).holders;
    expect(none.itemsPerHolder).toBeNull();
    expect(none.itemsPerHolderWhy).toMatch(/nobody holds/i);
  });
});
