import { AssetRecordsService } from './asset-records.service';

describe('AssetRecordsService (Resolve and Edit)', () => {
  const actor = { id: 'hr-1', name: 'Hema Testname' };
  const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
  let tx: any; let prisma: any; let service: AssetRecordsService; let row: any;

  beforeEach(() => {
    row = {
      id: 'al-1', assetId: 'as-1', employeeId: 'u-gautam', employeeName: 'Gautam Samplename', fromDate: d('2026-04-10'), toDate: null,
      returned: false, workflowStatus: 'CHECK_WITH_HR', remarks: 'Unclear record', branch: 'AI', hodManagerName: 'Paresh Placeman', conditionAtIssue: 'Bad', conditionAtReturn: null,
      asset: { assetCode: 'L-46', brandModel: 'Dell', specification: 'i5', formItems: [] },
    };
    tx = {
      assetAllocation: { update: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'al-2' }), findFirst: jest.fn().mockResolvedValue(null), delete: jest.fn() },
      companyAsset: { update: jest.fn() },
      assetRepair: { create: jest.fn() },
      assetAuditEvent: { create: jest.fn() },
      user: { findUnique: jest.fn() },
    };
    prisma = { assetAllocation: { findUnique: jest.fn(() => Promise.resolve(row)) }, $transaction: jest.fn((fn: any) => fn(tx)) };
    service = new AssetRecordsService(prisma);
  });

  it('needs a decision and a note', async () => {
    await expect(service.resolve(actor, 'al-1', { note: 'Confirmed' })).rejects.toThrow('Choose what really happened');
    await expect(service.resolve(actor, 'al-1', { decision: 'STILL_HELD', note: '' })).rejects.toThrow('Add a short note');
  });

  it('Still with: keeps the assignment and clears the flag', async () => {
    const out = await service.resolve(actor, 'al-1', { decision: 'STILL_HELD', note: 'Gautam has it at his desk' });
    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'al-1' }, data: expect.objectContaining({ workflowStatus: 'ACTIVE_ASSIGNMENT' }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'as-1' }, data: { status: 'ALLOCATED' } });
    expect(tx.assetAuditEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'RESOLVED', actorId: 'hr-1' }) });
    expect(out.message).toBe('L-46 stays with Gautam Samplename.');
  });

  it('Returned: closes it on the date, and a repair goes to Repairs', async () => {
    await service.resolve(actor, 'al-1', { decision: 'RETURNED', date: '2026-06-20', condition: 'Bad', needsRepair: true, note: 'HR has it in the cupboard' });
    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'al-1' }, data: expect.objectContaining({ returned: true, toDate: d('2026-06-20'), conditionAtReturn: 'Bad', workflowStatus: 'CLOSED' }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'as-1' }, data: { status: 'IN_REPAIR' } });
    expect(tx.assetRepair.create).toHaveBeenCalled();
  });

  it('refuses a date before the assignment started or in the future', async () => {
    await expect(service.resolve(actor, 'al-1', { decision: 'RETURNED', date: '2026-01-01', note: 'checked' })).rejects.toThrow('can’t be before');
    await expect(service.resolve(actor, 'al-1', { decision: 'VENDOR', date: '2099-01-01', note: 'checked' })).rejects.toThrow('future');
  });

  it('With someone else: closes this row and opens one for the new person', async () => {
    tx.user.findUnique.mockResolvedValue({ id: 'u-anil', name: 'Anil Sampleson', isActive: true, department: { name: 'Training' } });
    const out = await service.resolve(actor, 'al-1', { decision: 'REASSIGN', date: '2026-07-01', newHolderId: 'u-anil', note: 'Swapped desks' });
    expect(tx.assetAllocation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ employeeId: 'u-anil', employeeName: 'Anil Sampleson', fromDate: d('2026-07-01'), returned: false }) });
    expect(out.message).toBe('L-46 now with Anil Sampleson from 2026-07-01.');
  });

  it('Returned to vendor: the asset is marked gone', async () => {
    await service.resolve(actor, 'al-1', { decision: 'VENDOR', date: '2026-08-04', note: 'Vendor collected it' });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'as-1' }, data: { status: 'RETURNED_TO_VENDOR', vendorReturnDate: d('2026-08-04') } });
  });

  it('only resolves rows that are waiting for HR', async () => {
    row.workflowStatus = 'ACTIVE_ASSIGNMENT';
    await expect(service.resolve(actor, 'al-1', { decision: 'STILL_HELD', note: 'checked' })).rejects.toThrow('not waiting for HR');
  });

  it('Edit: needs a reason, keeps dates in order, logs the change', async () => {
    await expect(service.edit(actor, 'al-1', { branch: 'Content' })).rejects.toThrow('reason');
    await expect(service.edit(actor, 'al-1', { toDate: '2026-05-01', reason: 'typo fix' })).rejects.toThrow('Use Return');
    const out = await service.edit(actor, 'al-1', { branch: 'Content', fromDate: '2026-04-12', reason: 'Sheet had the wrong date' });
    expect(out.changed).toEqual(['fromDate', 'branch']);
    expect(tx.assetAuditEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'EDITED', metadata: { reason: 'Sheet had the wrong date' } }) });
  });
  it('Returned and scrapped: closes it as damaged and marks the asset scrapped', async () => {
    const out = await service.resolve(actor, 'al-1', { decision: 'SCRAPPED', date: '2026-06-12', note: 'Screen broken, discarded' });
    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'al-1' }, data: expect.objectContaining({ returned: true, conditionAtReturn: 'Damaged' }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'as-1' }, data: { status: 'SCRAPPED' } });
    expect(out.message).toBe('L-46 returned by Gautam Samplename on 2026-06-12 and marked as scrapped.');
  });

  it('decides on the real row and removes an empty copy of it', async () => {
    Object.assign(row, { branch: null, hodManagerName: null, conditionAtIssue: null });
    const real = { ...row, id: 'al-real', branch: 'Content', returned: true, toDate: d('2026-06-12'), workflowStatus: 'CLOSED' };
    tx.assetAllocation.findFirst.mockResolvedValue(real);
    await service.resolve(actor, 'al-1', { decision: 'SCRAPPED', date: '2026-06-12', note: 'Screen broken, discarded' });
    expect(tx.assetAllocation.delete).toHaveBeenCalledWith({ where: { id: 'al-1' } });
    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'al-real' }, data: expect.objectContaining({ returned: true }) });
    expect(tx.assetAuditEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ entityId: 'al-real', action: 'RESOLVED' }) });
  });
});

