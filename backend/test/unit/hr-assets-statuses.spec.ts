/**
 * HR Management -> Assets, statuses (Block 7 item 2): Damaged, Missing, Sold,
 * Lost and Retire with a reason. The status list and its changes are checked in
 * code (asset-states.ts), never by a CHECK constraint (owner's decision); the
 * columns come from migration 20261205133846_hr_assets_additive.
 *
 * Synthetic data only: invented codes and names, no real people.
 */
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AssetRegistryController } from '../../src/modules/operations/assets/asset-registry.controller';
import {
  ASSET_STATUSES,
  checkStatusChange,
  FINAL_STATUSES,
  hasLeftCompany,
  LEFT_COMPANY_STATUSES,
  MANUAL_ASSET_STATUSES,
  RETIRE_STATUSES,
} from '../../src/modules/operations/assets/asset-states';
import { AssetsService } from '../../src/modules/operations/assets/assets.service';
import { stockLines } from '../../src/modules/operations/assets/asset-stock';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { TVAService } from '../../src/common/services/tva.service';
import {
  computeAssetsTab,
  computeRegister,
  computeStory,
  leftLabel,
  registerCsv,
  type AllocIn,
  type AssetIn,
  type AssetWorld,
  type PersonIn,
  type TabInput,
} from '../../src/modules/platform/hr-analytics/assets/hr-assets.compute';
import { itemState } from '../../src/modules/platform/insights/assets/assets.definitions';

// ---------- the status list and its changes ----------

describe('status whitelist and transitions (code only, no CHECK constraint)', () => {
  it('lists every status the code writes, with SOLD and LOST as left-company statuses', () => {
    expect([...ASSET_STATUSES]).toEqual(['AVAILABLE', 'ALLOCATED', 'RESERVED', 'RETURN_PENDING', 'IN_REPAIR', 'RETURNED_TO_VENDOR', 'SCRAPPED', 'SOLD', 'LOST']);
    expect([...LEFT_COMPANY_STATUSES]).toEqual(['RETURNED_TO_VENDOR', 'SCRAPPED', 'SOLD', 'LOST']);
    for (const s of ['SOLD', 'LOST', 'sold']) expect(hasLeftCompany(s)).toBe(true);
    expect(hasLeftCompany('AVAILABLE')).toBe(false);
  });

  it('Retire: allowed from AVAILABLE and IN_REPAIR to each retire status', () => {
    for (const from of ['AVAILABLE', 'IN_REPAIR']) for (const to of RETIRE_STATUSES) expect(checkStatusChange(from, to, 'retire')).toBe(to);
    expect(checkStatusChange('AVAILABLE', ' sold ', 'retire')).toBe('SOLD');
  });

  it('Retire: refused (409) while someone holds it, while on a form, or once it has left', () => {
    expect(() => checkStatusChange('ALLOCATED', 'SOLD', 'retire', 'TST-1')).toThrow(ConflictException);
    expect(() => checkStatusChange('ALLOCATED', 'SOLD', 'retire', 'TST-1')).toThrow('TST-1 is still given to someone. Return it first, then retire it.');
    for (const from of ['RESERVED', 'RETURN_PENDING']) expect(() => checkStatusChange(from, 'LOST', 'retire')).toThrow(/open asset form/);
    for (const from of LEFT_COMPANY_STATUSES) expect(() => checkStatusChange(from, 'SCRAPPED', 'retire', 'TST-1')).toThrow(ConflictException);
  });

  it('Retire: only a retire status (400 otherwise)', () => {
    for (const to of ['AVAILABLE', 'IN_REPAIR', 'ALLOCATED', 'STOLEN', '', null, 42]) expect(() => checkStatusChange('AVAILABLE', to, 'retire')).toThrow(BadRequestException);
  });

  it('Edit: the manual statuses between each other, as before', () => {
    for (const from of MANUAL_ASSET_STATUSES) for (const to of MANUAL_ASSET_STATUSES) expect(checkStatusChange(from, to, 'edit')).toBe(to);
  });

  it('Edit: never to SOLD or LOST (Retire needs a reason) and never out of them (final)', () => {
    for (const to of FINAL_STATUSES) expect(() => checkStatusChange('AVAILABLE', to, 'edit')).toThrow('Use Retire to mark an asset sold or lost');
    for (const from of FINAL_STATUSES) for (const to of ['AVAILABLE', 'IN_REPAIR', 'SCRAPPED', 'LOST', 'SOLD'].filter((s) => s !== from)) {
      expect(() => checkStatusChange(from, to, 'edit', 'TST-9')).toThrow(ConflictException);
    }
    expect(checkStatusChange('SOLD', 'SOLD', 'edit')).toBe('SOLD');
  });

  it('Edit: held statuses follow the assignment; unknown values are refused', () => {
    expect(() => checkStatusChange('ALLOCATED', 'AVAILABLE', 'edit')).toThrow('follows the asset’s assignment');
    expect(() => checkStatusChange('AVAILABLE', 'RESERVED', 'edit')).toThrow('follows the asset’s assignment');
    for (const to of ['BROKEN', 'STOLEN', 'RETIRED', '']) expect(() => checkStatusChange('AVAILABLE', to, 'edit')).toThrow('Choose a valid status.');
  });

  it('Create: a manual status only (AVAILABLE by default); held, sold, lost and unknown values are refused', () => {
    expect(checkStatusChange(null, 'available', 'create')).toBe('AVAILABLE');
    expect(checkStatusChange(null, 'SCRAPPED', 'create')).toBe('SCRAPPED');
    for (const to of ['ALLOCATED', 'RESERVED', 'SOLD', 'LOST', 'NONSENSE']) expect(() => checkStatusChange(null, to, 'create')).toThrow(BadRequestException);
  });

  it('sold and lost are not stock anywhere: stock summary and the insights dashboard', () => {
    const lines = stockLines([{ typeName: 'Laptop', status: 'AVAILABLE', count: 2 }, { typeName: 'Laptop', status: 'SOLD', count: 3 }, { typeName: 'Laptop', status: 'LOST', count: 1 }]);
    expect(lines).toEqual([expect.objectContaining({ key: 'LAPTOP', total: 2, available: 2 })]);
    expect(itemState('SOLD', 0)).toBe('GONE');
    expect(itemState('LOST', 0)).toBe('GONE');
  });
});

