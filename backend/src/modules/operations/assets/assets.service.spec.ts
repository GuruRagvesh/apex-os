import { AssetsService } from './assets.service';

/** The company clock (TVAService); only Mark missing reads it, and these suites do not. */
const TVA = { companyToday: () => '2026-12-08' } as any;

describe('AssetsService overview loading', () => {
  const prisma = {
    companyAsset: { findMany: jest.fn() },
    assetAllocation: { findMany: jest.fn() },
    assetRequest: { findMany: jest.fn(), count: jest.fn().mockResolvedValue(0) },
    assetRentalPayment: { findMany: jest.fn() },
    assetMobileSubscription: { findMany: jest.fn() },
    assetRepair: { findMany: jest.fn() },
    assetType: { findMany: jest.fn() },
    assetImportBatch: { findMany: jest.fn() },
    assetAuditEvent: { findMany: jest.fn() },
  } as any;

  const service = new AssetsService(prisma, TVA);
  // Every tab also asks for the HR reminders (open rows marked CHECK_WITH_HR); leave that query out.
  const sectionCalls = () => prisma.assetAllocation.findMany.mock.calls.filter((c: any[]) => c[0]?.where?.workflowStatus !== 'CHECK_WITH_HR');

  beforeEach(() => {
    jest.clearAllMocks();
    for (const model of Object.values(prisma) as any[]) model.findMany.mockResolvedValue([]);
  });

  it('loads only registry records and asset types for the initial page', async () => {
    prisma.companyAsset.findMany.mockResolvedValue([{ id: 'asset-1' }]);
    prisma.assetType.findMany.mockResolvedValue([{ id: 'type-1' }]);

    const result = await service.overview('registry');

    expect(result.assets).toHaveLength(1);
    expect(result.types).toHaveLength(1);
    expect(prisma.companyAsset.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.assetType.findMany).toHaveBeenCalledTimes(1);
    expect(sectionCalls()).toHaveLength(0);
    expect(prisma.assetRequest.findMany).not.toHaveBeenCalled();
    expect(prisma.assetRentalPayment.findMany).not.toHaveBeenCalled();
    expect(prisma.assetMobileSubscription.findMany).not.toHaveBeenCalled();
    expect(prisma.assetRepair.findMany).not.toHaveBeenCalled();
    expect(prisma.assetImportBatch.findMany).not.toHaveBeenCalled();
  });

  it('loads allocations without mixing employee requests into the section', async () => {
    prisma.assetAllocation.findMany.mockResolvedValue([{ id: 'allocation-1' }]);

    const result = await service.overview('allocations');

    expect(result.allocations).toHaveLength(1);
    expect(result.requests).toHaveLength(0);
    expect(sectionCalls()).toHaveLength(1);
    expect(prisma.assetRequest.findMany).not.toHaveBeenCalled();
    expect(prisma.companyAsset.findMany).not.toHaveBeenCalled();
    expect(prisma.assetType.findMany).not.toHaveBeenCalled();
  });

  it('loads employee asset tickets in the separate requests section', async () => {
    prisma.assetRequest.findMany.mockResolvedValue([{ id: 'request-1' }]);

    const result = await service.overview('requests');

    expect(result.requests).toHaveLength(1);
    expect(result.allocations).toHaveLength(0);
    expect(prisma.assetRequest.findMany).toHaveBeenCalledTimes(1);
    expect(sectionCalls()).toHaveLength(0);
  });

  it('loads imports and audit events as one activity log', async () => {
    prisma.assetImportBatch.findMany.mockResolvedValue([{ id: 'import-1' }]);
    prisma.assetAuditEvent.findMany.mockResolvedValue([{ id: 'event-1' }]);

    const result = await service.overview('activity');

    expect(result.imports).toHaveLength(1);
    expect(result.audit).toHaveLength(1);
    expect(prisma.assetImportBatch.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.assetAuditEvent.findMany).toHaveBeenCalledTimes(1);
  });

  it('falls back to the registry for an unknown section', async () => {
    await service.overview('unknown');

    expect(prisma.companyAsset.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.assetType.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('AssetsService allocation lifecycle', () => {
  const tx = {
    assetAllocation: { update: jest.fn() },
    companyAsset: { update: jest.fn() },
    assetRepair: { create: jest.fn() },
  };
  const prisma = {
    assetAllocation: { findUnique: jest.fn(), findMany: jest.fn() },
    assetAuditEvent: { create: jest.fn() },
    assetFormItem: { findFirst: jest.fn() },
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn((work: any) => work(tx)),
  } as any;
  const service = new AssetsService(prisma, TVA);
  const actor = { id: 'admin-1', name: 'Admin', role: { name: 'ADMIN' } };
  const allocation = {
    id: 'allocation-1', assetId: 'asset-1', returned: false,
    asset: { id: 'asset-1', brandModel: 'Dell Latitude', specification: '16 GB RAM' },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.assetAllocation.findUnique.mockResolvedValue(allocation);
    tx.assetAllocation.update.mockResolvedValue({ ...allocation, returned: true });
    tx.companyAsset.update.mockResolvedValue({});
    tx.assetRepair.create.mockResolvedValue({ id: 'repair-1' });
    prisma.assetAuditEvent.create.mockResolvedValue({});
    prisma.assetFormItem.findFirst.mockResolvedValue(null);
  });

  it('refuses a manual return while the asset is on an open asset form', async () => {
    prisma.assetFormItem.findFirst.mockResolvedValue({ form: { formCode: 'AF-20261112-ABC123' } });

    await expect(service.returnAllocation(actor, allocation.id, { toDate: '2026-10-28' }))
      .rejects.toThrow('This asset is on open asset form AF-20261112-ABC123. Finish or cancel that form first.');
    expect(tx.assetAllocation.update).not.toHaveBeenCalled();
  });

  it('returns a good-condition asset to the available registry without creating a repair', async () => {
    await service.returnAllocation(actor, allocation.id, { toDate: '2026-10-28', conditionAtReturn: 'Good', needsRepair: false });

    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-1' }, data: { status: 'AVAILABLE' } });
    expect(tx.assetRepair.create).not.toHaveBeenCalled();
  });

  it('routes a damaged return into Repairs in the same transaction', async () => {
    await service.returnAllocation(actor, allocation.id, { toDate: '2026-10-28', conditionAtReturn: 'Screen damaged', needsRepair: true });

    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-1' }, data: { status: 'IN_REPAIR' } });
    expect(tx.assetRepair.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      assetId: 'asset-1', brand: 'Dell Latitude', issues: 'Screen damaged', status: 'REPORTED',
    }) });
  });

  it('loads active allocations for an employee profile by confirmed holder or employee id, never by name alone', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', employeeId: 'EMP-001', name: 'Asha Rix' });
    prisma.user.findMany.mockResolvedValue([
      { id: 'user-1', employeeId: 'EMP-001', name: 'Asha Rix' },
      { id: 'user-2', employeeId: 'EMP-002', name: 'Asha Testname' },
    ]);
    prisma.assetAllocation.findMany.mockResolvedValue([
      { id: 'allocation-1', userId: null, employeeId: null, employeeName: 'Asha Kumari Rix' },
      { id: 'allocation-2', userId: null, employeeId: 'EMP-001', employeeName: 'Someone Else' },
      { id: 'allocation-3', userId: 'user-1', employeeId: null, employeeName: 'A. Rix' },
      { id: 'allocation-4', userId: 'user-2', employeeId: 'EMP-001', employeeName: 'Asha Rix' },
    ]);

    const result = await service.listUserAllocations(actor, 'user-1');

    expect(prisma.assetAllocation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { returned: false },
    }));
    // allocation-1: name only (a suggestion for HR). allocation-4: HR confirmed someone else.
    expect(result.map((row: any) => row.id)).toEqual(['allocation-2', 'allocation-3']);
  });

  it('loads returned assets for the profile\'s Past assets list', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', employeeId: null, name: 'Asha Rix' });
    prisma.user.findMany.mockResolvedValue([{ id: 'user-1', employeeId: null, name: 'Asha Rix' }]);
    prisma.assetAllocation.findMany.mockResolvedValue([{ id: 'allocation-9', employeeId: 'user-1', employeeName: 'Asha Rix', returned: true }]);

    const result = await service.listUserAssetHistory(actor, 'user-1');

    expect(result.map((row: any) => row.id)).toEqual(['allocation-9']);
    expect(prisma.assetAllocation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { returned: true } }));
  });

  it('refuses to assign an asset that was returned to the vendor', async () => {
    prisma.assetAllocation.findFirst = jest.fn().mockResolvedValue(null);
    prisma.companyAsset = { findUnique: jest.fn().mockResolvedValue({ assetCode: 'L-02', status: 'RETURNED_TO_VENDOR' }) };

    await expect(service.createAllocation(actor, { assetId: 'asset-2', employeeName: 'Asha Rix', fromDate: '2026-11-16' }))
      .rejects.toThrow('L-02 is no longer with the company (returned to the vendor, scrapped, sold or lost).');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('AssetsService main list and History', () => {
  it('asks for the main list and History with complementary rules', async () => {
    const findMany = jest.fn((q: any) => Promise.resolve(q?.where?.workflowStatus === 'CHECK_WITH_HR' ? [] : [{ id: 'a', returned: true, fromDate: new Date('2026-01-10'), toDate: new Date('2026-02-01'), employeeId: 'u' }]));
    const service = new AssetsService({ assetAllocation: { findMany }, assetRequest: { count: jest.fn().mockResolvedValue(0) } } as any, TVA);

    await service.overview('allocations');
    const calls = () => findMany.mock.calls.filter((c: any[]) => c[0]?.where?.workflowStatus !== 'CHECK_WITH_HR');
    expect(calls()[0][0].where.OR[0]).toEqual({ returned: false });

    const history = await service.overview('allocation-history');
    expect(calls()[1][0].where.returned).toBe(true);
    expect(history.allocations[0].historyReason).toBe('Before 1 April 2026');
  });
});

describe('AssetsService registering new stock', () => {
  const setup = (person: any) => {
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue(person) },
      assetType: { findUnique: jest.fn().mockResolvedValue({ codePrefix: 'L' }), update: jest.fn() },
      companyAsset: {
        findMany: jest.fn().mockResolvedValue([{ assetCode: 'L-57' }]),
        create: jest.fn(({ data }: any) => Promise.resolve({ id: 'asset-new', ...data })),
      },
      assetAuditEvent: { create: jest.fn() },
    };
    return { prisma, service: new AssetsService(prisma, TVA) };
  };

  it('lets HR (a flag, not a role) register assets', async () => {
    const { service } = setup({ id: 'hr-1', name: 'Hema Testname ', isActive: true, isHR: true, role: { name: 'EMPLOYEE' } });
    await expect(service.assertCanRegister({ id: 'hr-1' })).resolves.toMatchObject({ id: 'hr-1', name: 'Hema Testname' });
  });

  it('lets admins and super admins register assets', async () => {
    const { service } = setup({ id: 'sa-1', name: 'Sudhir', isActive: true, isHR: false, role: { name: 'SUPER_ADMIN' } });
    await expect(service.assertCanRegister({ id: 'sa-1' })).resolves.toMatchObject({ id: 'sa-1' });
  });

  it('refuses anyone else', async () => {
    const { service } = setup({ id: 'emp-1', name: 'Shalini', isActive: true, isHR: false, role: { name: 'INTERN' } });
    await expect(service.assertCanRegister({ id: 'emp-1' })).rejects.toThrow('Only HR and admins can register assets.');
  });

  it('gives a new asset the next Asset ID for its type when none is typed', async () => {
    const { prisma, service } = setup(null);
    const row: any = await service.createAsset({ id: 'hr-1', name: 'Hema' }, { assetTypeId: 'type-laptop', brandModel: 'Lenovo E14', ownership: 'OWNED' });
    expect(row.assetCode).toBe('L-58');
    expect(prisma.companyAsset.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ assetCode: 'L-58', status: 'AVAILABLE' }) }));
  });
});

