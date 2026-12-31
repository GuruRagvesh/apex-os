/**
 * HR Management -> Assets against real PostgreSQL: the figures equal plain SQL
 * counts of the stored rows, only HR and admins get in (managers 403 until the
 * manager step is approved), the CSV is formula-safe, and nothing is written.
 *
 * "Today" is 2026-12-05. People (synthetic): ADM admin, HR employee with the
 * HR flag, MGR manager, E1 employee, E2 employee who left on 2026-11-30.
 * Items: L-1 held by E1, L-2 still held by E2 (a leaver), L-3 in repair,
 * M-1 spare (returned by E1 in August), M-2 scrapped. One open asset ticket.
 *
 * The last two tests write, after every read-only test: the first registers
 * and edits one item through Inventory's service (the register fields, Block 7
 * item 1); the second marks an item missing, refuses to retire an item someone
 * holds and retires one as lost (statuses, Block 7 item 2). The very last one
 * runs asset tickets through AssetTicketsService (Block 7 item 3a): a transfer
 * handed over moves the assignment, a lost-or-stolen approval marks the item
 * missing, and only the requester can cancel a waiting request. After that, asset
 * forms with the statuses PRINTED and SIGNED_COPY_RECEIVED are stored (the widened
 * CHECK constraints) and appear on the requests tab.
 */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../src/prisma/prisma.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrAssetsService } from '../../src/modules/platform/hr-analytics/assets/hr-assets.service';
import { AssetsService } from '../../src/modules/operations/assets/assets.service';
import { AssetTicketsService } from '../../src/modules/operations/assets/asset-tickets.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';
import { MANAGER_STEP } from '../../src/modules/operations/assets/asset-ticket-rules';

// The manager step is switched off in the app (owner, 29 Dec 2026); this suite also covers it, so it turns it on.
beforeAll(() => { MANAGER_STEP.on = true; });
afterAll(() => { MANAGER_STEP.on = false; });

const TODAY = '2026-12-05';
const DA = 'd-hr4-alpha';
const DB = 'd-hr4-beta';
const P = (s: string) => `u-hr4-${s}`;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const PEOPLE: Record<string, { name: string; role: string; dept: string; isHR?: boolean; left?: string }> = {
  [P('adm')]: { name: 'Person Adm', role: 'ADMIN', dept: DA },
  [P('hr')]: { name: 'Person Hr', role: 'EMPLOYEE', dept: DA, isHR: true },
  [P('mgr')]: { name: 'Person Mgr', role: 'MANAGER', dept: DA },
  [P('e1')]: { name: 'Person One', role: 'EMPLOYEE', dept: DA },
  [P('e2')]: { name: 'Person Two', role: 'EMPLOYEE', dept: DB, left: '2026-11-30' },
};

