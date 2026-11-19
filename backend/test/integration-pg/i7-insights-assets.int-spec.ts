/**
 * Insights dashboard 07 (Assets) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This month: November 2026.
 * Year: April 2026 to March 2027.
 *
 * Stand-ins: the switch = on, processing mode = SHADOW (asset counts do not
 * depend on it). Everything else is real: Prisma, the scope helper,
 * OperationalHierarchyScopeService.
 *
 * People (department, facts):
 *   ADM admin A · HR (HR flag) A · RAVI manager A · QUINN team lead B · EMP employee A
 *   ZARA  A  employee code TE-I7-01
 *   ARJUN B  sign-in off (has left)
 *   MEERA A  last working day 1 Nov (passed)
 *
 * Items (kind, status, open hand-out):
 *   L1 Laptop ALLOCATED      Zara, linked by employee code      -> with people
 *   L2 Laptop ALLOCATED      Arjun, linked by user id           -> with people; holder has left
 *   L3 Laptop ALLOCATED      "Ravi from accounts", typed name   -> with people; typed name
 *   L4 Laptop AVAILABLE      none                               -> spare
 *   L5 Laptop ALLOCATED      none                               -> unclear record
 *   L6 Laptop SCRAPPED       none (one closed hand-out)         -> gone, not counted
 *   L7 Laptop RETURN_PENDING Meera, linked by user id           -> with people; holder has left
 *   P1 Phone  IN_REPAIR      Zara (still assigned), rented      -> in repair
 *   P2 Phone  AVAILABLE      none                               -> spare
 *   M1 Monitor IN_REPAIR     none, no repair record             -> in repair, days unknown
 *   M2 Monitor ALLOCATED     ID "ghost-i7" (nobody), CHECK_WITH_HR -> with people; ID not found; HR to confirm
 *   M3 Monitor RESERVED      none                               -> unclear record
 *
 * Whole company (admin, HR):
 *   items = 12 - L6 = 11; with people = L1 L2 L3 L7 M2 = 5; spare = L4 P2 = 2;
 *   in repair = P1 M1 = 2; unclear = L5 M3 = 2
 *   kinds: Laptop 4 / 1 / 0, Monitor 1 / 0 / 1, Phone 0 / 1 / 1
 *   holders A to Z: Arjun I7 (L2), Meera I7 (L7), Old Holder I7 (M2), Ravi from accounts (L3),
 *     Zara I7 (L1), Zara I7 (P1, in repair)
 *   repairs: RP1 P1 reported 9 Nov, repair date 12 Nov (open); RP5 P1 reported 15 Nov (open)
 *     -> P1 since 12 Nov = 7 days; M1 since —; longest 7.
 *     RP2 open on L4 (spare)        -> repair still open on an item not in repair = 1
 *     RP3 on L1 COMPLETED            -> not counted
 *     RP4 open, no item             -> repair not tied to any item = 1
 *   requests waiting (SUBMITTED): R1 new item Zara 10 Nov; R2 new item, no link, 18 Nov;
 *     R3 return Arjun 20 Oct; R6 repair Meera at 00:30 IST on 1 Nov (31 Oct UTC) -> 1 Nov.
 *     R4 APPROVED and R5 REJECTED are not counted.  = 4
 *     by kind, oldest first: Return 1 (20 Oct), Repair 1 (1 Nov), New item 2 (10 Nov)
 *   rent: Nov P1 1500.50 (not paid) + M2 999.50 (paid) = ₹2,500.00, 2 records, 1 paid
 *     Oct P1 2500 (not paid); Sep P1 2500 (paid); Dec 2025 P1 1000 (not paid, last year)
 *     chart: Apr-Aug —, Sep 2500, Oct 2500, Nov 2500, Dec-Mar —
 *     rent not marked paid before this month = Oct + Dec 2025 = 2
 *   checks: typed name 1, ID not found 1, holder left 2 (L2, L7), HR to confirm 1,
 *     unclear 2, repair still open 1, repair without item 1, rent not paid 2
 *
 * Admin with top-bar department B (B's people, B's managers, the admin):
 *   with people 1 (L2 Arjun); requests 1 (R3); left out: hand-outs L3, M2 = 2, requests R2 = 1;
 *   checks: holder left 1, HR to confirm 0; items, spare, in repair, rent: —.
 * Admin with top-bar department A:
 *   with people L1, L7 = 2 (P1 is in repair); holders Meera L7, Zara L1, Zara P1;
 *   requests R1, R6 = 2; holder left 1 (Meera).
 * Month December 2025: rent ₹1,000; chart year April 2025 to March 2026.
 * Employee, team lead, manager: refused.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { AssetsInsightsService } from '../../src/modules/platform/insights/assets/assets-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i7-a';
const DB = 'd-i7-b';

interface Seed {
  role: string;
  dept: string;
  name: string;
  isActive?: boolean;
  isHR?: boolean;
  employeeId?: string;
  lastWorkingDate?: string;
}

const P: Record<string, Seed> = {
  ADM: { role: 'ADMIN', dept: DA, name: 'I7 Admin' },
  HR: { role: 'EMPLOYEE', dept: DA, name: 'I7 Hr', isHR: true },
  RAVI: { role: 'MANAGER', dept: DA, name: 'Ravi I7' },
  QUINN: { role: 'TEAM_LEAD', dept: DB, name: 'Quinn I7' },
  EMP: { role: 'EMPLOYEE', dept: DA, name: 'Emp I7' },
  ZARA: { role: 'EMPLOYEE', dept: DA, name: 'Zara I7', employeeId: 'TE-I7-01' },
  ARJUN: { role: 'EMPLOYEE', dept: DB, name: 'Arjun I7', isActive: false },
  MEERA: { role: 'EMPLOYEE', dept: DA, name: 'Meera I7', lastWorkingDate: '2026-11-01' },
};
const id = (key: string) => `u-i7-${key.toLowerCase()}`;
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const viewer = (key: string, extra: Record<string, unknown> = {}) => ({ id: id(key), role: { name: P[key].role }, departmentId: P[key].dept, isHR: P[key].isHR === true, ...extra });

describe('I7 insights assets numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: AssetsInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ assets: true }) } as any,
      { mode: async () => ({ mode: 'SHADOW' }) } as any,
    );
    insights = new AssetsInsightsService(prisma, tva, scopes, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        asset_rental_payments, asset_repairs, asset_allocations, asset_requests,
        asset_form_items, asset_forms, company_assets, asset_types,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I7 Alpha' }, { id: DB, name: 'I7 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i7-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [key, s] of Object.entries(P)) {
      await prisma.user.create({
        data: {
          id: id(key),
          roleId: roleIds[s.role],
          name: s.name,
          departmentId: s.dept,
          email: `${id(key)}@integration.invalid`,
          password: 'x',
          isHR: s.isHR === true,
          isActive: s.isActive ?? true,
          employeeId: s.employeeId ?? null,
          lastWorkingDate: s.lastWorkingDate ? day(s.lastWorkingDate) : null,
        } as any,
      });
    }

    await prisma.assetType.createMany({
      data: [
        { id: 't-i7-laptop', name: 'LAPTOP' },
        { id: 't-i7-phone', name: 'PHONE' },
        { id: 't-i7-monitor', name: 'MONITOR' },
      ],
    });
    const asset = (code: string, type: string, status: string, ownership = 'OWNED') => ({
      id: `a-i7-${code.toLowerCase()}`,
      assetCode: `I7-${code}`,
      assetTypeId: `t-i7-${type}`,
      brandModel: `Synthetic ${type}`,
      ownership,
      status,
      // Never sent to the page: the test checks no cost leaks.
      purchaseCost: '55000.00',
    });
    await prisma.companyAsset.createMany({
      data: [
        asset('L1', 'laptop', 'ALLOCATED'),
        asset('L2', 'laptop', 'ALLOCATED'),
        asset('L3', 'laptop', 'ALLOCATED'),
        asset('L4', 'laptop', 'AVAILABLE'),
        asset('L5', 'laptop', 'ALLOCATED'),
        asset('L6', 'laptop', 'SCRAPPED'),
        asset('L7', 'laptop', 'RETURN_PENDING'),
        asset('P1', 'phone', 'IN_REPAIR', 'RENTED'),
        asset('P2', 'phone', 'AVAILABLE'),
        asset('M1', 'monitor', 'IN_REPAIR'),
        asset('M2', 'monitor', 'ALLOCATED', 'RENTED'),
        asset('M3', 'monitor', 'RESERVED'),
      ] as any,
    });
    const a = (code: string) => `a-i7-${code.toLowerCase()}`;
    const alloc = (key: string, code: string, employeeId: string | null, employeeName: string, extra: Record<string, unknown> = {}) => ({
      id: `al-i7-${key}`,
      assetId: a(code),
      employeeId,
      employeeName,
      fromDate: day('2026-06-01'),
      ...extra,
    });
    await prisma.assetAllocation.createMany({
      data: [
        alloc('1', 'L1', 'TE-I7-01', 'Zara (sheet name)'),
        alloc('2', 'L2', id('ARJUN'), 'Arjun', { fromDate: day('2026-05-10') }),
        alloc('3', 'L3', null, 'Ravi from accounts'),
        alloc('6', 'L6', id('ZARA'), 'Zara', { returned: true, toDate: day('2026-07-01'), workflowStatus: 'CLOSED' }),
        alloc('7', 'L7', id('MEERA'), 'Meera', { workflowStatus: 'RETURN_PENDING' }),
        alloc('p1', 'P1', id('ZARA'), 'Zara'),
        alloc('m2', 'M2', 'ghost-i7', 'Old Holder I7', { workflowStatus: 'CHECK_WITH_HR' }),
      ] as any,
    });
    const repair = (key: string, assetCode: string | null, extra: Record<string, unknown>) => ({
      id: `rp-i7-${key}`,
      assetId: assetCode ? a(assetCode) : null,
      brand: 'Synthetic',
      issues: 'Synthetic issue',
      estimatedCost: '1200.00',
      ...extra,
    });
    await prisma.assetRepair.createMany({
      data: [
        repair('1', 'P1', { reportedDate: day('2026-11-09'), repairingDate: day('2026-11-12'), status: 'REPORTED' }),
        repair('5', 'P1', { reportedDate: day('2026-11-15'), status: 'REPORTED' }),
        repair('2', 'L4', { reportedDate: day('2026-08-01'), status: 'REPORTED' }),
        repair('3', 'L1', { reportedDate: day('2026-07-01'), status: 'COMPLETED', completedDate: day('2026-07-05'), finalCost: '900.00' }),
        repair('4', null, { reportedDate: day('2026-05-01'), status: 'REPORTED' }),
      ] as any,
    });
    const request = (key: string, requestType: string, employeeId: string | null, createdAt: Date, status = 'SUBMITTED') => ({
      id: `rq-i7-${key}`,
      requestCode: `AR-I7-${key}`,
      requestType,
      employeeId,
      employeeName: 'Synthetic requester',
      reason: 'Synthetic reason',
      status,
      createdAt,
    });
    await prisma.assetRequest.createMany({
      data: [
        request('1', 'ASSET_REQUEST', 'TE-I7-01', ist('2026-11-10')),
        request('2', 'ASSET_REQUEST', null, ist('2026-11-18')),
        request('3', 'ASSET_RETURN', id('ARJUN'), ist('2026-10-20')),
        request('4', 'ASSET_REQUEST', id('ZARA'), ist('2026-09-01'), 'APPROVED'),
        request('5', 'ASSET_REPAIR', id('ZARA'), ist('2026-09-02'), 'REJECTED'),
        request('6', 'ASSET_REPAIR', id('MEERA'), ist('2026-11-01', '00:30')),
      ] as any,
    });
    const rent = (code: string, month: string, monthlyRent: string, paid: boolean) => ({ assetId: a(code), periodMonth: day(`${month}-01`), monthlyRent, paid });
    await prisma.assetRentalPayment.createMany({
      data: [
        rent('P1', '2026-11', '1500.50', false),
        rent('M2', '2026-11', '999.50', true),
        rent('P1', '2026-10', '2500.00', false),
        rent('P1', '2026-09', '2500.00', true),
        rent('P1', '2025-12', '1000.00', false),
      ],
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view (admin and HR): the six numbers', async () => {
    for (const key of ['ADM', 'HR']) {
      const { data, audience } = await insights.overview(viewer(key));
      expect(audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
      expect(data!.numbers).toEqual({ items: 11, withPeople: 5, spare: 2, inRepair: 2, requestsWaiting: 4, rentThisMonth: 2500 });
      expect(data!.rentRecords).toEqual({ records: 2, paid: 1 });
      expect(data!.unclearItems).toBe(2);
      expect(data!.longestRepairDays).toBe(7);
      expect(data!.leftOut).toBeNull();
    }
  });

  it('company view: the six visuals', async () => {
    const { data } = await insights.overview(viewer('ADM'));
    expect(data!.kinds).toEqual([
      { kind: 'Laptop', withPeople: 4, spare: 1, inRepair: 0 },
      { kind: 'Monitor', withPeople: 1, spare: 0, inRepair: 1 },
      { kind: 'Phone', withPeople: 0, spare: 1, inRepair: 1 },
    ]);
    expect(data!.requests).toEqual([
      { kind: 'RETURN', label: 'Return', requests: 1, oldest: '2026-10-20' },
      { kind: 'REPAIR', label: 'Repair', requests: 1, oldest: '2026-11-01' },
      { kind: 'NEW_ITEM', label: 'New item', requests: 2, oldest: '2026-11-10' },
    ]);
    expect(data!.holders.map((h) => [h.name, h.assetCode, h.link, h.hasLeft, h.inRepair])).toEqual([
      ['Arjun I7', 'I7-L2', 'LINKED', true, false],
      ['Meera I7', 'I7-L7', 'LINKED', true, false],
      ['Old Holder I7', 'I7-M2', 'LINK_NOT_FOUND', null, false],
      ['Ravi from accounts', 'I7-L3', 'TYPED_NAME', null, false],
      ['Zara I7', 'I7-L1', 'LINKED', false, false],
      ['Zara I7', 'I7-P1', 'LINKED', false, true],
    ]);
    const zara = data!.holders.find((h) => h.assetCode === 'I7-P1')!;
    expect(zara).toMatchObject({ userId: id('ZARA'), department: { id: DA, name: 'I7 Alpha' }, kind: 'Phone', since: '2026-06-01', ownership: 'RENTED' });
    expect(data!.repairs).toEqual([
      { assetId: 'a-i7-p1', assetCode: 'I7-P1', kind: 'Phone', item: 'Synthetic phone', since: '2026-11-12', days: 7 },
      { assetId: 'a-i7-m1', assetCode: 'I7-M1', kind: 'Monitor', item: 'Synthetic monitor', since: null, days: null },
    ]);
    expect(data!.rent!.map((m) => m.rupees)).toEqual([null, null, null, null, null, 2500, 2500, 2500, null, null, null, null]);
    expect(Object.fromEntries(data!.checks.map((c) => [c.kind, c.count]))).toEqual({
      TYPED_NAME: 1,
      LINK_NOT_FOUND: 1,
      HOLDER_LEFT: 2,
      HR_TO_CONFIRM: 1,
      UNCLEAR_RECORD: 2,
      REPAIR_STILL_OPEN: 1,
      REPAIR_NO_ITEM: 1,
      RENT_NOT_PAID: 2,
    });
    // Purchase cost, repair cost and recharge amounts never reach the page.
    expect(JSON.stringify(data)).not.toMatch(/55000|1200|900|cost|purchase|recharge/i);
  });

  it('an earlier month: that month\'s rent and that year\'s chart', async () => {
    const { data } = await insights.overview(viewer('ADM'), '2025-12');
    expect(data!.numbers.rentThisMonth).toBe(1000);
    expect(data!.year).toEqual({ label: '2025-2026', from: '2025-04-01', to: '2026-03-31' });
    expect(data!.rent!.find((m) => m.month === '2025-12')).toEqual({ month: '2025-12', rupees: 1000, records: 1, paid: 0 });
    // Right-now numbers stay as they are today.
    expect(data!.numbers.items).toBe(11);
  });

  it('admin with top-bar department B: linked holders in B only; unlinked ones counted aside', async () => {
    const { data, audience } = await insights.overview(viewer('ADM', { viewDepartmentId: DB }));
    expect(audience.departmentId).toBe(DB);
    expect(data!.numbers).toEqual({ items: null, withPeople: 1, spare: null, inRepair: null, requestsWaiting: 1, rentThisMonth: null });
    expect(data!.holders.map((h) => h.name)).toEqual(['Arjun I7']);
    expect(data!.leftOut).toEqual({ holders: 2, requests: 1 });
    expect(data!.kinds).toEqual([{ kind: 'Laptop', withPeople: 1, spare: null, inRepair: null }]);
    expect(data!.repairs).toBeNull();
    expect(data!.rent).toBeNull();
    expect(data!.checks.map((c) => [c.kind, c.count])).toEqual([['HOLDER_LEFT', 1], ['HR_TO_CONFIRM', 0]]);
  });

  it('admin with top-bar department A: Zara and Meera', async () => {
    const { data } = await insights.overview(viewer('ADM', { viewDepartmentId: DA }));
    expect(data!.numbers.withPeople).toBe(2);
    expect(data!.numbers.requestsWaiting).toBe(2);
    expect(data!.holders.map((h) => [h.name, h.assetCode])).toEqual([['Meera I7', 'I7-L7'], ['Zara I7', 'I7-L1'], ['Zara I7', 'I7-P1']]);
    expect(data!.checks.find((c) => c.kind === 'HOLDER_LEFT')!.count).toBe(1);
  });

  it('employee, team lead and manager are refused', async () => {
    for (const key of ['EMP', 'QUINN', 'RAVI']) {
      await expect(insights.overview(viewer(key))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });
});