describe('AssetsService editing a record from its row', () => {
  const P2002 = () => { const { Prisma } = require('@prisma/client'); return new Prisma.PrismaClientKnownRequestError('taken', { code: 'P2002', clientVersion: 'test' }); };
  const prisma = {
    companyAsset: { findUnique: jest.fn(), update: jest.fn() },
    assetRentalPayment: { findUnique: jest.fn(), update: jest.fn() },
    assetRepair: { findUnique: jest.fn(), update: jest.fn() },
    assetMobileSubscription: { findUnique: jest.fn(), update: jest.fn() },
    assetAuditEvent: { create: jest.fn() },
  } as any;
  const service = new AssetsService(prisma, TVA);
  const admin = { id: 'admin-1', name: 'Admin', role: { name: 'ADMIN' } };

  beforeEach(() => {
    jest.clearAllMocks();
    for (const model of Object.values(prisma) as any[]) for (const fn of Object.values(model) as any[]) fn.mockResolvedValue({ id: 'row-1' });
  });

  it('saves only the asset fields that were sent', async () => {
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', status: 'AVAILABLE' });
    await service.updateAsset(admin, 'a1', { assetCode: ' l-58 ', vendorName: '', purchaseCost: '1200' });
    expect(prisma.companyAsset.update.mock.calls[0][0].data).toEqual({ assetCode: 'L-58', vendorName: null, purchaseCost: 1200 });
  });

  it('a new type name typed while editing is added and used', async () => {
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', status: 'AVAILABLE' });
    prisma.assetType = { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({ id: 'type-new' }) };
    await service.updateAsset(admin, 'a1', { assetTypeName: 'Tablet' });
    delete prisma.assetType;
    expect(prisma.companyAsset.update.mock.calls[0][0].data).toEqual({ assetTypeId: 'type-new' });
  });

  it('refuses a typed status on an asset somebody holds', async () => {
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', status: 'ALLOCATED' });
    await expect(service.updateAsset(admin, 'a1', { status: 'AVAILABLE' })).rejects.toThrow('follows the asset’s assignment');
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', status: 'AVAILABLE' });
    await expect(service.updateAsset(admin, 'a1', { status: 'ALLOCATED' })).rejects.toThrow('follows the asset’s assignment');
    expect(prisma.companyAsset.update).not.toHaveBeenCalled();
  });

  it('allows the same held status to be sent back unchanged', async () => {
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', status: 'ALLOCATED' });
    await service.updateAsset(admin, 'a1', { status: 'ALLOCATED', notes: 'x' });
    expect(prisma.companyAsset.update).toHaveBeenCalled();
  });

  it('says so when the Asset ID is already used', async () => {
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', status: 'AVAILABLE' });
    prisma.companyAsset.update.mockRejectedValue(P2002());
    await expect(service.updateAsset(admin, 'a1', { assetCode: 'L-1' })).rejects.toThrow('already used');
  });

  it('edits every rental column and moves the month to its first day', async () => {
    prisma.assetRentalPayment.findUnique.mockResolvedValue({ id: 'r1' });
    await service.updateRental(admin, 'r1', { periodMonth: '2026-10-01', employeeName: 'Shalini', monthlyRent: '950', paid: 'true' });
    const data = prisma.assetRentalPayment.update.mock.calls[0][0].data;
    expect(data.periodMonth.toISOString().slice(0, 10)).toBe('2026-10-01');
    expect(data).toMatchObject({ employeeName: 'Shalini', monthlyRent: 950, paid: true });
    await expect(service.updateRental(admin, 'r1', { monthlyRent: '' })).rejects.toThrow('Monthly rent');
  });

  it('edits repair details and refuses an empty issue or unknown status', async () => {
    prisma.assetRepair.findUnique.mockResolvedValue({ id: 'p1', reportedDate: new Date('2026-11-01'), completedDate: null });
    await service.updateRepair(admin, 'p1', { issues: 'Hinge broken', estimatedCost: '500', remarks: '' });
    expect(prisma.assetRepair.update.mock.calls[0][0].data).toEqual({ issues: 'Hinge broken', estimatedCost: 500, remarks: null });
    await expect(service.updateRepair(admin, 'p1', { issues: ' ' })).rejects.toThrow('Issues');
    await expect(service.updateRepair(admin, 'p1', { status: 'LOST' })).rejects.toThrow('repair status');
  });

  it('edits a Mobile & SIM record and reports a number already in use', async () => {
    prisma.assetMobileSubscription.findUnique.mockResolvedValue({ id: 'm1' });
    await service.updateMobile(admin, 'm1', { simProvider: 'Jio', amount: '299', status: 'inactive' });
    expect(prisma.assetMobileSubscription.update.mock.calls[0][0].data).toEqual({ simProvider: 'Jio', amount: 299, status: 'INACTIVE' });
    prisma.assetMobileSubscription.update.mockRejectedValue(P2002());
    await expect(service.updateMobile(admin, 'm1', { phoneNumber: '999' })).rejects.toThrow('already on another');
  });
});

