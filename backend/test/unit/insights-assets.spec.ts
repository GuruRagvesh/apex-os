import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { AssetsInsightsService } from '../../src/modules/platform/insights/assets/assets-insights.service';
import { AssetsInsightsController } from '../../src/modules/platform/insights/assets/assets-insights.controller';
import {
  ASSET_NUMBERS,
  CHECK_WORDS,
  DEPARTMENT_NOTE,
  OWNERSHIP_WORDS,
  REQUEST_KIND_WORDS,
  UNLINKED_NOTE,
  holderHasLeft,
  holderLink,
  itemState,
  kindLabel,
  ownershipOf,
  repairIsOpen,
  requestKind,
  toPaise,
} from '../../src/modules/platform/insights/assets/assets.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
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

describe('assets rules: repairs, rent and words', () => {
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

  it('labels kinds, ownership and request types', () => {
    expect(kindLabel('LAPTOP')).toBe('Laptop');
    expect(kindLabel('MOBILE PHONE')).toBe('Mobile phone');
    expect(kindLabel(null)).toBeNull();
    expect(ownershipOf('OWNED')).toBe('OURS');
    expect(ownershipOf('rent')).toBe('RENTED');
    expect(ownershipOf('')).toBe('NOT_SET');
    expect(requestKind('ASSET_REQUEST')).toBe('NEW_ITEM');
    expect(requestKind('asset_return')).toBe('RETURN');
    expect(requestKind('SOMETHING')).toBe('OTHER');
  });

  it('six numbers; no banned words or percent signs in any text sent to the page', () => {
    expect(ASSET_NUMBERS).toHaveLength(6);
    const text = JSON.stringify([ASSET_NUMBERS, CHECK_WORDS, REQUEST_KIND_WORDS, OWNERSHIP_WORDS, DEPARTMENT_NOTE, UNLINKED_NOTE]);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteam\b|salary|purchase|cost/i);
  });
});

// ── Service, with an in-memory Prisma ──────────────────────────────────────

type Fixture = {
  assets?: any[];
  users?: any[];
  requests?: any[];
  repairs?: any[];
  rents?: any[];
};

