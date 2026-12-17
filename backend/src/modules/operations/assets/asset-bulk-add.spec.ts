import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Prisma } from '@prisma/client';
import { BULK_ADD_MAX, consecutiveCodes, readBulkCount, readSerialNumbers } from './asset-bulk-add';
import { AssetRegistryController } from './asset-registry.controller';
import { AssetsService } from './assets.service';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';

const TVA = { companyToday: () => '2026-12-08' } as any;

describe('bulk add: reading the request', () => {
  it('takes a whole number from 1 to 50', () => {
    expect(readBulkCount(1)).toBe(1);
    expect(readBulkCount(BULK_ADD_MAX)).toBe(50);
    expect(readBulkCount('5')).toBe(5);
  });

  it('refuses 0, 51, fractions, text and nothing', () => {
    for (const bad of [0, 51, -1, 2.5, '2.5', 'many', '', null, undefined, true, [3]]) {
      expect(() => readBulkCount(bad)).toThrow(BadRequestException);
    }
  });

  it('serial numbers: none, or one per item, trimmed, empty means none', () => {
    expect(readSerialNumbers(undefined, 3)).toEqual([null, null, null]);
    expect(readSerialNumbers(null, 2)).toEqual([null, null]);
    expect(readSerialNumbers([' SN-A ', '', 'SN-C'], 3)).toEqual(['SN-A', null, 'SN-C']);
  });

  it('serial numbers: refuses a wrong length, non-text, too long, or the same one twice', () => {
    expect(() => readSerialNumbers(['SN-A'], 2)).toThrow('one serial number per item');
    expect(() => readSerialNumbers('SN-A', 1)).toThrow(BadRequestException);
    expect(() => readSerialNumbers([12, 'SN-B'], 2)).toThrow(BadRequestException);
    expect(() => readSerialNumbers(['x'.repeat(121), 'SN-B'], 2)).toThrow('120');
    expect(() => readSerialNumbers(['SN-A', 'sn-a '], 2)).toThrow(/sn-a is in the list twice/i);
  });

  it('consecutive codes follow the first, keeping at least two digits', () => {
    expect(consecutiveCodes('L-58', 3)).toEqual(['L-58', 'L-59', 'L-60']);
    expect(consecutiveCodes('KB-08', 3)).toEqual(['KB-08', 'KB-09', 'KB-10']);
    expect(consecutiveCodes('M-99', 2)).toEqual(['M-99', 'M-100']);
  });
});

