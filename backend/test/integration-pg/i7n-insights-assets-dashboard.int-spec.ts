/**
 * Insights dashboard 07 (Assets) in the Night Blue layout, against real
 * PostgreSQL: GET /insights/assets/dashboard.
 *
 * Three kinds of check:
 *  - every KPI that shows a number equals a count-only SQL query over the
 *    same rows and the same scope (whole company, top-bar department,
 *    Department filter, "No department" filter, Person filter);
 *  - empty groups: an item held by a person with no department, an item
 *    with no type, items nobody holds and items held by a typed name each
 *    form their own group, and the groups add up to Total Assets;
 *  - scope: only HR and admins get in, and the service refuses everyone
 *    else itself (not only the controller). The Department / Person filters
 *    and "No department" only ever narrow, also under an admin's top-bar
 *    department.
 *
 * The seed is the I7 seed (same synthetic people and rows, "now" Thursday
 * 2026-11-19 11:30 IST), plus NOVA (no department) holding N1 (no type),
 * EMP holding E1, and one reporting line: ZARA reports to RAVI.
 * Names are invented; addresses use @integration.invalid.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { AssetsInsightsService } from '../../src/modules/platform/insights/assets/assets-insights.service';
import { AssetsInsightsController } from '../../src/modules/platform/insights/assets/assets-insights.controller';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i7n-a';
const DB = 'd-i7n-b';

interface Seed {
  role: string;
  dept: string | null;
  name: string;
  isActive?: boolean;
  isHR?: boolean;
  employeeId?: string;
  lastWorkingDate?: string;
}

const P: Record<string, Seed> = {
  ADM: { role: 'ADMIN', dept: DA, name: 'I7n Admin' },
  HR: { role: 'EMPLOYEE', dept: DA, name: 'I7n Hr', isHR: true },
  RAVI: { role: 'MANAGER', dept: DA, name: 'Ravi I7n' },
  QUINN: { role: 'TEAM_LEAD', dept: DB, name: 'Quinn I7n' },
  EMP: { role: 'EMPLOYEE', dept: DA, name: 'Emp I7n' },
  ZARA: { role: 'EMPLOYEE', dept: DA, name: 'Zara I7n', employeeId: 'TE-I7N-01' },
  ARJUN: { role: 'EMPLOYEE', dept: DB, name: 'Arjun I7n', isActive: false },
  MEERA: { role: 'EMPLOYEE', dept: DA, name: 'Meera I7n', lastWorkingDate: '2026-11-01' },
  NOVA: { role: 'EMPLOYEE', dept: null, name: 'Nova I7n' },
};
const id = (key: string) => `u-i7n-${key.toLowerCase()}`;
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const viewer = (key: string, extra: Record<string, unknown> = {}) => ({ id: id(key), role: { name: P[key].role }, departmentId: P[key].dept, isHR: P[key].isHR === true, ...extra });

describe('I7N insights assets Night Blue dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: AssetsInsightsService;
  let controller: AssetsInsightsController;

  /** A count-only query; returns the single number. */
  const one = async (sql: string): Promise<number | null> => {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: unknown }>>(sql);
    return r.n == null ? null : Number(r.n);
  };

  /** Users in a view (SQL condition on `u`). */
  const VIEW = {
    company: `NOT u."isSystemAccount"`,
    departmentA: `NOT u."isSystemAccount" AND u."departmentId" = '${DA}'`,
    noDepartment: `NOT u."isSystemAccount" AND u."departmentId" IS NULL`,
    /** An admin's top-bar department A: its members, the managers heading it, the admin. */
    topBarA: `NOT u."isSystemAccount" AND (u."departmentId" = '${DA}' OR u.id IN (SELECT "managerId" FROM manager_dept_access WHERE "departmentId" = '${DA}') OR u.id = '${id('ADM')}')`,
  };
  const GONE = `upper(trim(a.status)) IN ('RETURNED_TO_VENDOR', 'SCRAPPED')`;
  const OPEN = (alias = 'a') => `(SELECT count(*) FROM asset_allocations x WHERE x."assetId" = ${alias}.id AND NOT x.returned)`;

  /** Items held (open hand-out) by a linked person in the view, not gone. */
  const held = (view: string, extra = 'TRUE') => `
    SELECT count(DISTINCT a.id) AS n FROM company_assets a
    JOIN asset_allocations al ON al."assetId" = a.id AND NOT al.returned
    JOIN users u ON (al."employeeId" = u.id OR al."employeeId" = u."employeeId") AND ${view}
    WHERE NOT ${GONE} AND ${extra}`;
  const waitingIn = (view: string) => `
    SELECT count(DISTINCT r.id) AS n FROM asset_requests r
    JOIN users u ON (r."employeeId" = u.id OR r."employeeId" = u."employeeId") AND ${view}
    WHERE r.status = 'SUBMITTED'`;
  const ASSIGNED = `upper(trim(a.status)) IN ('ALLOCATED', 'RETURN_PENDING') AND ${OPEN()} = 1`;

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
    controller = new AssetsInsightsController(insights, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        asset_rental_payments, asset_repairs, asset_allocations, asset_requests,
        asset_form_items, asset_forms, company_assets, asset_types,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I7n Alpha' }, { id: DB, name: 'I7n Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i7n-${name.toLowerCase()}`, name, level } as any })).id;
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
    await prisma.organizationReportingLine.create({ data: { id: 'orl-i7n-zara', subjectUserId: id('ZARA'), supervisorId: id('RAVI'), departmentId: DA } as any });

    await prisma.assetType.createMany({
      data: [
        { id: 't-i7n-laptop', name: 'LAPTOP' },
        { id: 't-i7n-phone', name: 'PHONE' },
        { id: 't-i7n-monitor', name: 'MONITOR' },
      ],
    });
    const asset = (code: string, type: string | null, status: string, ownership = 'OWNED') => ({
      id: `a-i7n-${code.toLowerCase()}`,
      assetCode: `I7N-${code}`,
      assetTypeId: type ? `t-i7n-${type}` : null,
      brandModel: `Synthetic ${type ?? 'item'}`,
      ownership,
      status,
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
        asset('N1', null, 'ALLOCATED'),
        asset('E1', 'laptop', 'ALLOCATED'),
      ] as any,
    });
    const a = (code: string) => `a-i7n-${code.toLowerCase()}`;
    const alloc = (key: string, code: string, employeeId: string | null, employeeName: string, extra: Record<string, unknown> = {}) => ({
      id: `al-i7n-${key}`,
      assetId: a(code),
      employeeId,
      employeeName,
      fromDate: day('2026-06-01'),
      ...extra,
    });
    await prisma.assetAllocation.createMany({
      data: [
        alloc('1', 'L1', 'TE-I7N-01', 'Zara (sheet name)'),
        alloc('2', 'L2', id('ARJUN'), 'Arjun', { fromDate: day('2026-05-10') }),
        alloc('3', 'L3', null, 'Ravi from accounts'),
        alloc('6', 'L6', id('ZARA'), 'Zara', { returned: true, toDate: day('2026-07-01'), workflowStatus: 'CLOSED' }),
        alloc('7', 'L7', id('MEERA'), 'Meera', { workflowStatus: 'RETURN_PENDING' }),
        alloc('p1', 'P1', id('ZARA'), 'Zara'),
        alloc('m2', 'M2', 'ghost-i7n', 'Old Holder I7n', { workflowStatus: 'CHECK_WITH_HR' }),
        alloc('n1', 'N1', id('NOVA'), 'Nova'),
        alloc('e1', 'E1', id('EMP'), 'Emp'),
      ] as any,
    });
    const repair = (key: string, assetCode: string | null, extra: Record<string, unknown>) => ({
      id: `rp-i7n-${key}`,
      assetId: assetCode ? a(assetCode) : null,
      brand: 'Synthetic',
      issues: 'Synthetic issue',
      ...extra,
    });
    await prisma.assetRepair.createMany({
      data: [
        repair('1', 'P1', { reportedDate: day('2026-11-09'), repairingDate: day('2026-11-12'), status: 'REPORTED' }),
        repair('5', 'P1', { reportedDate: day('2026-11-15'), status: 'REPORTED' }),
        repair('2', 'L4', { reportedDate: day('2026-08-01'), status: 'REPORTED' }),
        repair('3', 'L1', { reportedDate: day('2026-07-01'), status: 'COMPLETED', completedDate: day('2026-07-05') }),
        repair('4', null, { reportedDate: day('2026-05-01'), status: 'REPORTED' }),
      ] as any,
    });
    const request = (key: string, requestType: string, employeeId: string | null, createdAt: Date, status = 'SUBMITTED') => ({
      id: `rq-i7n-${key}`,
      requestCode: `AR-I7N-${key}`,
      requestType,
      employeeId,
      employeeName: 'Synthetic requester',
      reason: 'Synthetic reason',
      status,
      createdAt,
    });
    await prisma.assetRequest.createMany({
      data: [
        request('1', 'ASSET_REQUEST', 'TE-I7N-01', ist('2026-11-10')),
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

  describe('every KPI equals a count-only SQL query for the same scope', () => {
    it('whole company (admin and HR)', async () => {
      for (const key of ['ADM', 'HR']) {
        const { data, audience } = await insights.dashboard(viewer(key));
        expect(audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
        const k = data!.kpis;
        expect(k.totalAssets).toBe(await one(`SELECT count(*) AS n FROM company_assets a WHERE NOT ${GONE}`));
        expect(k.assigned).toBe(await one(`SELECT count(*) AS n FROM company_assets a WHERE ${ASSIGNED}`));
        expect(k.spare).toBe(await one(`SELECT count(*) AS n FROM company_assets a WHERE upper(trim(a.status)) = 'AVAILABLE' AND ${OPEN()} = 0`));
        expect(k.inRepair).toBe(await one(`SELECT count(*) AS n FROM company_assets a WHERE upper(trim(a.status)) = 'IN_REPAIR'`));
        expect(k.pendingRequests.value).toBe(await one(`SELECT count(*) AS n FROM asset_requests WHERE status = 'SUBMITTED'`));
        // Monthly Rent is no longer a card (Held by Leavers replaced it); this month's rent is the Rent by Month bar.
        const novemberRent = data!.charts.rentByMonth!.find((m) => m.month === '2026-11')!.rupees;
        expect(novemberRent).toBe(await one(`SELECT sum("monthlyRent") AS n FROM asset_rental_payments WHERE "periodMonth" = DATE '2026-11-01'`));
        // Hand-checked too: 14 - L6; L1 L2 L3 L7 M2 N1 E1; L4 P2; P1 M1; R1 R2 R3 R6; 1500.50 + 999.50; Arjun and Meera have left.
        expect([k.totalAssets, k.assigned, k.spare, k.inRepair, k.pendingRequests.value, novemberRent, k.heldByLeavers]).toEqual([13, 7, 2, 2, 4, 2500, 2]);
        expect(data!.flags).toMatchObject({ heldByLeavers: true, assigned: false });
      }
    });

    it('admin with top-bar department A', async () => {
      const { data, audience } = await insights.dashboard(viewer('ADM', { viewDepartmentId: DA }));
      expect(audience.departmentId).toBe(DA);
      expect(data!.wholeCompany).toBe(false);
      const k = data!.kpis;
      // The top-bar view: department A's members, the managers heading it, the admin.
      const view = `NOT u."isSystemAccount" AND (u."departmentId" = '${DA}' OR u.id = '${id('ADM')}')`;
      expect(k.totalAssets).toBe(await one(held(view)));
      expect(k.assigned).toBe(await one(held(view, ASSIGNED)));
      expect(k.inRepair).toBe(await one(held(view, `upper(trim(a.status)) = 'IN_REPAIR'`)));
      expect(k.pendingRequests.value).toBe(await one(waitingIn(view)));
      expect([k.totalAssets, k.assigned, k.inRepair, k.pendingRequests.value]).toEqual([4, 3, 1, 2]); // L1 L7 P1 E1; R1 R6
      expect(k.spare).toBeNull();
      expect(data!.charts.rentByMonth).toBeNull();
    });

    it('Department filter A and the "No department" filter', async () => {
      const a = (await insights.dashboard(viewer('ADM'), { departmentId: DA })).data!;
      expect(a.kpis.totalAssets).toBe(await one(held(VIEW.departmentA)));
      expect(a.kpis.assigned).toBe(await one(held(VIEW.departmentA, ASSIGNED)));
      expect(a.kpis.pendingRequests.value).toBe(await one(waitingIn(VIEW.departmentA)));
      expect(a.filters.departmentId).toBe(DA);

      const none = (await insights.dashboard(viewer('ADM'), { departmentId: 'none' })).data!;
      expect(none.kpis.totalAssets).toBe(await one(held(VIEW.noDepartment)));
      expect(none.kpis.totalAssets).toBe(1); // N1, held by Nova
      expect(none.filters.departmentId).toBe('none');
      expect(none.charts.byDepartmentAndType.rows.map((r) => [r.label, r.total])).toEqual([['No department', 1]]);
    });

    it("an earlier month: that year's charts; right-now numbers stay as today", async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { month: '2025-12' });
      expect(data!.year).toEqual({ label: '2025-2026', from: '2025-04-01', to: '2026-03-31' });
      expect(data!.charts.rentByMonth!.find((m) => m.month === '2025-12')!.rupees).toBe(await one(`SELECT sum("monthlyRent") AS n FROM asset_rental_payments WHERE "periodMonth" = DATE '2025-12-01'`));
      expect(data!.charts.rentByMonth!.find((m) => m.month === '2025-12')!.rupees).toBe(1000);
      expect(data!.kpis.totalAssets).toBe(13);
    });

    it('rent and requests by month over the financial year', async () => {
      const { data } = await insights.dashboard(viewer('ADM'));
      expect(data!.year).toEqual({ label: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
      for (const m of data!.charts.rentByMonth!.filter((r) => r.rupees != null)) {
        expect(m.rupees).toBe(await one(`SELECT sum("monthlyRent") AS n FROM asset_rental_payments WHERE "periodMonth" = DATE '${m.month}-01'`));
      }
      expect(data!.charts.rentByMonth!.map((m) => m.rupees)).toEqual([null, null, null, null, null, 2500, 2500, 2500, null, null, null, null]);
      for (const m of data!.charts.requestsTrend.filter((r) => r.raised != null)) {
        expect(m.raised).toBe(await one(`SELECT count(*) AS n FROM asset_requests WHERE to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') = '${m.month}'`));
      }
      expect(data!.charts.requestsTrend.map((m) => m.raised)).toEqual([0, 0, 0, 0, 0, 2, 1, 3, null, null, null, null]);
    });
  });

  describe('empty groups are never dropped', () => {
    it('No department, No type, Holder not in Apex and Unassigned; groups add up to Total Assets', async () => {
      const { data } = await insights.dashboard(viewer('ADM'));
      const { types, rows } = data!.charts.byDepartmentAndType;
      expect(rows.map((r) => [r.label, r.total])).toEqual([
        ['I7n Alpha', 4], // L1 L7 P1 E1
        ['I7n Beta', 1], // L2
        ['No department', 1], // N1 (Nova)
        ['Holder not in Apex', 2], // L3 typed name, M2 unknown ID
        ['Unassigned', 5], // L4 L5 P2 M1 M3
      ]);
      expect(rows.reduce((t, r) => t + r.total, 0)).toBe(data!.kpis.totalAssets);
      const noType = types.find((t) => t.label === 'No type')!;
      expect(rows.find((r) => r.label === 'No department')!.counts[noType.key]).toBe(
        await one(`SELECT count(*) AS n FROM company_assets a WHERE a."assetTypeId" IS NULL AND NOT ${GONE}`),
      );
      expect(data!.charts.assetsByStatus.reduce((t, s) => t + s.count, 0)).toBe(data!.kpis.totalAssets);
      expect(data!.charts.assetsVsHeadcount.map((r) => [r.label, r.headcount, r.assets])).toEqual([
        ['I7n Alpha', 6, 4], // ADM HR RAVI EMP ZARA MEERA active
        ['I7n Beta', 1, 1], // QUINN active; ARJUN has left
        ['No department', 1, 1],
      ]);
      expect(data!.charts.repairByDepartment.map((r) => [r.label, r.inRepair])).toEqual([['I7n Alpha', 1], ['Unassigned', 1]]);
      expect(data!.filters.departments.map((d) => d.label)).toEqual(['I7n Alpha', 'I7n Beta', 'No department']);
    });
  });

  describe('flags come from the server', () => {
    it('whole company', async () => {
      const { data } = await insights.dashboard(viewer('ADM'));
      expect(data!.flags).toMatchObject({
        assigned: false, // the leaver flag moved to Held by Leavers (24 Nov 2026)
        heldByLeavers: true, // L2 (Arjun, sign-in off) and L7 (Meera, last day passed)
        inRepair: false, // P1 since 12 Nov = 7 days
        pendingRequests: true, // R3 waiting since 20 Oct
        rentByMonth: true, // October not paid
        assetsByStatus: true, // L5, M3 need review
        repairByDepartment: false,
      });
      expect(data!.kpis.heldByLeavers).toBe(2);
      // Purchase cost never reaches the page.
      expect(JSON.stringify(data)).not.toMatch(/55000|purchase/i);
    });
  });

  describe('scope: who sees whom', () => {
    it('the service itself refuses employees, team leads and managers, whatever filter they send', async () => {
      for (const key of ['EMP', 'QUINN', 'RAVI']) {
        await expect(insights.dashboard(viewer(key))).rejects.toBeInstanceOf(ForbiddenException);
        await expect(insights.dashboard(viewer(key), { personId: id('ZARA'), departmentId: DA })).rejects.toBeInstanceOf(ForbiddenException);
      }
    });

    it('the Person filter narrows the company view', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { personId: id('ZARA') });
      expect(data!.kpis).toMatchObject({ totalAssets: 2, assigned: 1, inRepair: 1, pendingRequests: { value: 1 } });
      expect(data!.filters.personId).toBe(id('ZARA'));
    });

    it('top-bar department A plus a Department outside it (B): nobody from outside', async () => {
      const { data } = await insights.dashboard(viewer('ADM', { viewDepartmentId: DA }), { departmentId: DB });
      const view = `${VIEW.topBarA} AND u."departmentId" = '${DB}'`;
      expect(data!.kpis.totalAssets).toBe(await one(held(view)));
      expect(data!.kpis.pendingRequests.value).toBe(await one(waitingIn(view)));
      // Without the top bar, B holds L2 (Arjun) and has R3 waiting; under top-bar A none of it shows.
      expect(data!.kpis).toMatchObject({ totalAssets: 0, assigned: 0, inRepair: 0, pendingRequests: { value: 0 } });
      expect(data!.charts.byDepartmentAndType.rows).toEqual([]);
      expect(data!.charts.requestsTrend.slice(0, 8).every((m) => m.raised === 0)).toBe(true);
    });

    it('top-bar department A plus a Person outside it (Arjun, B): nobody from outside', async () => {
      const { data } = await insights.dashboard(viewer('ADM', { viewDepartmentId: DA }), { personId: id('ARJUN') });
      expect(data!.kpis.totalAssets).toBe(await one(held(`${VIEW.topBarA} AND u.id = '${id('ARJUN')}'`)));
      expect(data!.kpis).toMatchObject({ totalAssets: 0, assigned: 0, inRepair: 0, pendingRequests: { value: 0 } });
      expect(data!.charts.byDepartmentAndType.rows).toEqual([]);
    });

    describe('"No department" under a top-bar department', () => {
      // HEAD heads department A but has no department of their own, and holds H1.
      // NOVA (no department, holds N1) is outside the top-bar view.
      beforeAll(async () => {
        await prisma.user.create({
          data: { id: id('HEAD'), roleId: 'r-i7n-manager', name: 'Head I7n', departmentId: null, email: `${id('HEAD')}@integration.invalid`, password: 'x' } as any,
        });
        await prisma.managerDeptAccess.create({ data: { id: 'mda-i7n-head', managerId: id('HEAD'), departmentId: DA } });
        await prisma.companyAsset.create({ data: { id: 'a-i7n-h1', assetCode: 'I7N-H1', assetTypeId: 't-i7n-laptop', brandModel: 'Synthetic laptop', ownership: 'OWNED', status: 'ALLOCATED' } as any });
        await prisma.assetAllocation.create({ data: { id: 'al-i7n-h1', assetId: 'a-i7n-h1', employeeId: id('HEAD'), employeeName: 'Head', fromDate: day('2026-06-01') } as any });
      });

      afterAll(async () => {
        await prisma.assetAllocation.delete({ where: { id: 'al-i7n-h1' } });
        await prisma.companyAsset.delete({ where: { id: 'a-i7n-h1' } });
        await prisma.managerDeptAccess.delete({ where: { id: 'mda-i7n-head' } });
        await prisma.user.delete({ where: { id: id('HEAD') } });
      });

      it('only people with no department who are inside the top-bar view', async () => {
        const { data } = await insights.dashboard(viewer('ADM', { viewDepartmentId: DA }), { departmentId: 'none' });
        const view = `${VIEW.topBarA} AND u."departmentId" IS NULL`;
        expect(data!.kpis.totalAssets).toBe(await one(held(view)));
        expect(data!.kpis.totalAssets).toBe(1); // H1 (Head), not N1 (Nova)
        expect(data!.kpis.pendingRequests.value).toBe(await one(waitingIn(view)));
        expect(data!.charts.byDepartmentAndType.rows.map((r) => [r.label, r.total])).toEqual([['No department', 1]]);
        expect(data!.charts.assetsVsHeadcount.map((r) => [r.label, r.headcount, r.assets])).toEqual([['No department', 1, 1]]); // Head only
        expect(data!.filters.departmentId).toBe('none');
        // The choice is offered because someone in the top-bar view has no department.
        expect(data!.filters.departments.map((d) => d.value)).toEqual([DA, 'none']);
      });
    });

    it('the route lets only HR and admins in', async () => {
      for (const key of ['EMP', 'QUINN', 'RAVI']) {
        await expect(controller.dashboard(viewer(key), {})).rejects.toBeInstanceOf(ForbiddenException);
      }
      const ok = await controller.dashboard(viewer('HR'), {});
      expect(ok.data!.kpis.totalAssets).toBe(13);
    });
  });

  it('never writes', async () => {
    const counts = () => Promise.all([prisma.companyAsset.count(), prisma.assetAllocation.count(), prisma.assetRequest.count(), prisma.assetRepair.count(), prisma.assetRentalPayment.count(), prisma.user.count()]);
    const before = await counts();
    await insights.dashboard(viewer('ADM'));
    await insights.dashboard(viewer('HR'), { departmentId: 'none' });
    await insights.dashboard(viewer('ADM', { viewDepartmentId: DA }), { personId: id('ZARA') });
    expect(await counts()).toEqual(before);
  });
});