describe('HR Management Assets tab (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let svc: HrAssetsService;
  let tva: any;
  const viewer = (id: string) => ({ id, role: { name: PEOPLE[id].role }, isHR: PEOPLE[id].isHR === true, departmentId: PEOPLE[id].dept });
  const rowCounts = async () => ({
    assets: await prisma.companyAsset.count(),
    allocations: await prisma.assetAllocation.count(),
    repairs: await prisma.assetRepair.count(),
    requests: await prisma.assetRequest.count(),
    audit: await prisma.assetAuditEvent.count(),
    settings: await prisma.appSetting.count(),
  });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE asset_form_items, asset_forms, asset_audit_events, asset_requests, asset_repairs, asset_rental_payments, asset_allocations,
        company_assets, asset_types, hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings, users, roles, departments RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'HR4 Alpha' }, { id: DB, name: 'HR4 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-hr4-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: {
          id, roleId: roleIds[p.role], name: p.name, departmentId: p.dept, email: `${id}@integration.invalid`, password: 'x',
          isHR: p.isHR === true, isActive: !p.left, joiningDate: d('2024-01-01'), lastWorkingDate: p.left ? d(p.left) : null, employmentType: 'Full-time',
        } as any,
      });
    }
    await prisma.assetType.createMany({ data: [{ id: 't-hr4-l', name: 'Laptop', codePrefix: 'L', hasSpecs: true }, { id: 't-hr4-m', name: 'Monitor', codePrefix: 'M' }] as any });
    const asset = (id: string, code: string, typeId: string, status: string, extra: Record<string, unknown> = {}) =>
      prisma.companyAsset.create({ data: { id, assetCode: code, assetTypeId: typeId, brandModel: code === 'M-1' ? '=CMD()' : 'Model X', ownership: 'OWNED', status, acquisitionDate: d('2025-01-01'), purchaseCost: 1000, ...extra } as any });
    // L-1 has the register fields (migration 20261205133846); L-2 is an older row with its serial in modelNumber.
    await asset('a-hr4-l1', 'L-1', 't-hr4-l', 'ALLOCATED', {
      brand: 'Acme', model: 'Book 14', serialNumber: 'SN-HR4-1', specs: { cpu: 'Core X5', ramGb: '16', gpu: 9 }, warrantyEndsOn: d('2027-03-31'), condition: 'GOOD', entityName: 'Company',
    });
    await asset('a-hr4-l2', 'L-2', 't-hr4-l', 'ALLOCATED', { modelNumber: 'MN-HR4-2', condition: 'typed elsewhere', entityName: 'Some Other Co' });
    await asset('a-hr4-l3', 'L-3', 't-hr4-l', 'IN_REPAIR', { ownership: 'RENTED', purchaseCost: null, monthlyRent: 500 });
    await asset('a-hr4-m1', 'M-1', 't-hr4-m', 'AVAILABLE');
    await asset('a-hr4-m2', 'M-2', 't-hr4-m', 'SCRAPPED');
    await prisma.assetAllocation.createMany({
      data: [
        { id: 'x-hr4-1', assetId: 'a-hr4-l1', employeeId: P('e1'), employeeName: 'Person One', fromDate: d('2026-05-01') },
        { id: 'x-hr4-2', assetId: 'a-hr4-l2', employeeId: P('e2'), employeeName: 'Person Two', fromDate: d('2025-02-01') },
        { id: 'x-hr4-3', assetId: 'a-hr4-m1', employeeId: P('e1'), employeeName: 'Person One', fromDate: d('2026-02-01'), toDate: d('2026-08-01'), returned: true },
      ] as any,
    });
    await prisma.assetRepair.create({ data: { id: 'r-hr4-1', assetId: 'a-hr4-l3', brand: 'Model X', issues: 'Fan noise', reportedDate: d('2026-11-01'), estimatedCost: 700, status: 'IN_PROGRESS' } as any });
    await prisma.assetRentalPayment.create({ data: { assetId: 'a-hr4-l3', periodMonth: d('2026-12-01'), monthlyRent: 500 } as any });
    await prisma.assetRequest.create({
      data: { id: 'q-hr4-1', requestCode: 'AR-HR4-1', requestType: 'NEW_ASSET', employeeId: P('e1'), employeeName: 'Person One', reason: 'Second screen', status: 'SUBMITTED', ticketId: 'tk-hr4-1', createdAt: new Date('2026-12-01T05:00:00Z') } as any,
    });
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: { 'analytics.hrManagement': true, 'analytics.hrManagement.assets': true } } as any });

    const hierarchy = new OperationalHierarchyScopeService(prisma);
    const scope = new HrScopeService(hierarchy);
    const access = new HrAccessService(new FeatureFlagsService(prisma), scope, prisma);
    tva = {
      companyToday: () => TODAY,
      companyTimezone: () => 'Asia/Kolkata',
      financialYearBounds: () => ({ start: d('2026-04-01') }),
      financialYearStartMonth: () => 4,
      companyBusinessDate: (at: Date) => formatInTimeZone(at, 'Asia/Kolkata', 'yyyy-MM-dd'),
      now: () => new Date(`${TODAY}T06:00:00Z`),
    };
    svc = new HrAssetsService(prisma, tva as any, access, scope);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('the cards equal plain SQL counts of the stored rows', async () => {
    const before = await rowCounts();
    const t = await svc.analytics(viewer(P('adm')));
    const sql: any[] = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM company_assets WHERE status NOT IN ('RETURNED_TO_VENDOR','SCRAPPED')`);
    expect(t.kpis.total).toBe(sql[0].n);
    expect([t.kpis.total, t.kpis.inUse, t.kpis.spare]).toEqual([4, 1, 1]);
    // Damaged and missing are real counts since Block 7 item 2 (they were null placeholders); this seed has none yet.
    const dm: any[] = await prisma.$queryRawUnsafe(`SELECT count(*) FILTER (WHERE condition = 'DAMAGED')::int AS damaged, count(*) FILTER (WHERE "missingSince" IS NOT NULL)::int AS missing FROM company_assets WHERE status NOT IN ('RETURNED_TO_VENDOR','SCRAPPED','SOLD','LOST')`);
    expect(t.kpis.needsAttention).toMatchObject({ count: 2, inRepair: 1, withLeavers: 1, longRepairs: 1, damaged: dm[0].damaged, missing: dm[0].missing });
    expect([dm[0].damaged, dm[0].missing]).toEqual([0, 0]);
    expect(t.kpis.unassigned90).toBe(1);
    expect(t.kpis.monthlyRent.amount).toBe(500);
    expect(t.kpis.repairCost.amount).toBe(700);
    expect(t.can).toEqual({ register: true, stockActions: true, adminActions: true });
    expect(await rowCounts()).toEqual(before);
  });

  it('one damaged and one missing item: the cards read 1 and 1, needs attention goes up by 2', async () => {
    const base = (await svc.analytics(viewer(P('adm')))).kpis.needsAttention;
    // M-1 is a spare and L-1 is in use; neither needs attention before this.
    await prisma.companyAsset.update({ where: { id: 'a-hr4-m1' }, data: { condition: 'DAMAGED' } });
    await prisma.companyAsset.update({ where: { id: 'a-hr4-l1' }, data: { missingSince: d('2026-12-01'), lastSeenNote: 'Meeting room' } });
    try {
      const t = await svc.analytics(viewer(P('adm')));
      const sql: any[] = await prisma.$queryRawUnsafe(
        `SELECT count(*) FILTER (WHERE condition = 'DAMAGED')::int AS damaged, count(*) FILTER (WHERE "missingSince" IS NOT NULL)::int AS missing
           FROM company_assets WHERE status NOT IN ('RETURNED_TO_VENDOR','SCRAPPED','SOLD','LOST')`,
      );
      expect([sql[0].damaged, sql[0].missing]).toEqual([1, 1]);
      expect(t.kpis.needsAttention).toMatchObject({ damaged: 1, missing: 1, count: base.count + 2 });
    } finally {
      await prisma.companyAsset.update({ where: { id: 'a-hr4-m1' }, data: { condition: null } });
      await prisma.companyAsset.update({ where: { id: 'a-hr4-l1' }, data: { missingSince: null, lastSeenNote: null } });
    }
  });

  it('HR sees the company but not the admin-only actions', async () => {
    const t = await svc.analytics(viewer(P('hr')));
    expect(t.kpis.total).toBe(4);
    expect(t.can).toEqual({ register: true, stockActions: true, adminActions: false });
  });

  it('managers get 403 (manager step not approved), employees 403, switch off 404', async () => {
    await expect(svc.analytics(viewer(P('mgr')))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.register(viewer(P('e1')))).rejects.toBeInstanceOf(ForbiddenException);
    await prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value: { 'analytics.hrManagement': true } } as any });
    try {
      await expect(svc.analytics(viewer(P('adm')))).rejects.toBeInstanceOf(NotFoundException);
    } finally {
      await prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value: { 'analytics.hrManagement': true, 'analytics.hrManagement.assets': true } } as any });
    }
  });

  it('register: holders matched to people, leaver marked, department filter', async () => {
    const r = await svc.register(viewer(P('hr')), { view: 'person' });
    expect(r.people.map((p) => [p.person.name, p.left, p.items.map((i) => i.code)])).toEqual([['Person One', false, ['L-1']], ['Person Two', true, ['L-2']]]);
    const alpha = await svc.register(viewer(P('hr')), { departmentId: DA });
    expect(alpha.assets.map((a) => a.code)).toEqual(['L-1']);
  });

  it('CSV: every stock row, no scrapped item, formula-safe', async () => {
    const { body } = await svc.registerCsv(viewer(P('adm')));
    const lines = body.trim().split('\r\n');
    expect(lines).toHaveLength(1 + 4);
    expect(body).toContain("'=CMD()");
    expect(body).not.toContain('M-2,');
  });

  it('requests: the open ticket, decided through the ticket endpoint', async () => {
    const q = await svc.requests(viewer(P('adm')));
    expect(q.requests.map((r) => [r.code, r.open, r.via, r.waitingDays])).toEqual([['AR-HR4-1', true, 'ticket', 4]]);
  });

  it('requests: the photo count (Block 7 item 3b); one file twice on a request is refused by the unique index', async () => {
    // Rows only (no storage): the read side counts them and never returns the key.
    const row = { requestId: 'q-hr4-1', uploadedById: P('e1'), fileName: 'desk.jpg', mimeType: 'image/jpeg', sizeBytes: 10 };
    await prisma.assetRequestAttachment.create({ data: { ...row, sha256: 'a'.repeat(64), storageKey: 'local-private:00000000-0000-0000-0000-000000000001.jpg:image%2Fjpeg' } });
    await prisma.assetRequestAttachment.create({ data: { ...row, sha256: 'b'.repeat(64), storageKey: 'local-private:00000000-0000-0000-0000-000000000002.jpg:image%2Fjpeg' } });
    await expect(prisma.assetRequestAttachment.create({ data: { ...row, sha256: 'a'.repeat(64), storageKey: 'local-private:00000000-0000-0000-0000-000000000003.jpg:image%2Fjpeg' } })).rejects.toMatchObject({ code: 'P2002' });
    try {
      const q = await svc.requests(viewer(P('adm')));
      expect(q.requests.find((r) => r.code === 'AR-HR4-1')?.photos).toBe(2);
      expect(JSON.stringify(q)).not.toContain('local-private');
    } finally {
      await prisma.assetRequestAttachment.deleteMany({ where: { requestId: 'q-hr4-1' } });
    }
  });

  it('register fields: read from the new columns, older rows fall back, an unknown condition reads as not recorded', async () => {
    const r = await svc.register(viewer(P('hr')), { view: 'asset' });
    const byCode = new Map(r.assets.map((a) => [a.code, a]));
    expect(byCode.get('L-1')).toMatchObject({
      hasSpecs: true, brand: 'Acme', model: 'Book 14', serial: 'SN-HR4-1', specs: { cpu: 'Core X5', ramGb: '16' },
      warrantyEndsOn: '2027-03-31', condition: 'GOOD', entityName: 'Company',
    });
    expect(byCode.get('L-2')).toMatchObject({ serial: 'MN-HR4-2', brand: null, model: null, specs: null, warrantyEndsOn: null, condition: null, entityName: 'Some Other Co' }); // any rental company's name is kept
    expect(byCode.get('M-1')).toMatchObject({ hasSpecs: false });
    expect(r.types.find((t) => t.id === 't-hr4-l')?.hasSpecs).toBe(true);
    const s = await svc.story(viewer(P('adm')), 'a-hr4-l1');
    expect(s.asset).toMatchObject({ serial: 'SN-HR4-1', warrantyEndsOn: '2027-03-31' });
  });

  it("one item's story", async () => {
    const s = await svc.story(viewer(P('adm')), 'a-hr4-m1');
    expect(s.events.map((e) => e.kind)).toEqual(['REGISTERED', 'GIVEN', 'RETURNED']);
    await expect(svc.story(viewer(P('adm')), 'missing-id')).rejects.toBeInstanceOf(NotFoundException);
  });

  // Ported from #284: Add and Edit write through to PostgreSQL and the HR reads show it. Writes, so it runs last.
  it('register fields: Add and Edit store them, keep the older columns filled, and the register and story show them (writes; last)', async () => {
    const inventory = new AssetsService(prisma, tva);
    const hr = { id: P('hr'), name: 'Person Hr' };
    const made: any = await inventory.createAsset(hr, {
      assetTypeId: 't-hr4-l', ownership: 'OWNED', brand: 'Acme', model: 'Book 14', serialNumber: 'SN-HR4-9',
      specs: { cpu: 'Core X5', ramGb: '16', storageGb: '512' }, warrantyEndsOn: '2028-03-31', condition: 'GOOD', entityName: 'VRN',
    });
    await inventory.updateAsset(hr, made.id, { condition: 'DAMAGED', model: 'Book 16', entityName: 'Dot & Dash' });
    // A rental company outside the usual list can be typed in; only its length is limited.
    await expect(inventory.updateAsset(hr, made.id, { entityName: 'x'.repeat(61) })).rejects.toThrow('at most 60');
    await inventory.updateAsset(hr, made.id, { entityName: 'Rentex Ltd' });
    expect((await prisma.companyAsset.findUniqueOrThrow({ where: { id: made.id } })).entityName).toBe('Rentex Ltd');
    await inventory.updateAsset(hr, made.id, { entityName: 'dot & dash' });

    const stored = await prisma.companyAsset.findUniqueOrThrow({ where: { id: made.id } });
    expect(stored).toMatchObject({
      brand: 'Acme', model: 'Book 16', serialNumber: 'SN-HR4-9', condition: 'DAMAGED', entityName: 'Dot & Dash',
      specs: { cpu: 'Core X5', ramGb: '16', storageGb: '512' },
      brandModel: 'Acme Book 16', modelNumber: 'SN-HR4-9', specification: 'Core X5 · 16 GB RAM · 512 GB',
    });
    expect(stored.warrantyEndsOn?.toISOString().slice(0, 10)).toBe('2028-03-31');

    const reg = await svc.register(viewer(P('hr')), { search: 'SN-HR4-9' });
    expect(reg.assets.map((r) => [r.brandModel, r.brand, r.model, r.serial, r.condition, r.warrantyEndsOn, r.entityName])).toEqual([
      ['Acme Book 16', 'Acme', 'Book 16', 'SN-HR4-9', 'DAMAGED', '2028-03-31', 'Dot & Dash'],
    ]);
    expect((await svc.story(viewer(P('adm')), made.id)).asset.serial).toBe('SN-HR4-9');
  });

  // Block 7 item 2. Writes; runs after the test above (which left one DAMAGED spare item, SN-HR4-9).
  it('statuses: damaged and missing count as unhealthy, retire refuses a held item (409) and keeps who, when and why (writes; last)', async () => {
    const inventory = new AssetsService(prisma, tva);
    const hr = { id: P('hr'), name: 'Person Hr' };
    const LEFT = `('RETURNED_TO_VENDOR','SCRAPPED','SOLD','LOST')`;
    const sqlCount = async (where: string) => ((await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM company_assets WHERE status NOT IN ${LEFT} AND ${where}`)) as any[])[0].n as number;

    // Before: L-1 in use, L-2 with a leaver, L-3 in repair, M-1 spare, SN-HR4-9 spare and damaged.
    let t = await svc.analytics(viewer(P('adm')));
    expect(t.kpis.needsAttention).toMatchObject({ count: 3, damaged: 1, missing: 0 });
    expect(t.kpis.needsAttention.damaged).toBe(await sqlCount(`condition = 'DAMAGED'`));
    expect(t.kpis.healthRate).toEqual({ pct: 40, healthy: 2, total: 5 });

    // Mark M-1 missing: stored as a date, counted, shown in the register and the story.
    await expect(inventory.markMissing(hr, 'a-hr4-m1', { missingSince: '2999-01-01' })).rejects.toBeInstanceOf(BadRequestException);
    await inventory.markMissing(hr, 'a-hr4-m1', { missingSince: '2026-12-01', lastSeenNote: 'Meeting room two' });
    const m1 = await prisma.companyAsset.findUniqueOrThrow({ where: { id: 'a-hr4-m1' } });
    expect([m1.missingSince?.toISOString().slice(0, 10), m1.lastSeenNote, m1.status]).toEqual(['2026-12-01', 'Meeting room two', 'AVAILABLE']);
    t = await svc.analytics(viewer(P('adm')));
    expect(t.kpis.needsAttention).toMatchObject({ count: 4, damaged: 1, missing: 1 });
    expect(t.kpis.needsAttention.missing).toBe(await sqlCount(`"missingSince" IS NOT NULL`));
    expect(t.kpis.healthRate).toEqual({ pct: 20, healthy: 1, total: 5 });
    const reg = await svc.register(viewer(P('hr')), { view: 'asset', attention: '1' });
    expect(reg.assets.find((r) => r.code === 'M-1')).toMatchObject({ missingSince: '2026-12-01', lastSeenNote: 'Meeting room two', attention: true });
    expect((await svc.story(viewer(P('adm')), 'a-hr4-m1')).events.find((e) => e.kind === 'MISSING')).toMatchObject({ on: '2026-12-01', by: 'Person Hr' });

    // Retire L-1 while Person One holds it: 409, nothing written.
    const beforeL1 = await prisma.companyAsset.findUniqueOrThrow({ where: { id: 'a-hr4-l1' } });
    await expect(inventory.retireAsset(hr, 'a-hr4-l1', { status: 'SOLD', reason: 'Sold to staff' })).rejects.toBeInstanceOf(ConflictException);
    await expect(inventory.retireAsset(hr, 'a-hr4-l1', { status: 'SOLD', reason: 'Sold to staff' })).rejects.toThrow('Return it first');
    expect(await prisma.companyAsset.findUniqueOrThrow({ where: { id: 'a-hr4-l1' } })).toMatchObject({ status: beforeL1.status, retiredAt: null, retiredReason: null });
    // Sold and lost only through Retire; a reason is required.
    await expect(inventory.updateAsset(hr, 'a-hr4-m1', { status: 'LOST' })).rejects.toThrow('Use Retire');
    await expect(inventory.retireAsset(hr, 'a-hr4-m1', { status: 'LOST', reason: ' ' })).rejects.toBeInstanceOf(BadRequestException);

    // Retire M-1 as lost: it leaves the register and the counts, and keeps who, when and why.
    await inventory.retireAsset(hr, 'a-hr4-m1', { status: 'LOST', reason: 'Not found after a month' });
    const lost = await prisma.companyAsset.findUniqueOrThrow({ where: { id: 'a-hr4-m1' } });
    expect(lost).toMatchObject({ status: 'LOST', retiredById: P('hr'), retiredReason: 'Not found after a month' });
    expect(lost.retiredAt).toBeInstanceOf(Date);
    expect(await prisma.assetAuditEvent.count({ where: { entityId: 'a-hr4-m1', action: { in: ['MARKED_MISSING', 'RETIRED'] } } })).toBe(2);
    await expect(inventory.updateAsset(hr, 'a-hr4-m1', { status: 'AVAILABLE' })).rejects.toBeInstanceOf(ConflictException);
    await expect(inventory.createAllocation(hr, { assetId: 'a-hr4-m1', employeeName: 'Person One', fromDate: '2026-12-05' })).rejects.toThrow('no longer with the company');

    t = await svc.analytics(viewer(P('adm')));
    expect(t.kpis.total).toBe(await sqlCount('true'));
    expect(t.kpis.healthRate).toEqual({ pct: 25, healthy: 1, total: 4 });
    expect(t.lifecycle.whyLeft).toEqual(expect.arrayContaining([{ reason: 'Lost', count: 1 }]));
    expect((await svc.register(viewer(P('hr')), { view: 'asset' })).assets.map((r) => r.code)).not.toContain('M-1');
    const withRetired = await svc.register(viewer(P('hr')), { view: 'asset', retired: '1' });
    expect(withRetired.assets.find((r) => r.code === 'M-1')).toMatchObject({ state: 'LEFT', status: 'LOST', retiredBy: 'Person Hr', retiredReason: 'Not found after a month', attention: false });
    const story = await svc.story(viewer(P('adm')), 'a-hr4-m1');
    expect(story.events.at(-1)).toMatchObject({ kind: 'RETIRED', text: 'Retired: Lost · Not found after a month', by: 'Person Hr' });
  });

  // Block 7 item 3a. Writes; runs after the tests above (L-1 is still with Person One).
  it('give to a colleague moves the item on Handed over; lost or stolen marks it missing on approval (writes; last)', async () => {
    const inventory = new AssetsService(prisma, tva);
    let n = 0;
    const tickets: any = { create: async () => { n += 1; return { id: `tk-hr4-3a-${n}`, ticketId: `TKT-HR4-3A-${n}` }; }, findOne: async (id: string) => ({ id }) };
    // Block 7 item 8: no manager for Person One at first (manager-step kinds go straight to HR); set further down.
    let managerOfE1: { id: string; name: string } | null = null;
    const mail: any = { handlers: async () => [{ id: P('hr'), name: 'Person Hr', departmentId: DA }], ticketRaised: async () => undefined, managerFor: async () => managerOfE1 };
    const notifications: any = { sendNotification: async () => ({}) };
    const tix = new AssetTicketsService(prisma, tickets, inventory, mail, notifications);
    const e1 = { id: P('e1'), name: 'Person One', role: { name: 'EMPLOYEE' } };
    const hr = { id: P('hr'), name: 'Person Hr', role: { name: 'EMPLOYEE' }, isHR: true };

    // Give L-1 to Person Mgr. It now moves with two signed forms (asset-transfer.spec.ts), so Ready is refused;
    // a request marked ready before that change still finishes with Handed over, which is what moves it here.
    await tix.create(e1, { kind: 'TRANSFER', title: 'Give laptop', description: 'Why: Changing teams', items: [{ assetId: 'a-hr4-l1' }], transferToUserId: P('mgr') });
    const transfer = await prisma.assetRequest.findUniqueOrThrow({ where: { ticketId: 'tk-hr4-3a-1' } });
    expect(transfer).toMatchObject({ requestType: 'GIVE_TO_COLLEAGUE', transferToUserId: P('mgr'), linkedAssetId: 'a-hr4-l1' });
    await expect(tix.ready(hr, transfer.id)).rejects.toBeInstanceOf(ConflictException); // not approved yet
    await tix.decide(hr, transfer.id, { decision: 'ACCEPTED' });
    await expect(tix.handedOver(hr, transfer.id)).rejects.toBeInstanceOf(ConflictException); // not ready yet
    await expect(tix.ready(e1, transfer.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(tix.ready(hr, transfer.id)).rejects.toThrow('Send the two forms');
    await prisma.assetRequest.update({ where: { id: transfer.id }, data: { readyAt: new Date(), readyById: P('hr') } });
    await tix.handedOver(hr, transfer.id);
    await expect(tix.handedOver(hr, transfer.id)).rejects.toBeInstanceOf(ConflictException); // a second click moves nothing

    const allocations = await prisma.assetAllocation.findMany({ where: { assetId: 'a-hr4-l1' }, orderBy: { createdAt: 'asc' } });
    expect(allocations.map((a) => [a.employeeId, a.returned])).toEqual([[P('e1'), true], [P('mgr'), false]]);
    expect(allocations[0].toDate?.toISOString().slice(0, 10)).toBe(TODAY);
    expect(allocations[1].fromDate.toISOString().slice(0, 10)).toBe(TODAY);
    const done = await prisma.assetRequest.findUniqueOrThrow({ where: { id: transfer.id } });
    expect(done.status).toBe('COMPLETED');
    expect([done.readyById, done.handedOverById]).toEqual([P('hr'), P('hr')]);
    expect(await prisma.assetAuditEvent.count({ where: { entityId: 'a-hr4-l1', action: 'TRANSFERRED' } })).toBe(1);
    const reg = await svc.register(viewer(P('hr')), { view: 'asset' });
    expect(reg.assets.find((r) => r.code === 'L-1')?.holder?.name).toBe('Person Mgr');
    const rows = await svc.requests(viewer(P('adm')));
    expect(rows.requests.find((r) => r.id === transfer.id)).toMatchObject({ kindLabel: 'Give to a colleague', transferTo: 'Person Mgr', readyOn: expect.any(String), handedOverOn: expect.any(String), next: null });

    // Person One no longer holds L-1, so a second transfer of it cannot even be raised.
    await expect(tix.create(e1, { kind: 'TRANSFER', title: 'Again', items: [{ assetId: 'a-hr4-l1' }], transferToUserId: P('adm') })).rejects.toBeInstanceOf(BadRequestException);

    // Lost or stolen: a new item with Person One, reported lost; HR approves; it is marked missing, not retired.
    await prisma.companyAsset.create({ data: { id: 'a-hr4-l9', assetCode: 'L-9', assetTypeId: 't-hr4-l', brandModel: 'Model X', ownership: 'OWNED', status: 'ALLOCATED' } as any });
    await prisma.assetAllocation.create({ data: { id: 'x-hr4-9', assetId: 'a-hr4-l9', employeeId: P('e1'), employeeName: 'Person One', fromDate: d('2026-11-01') } as any });
    await expect(tix.create(e1, { kind: 'LOST', title: 'Lost laptop', items: [{ assetId: 'a-hr4-l9' }], lostOn: '2026-12-06' })).rejects.toThrow('future');
    await tix.create(e1, { kind: 'LOST', title: 'Lost laptop', description: 'Why: Lost while travelling', items: [{ assetId: 'a-hr4-l9' }], lostOn: '2026-12-04', lostPlace: 'Client office' });
    const lostReq = await prisma.assetRequest.findFirstOrThrow({ where: { requestType: 'LOST_OR_STOLEN', linkedAssetId: 'a-hr4-l9' } });
    await tix.decide(hr, lostReq.id, { decision: 'ACCEPTED' });
    const l9 = await prisma.companyAsset.findUniqueOrThrow({ where: { id: 'a-hr4-l9' } });
    expect([l9.missingSince?.toISOString().slice(0, 10), l9.lastSeenNote, l9.status, l9.retiredAt]).toEqual(['2026-12-04', 'Client office', 'ALLOCATED', null]);
    const missing = await prisma.assetAuditEvent.findFirstOrThrow({ where: { entityId: 'a-hr4-l9', action: 'MARKED_MISSING' } });
    expect(missing).toMatchObject({ actorId: P('hr'), actorName: 'Person Hr' });
    expect((await prisma.assetRequest.findUniqueOrThrow({ where: { id: lostReq.id } })).status).toBe('COMPLETED');

    // Cancel: only the person who raised it, only while waiting.
    await tix.create(e1, { kind: 'NEW', title: 'Second screen', items: [{ assetType: 'Monitor' }], neededBy: '2099-01-15' });
    const waiting = await prisma.assetRequest.findFirstOrThrow({ where: { requestType: 'ASSET_REQUEST', employeeId: P('e1'), decision: null, cancelledAt: null, ticketId: { startsWith: 'tk-hr4-3a-' } } });
    await expect(tix.cancel(hr, waiting.id, { reason: 'Not mine' })).rejects.toBeInstanceOf(ForbiddenException);
    await tix.cancel(e1, waiting.id, { reason: 'Got one from my team' });
    expect(await prisma.assetRequest.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({ status: 'CANCELLED', cancelledById: P('e1'), cancelReason: 'Got one from my team' });
    await expect(tix.decide(hr, waiting.id, { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ConflictException);
    // With no manager found, the request said so and went straight to HR.
    expect(await prisma.assetRequest.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({ managerId: null, managerRemark: 'No manager, sent to HR' });

    // Block 7 item 8: a New item request goes to Person One's manager first, then HR.
    managerOfE1 = { id: P('mgr'), name: 'Person Mgr' };
    const mgr = { id: P('mgr'), name: 'Person Mgr', role: { name: 'MANAGER' } };
    await tix.create(e1, { kind: 'NEW', title: 'Monitor', items: [{ assetType: 'Monitor' }], neededBy: '2099-01-15' });
    const managed = await prisma.assetRequest.findFirstOrThrow({ where: { requestType: 'ASSET_REQUEST', managerId: P('mgr'), cancelledAt: null } });
    expect(managed).toMatchObject({ managerName: 'Person Mgr', managerDecision: null, status: 'SUBMITTED' });
    expect((await svc.requests(viewer(P('adm')))).requests.find((r) => r.id === managed.id)).toMatchObject({ next: null, waitingForManager: 'Person Mgr' });
    await expect(tix.decide(hr, managed.id, { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ConflictException);
    await expect(tix.managerDecision(hr, managed.id, { decision: 'APPROVED' })).rejects.toBeInstanceOf(ForbiddenException);
    expect((await tix.managerPending(mgr)).map((r) => r.id)).toEqual([managed.id]);
    await tix.managerDecision(mgr, managed.id, { decision: 'APPROVED', note: 'Fine by me' });
    await expect(tix.managerDecision(mgr, managed.id, { decision: 'APPROVED' })).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.assetAuditEvent.count({ where: { entityId: managed.id, action: 'MANAGER_APPROVED' } })).toBe(1);
    expect(await tix.managerPending(mgr)).toEqual([]);
    await tix.decide(hr, managed.id, { decision: 'ACCEPTED' });
    expect(await prisma.assetRequest.findUniqueOrThrow({ where: { id: managed.id } })).toMatchObject({ managerDecision: 'APPROVED', managerNote: 'Fine by me', decision: 'ACCEPTED' });
  });

  // Block 7 item 4 follow-up: migration 20261208120000_asset_form_statuses widens both asset_forms CHECKs.
  // Writes; last. Not run locally (needs the CI Postgres with every migration applied).
  it('asset forms: PRINTED and SIGNED_COPY_RECEIVED are stored without an online acknowledgement; unknown statuses are still refused', async () => {
    const form = (code: string, status: string, extra: Record<string, unknown> = {}) => prisma.assetForm.create({ data: {
      formCode: code, purpose: 'ASSIGN', scope: 'SINGLE', status, recipientId: P('e1'), recipientName: 'Person One', recipientEmail: `${P('e1')}@integration.invalid`,
      sentById: P('hr'), sentByName: 'Person Hr', ...extra,
    } as any });
    const printed = await form('AF-HR4-P', 'PRINTED');
    const signed = await form('AF-HR4-S', 'SIGNED_COPY_RECEIVED', { signedAt: new Date('2026-12-04T05:00:00Z'), signatureMethod: 'UPLOADED_COPY' });
    expect([printed.status, printed.acknowledgedAt, signed.status, signed.acknowledgedAt]).toEqual(['PRINTED', null, 'SIGNED_COPY_RECEIVED', null]);
    // With an acknowledgement, only the status CHECK can refuse it (without one, Postgres may report the other CHECK first).
    await expect(form('AF-HR4-X', 'SIGNED', { acknowledgedAt: new Date('2026-12-04T05:00:00Z') })).rejects.toThrow(/asset_forms_status_check/);
    // A completed form still needs its acknowledgement.
    await expect(form('AF-HR4-C', 'COMPLETED')).rejects.toThrow(/asset_forms_acknowledged_check/);
    const done = await prisma.assetForm.update({ where: { id: signed.id }, data: { status: 'COMPLETED', acknowledgedAt: signed.signedAt, verifiedById: P('hr'), verifiedByName: 'Person Hr', verifiedAt: new Date() } });
    expect(done.status).toBe('COMPLETED');
    const rows = await svc.requests(viewer(P('adm')));
    expect(rows.forms.filter((f) => f.code.startsWith('AF-HR4-')).map((f) => [f.code, f.status]).sort()).toEqual([['AF-HR4-P', 'PRINTED'], ['AF-HR4-S', 'COMPLETED']]);
  });
});