describe('AssetsService register fields and the older columns', () => {
  const { Prisma } = require('@prisma/client');
  const hr = { id: 'hr-test', name: 'Test Keeper' };
  const setup = (type: { codePrefix: string | null; hasSpecs?: boolean } = { codePrefix: 'L', hasSpecs: true }, before: any = null) => {
    const prisma: any = {
      assetType: { findUnique: jest.fn().mockResolvedValue(type), update: jest.fn() },
      companyAsset: {
        findMany: jest.fn().mockResolvedValue([{ assetCode: 'L-7' }]),
        findUnique: jest.fn().mockResolvedValue(before),
        create: jest.fn(({ data }: any) => Promise.resolve({ id: 'asset-new', ...data })),
        update: jest.fn(({ data }: any) => Promise.resolve({ id: 'a1', ...data })),
      },
      assetAuditEvent: { create: jest.fn() },
    };
    return { prisma, service: new AssetsService(prisma, TVA) };
  };

  it('saves every new field and still fills brandModel, modelNumber and specification', async () => {
    const { prisma, service } = setup();
    await service.createAsset(hr, {
      assetTypeId: 'type-laptop', ownership: 'OWNED', brand: ' Acme ', model: 'Book 14', serialNumber: 'SN-TEST-1',
      specs: { cpu: 'Core X5', ramGb: '16', storageGb: '512' }, warrantyEndsOn: '2027-03-31', condition: 'good', entityName: 'Company',
    });
    const data = prisma.companyAsset.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      brand: 'Acme', model: 'Book 14', serialNumber: 'SN-TEST-1', specs: { cpu: 'Core X5', ramGb: '16', storageGb: '512' },
      condition: 'GOOD', entityName: 'Company',
      brandModel: 'Acme Book 14', modelNumber: 'SN-TEST-1', specification: 'Core X5 · 16 GB RAM · 512 GB',
    });
    expect(data.warrantyEndsOn.toISOString().slice(0, 10)).toBe('2027-03-31');
  });

  it('keeps working for older screens that send only brandModel', async () => {
    const { prisma, service } = setup();
    await service.createAsset(hr, { assetTypeId: 'type-laptop', ownership: 'OWNED', brandModel: 'Typed Name', specification: 'Typed spec', modelNumber: 'MN-1' });
    expect(prisma.companyAsset.create.mock.calls[0][0].data).toMatchObject({
      brandModel: 'Typed Name', specification: 'Typed spec', modelNumber: 'MN-1',
      brand: null, model: null, serialNumber: null, specs: Prisma.DbNull, warrantyEndsOn: null, condition: null, entityName: null,
    });
  });

  it('needs a brand, a model or a brandModel', async () => {
    const { service } = setup();
    await expect(service.createAsset(hr, { assetTypeId: 'type-laptop', ownership: 'OWNED', brand: ' ' })).rejects.toThrow('Brand/model');
  });

  it('refuses specs for a type without specs, and bad values', async () => {
    const { prisma, service } = setup({ codePrefix: 'M', hasSpecs: false });
    await expect(service.createAsset(hr, { assetTypeId: 'type-monitor', ownership: 'OWNED', brand: 'Acme', specs: { cpu: 'Core X5' } })).rejects.toThrow('has no specs');
    await expect(service.createAsset(hr, { assetTypeId: 'type-monitor', ownership: 'OWNED', brand: 'Acme', condition: 'BROKEN' })).rejects.toThrow('condition must be one of');
    await expect(service.createAsset(hr, { assetTypeId: 'type-monitor', ownership: 'OWNED', brand: 'Acme', warrantyEndsOn: 'soon' })).rejects.toThrow('yyyy-MM-dd');
    expect(prisma.companyAsset.create).not.toHaveBeenCalled();
  });

  it('an edit of brand alone joins it with the saved model into brandModel', async () => {
    const { prisma, service } = setup(undefined, { id: 'a1', status: 'AVAILABLE', assetTypeId: 'type-laptop', brand: 'Acme', model: 'Book 14', brandModel: 'Acme Book 14' });
    await service.updateAsset(hr, 'a1', { brand: 'Zenith' });
    expect(prisma.companyAsset.update.mock.calls[0][0].data).toEqual({ brand: 'Zenith', brandModel: 'Zenith Book 14' });
  });

  it('an edit of serial and specs fills modelNumber and specification; clearing them stores nulls', async () => {
    const { prisma, service } = setup(undefined, { id: 'a1', status: 'AVAILABLE', assetTypeId: 'type-laptop', brand: null, model: null, brandModel: 'Typed Name' });
    await service.updateAsset(hr, 'a1', { serialNumber: 'SN-TEST-2', specs: { ramGb: '32' }, condition: 'DAMAGED', warrantyEndsOn: '', entityName: null });
    const data = prisma.companyAsset.update.mock.calls[0][0].data;
    expect(data).toEqual({ serialNumber: 'SN-TEST-2', modelNumber: 'SN-TEST-2', specs: { ramGb: '32' }, specification: '32 GB RAM', condition: 'DAMAGED', warrantyEndsOn: null, entityName: null });
    expect(data).not.toHaveProperty('brandModel');
    await service.updateAsset(hr, 'a1', { specs: null, serialNumber: '' });
    expect(prisma.companyAsset.update.mock.calls[1][0].data).toEqual({ specs: Prisma.DbNull, serialNumber: null, modelNumber: null });
  });

  it('a typed older value still wins over the derived one', async () => {
    const { prisma, service } = setup(undefined, { id: 'a1', status: 'AVAILABLE', assetTypeId: 'type-laptop', brand: null, model: null, brandModel: 'Old' });
    await service.updateAsset(hr, 'a1', { brand: 'Acme', brandModel: 'Acme Custom Name', serialNumber: 'SN-3', modelNumber: 'MN-3' });
    expect(prisma.companyAsset.update.mock.calls[0][0].data).toMatchObject({ brand: 'Acme', brandModel: 'Acme Custom Name', serialNumber: 'SN-3', modelNumber: 'MN-3' });
  });

  it('checks specs against the type the edit moves the item to', async () => {
    const { prisma, service } = setup({ codePrefix: 'M', hasSpecs: false }, { id: 'a1', status: 'AVAILABLE', assetTypeId: 'type-laptop' });
    await expect(service.updateAsset(hr, 'a1', { assetTypeId: 'type-monitor', specs: { cpu: 'Core X5' } })).rejects.toThrow('has no specs');
    expect(prisma.assetType.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'type-monitor' } }));
    expect(prisma.companyAsset.update).not.toHaveBeenCalled();
  });
});