describe('AssetRecordsService.setHolder (Confirm and Set holder)', () => {
  const actor = { id: 'hr-1', name: 'Hema Testname' };
  let tx: any; let prisma: any; let service: AssetRecordsService; let row: any;
  const people = [
    { id: 'u-asha', employeeId: 'EMP-1', name: 'Asha Testname', isSystemAccount: false },
    { id: 'u-ravi', employeeId: 'EMP-2', name: 'Ravi Demoname', isSystemAccount: false },
  ];

  beforeEach(() => {
    row = { id: 'al-1', userId: null, employeeId: null, employeeName: 'Asha Testname', returned: false, asset: { assetCode: 'L-7' } };
    tx = { assetAllocation: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, assetAuditEvent: { create: jest.fn() } };
    prisma = {
      assetAllocation: { findUnique: jest.fn(() => Promise.resolve(row)) },
      user: {
        findUnique: jest.fn(({ where }: any) => Promise.resolve(people.find((p) => p.id === where.id) ?? null)),
        findMany: jest.fn(() => Promise.resolve(people)),
      },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    service = new AssetRecordsService(prisma);
  });

  it('Confirm: one click links the suggested person and logs HOLDER_CONFIRMED', async () => {
    const out = await service.setHolder(actor, 'al-1', { userId: 'u-asha', confirm: true });
    expect(tx.assetAllocation.updateMany).toHaveBeenCalledWith({ where: { id: 'al-1', returned: false, userId: null }, data: { userId: 'u-asha' } });
    expect(tx.assetAuditEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'HOLDER_CONFIRMED', actorId: 'hr-1', entityId: 'al-1' }) });
    expect(out.message).toBe('L-7: holder confirmed as Asha Testname.');
  });

  it('Confirm is refused when the name no longer points at that person', async () => {
    await expect(service.setHolder(actor, 'al-1', { userId: 'u-ravi', confirm: true })).rejects.toThrow('The suggestion changed');
    expect(tx.assetAllocation.updateMany).not.toHaveBeenCalled();
  });

  it('Set holder needs a reason, and logs HOLDER_SET with it', async () => {
    await expect(service.setHolder(actor, 'al-1', { userId: 'u-ravi' })).rejects.toThrow('Add the reason');
    await service.setHolder(actor, 'al-1', { userId: 'u-ravi', reason: 'Checked with the team lead' });
    expect(tx.assetAuditEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'HOLDER_SET', metadata: { reason: 'Checked with the team lead' } }) });
  });

  it('refuses a returned assignment, an unknown person, and a concurrent change', async () => {
    await expect(service.setHolder(actor, 'al-1', { userId: 'nobody', reason: 'Checked today' })).rejects.toThrow('Choose a person');
    tx.assetAllocation.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.setHolder(actor, 'al-1', { userId: 'u-ravi', reason: 'Checked today' })).rejects.toThrow('changed this assignment');
    row.returned = true;
    await expect(service.setHolder(actor, 'al-1', { userId: 'u-ravi', reason: 'Checked today' })).rejects.toThrow('has been returned');
  });

  it('does nothing when that person is already confirmed', async () => {
    row.userId = 'u-asha';
    const out = await service.setHolder(actor, 'al-1', { userId: 'u-asha', confirm: true });
    expect(out.message).toContain('already confirmed');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
