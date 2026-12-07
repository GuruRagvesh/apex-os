import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SALES_CRM_MASTER_COLLECTIONS, isSalesCrmMasterCollection } from '../../src/modules/business/sales-crm/master-data/sales-crm-master-data.constants';
import { SalesCrmCompanyResolutionController, SalesCrmMasterDataController } from '../../src/modules/business/sales-crm/master-data/sales-crm-master-data.controller';
import { SalesCrmMasterDataService } from '../../src/modules/business/sales-crm/master-data/sales-crm-master-data.service';

function actionFor(target: any, method: string): string[] {
  const entries = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, target.prototype[method]) ?? [];
  return entries.flatMap((entry: any) => entry.actions ?? []);
}

describe('WP-08 Sales CRM master data', () => {
  const actor = { id: 'user-1' };
  let clientRows: any[];
  let prisma: any;
  let access: any;
  let audit: any;
  let service: SalesCrmMasterDataService;

  beforeEach(() => {
    clientRows = [];
    const clientDelegate = {
      findMany: jest.fn(async () => clientRows),
      count: jest.fn(async () => clientRows.length),
      findUnique: jest.fn(async ({ where }: any) => clientRows.find((row) => row.id === where.id || row.normalizedCompanyName === where.normalizedCompanyName) ?? null),
      create: jest.fn(async ({ data }: any) => ({ id: 'client-1', ...data, archivedAt: null, createdAt: new Date(), updatedAt: new Date() })),
      update: jest.fn(async ({ where, data }: any) => ({ ...(clientRows.find((row) => row.id === where.id) ?? { id: where.id }), ...data, createdAt: new Date(), updatedAt: new Date() })),
    };
    prisma = {
      salesCrmClient: clientDelegate,
      salesCrmContact: { ...clientDelegate }, salesCrmTrainer: { ...clientDelegate }, salesCrmVendor: { ...clientDelegate }, salesCrmServiceLine: { ...clientDelegate }, salesCrmLeadMasterRecord: { ...clientDelegate },
      user: { findUnique: jest.fn(async () => ({ id: actor.id, isActive: true, isSystemAccount: false, salesCrmMember: { state: 'ACTIVE' } })) },
      lead: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (callback: any) => callback(prisma)),
    };
    access = { buildMasterMutationCheck: jest.fn(async () => undefined) };
    audit = { record: jest.fn(async () => undefined) };
    service = new SalesCrmMasterDataService(prisma, access, audit);
  });

  it('has the six approved collections and rejects other values', () => {
    expect(SALES_CRM_MASTER_COLLECTIONS).toHaveLength(6);
    for (const collection of SALES_CRM_MASTER_COLLECTIONS) expect(isSalesCrmMasterCollection(collection)).toBe(true);
    expect(isSalesCrmMasterCollection('users')).toBe(false);
  });

  it('uses the approved action on each controller operation', () => {
    expect(actionFor(SalesCrmMasterDataController, 'list')).toEqual(['database.view']);
    expect(actionFor(SalesCrmMasterDataController, 'create')).toEqual(['database.manage']);
    expect(actionFor(SalesCrmMasterDataController, 'update')).toEqual(['database.manage']);
    expect(actionFor(SalesCrmMasterDataController, 'archive')).toEqual(['database.archive']);
    expect(actionFor(SalesCrmCompanyResolutionController, 'search')).toEqual(['leads.create']);
    expect(actionFor(SalesCrmCompanyResolutionController, 'cache')).toEqual(['leads.create']);
  });

  it('lists live rows with source-compatible field names', async () => {
    clientRows.push({ id: 'client-1', companyName: 'Acme', data: {}, ownerId: actor.id, archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
    const result = await service.list('clients', { page: 1, pageSize: 25, includeArchived: false });
    expect(result.items[0]).toMatchObject({ id: 'client-1', company_name: 'Acme', owner_id: actor.id, archived: 'No' });
    expect(result.pagination.total).toBe(1);
  });

  it('rejects mass-assignment fields before writing', async () => {
    await expect(service.create('clients', { company_name: 'Acme', legacyOwnerId: 'injected' }, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.salesCrmClient.create).not.toHaveBeenCalled();
  });

  it('defaults a new owned record to the Apex actor and audits in the transaction', async () => {
    const result = await service.create('clients', { company_name: 'Acme' }, actor);
    expect(prisma.salesCrmClient.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ ownerId: actor.id, normalizedCompanyName: 'acme' }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ actorId: actor.id, action: 'crm.master_data.created', entityId: 'client-1' }), prisma);
    expect(result).toMatchObject({ company_name: 'Acme', owner_id: actor.id });
  });

  it('checks the existing record scope before a mutation', async () => {
    clientRows.push({ id: 'client-1', companyName: 'Acme', data: {}, ownerId: 'owner-2', archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
    await service.update('clients', 'client-1', { company_name: 'Acme Two', owner_id: 'owner-2' }, actor);
    expect(access.buildMasterMutationCheck).toHaveBeenCalledWith(actor, { ownerId: 'owner-2' });
  });

  it('archiving a trainer with a daily rate puts the rate in the audit trail as text, not as a Decimal object (Prisma rejects those in JSON)', async () => {
    const { Prisma } = require('@prisma/client');
    clientRows.push({ id: 'trainer-9', firstName: 'Tara', lastName: 'Trainer', email: 't@trainers.test', dailyRate: new Prisma.Decimal('15000.50'), data: {}, ownerId: actor.id, archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
    await service.archive('trainers', 'trainer-9', true, actor);
    const entry = audit.record.mock.calls[0][0];
    expect(entry.before.daily_rate).toBe('15000.5');
    expect(entry.after.daily_rate).toBe('15000.5');
    expect(() => JSON.parse(JSON.stringify(entry))).not.toThrow();
  });

  describe('trainer rate in audit snapshots and API rows', () => {
    const { Prisma } = require('@prisma/client');
    const trainer = (over: Record<string, any> = {}) => ({ id: 'trainer-9', firstName: 'Tara', lastName: 'Trainer', email: 't@trainers.test', dailyRate: new Prisma.Decimal('12345678901234.56'), data: {}, ownerId: actor.id, archivedAt: null, createdAt: new Date(), updatedAt: new Date(), ...over });

    it('keeps full decimal precision as text (no floating point) in both snapshots', async () => {
      clientRows.push(trainer());
      await service.archive('trainers', 'trainer-9', true, actor);
      const entry = audit.record.mock.calls[0][0];
      expect(entry.before.daily_rate).toBe('12345678901234.56');
      expect(entry.after.daily_rate).toBe('12345678901234.56');
      expect(typeof entry.before.daily_rate).toBe('string');
    });

    it('restore also writes exactly one audit record with a text rate', async () => {
      clientRows.push(trainer({ archivedAt: new Date() }));
      await service.archive('trainers', 'trainer-9', false, actor);
      expect(audit.record).toHaveBeenCalledTimes(1);
      const entry = audit.record.mock.calls[0][0];
      expect(entry.action).toBe('crm.master_data.restored');
      expect(entry.after.daily_rate).toBe('12345678901234.56');
    });

    it('archive writes exactly one audit record', async () => {
      clientRows.push(trainer());
      await service.archive('trainers', 'trainer-9', true, actor);
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record.mock.calls[0][0].action).toBe('crm.master_data.archived');
    });

    it('a trainer without a rate still archives (null stays null)', async () => {
      clientRows.push(trainer({ dailyRate: null }));
      await service.archive('trainers', 'trainer-9', true, actor);
      const entry = audit.record.mock.calls[0][0];
      expect(entry.before.daily_rate).toBeNull();
      expect(entry.after.daily_rate).toBeNull();
    });

    it('the API row is the same JSON the Decimal produced before: a decimal string, so the Database page (number column) reads it unchanged', async () => {
      clientRows.push(trainer());
      const row: any = await service.archive('trainers', 'trainer-9', true, actor);
      expect(JSON.parse(JSON.stringify(row)).daily_rate).toBe(JSON.parse(JSON.stringify({ v: new Prisma.Decimal('12345678901234.56') })).v);
      expect(Number(row.daily_rate)).toBeCloseTo(12345678901234.56, 2);
    });

    it('archiving a client is unchanged (no rate involved)', async () => {
      clientRows.push({ id: 'client-1', companyName: 'Acme', data: {}, ownerId: actor.id, archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
      await service.archive('clients', 'client-1', true, actor);
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record.mock.calls[0][0].after).not.toHaveProperty('daily_rate');
    });
  });

  it('archives and restores through the same scoped, audited transaction', async () => {
    clientRows.push({ id: 'client-1', companyName: 'Acme', data: {}, ownerId: actor.id, archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
    const archived = await service.archive('clients', 'client-1', true, actor);
    expect(prisma.salesCrmClient.update).toHaveBeenCalledWith({ where: { id: 'client-1' }, data: { archivedAt: expect.any(Date) } });
    expect(archived.archived).toBe('Yes');
    await service.archive('clients', 'client-1', false, actor);
    expect(prisma.salesCrmClient.update).toHaveBeenLastCalledWith({ where: { id: 'client-1' }, data: { archivedAt: null } });
    expect(audit.record).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'crm.master_data.restored' }), prisma);
  });

  it('merges client and lead-history company results without calling an external service', async () => {
    clientRows.push({ id: 'client-1', companyName: 'Acme', website: 'acme.test', city: 'Pune', country: 'India', archivedAt: null });
    prisma.lead.findMany.mockResolvedValue([{ company: 'Beta', companyId: null }]);
    const result = await service.searchCompanies('ac', 10);
    expect(result.items.map((item: any) => item.company_name)).toEqual(['Acme', 'Beta']);
    expect(result.items[1].requires_resolution).toBe(true);
  });

  describe('trainer availability uses the schema enum (AVAILABLE, ASSIGNED_BUSY, ON_LEAVE)', () => {
    const trainer = { first_name: 'Tara', last_name: 'Trainer', email: 'tara@trainers.test' };

    it.each(['UNAVAILABLE', 'PARTIALLY_AVAILABLE', 'busy', 'sometimes'])('rejects %s with a controlled 400 and writes nothing', async (value) => {
      await expect(service.create('trainers', { ...trainer, availability: value }, actor)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.salesCrmTrainer.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('rejects an invalid value on update too', async () => {
      clientRows.push({ id: 'trainer-1', firstName: 'Tara', lastName: 'Trainer', email: 'tara@trainers.test', data: {}, ownerId: actor.id, archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
      await expect(service.update('trainers', 'trainer-1', { ...trainer, availability: 'UNAVAILABLE' }, actor)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.salesCrmTrainer.update).not.toHaveBeenCalled();
    });

    it.each([
      ['AVAILABLE', 'AVAILABLE'],
      ['ASSIGNED_BUSY', 'ASSIGNED_BUSY'],
      ['ON_LEAVE', 'ON_LEAVE'],
      ['on leave', 'ON_LEAVE'],
      ['assigned busy', 'ASSIGNED_BUSY'],
    ])('accepts %s and stores %s', async (value, stored) => {
      await service.create('trainers', { ...trainer, availability: value }, actor);
      expect(prisma.salesCrmTrainer.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ availability: stored }) }));
    });

    it('defaults to AVAILABLE when none is given', async () => {
      await service.create('trainers', trainer, actor);
      expect(prisma.salesCrmTrainer.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ availability: 'AVAILABLE' }) }));
    });
  });
});