// ---------- the service actions ----------

const HR = { id: 'u-hr', name: 'Test Hr' };
/** The real company clock (Asia/Kolkata), stopped at a chosen instant. */
function clockAt(iso: string): TVAService {
  const tva = new TVAService({ get: () => 'Asia/Kolkata' } as any);
  jest.spyOn(tva, 'now').mockReturnValue(new Date(iso));
  return tva;
}
function service(tva: TVAService = clockAt('2026-12-08T06:00:00Z')) {
  const prisma: any = {
    companyAsset: { findUnique: jest.fn(), update: jest.fn(async ({ data }: any) => ({ id: 'a-1', ...data })), updateMany: jest.fn(async () => ({ count: 1 })), create: jest.fn() },
    assetFormItem: { findFirst: jest.fn(async () => null) },
    assetAuditEvent: { create: jest.fn() },
  };
  return { svc: new AssetsService(prisma, tva), prisma };
}
const spare = (over: Record<string, unknown> = {}) => ({ id: 'a-1', assetCode: 'TST-1', status: 'AVAILABLE', missingSince: null, lastSeenNote: null, vendorReturnDate: null, retiredAt: null, allocations: [], ...over });

describe('Retire with a reason', () => {
  it('writes status, retiredAt, retiredById and the reason, and logs RETIRED with the reason', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValueOnce(spare()).mockResolvedValueOnce({ id: 'a-1', status: 'SOLD' });
    await svc.retireAsset(HR, 'a-1', { status: 'sold', reason: '  Sold to the leaving employee at book value  ' });
    const call = prisma.companyAsset.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'a-1', status: 'AVAILABLE' });
    expect(call.data).toMatchObject({ status: 'SOLD', retiredById: 'u-hr', retiredReason: 'Sold to the leaving employee at book value' });
    expect(call.data.retiredAt).toBeInstanceOf(Date);
    const audit = prisma.assetAuditEvent.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ actorId: 'u-hr', entityType: 'ASSET', entityId: 'a-1', action: 'RETIRED', before: { status: 'AVAILABLE' }, after: expect.objectContaining({ status: 'SOLD', retiredReason: 'Sold to the leaving employee at book value' }) });
  });

  it('returned to the vendor also fills the vendor return date when it is empty', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ status: 'IN_REPAIR' }));
    await svc.retireAsset(HR, 'a-1', { status: 'RETURNED_TO_VENDOR', reason: 'Lease ended' });
    expect(prisma.companyAsset.updateMany.mock.calls[0][0].data.vendorReturnDate).toBeInstanceOf(Date);
  });

  it('refuses an item someone still holds with a clear 409: return it first', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ status: 'ALLOCATED', allocations: [{ employeeName: ' Test Holder ' }] }));
    const done = svc.retireAsset(HR, 'a-1', { status: 'LOST', reason: 'Not handed back' });
    await expect(done).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.retireAsset(HR, 'a-1', { status: 'LOST', reason: 'Not handed back' })).rejects.toThrow('TST-1 is still with Test Holder. Return it first, then retire it.');
    expect(prisma.companyAsset.updateMany).not.toHaveBeenCalled();
    expect(prisma.assetAuditEvent.create).not.toHaveBeenCalled();
  });

  it('an open assignment counts even when the status says AVAILABLE', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ allocations: [{ employeeName: 'Test Holder' }] }));
    await expect(svc.retireAsset(HR, 'a-1', { status: 'SCRAPPED', reason: 'Broken' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses an item on an open asset form (409)', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    prisma.assetFormItem.findFirst.mockResolvedValue({ form: { formCode: 'AF-TEST-1' } });
    await expect(svc.retireAsset(HR, 'a-1', { status: 'SCRAPPED', reason: 'Broken' })).rejects.toThrow('on open asset form AF-TEST-1');
  });

  it('refuses an item already retired, and one changed meanwhile (409)', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ status: 'LOST' }));
    await expect(svc.retireAsset(HR, 'a-1', { status: 'SOLD', reason: 'x' })).rejects.toThrow('already left the company (lost)');
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    prisma.companyAsset.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.retireAsset(HR, 'a-1', { status: 'SOLD', reason: 'x' })).rejects.toThrow('changed while you were retiring it');
  });

  it('needs a reason of at most 500 characters and a retire status; extra fields are refused (400)', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    for (const body of [{ status: 'SOLD' }, { status: 'SOLD', reason: '   ' }, { status: 'SOLD', reason: 'x'.repeat(501) }, { status: 'STOLEN', reason: 'x' }, { reason: 'x' }, { status: 'SOLD', reason: 'x', retiredById: 'someone-else' }, null]) {
      await expect(svc.retireAsset(HR, 'a-1', body)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(svc.retireAsset(HR, 'a-1', { status: 'SOLD', reason: 'x'.repeat(500) })).resolves.toBeDefined();
    prisma.companyAsset.findUnique.mockResolvedValue(null);
    await expect(svc.retireAsset(HR, 'nope', { status: 'SOLD', reason: 'x' })).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('Mark missing and found', () => {
  it('stores missingSince (a date column) and the trimmed note, and logs MARKED_MISSING', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ status: 'ALLOCATED' }));
    await svc.markMissing(HR, 'a-1', { missingSince: '2026-12-01', lastSeenNote: '  Meeting room two  ' });
    const data = prisma.companyAsset.update.mock.calls[0][0].data;
    expect(data.missingSince.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(data.lastSeenNote).toBe('Meeting room two');
    expect(data).not.toHaveProperty('status');
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ action: 'MARKED_MISSING', after: { missingSince: '2026-12-01', lastSeenNote: 'Meeting room two' } });
  });

  it('the note is optional; an empty one is stored as null', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    await svc.markMissing(HR, 'a-1', { missingSince: '2026-12-01', lastSeenNote: '' });
    expect(prisma.companyAsset.update.mock.calls[0][0].data.lastSeenNote).toBeNull();
  });

  it('needs a real past date; the note at most 500 characters; nothing else (400)', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    for (const body of [{}, { missingSince: '' }, { missingSince: '01/12/2026' }, { missingSince: '2026-02-30' }, { missingSince: '2999-01-01' }, { missingSince: '2026-12-01', lastSeenNote: 'x'.repeat(501) }, { missingSince: '2026-12-01', status: 'LOST' }]) {
      await expect(svc.markMissing(HR, 'a-1', body)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.companyAsset.update).not.toHaveBeenCalled();
  });

  it('"not in the future" uses the company date: at 00:30 IST on day D (still D−1 in UTC) a missingSince of D is accepted', async () => {
    // 2026-12-09 00:30 IST = 2026-12-08 19:00 UTC.
    const { svc, prisma } = service(clockAt('2026-12-08T19:00:00Z'));
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    await svc.markMissing(HR, 'a-1', { missingSince: '2026-12-09' });
    expect(prisma.companyAsset.update.mock.calls[0][0].data.missingSince.toISOString()).toBe('2026-12-09T00:00:00.000Z');
    // The next company day is still refused.
    await expect(svc.markMissing(HR, 'a-1', { missingSince: '2026-12-10' })).rejects.toThrow('can’t be in the future');
  });

  it('just before midnight IST, the next company day is still the future', async () => {
    // 2026-12-08 23:50 IST = 2026-12-08 18:20 UTC.
    const { svc, prisma } = service(clockAt('2026-12-08T18:20:00Z'));
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    await expect(svc.markMissing(HR, 'a-1', { missingSince: '2026-12-09' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.markMissing(HR, 'a-1', { missingSince: '2026-12-08' })).resolves.toBeDefined();
  });

  it('a retired item cannot be marked missing (409)', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ status: 'SOLD' }));
    await expect(svc.markMissing(HR, 'a-1', { missingSince: '2026-12-01' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('found clears both fields and logs FOUND; an item not missing is refused (409)', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ missingSince: new Date('2026-12-01T00:00:00Z'), lastSeenNote: 'Desk' }));
    await svc.markFound(HR, 'a-1');
    expect(prisma.companyAsset.update.mock.calls[0][0].data).toEqual({ missingSince: null, lastSeenNote: null });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ action: 'FOUND', before: { missingSince: '2026-12-01', lastSeenNote: 'Desk' } });
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    await expect(svc.markFound(HR, 'a-1')).rejects.toThrow('TST-1 is not marked missing.');
  });

  it('found takes an optional note: trimmed into the FOUND event with who did it; empty is null', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ missingSince: new Date('2026-12-01T00:00:00Z'), lastSeenNote: 'Desk' }));
    await svc.markFound(HR, 'a-1', { note: '  Back in the store room  ' });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ actorId: 'u-hr', action: 'FOUND', after: { missingSince: null, lastSeenNote: null, note: 'Back in the store room' } });
    await svc.markFound(HR, 'a-1', { note: '   ' });
    expect(prisma.assetAuditEvent.create.mock.calls[1][0].data.after.note).toBeNull();
  });

  it('found: the note at most 500 characters; nothing else (400)', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ missingSince: new Date('2026-12-01T00:00:00Z') }));
    await expect(svc.markFound(HR, 'a-1', { note: 'x'.repeat(501) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.markFound(HR, 'a-1', { note: 'ok', missingSince: '2026-12-02' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.companyAsset.update).not.toHaveBeenCalled();
  });
});