describe('AssetsService adding many identical items at once', () => {
  const hr = { id: 'hr-test', name: 'Test Keeper' };
  const base = { assetTypeId: 'type-laptop', ownership: 'OWNED', brand: 'Acme', model: 'Book 14', purchaseCost: '62000', condition: 'new' };
  const setup = (existing: string[] = ['L-57'], serialOwner: any = null) => {
    let n = 0;
    // Writes must go through the transaction client, not the root client.
    const tx: any = {
      assetType: { findUnique: jest.fn().mockResolvedValue({ codePrefix: 'L', hasSpecs: true }), findFirst: jest.fn(), upsert: jest.fn(), update: jest.fn() },
      companyAsset: {
        findMany: jest.fn().mockResolvedValue(existing.map((assetCode) => ({ assetCode }))),
        findFirst: jest.fn().mockResolvedValue(serialOwner),
        create: jest.fn(({ data }: any) => Promise.resolve({ id: `asset-${++n}`, ...data })),
      },
      assetAuditEvent: { create: jest.fn() },
    };
    const prisma: any = {
      $transaction: jest.fn((fn: any) => fn(tx)),
      assetType: { findUnique: jest.fn().mockResolvedValue({ codePrefix: 'L', hasSpecs: true }), update: jest.fn() },
      companyAsset: { findMany: jest.fn().mockResolvedValue(existing.map((assetCode) => ({ assetCode }))), create: jest.fn(({ data }: any) => Promise.resolve({ id: 'asset-single', ...data })) },
      assetAuditEvent: { create: jest.fn() },
    };
    return { prisma, tx, service: new AssetsService(prisma, TVA) };
  };

  it('creates each item with the next consecutive Asset ID, in one transaction, and returns ids and codes', async () => {
    const { prisma, tx, service } = setup();
    const out = await service.createAssets(hr, { ...base, count: 3 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.companyAsset.create).not.toHaveBeenCalled();
    expect(tx.companyAsset.create.mock.calls.map((c: any[]) => c[0].data.assetCode)).toEqual(['L-58', 'L-59', 'L-60']);
    expect(tx.companyAsset.create.mock.calls[0][0].data).toMatchObject({ brand: 'Acme', model: 'Book 14', brandModel: 'Acme Book 14', condition: 'NEW', ownership: 'OWNED', status: 'AVAILABLE', serialNumber: null, modelNumber: null, purchaseCost: '62000' });
    expect(out.assets).toEqual([{ id: 'asset-1', assetCode: 'L-58' }, { id: 'asset-2', assetCode: 'L-59' }, { id: 'asset-3', assetCode: 'L-60' }]);
    expect(out.count).toBe(3);
  });

  it('writes one CREATED audit event per item, all sharing one batch marker', async () => {
    const { prisma, tx, service } = setup();
    const out = await service.createAssets(hr, { ...base, count: 3 });
    const events = tx.assetAuditEvent.create.mock.calls.map((c: any[]) => c[0].data);
    expect(events).toHaveLength(3);
    expect(prisma.assetAuditEvent.create).not.toHaveBeenCalled();
    expect(events.map((e: any) => e.entityId)).toEqual(['asset-1', 'asset-2', 'asset-3']);
    for (const [i, e] of events.entries()) {
      expect(e).toMatchObject({ actorId: 'hr-test', actorName: 'Test Keeper', entityType: 'ASSET', action: 'CREATED', metadata: { batchId: out.batchId, batchSize: 3, position: i + 1 } });
    }
    expect(typeof out.batchId).toBe('string');
  });

  it('gives each item its own serial number when a list is sent', async () => {
    const { tx, service } = setup();
    await service.createAssets(hr, { ...base, count: 2, serialNumbers: ['SN-TEST-1', 'SN-TEST-2'] });
    expect(tx.companyAsset.create.mock.calls.map((c: any[]) => [c[0].data.serialNumber, c[0].data.modelNumber])).toEqual([['SN-TEST-1', 'SN-TEST-1'], ['SN-TEST-2', 'SN-TEST-2']]);
  });

  it('refuses a serial number already on another asset; nothing is created', async () => {
    const { tx, service } = setup(['L-57'], { assetCode: 'L-12' });
    await expect(service.createAssets(hr, { ...base, count: 2, serialNumbers: ['SN-TEST-1', 'SN-TEST-2'] })).rejects.toThrow(ConflictException);
    await expect(service.createAssets(hr, { ...base, count: 2, serialNumbers: ['SN-TEST-1', 'SN-TEST-2'] })).rejects.toThrow('already on L-12');
    expect(tx.companyAsset.create).not.toHaveBeenCalled();
  });

  it('refuses one shared serial, a typed Asset ID, or the same serial twice when adding more than one', async () => {
    const { prisma, tx, service } = setup();
    await expect(service.createAssets(hr, { ...base, count: 2, serialNumber: 'SN-TEST-1' })).rejects.toThrow('its own serial number');
    await expect(service.createAssets(hr, { ...base, count: 2, modelNumber: 'SN-TEST-1' })).rejects.toThrow('its own serial number');
    await expect(service.createAssets(hr, { ...base, count: 2, assetCode: 'L-90' })).rejects.toThrow('Leave Asset ID empty');
    await expect(service.createAssets(hr, { ...base, count: 2, serialNumbers: ['SN-1', 'SN-1'] })).rejects.toThrow('twice');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.companyAsset.create).not.toHaveBeenCalled();
  });

  it('refuses "Give to" when adding more than one', async () => {
    const { prisma, service } = setup();
    await expect(service.createAssets(hr, { ...base, count: 2, giveTo: { employeeId: 'emp-test' } })).rejects.toThrow('one item at a time');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('keeps the same field rules as single register (brand or model, owned or rented, specs, condition)', async () => {
    const { prisma, service } = setup();
    await expect(service.createAssets(hr, { ...base, brand: ' ', model: '', count: 2 })).rejects.toThrow('Brand/model');
    await expect(service.createAssets(hr, { ...base, ownership: 'BORROWED', count: 2 })).rejects.toThrow('owned/rented');
    await expect(service.createAssets(hr, { ...base, condition: 'BROKEN', count: 2 })).rejects.toThrow('condition must be one of');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a clash on the Asset ID (someone added at the same time) retries the whole transaction with fresh numbers', async () => {
    const { prisma, tx, service } = setup();
    const clash = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' });
    tx.companyAsset.create.mockRejectedValueOnce(clash);
    tx.companyAsset.findMany.mockResolvedValueOnce([{ assetCode: 'L-57' }]).mockResolvedValueOnce([{ assetCode: 'L-60' }]);
    const out = await service.createAssets(hr, { ...base, count: 2 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(out.assets.map((a) => a.assetCode)).toEqual(['L-61', 'L-62']);
  });

  it('any other failure stops the batch and is passed on (the transaction rolls back)', async () => {
    const { prisma, tx, service } = setup();
    tx.companyAsset.create.mockResolvedValueOnce({ id: 'asset-1', assetCode: 'L-58' }).mockRejectedValueOnce(new Error('disk full'));
    await expect(service.createAssets(hr, { ...base, count: 3 })).rejects.toThrow('disk full');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('a type without an ID prefix cannot take many at once', async () => {
    const { tx, service } = setup();
    tx.assetType.findUnique.mockResolvedValue({ codePrefix: null, hasSpecs: false });
    await expect(service.createAssets(hr, { ...base, count: 2 })).rejects.toThrow('no Asset ID prefix');
    expect(tx.companyAsset.create).not.toHaveBeenCalled();
  });

  it('count 1 is single register: same path, typed Asset ID allowed, same response shape', async () => {
    const { prisma, service } = setup();
    const out = await service.createAssets(hr, { ...base, count: 1, serialNumber: 'SN-TEST-9' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.companyAsset.create.mock.calls[0][0].data).toMatchObject({ assetCode: 'L-58', serialNumber: 'SN-TEST-9' });
    expect(prisma.assetAuditEvent.create).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ batchId: null, count: 1, assets: [{ id: 'asset-single', assetCode: 'L-58' }] });
    await service.createAssets(hr, { ...base, count: 1, assetCode: 'l-90' });
    expect(prisma.companyAsset.create.mock.calls[1][0].data.assetCode).toBe('L-90');
  });
});

describe('POST /asset-registry/bulk: who may call it and what it accepts', () => {
  const person = (role: string, isHR = false) => ({ id: `${role}-${isHR}`, name: 'Test Person', isActive: true, isHR, role: { name: role } });
  const make = (who: any) => {
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue(who) },
      $transaction: jest.fn(),
      companyAsset: { create: jest.fn() },
    };
    const assets = new AssetsService(prisma, TVA);
    jest.spyOn(assets, 'createAssets');
    return { c: new AssetRegistryController(assets, {} as any, {} as any), assets, prisma };
  };
  const body = { assetTypeId: 'type-laptop', ownership: 'OWNED', brand: 'Acme', count: 3 };

  it('anyone without the HR flag or an admin role gets 403; nothing is written', async () => {
    for (const role of ['EMPLOYEE', 'INTERN', 'MANAGER', 'TEAM_LEAD']) {
      const { c, assets, prisma } = make(person(role));
      await expect(c.registerMany({ id: `${role}-false` }, body)).rejects.toBeInstanceOf(ForbiddenException);
      expect(assets.createAssets).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
    const { c } = make({ ...person('ADMIN'), isActive: false });
    await expect(c.registerMany({ id: 'ADMIN-false' }, body)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('count 0, 51 or not a whole number is a 400 for HR; nothing is written', async () => {
    for (const count of [0, 51, 2.5, 'three']) {
      const { c, prisma } = make(person('EMPLOYEE', true));
      await expect(c.registerMany({ id: 'EMPLOYEE-true' }, { ...body, count })).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
  });

  it('HR (flag) and admins reach the service as the checked actor, with the same check as register', async () => {
    for (const u of [person('EMPLOYEE', true), person('ADMIN'), person('SUPER_ADMIN')]) {
      const { c, assets } = make(u);
      (assets.createAssets as jest.Mock).mockResolvedValue({ batchId: 'b', count: 3, assets: [] });
      const spy = jest.spyOn(assets, 'assertCanRegister');
      await c.registerMany({ id: u.id }, body);
      expect(spy).toHaveBeenCalledWith({ id: u.id });
      expect(assets.createAssets).toHaveBeenCalledWith({ id: u.id, name: 'Test Person' }, body);
    }
  });

  it('keeps the one class guard (signed in) and adds no method guard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AssetRegistryController)).toEqual([JwtAuthGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, (AssetRegistryController.prototype as any).registerMany)).toBeUndefined();
  });
});