function build(opts: { enabled?: boolean; data?: Fixture } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ assets: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'SHADOW' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const data = opts.data ?? {};
  const calls: Record<string, any[]> = {};
  const log = (name: string, args: any) => (calls[name] ??= []).push(args);
  const prisma = {
    companyAsset: { findMany: jest.fn(async (args: any) => (log('companyAsset', args), data.assets ?? [])) },
    assetRequest: { findMany: jest.fn(async (args: any) => (log('assetRequest', args), data.requests ?? [])) },
    assetRepair: { findMany: jest.fn(async (args: any) => (log('assetRepair', args), data.repairs ?? [])) },
    assetRentalPayment: {
      findMany: jest.fn(async (args: any) => (log('rentFind', args), (data.rents ?? []).filter((r) => r.periodMonth >= args.where.periodMonth.gte && r.periodMonth <= args.where.periodMonth.lte))),
      count: jest.fn(async (args: any) => {
        log('rentCount', args);
        const rows = data.rents ?? [];
        if (!args) return rows.length;
        return rows.filter((r) => r.paid === false && r.periodMonth < args.where.periodMonth.lt).length;
      }),
    },
    user: {
      findMany: jest.fn(async (args: any) => {
        log('user', args);
        const users = data.users ?? [];
        // Department members: the scope helper's where.
        if (args.where?.isSystemAccount === false) {
          const dept = args.where.OR?.[0]?.departmentId;
          return users.filter((u) => u.departmentId === dept || u.id === args.where.OR?.[2]?.id).map((u) => ({ id: u.id }));
        }
        const values: string[] = args.where.OR[0].id.in;
        return users
          .filter((u) => values.includes(u.id) || (u.employeeId && values.includes(u.employeeId)))
          .map((u) => ({ id: u.id, employeeId: u.employeeId ?? null, name: u.name, isActive: u.isActive ?? true, lastWorkingDate: u.lastWorkingDate ?? null, department: u.department ?? null }));
      }),
    },
  };
  const service = new AssetsInsightsService(prisma as any, tva, scopes, availability);
  const controller = new AssetsInsightsController(service, availability);
  return { controller, prisma, calls };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

const asset = (id: string, status: string, allocations: any[] = [], over: Record<string, unknown> = {}) => ({
  id,
  assetCode: id.toUpperCase(),
  brandModel: 'Dell Latitude',
  status,
  ownership: 'OWNED',
  assetType: { name: 'LAPTOP' },
  allocations,
  ...over,
});
const alloc = (id: string, employeeId: string | null, employeeName: string, over: Record<string, unknown> = {}) => ({
  id,
  employeeId,
  employeeName,
  fromDate: d('2026-06-01'),
  workflowStatus: 'ACTIVE_ASSIGNMENT',
  ...over,
});

describe('assets overview: switch, roles and scope', () => {
  it('answers 404 while the assets switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, manager, employee]) {
      await expect(controller.overview(user, {})).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.companyAsset.findMany).not.toHaveBeenCalled();
  });

  it('employees, team leads and managers get 403 when it is on; nothing is read', async () => {
    const { controller, prisma } = build({ enabled: true });
    for (const user of [employee, lead, manager]) {
      await expect(controller.overview(user, {})).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(prisma.companyAsset.findMany).not.toHaveBeenCalled();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('HR and admin: the whole company, whatever the attendance processing mode', async () => {
    for (const user of [hr, admin]) {
      const { controller, prisma } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
      expect(result.data).not.toBeNull();
      expect(result.data!.departmentView).toBe(false);
      // No department lookup in the company view.
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    }
  });

  it('refuses a future month; with nothing stored: 0 counts, rent "—"', async () => {
    const { controller } = build({ enabled: true });
    await expect(controller.overview(admin, { month: '2026-12' })).rejects.toBeInstanceOf(BadRequestException);
    const { data } = await controller.overview(admin, {});
    expect(data!.numbers).toEqual({ items: 0, withPeople: 0, spare: 0, inRepair: 0, requestsWaiting: 0, rentThisMonth: null });
    expect(data!.rent).toBeNull();
    expect(data!.longestRepairDays).toBeNull();
    expect(data!.year).toEqual({ label: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
    expect(data!.checks.map((c) => c.count)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('assets overview: counting', () => {
  const users = [
    { id: 'u-1', employeeId: 'TE-001', name: 'Zara Khan', departmentId: 'd-1', department: { id: 'd-1', name: 'Design' } },
    { id: 'u-2', employeeId: null, name: 'Arjun Mehta', departmentId: 'd-2', department: { id: 'd-2', name: 'Sales' }, isActive: false },
  ];
  const data: Fixture = {
    users,
    assets: [
      asset('l-1', 'ALLOCATED', [alloc('al-1', 'TE-001', 'Zara K')]), // with Zara (by code)
      asset('l-2', 'ALLOCATED', [alloc('al-2', 'u-2', 'Arjun')]), // with Arjun, who has left
      asset('l-3', 'ALLOCATED', [alloc('al-3', null, 'Ravi from accounts')]), // typed name
      asset('l-4', 'AVAILABLE'), // spare
      asset('p-1', 'IN_REPAIR', [], { assetType: { name: 'PHONE' }, ownership: 'RENTED' }), // in repair
      asset('l-5', 'ALLOCATED', []), // unclear: says handed out, nobody holds it
      asset('l-6', 'SCRAPPED'), // gone, not counted
      asset('l-7', 'ALLOCATED', [alloc('al-7', 'ghost-id', 'Old Person', { workflowStatus: 'CHECK_WITH_HR' })]), // unknown link, HR to confirm
    ],
    requests: [
      { id: 'r-1', requestType: 'ASSET_REQUEST', employeeId: 'TE-001', createdAt: new Date('2026-11-10T05:00:00Z') },
      { id: 'r-2', requestType: 'ASSET_REQUEST', employeeId: null, createdAt: new Date('2026-11-02T05:00:00Z') },
      { id: 'r-3', requestType: 'ASSET_RETURN', employeeId: 'u-2', createdAt: new Date('2026-10-20T05:00:00Z') },
    ],
    repairs: [
      { id: 'rp-1', assetId: 'p-1', status: 'REPORTED', completedDate: null, repairingDate: null, reportedDate: d('2026-11-09') },
      { id: 'rp-2', assetId: 'l-1', status: 'REPORTED', completedDate: null, repairingDate: null, reportedDate: d('2026-08-01') }, // stale: l-1 is with Zara
      { id: 'rp-3', assetId: null, status: 'REPORTED', completedDate: null, repairingDate: null, reportedDate: d('2026-05-01') }, // no item
    ],
    rents: [
      { periodMonth: d('2026-11-01'), monthlyRent: '1500.50', paid: false },
      { periodMonth: d('2026-11-01'), monthlyRent: '999.50', paid: true },
      { periodMonth: d('2026-10-01'), monthlyRent: '2500.00', paid: false }, // not paid, before this month
      { periodMonth: d('2025-10-01'), monthlyRent: '2500.00', paid: true }, // last year
    ],
  };

  it('company view: six numbers, kinds, holders A to Z, repairs, rent and checks', async () => {
    const { controller } = build({ enabled: true, data });
    const { data: out } = await controller.overview(admin, {});
    // Items: l-1..l-5, p-1, l-7 = 7 (l-6 scrapped). With people: l-1, l-2, l-3, l-7 = 4.
    expect(out!.numbers).toEqual({ items: 7, withPeople: 4, spare: 1, inRepair: 1, requestsWaiting: 3, rentThisMonth: 2500 });
    expect(out!.rentRecords).toEqual({ records: 2, paid: 1 });
    expect(out!.unclearItems).toBe(1);
    expect(out!.kinds).toEqual([
      { kind: 'Laptop', withPeople: 4, spare: 1, inRepair: 0 },
      { kind: 'Phone', withPeople: 0, spare: 0, inRepair: 1 },
    ]);
    expect(out!.holders.map((h) => [h.name, h.link, h.hasLeft])).toEqual([
      ['Arjun Mehta', 'LINKED', true],
      ['Old Person', 'LINK_NOT_FOUND', null],
      ['Ravi from accounts', 'TYPED_NAME', null],
      ['Zara Khan', 'LINKED', false],
    ]);
    expect(out!.repairs).toEqual([{ assetId: 'p-1', assetCode: 'P-1', kind: 'Phone', item: 'Dell Latitude', since: '2026-11-09', days: 10 }]);
    expect(out!.longestRepairDays).toBe(10);
    expect(out!.requests).toEqual([
      { kind: 'RETURN', label: 'Return', requests: 1, oldest: '2026-10-20' },
      { kind: 'NEW_ITEM', label: 'New item', requests: 2, oldest: '2026-11-02' },
    ]);
    expect(out!.rent!.find((m) => m.month === '2026-11')).toEqual({ month: '2026-11', rupees: 2500, records: 2, paid: 1 });
    expect(out!.rent!.find((m) => m.month === '2026-10')).toEqual({ month: '2026-10', rupees: 2500, records: 1, paid: 0 });
    // No rent recorded: "—", never ₹0. Months ahead: "—".
    expect(out!.rent!.find((m) => m.month === '2026-09')!.rupees).toBeNull();
    expect(out!.rent!.find((m) => m.month === '2026-12')!.rupees).toBeNull();
    expect(Object.fromEntries(out!.checks.map((c) => [c.kind, c.count]))).toEqual({
      TYPED_NAME: 1,
      LINK_NOT_FOUND: 1,
      HOLDER_LEFT: 1,
      HR_TO_CONFIRM: 1,
      UNCLEAR_RECORD: 1,
      REPAIR_STILL_OPEN: 1,
      REPAIR_NO_ITEM: 1,
      RENT_NOT_PAID: 1,
    });
    // Nothing about cost is ever sent.
    expect(JSON.stringify(out)).not.toMatch(/cost|purchase|recharge/i);
  });

  it('an earlier month picks that month\'s rent and that year\'s chart', async () => {
    const { controller } = build({ enabled: true, data });
    const { data: out } = await controller.overview(admin, { month: '2025-10' });
    expect(out!.numbers.rentThisMonth).toBe(2500);
    expect(out!.year.label).toBe('2025-2026');
    expect(out!.rent).toHaveLength(12);
  });

  it('admin with a top-bar department: only linked holders in it; unlinked ones counted aside', async () => {
    const { controller, calls } = build({ enabled: true, data });
    const { data: out } = await controller.overview(deptAdmin, {});
    expect(calls.user[0].where).toEqual({ isSystemAccount: false, OR: [{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }] });
    expect(out!.departmentView).toBe(true);
    // Zara (d-1) holds l-1; her request r-1 waits. Arjun is in d-2: neither shown nor counted aside.
    expect(out!.numbers).toEqual({ items: null, withPeople: 1, spare: null, inRepair: null, requestsWaiting: 1, rentThisMonth: null });
    expect(out!.holders.map((h) => h.name)).toEqual(['Zara Khan']);
    expect(out!.kinds).toEqual([{ kind: 'Laptop', withPeople: 1, spare: null, inRepair: null }]);
    // Typed name (al-3) and unknown ID (al-7); request r-2 has no link.
    expect(out!.leftOut).toEqual({ holders: 2, requests: 1 });
    expect(out!.repairs).toBeNull();
    expect(out!.rent).toBeNull();
    expect(out!.checks.map((c) => c.kind)).toEqual(['HOLDER_LEFT', 'HR_TO_CONFIRM']);
    expect(out!.notes.department).toBe(DEPARTMENT_NOTE);
    expect(calls.rentFind).toBeUndefined();
  });
});