describe('Edit and Add keep to the whitelist', () => {
  it('Edit refuses SOLD / LOST and anything out of them; leaving SCRAPPED clears the retirement', async () => {
    const { svc, prisma } = service();
    prisma.companyAsset.findUnique.mockResolvedValue(spare());
    await expect(svc.updateAsset(HR, 'a-1', { status: 'SOLD' })).rejects.toThrow('Use Retire');
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ status: 'LOST' }));
    await expect(svc.updateAsset(HR, 'a-1', { status: 'AVAILABLE' })).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.updateAsset(HR, 'a-1', { status: 'LOST', notes: 'kept' })).resolves.toBeDefined();
    prisma.companyAsset.findUnique.mockResolvedValue(spare({ status: 'SCRAPPED', retiredAt: new Date(), retiredById: 'u-hr', retiredReason: 'Broken' }));
    await svc.updateAsset(HR, 'a-1', { status: 'AVAILABLE' });
    expect(prisma.companyAsset.update.mock.calls.at(-1)[0].data).toMatchObject({ status: 'AVAILABLE', retiredAt: null, retiredById: null, retiredReason: null });
  });
});

// ---------- the guards: same as the sibling Edit action ----------

describe('who may mark missing, found and retire', () => {
  const person = (role: string, isHR = false) => ({ id: `${role}-${isHR}`, name: 'Test Person', isActive: true, isHR, role: { name: role } });
  const controller = () => {
    const assets: any = {
      assertCanRegister: jest.fn(async (u: any, doing: string) => {
        if (!(u.isHR || ['ADMIN', 'SUPER_ADMIN'].includes(u.role.name))) throw new ForbiddenException(`Only HR and admins can ${doing}.`);
        return { id: u.id, name: u.name };
      }),
      markMissing: jest.fn(async () => ({ ok: true })),
      markFound: jest.fn(async () => ({ ok: true })),
      retireAsset: jest.fn(async () => ({ ok: true })),
    };
    return { c: new AssetRegistryController(assets, {} as any, {} as any), assets };
  };

  it('employees, interns, managers and team leads without the HR flag get 403; nothing is written', async () => {
    const { c, assets } = controller();
    for (const u of [person('EMPLOYEE'), person('INTERN'), person('MANAGER'), person('TEAM_LEAD')]) {
      await expect(c.markMissing(u, 'a-1', { missingSince: '2026-12-01' })).rejects.toBeInstanceOf(ForbiddenException);
      await expect(c.markFound(u, 'a-1', {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(c.retire(u, 'a-1', { status: 'SOLD', reason: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(assets.markMissing).not.toHaveBeenCalled();
    expect(assets.markFound).not.toHaveBeenCalled();
    expect(assets.retireAsset).not.toHaveBeenCalled();
  });

  it('HR (flag) and admins pass, as the checked actor', async () => {
    const { c, assets } = controller();
    for (const u of [person('EMPLOYEE', true), person('ADMIN'), person('SUPER_ADMIN')]) {
      await c.markMissing(u, 'a-1', { missingSince: '2026-12-01' });
      await c.markFound(u, 'a-1', { note: 'At reception' });
      await c.retire(u, 'a-1', { status: 'SOLD', reason: 'x' });
    }
    expect(assets.markFound).toHaveBeenCalledWith({ id: 'EMPLOYEE-true', name: 'Test Person' }, 'a-1', { note: 'At reception' });
    expect(assets.retireAsset).toHaveBeenCalledWith({ id: 'EMPLOYEE-true', name: 'Test Person' }, 'a-1', { status: 'SOLD', reason: 'x' });
    expect(assets.assertCanRegister.mock.calls.map((x: any[]) => x[1])).toEqual(expect.arrayContaining(['mark assets missing', 'mark assets found', 'retire assets']));
  });

  it('the controller keeps its one guard (signed in); the HR-or-admin check is the same service call as Edit', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AssetRegistryController)).toEqual([JwtAuthGuard]);
    for (const m of ['markMissing', 'markFound', 'retire', 'update']) expect(Reflect.getMetadata(GUARDS_METADATA, (AssetRegistryController.prototype as any)[m])).toBeUndefined();
  });
});

// ---------- the analytics: damaged, missing, health rate, retired ----------

const TODAY = '2026-12-08';
const PEOPLE: PersonIn[] = [{ id: 'p1', name: 'Test One', departmentId: 'd1', departmentName: 'Dept One', leftOn: null, leavesOn: null, joinsOn: null }];
const asset = (id: string, code: string, over: Partial<AssetIn> = {}): AssetIn => ({
  id, code, typeId: 'tl', typeName: 'Laptop', brandModel: 'Acme Book', specification: null, serial: null, ownership: 'OWNED', vendor: null, acquiredOn: '2025-01-01',
  vendorReturnOn: null, cost: null, rent: null, status: 'AVAILABLE', chargerIncluded: false, notes: null, createdOn: '2025-01-01', updatedOn: '2025-01-01', ...over,
});
//   S-1 spare, fine        S-2 spare, damaged       S-3 in use, missing since 1 Dec
//   S-4 spare, damaged AND missing (counted once)   S-5 sold (retired)   S-6 lost (retired, retirer unknown)
const ASSETS: AssetIn[] = [
  asset('a1', 'S-1'),
  asset('a2', 'S-2', { condition: 'DAMAGED' }),
  asset('a3', 'S-3', { status: 'ALLOCATED', missingSince: '2026-12-01', lastSeenNote: 'Client office' }),
  asset('a4', 'S-4', { condition: 'DAMAGED', missingSince: '2026-11-20' }),
  asset('a5', 'S-5', { status: 'SOLD', retiredOn: '2026-12-02', retiredBy: 'Test Hr', retiredReason: 'Sold to staff' }),
  asset('a6', 'S-6', { status: 'LOST', retiredOn: '2026-12-03', retiredBy: null, retiredReason: 'Stolen from car' }),
];
const ALLOCS: AllocIn[] = [{ id: 'x3', assetId: 'a3', holderId: 'p1', employeeName: 'Test One', fromDate: '2026-06-01', toDate: null, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT', conditionAtReturn: null, createdOn: '2026-06-01', updatedOn: '2026-06-01' }];
const WORLD: AssetWorld = { today: TODAY, assets: ASSETS, allocations: ALLOCS, people: PEOPLE, types: [{ id: 'tl', name: 'Laptop', codePrefix: 'S' }], departments: [{ id: 'd1', name: 'Dept One' }] };
const CAN = { register: true, stockActions: true, adminActions: false };
const tab = (over: Partial<TabInput> = {}) => computeAssetsTab({ ...WORLD, fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12', filters: {}, can: CAN, repairs: [], rents: [], audit: [], generatedAt: `${TODAY}T06:00:00Z`, ...over });

describe('analytics with damaged and missing', () => {
  const t = tab();
  it('damaged and missing are counted (numbers, not "—"); each item needs attention once', () => {
    expect(t.kpis.total).toBe(4);
    expect(t.kpis.needsAttention).toMatchObject({ count: 3, damaged: 2, missing: 2, inRepair: 0, withLeavers: 0, unclear: 0, alert: true });
  });
  it('the health rate counts damaged and missing as unhealthy', () => {
    expect(t.kpis.healthRate).toEqual({ pct: 25, healthy: 1, total: 4 });
  });
  it('no items: the health rate is "—" (null), never 0', () => {
    expect(tab({ assets: [], allocations: [] }).kpis.healthRate).toEqual({ pct: null, healthy: 0, total: 0 });
  });
  it('a damaged item that is fine otherwise still needs attention; healthy without it', () => {
    const one = tab({ assets: [asset('a2', 'S-2', { condition: 'DAMAGED' })], allocations: [] });
    expect(one.kpis.healthRate).toEqual({ pct: 0, healthy: 0, total: 1 });
    const fixed = tab({ assets: [asset('a2', 'S-2', { condition: 'GOOD' })], allocations: [] });
    expect(fixed.kpis.healthRate).toEqual({ pct: 100, healthy: 1, total: 1 });
  });
  it('attention rows: missing first with its date; damaged has no date ("—", not 0 days)', () => {
    expect(t.attention.map((a) => [a.code, a.reason, a.since, a.days])).toEqual([['S-4', 'MISSING', '2026-11-20', 18], ['S-3', 'MISSING', '2026-12-01', 7], ['S-2', 'DAMAGED', null, null]]);
  });
  it('by type carries damaged and missing', () => {
    expect(t.byType[0]).toMatchObject({ total: 4, damaged: 2, missing: 2 });
  });
  it('why items left names sold and lost; the damaged/missing schema note is gone', () => {
    expect(t.lifecycle.whyLeft).toEqual(expect.arrayContaining([{ reason: 'Sold', count: 1 }, { reason: 'Lost', count: 1 }]));
    expect(t.needsSchema.join(' ')).not.toMatch(/Damaged and Missing/);
  });
});

describe('register and story with the new statuses', () => {
  it('retired items leave the register by default and come back with "Show retired"', () => {
    expect(computeRegister(WORLD, {}, 'asset', false, CAN).assets.map((r) => r.code)).toEqual(['S-1', 'S-2', 'S-3', 'S-4']);
    const all = computeRegister(WORLD, {}, 'asset', false, CAN, true).assets;
    expect(all.map((r) => r.code)).toEqual(['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6']);
    const sold = all.find((r) => r.code === 'S-5')!;
    expect(sold).toMatchObject({ state: 'LEFT', status: 'SOLD', attention: false, retiredOn: '2026-12-02', retiredBy: 'Test Hr', retiredReason: 'Sold to staff' });
    expect(all.find((r) => r.code === 'S-6')).toMatchObject({ retiredBy: null });
  });
  it('register rows carry the missing date and note; "needs attention" picks damaged and missing', () => {
    const reg = computeRegister(WORLD, {}, 'asset', true, CAN);
    expect(reg.assets.map((r) => [r.code, r.missingSince])).toEqual([['S-2', null], ['S-3', '2026-12-01'], ['S-4', '2026-11-20']]);
    expect(reg.assets[1].lastSeenNote).toBe('Client office');
    expect(reg.attentionCount).toBe(3);
  });
  it('CSV: missing items say so; retired rows show why they left', () => {
    const csv = registerCsv(computeRegister(WORLD, {}, 'asset', false, CAN, true).assets);
    expect(csv).toContain('Missing since 2026-12-01');
    expect(csv).toMatch(/S-5,.*,Sold,/);
  });
  it('the story shows missing, found and retired from the audit trail, with who and why', () => {
    const audit = [
      { actor: 'Test Hr', action: 'MARKED_MISSING', entityType: 'ASSET', entityId: 'a5', on: '2026-11-10', after: { missingSince: '2026-11-09', lastSeenNote: 'Front desk' } },
      { actor: 'Test Hr', action: 'FOUND', entityType: 'ASSET', entityId: 'a5', on: '2026-11-12', after: { missingSince: null, note: 'Under the reception desk' } },
      { actor: 'Test Admin', action: 'FOUND', entityType: 'ASSET', entityId: 'a5', on: '2026-11-20', after: { missingSince: null } },
      { actor: 'Test Admin', action: 'RETIRED', entityType: 'ASSET', entityId: 'a5', on: '2026-12-02', after: { status: 'SOLD', retiredReason: 'Sold to staff' } },
    ];
    const s = computeStory(WORLD, 'a5', [], audit)!;
    expect(s.events.slice(1).map((e) => [e.on, e.kind, e.text, e.by])).toEqual([
      ['2026-11-09', 'MISSING', 'Missing · last seen: Front desk', 'Test Hr'],
      ['2026-11-12', 'FOUND', 'Found · Under the reception desk', 'Test Hr'],
      ['2026-11-20', 'FOUND', 'Found', 'Test Admin'],
      ['2026-12-02', 'RETIRED', 'Retired: Sold · Sold to staff', 'Test Admin'],
    ]);
  });
  it('without audit events the story falls back to the columns; an unknown retirer reads null ("Not recorded")', () => {
    const lost = computeStory(WORLD, 'a6', [], [])!;
    expect(lost.events.at(-1)).toEqual({ on: '2026-12-03', kind: 'RETIRED', text: 'Retired: Lost · Stolen from car', by: null });
    expect(lost.asset.retiredBy).toBeNull();
    const missing = computeStory(WORLD, 'a3', [], [])!;
    expect(missing.events.find((e) => e.kind === 'MISSING')).toEqual({ on: '2026-12-01', kind: 'MISSING', text: 'Missing · last seen: Client office', by: null });
  });
  it('names why an item left; an unknown status is shown as written', () => {
    expect(['SOLD', 'LOST', 'SCRAPPED', 'RETURNED_TO_VENDOR', 'GIVEN_AWAY', ''].map(leftLabel)).toEqual(['Sold', 'Lost', 'Scrapped', 'Returned to the vendor', 'Given away', 'Not recorded']);
  });
});
