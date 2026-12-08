import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AssetFormsService } from './asset-forms.service';

const HR = { id: 'hr-1', name: 'Hema Testname', email: 'hr@example.test', isHR: true, isActive: true, role: { name: 'EMPLOYEE' } };
const EMPLOYEE = { id: 'emp-1', name: 'Shalini', isHR: false, isActive: true, role: { name: 'INTERN' } };
const RECIPIENT = {
  id: 'emp-1', name: 'Shalini ', email: 'shalini@example.test', employeeId: 'TE-21', designation: 'AI & R&D Intern',
  reportingManager: 'Gautam.Samplename@example.test', isActive: true, isSystemAccount: false, department: { name: 'AI and R&D' },
};
const DETAILS = { name: 'Shalini Testcase', employeeCode: 'TE-21', department: 'AI and R&D', designation: 'Intern', manager: 'Gautam Samplename' };
const asset = (overrides: any = {}) => ({
  id: 'asset-l36', assetCode: 'L-36', brandModel: 'Lenovo', specification: 'i5 / 8 GB', modelNumber: 'SER-36', ownership: 'OWNED',
  vendorName: 'TL', status: 'AVAILABLE', chargerIncluded: false, assetType: { name: 'LAPTOP' }, allocations: [], formItems: [], ...overrides,
});
const entry = (overrides: any = {}) => ({
  assetId: 'asset-l36', brandModel: 'Lenovo ThinkPad', serialNumber: 'SER-36', ownership: 'OWNED', entityName: 'Company',
  condition: 'Good', date: '2026-11-12', chargerIncluded: true, ...overrides,
});

function setup(form: any = {}) {
  const baseForm = { id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'MULTIPLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Shalini', recipientDepartment: 'AI and R&D', sentById: 'hr-1', ...form };
  const tx = {
    user: { findUnique: jest.fn().mockResolvedValue(HR), findMany: jest.fn().mockResolvedValue([HR]) },
    // Who issues assets (asset-issuers.ts): Hema only, in these tests.
    appSetting: { findUnique: jest.fn().mockResolvedValue({ value: { emails: ['hr@example.test'] } }) },
    companyAsset: { findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'asset-new', assetCode: 'L-99' }) },
    assetType: { findFirst: jest.fn().mockResolvedValue({ id: 'type-laptop', codePrefix: 'L' }) },
    assetForm: { create: jest.fn(), findUnique: jest.fn().mockResolvedValue(baseForm), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetFormItem: { create: jest.fn(), update: jest.fn() },
    assetAllocation: { create: jest.fn().mockResolvedValue({ id: 'alloc-new' }), update: jest.fn(), findFirst: jest.fn() },
    assetRepair: { create: jest.fn() },
    assetAuditEvent: { create: jest.fn() },
  };
  const prisma = {
    user: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    assetForm: { findUnique: jest.fn().mockResolvedValue({ ...baseForm, items: [] }), update: jest.fn() },
    // Signatures and signed copies on the detail page (asset-form-signatures.spec.ts covers them).
    assetSignature: { findMany: jest.fn().mockResolvedValue([]) },
    assetFormDocument: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((work: any) => work(tx)),
  } as any;
  const email = { sendAssetForm: jest.fn().mockResolvedValue(true) } as any;
  const notifications = { sendNotification: jest.fn().mockResolvedValue({}) } as any;
  const config = { get: jest.fn((_key: string, fallback: string) => fallback) } as any;
  return { tx, prisma, email, notifications, service: new AssetFormsService(prisma, email, notifications, config) };
}

describe('AssetFormsService.send', () => {
  it('lets only HR and admins send forms', async () => {
    const { prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(EMPLOYEE);
    await expect(service.send({ id: 'emp-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-2' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets a super admin send forms, without the HR flag', async () => {
    const SUPER_ADMIN = { id: 'sa-1', name: 'Sudhir SuperAdmin', isHR: false, isActive: true, role: { name: 'SUPER_ADMIN' } };
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(SUPER_ADMIN).mockResolvedValueOnce(RECIPIENT);
    tx.assetForm.create.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', recipientName: 'Shalini', recipientEmail: RECIPIENT.email, sentByName: SUPER_ADMIN.name, items: [] });

    await service.send({ id: 'sa-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1' });

    expect(tx.assetForm.create.mock.calls[0][0].data).toMatchObject({ sentById: 'sa-1', sentByName: 'Sudhir SuperAdmin' });
  });

  it('sends an empty form for the employee to fill in and notifies them', async () => {
    const { tx, prisma, email, notifications, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(HR).mockResolvedValueOnce(RECIPIENT);
    prisma.user.findFirst.mockResolvedValue({ name: 'Gautam Samplename' });
    tx.assetForm.create.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', recipientName: 'Shalini', recipientEmail: RECIPIENT.email, sentByName: HR.name, items: [] });

    await service.send({ id: 'hr-1' }, { purpose: 'assign', scope: 'single', recipientId: 'emp-1' });

    const data = tx.assetForm.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', recipientName: 'Shalini', recipientManager: 'Gautam Samplename', sentById: 'hr-1' });
    expect(data.items).toBeUndefined();
    expect(email.sendAssetForm).toHaveBeenCalledWith(RECIPIENT.email, expect.objectContaining({ scope: 'SINGLE', formUrl: 'http://localhost:3000/asset-forms/form-1' }));
    expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ link: '/asset-forms/form-1' }));
  });
});

describe('AssetFormsService.detail pre-fill', () => {
  const PROFILE = {
    name: 'Shalini Testcase ', employeeId: 'TE-21', designation: 'AI & R&D Intern', reportingManager: 'Gautam.Samplename@example.test',
    department: { name: 'AI and R&D' }, organizationReportsTo: [{ supervisor: { name: 'Gautam Samplename', email: 'gautam.samplename@example.test' } }],
  };
  const open = async (profile: any, managerByEmail: any = null) => {
    const { prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(EMPLOYEE).mockResolvedValueOnce(profile);
    prisma.user.findFirst.mockResolvedValue(managerByEmail);
    return service.detail({ id: 'emp-1' }, 'form-1');
  };

  it('fills the employee details from their Apex profile and org chart', async () => {
    const form: any = await open(PROFILE, { name: 'Gautam Samplename' });
    expect(form.prefill).toEqual({ name: 'Shalini Testcase', employeeCode: 'TE-21', department: 'AI and R&D', designation: 'AI & R&D Intern', manager: 'Gautam Samplename' });
  });

  it('uses the org chart manager when the profile names someone else', async () => {
    const form: any = await open({ ...PROFILE, reportingManager: 'someone.else@example.test' }, { name: 'Someone Else' });
    expect(form.prefill.manager).toBe('Gautam Samplename');
  });

  it('falls back to the profile manager for people not on the org chart', async () => {
    const form: any = await open({ ...PROFILE, organizationReportsTo: [] }, { name: 'Gautam Samplename' });
    expect(form.prefill.manager).toBe('Gautam Samplename');
  });

  it('never puts a bare email in the manager name and leaves unknown values empty', async () => {
    const form: any = await open({ ...PROFILE, designation: null, organizationReportsTo: [], reportingManager: 'left.company@example.test' }, null);
    expect(form.prefill).toMatchObject({ designation: null, manager: null });
  });

  it('only pre-fills for the employee while the form is open', async () => {
    const { prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(HR);
    const form: any = await service.detail({ id: 'hr-1' }, 'form-1');
    expect(form.prefill).toBeNull();
  });
});

describe('AssetFormsService.submit (assign)', () => {
  const body = (overrides: any = {}) => ({ acknowledged: true, details: DETAILS, issuedById: 'hr-1', issuedDate: '2026-11-12', items: [entry()], ...overrides });

  it('needs the confirmation box ticked', async () => {
    const { service } = setup();
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body({ acknowledged: false }))).rejects.toThrow('Tick the confirmation box');
  });

  it('needs every employee detail', async () => {
    const { service } = setup();
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body({ details: { ...DETAILS, designation: ' ' } }))).rejects.toThrow('Enter your designation.');
  });

  it('can only be submitted by the employee it was sent to', async () => {
    const { service } = setup();
    await expect(service.submit({ id: 'someone-else' }, 'form-1', body())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps a single-asset form to one asset', async () => {
    const { service } = setup({ scope: 'SINGLE' });
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body({ items: [entry(), entry({ assetId: 'asset-m04' })] }))).rejects.toThrow('single-asset form');
  });

  it('only accepts someone on the "who issues assets" list as the issuer', async () => {
    const { tx, service } = setup();
    tx.user.findMany.mockResolvedValue([EMPLOYEE]);
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body())).rejects.toThrow('Choose who issued the asset from the list.');
  });

  it('assigns a free asset at once with what the employee entered', async () => {
    const { tx, notifications, service } = setup();
    tx.companyAsset.findMany.mockResolvedValue([asset()]);

    await service.submit({ id: 'emp-1' }, 'form-1', body());

    expect(tx.assetAllocation.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      assetId: 'asset-l36', employeeId: 'emp-1', employeeName: 'Shalini', fromDate: new Date('2026-11-12T00:00:00.000Z'), conditionAtIssue: 'Good',
      hodManagerName: 'Gautam Samplename', accessories: { charger: true }, remarks: expect.stringContaining('issued by Hema Testname'),
    }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-l36' }, data: { status: 'ALLOCATED', chargerIncluded: true } });
    expect(tx.assetFormItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ brandModel: 'Lenovo ThinkPad', outcome: 'ASSIGNED', active: false, allocationId: 'alloc-new' }) });
    expect(tx.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', status: 'SENT' }, data: expect.objectContaining({
      status: 'COMPLETED', enteredName: 'Shalini Testcase', enteredEmployeeCode: 'TE-21', issuedByName: 'Hema Testname', acknowledgementText: expect.stringContaining('I, Shalini Testcase, confirm'),
    }) });
    expect(notifications.sendNotification).toHaveBeenCalledWith('hr-1', 'assetForm', expect.objectContaining({ message: 'Assigned: L-36.' }));
  });

  it('flags an asset Apex shows as held by someone else for HR review', async () => {
    const { tx, notifications, service } = setup();
    tx.companyAsset.findMany.mockResolvedValue([asset({ status: 'ALLOCATED', allocations: [{ id: 'alloc-old', employeeId: null, employeeName: 'Asha Rani Testname' }] })]);

    await service.submit({ id: 'emp-1' }, 'form-1', body());

    expect(tx.assetAllocation.create).not.toHaveBeenCalled();
    expect(tx.assetFormItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ outcome: 'PENDING_REVIEW', active: true, heldByName: 'Asha Rani Testname', conflictAllocationId: 'alloc-old' }) });
    expect(tx.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', status: 'SENT' }, data: expect.objectContaining({ status: 'SUBMITTED' }) });
    expect(notifications.sendNotification).toHaveBeenCalledWith('hr-1', 'assetForm', expect.objectContaining({ message: 'Needs your review: L-36.' }));
  });

  it('refuses an asset already on another open form', async () => {
    const { tx, service } = setup();
    tx.companyAsset.findMany.mockResolvedValue([asset({ formItems: [{ id: 'other' }] })]);
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body())).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('AssetFormsService.submit (handover)', () => {
  const body = (item: any = {}) => ({ acknowledged: true, details: DETAILS, issuedById: 'hr-1', issuedDate: '2026-11-12', items: [entry(item)] });

  it('puts handed-over assets into Return pending until HR checks them in', async () => {
    const { tx, service } = setup({ purpose: 'HANDOVER' });
    tx.companyAsset.findMany.mockResolvedValue([asset({ status: 'ALLOCATED', allocations: [{ id: 'alloc-1', employeeId: 'emp-1', employeeName: 'Shalini', fromDate: new Date('2026-05-29') }] })]);

    await service.submit({ id: 'emp-1' }, 'form-1', body());

    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-l36' }, data: { status: 'RETURN_PENDING' } });
    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'alloc-1' }, data: expect.objectContaining({ workflowStatus: 'RETURN_PENDING' }) });
    expect(tx.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', status: 'SENT' }, data: expect.objectContaining({ status: 'SUBMITTED' }) });
  });

  it('rejects a return date before the asset was issued', async () => {
    const { tx, service } = setup({ purpose: 'HANDOVER' });
    tx.companyAsset.findMany.mockResolvedValue([asset({ status: 'ALLOCATED', allocations: [{ id: 'alloc-1', employeeId: 'emp-1', fromDate: new Date('2026-05-29') }] })]);
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body({ date: '2026-01-01' }))).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('AssetFormsService: assets not in Apex yet', () => {
  const unlisted = (overrides: any = {}) => ({
    unregistered: true, assetType: 'Laptop', enteredAssetCode: 'L-99', brandModel: 'Dell Latitude', serialNumber: 'DL-555', ownership: 'OWNED',
    entityName: 'Company', condition: 'Good', date: '2026-11-12', chargerIncluded: true, ...overrides,
  });
  const body = (items: any[]) => ({ acknowledged: true, details: DETAILS, issuedById: 'hr-1', issuedDate: '2026-11-12', items });
  const reviewForm = (purpose: string, item: any = {}) => ({
    id: 'form-1', formCode: 'AF-1', purpose, status: 'SUBMITTED', recipientId: 'emp-1', recipientName: 'Shalini', issuedByName: 'Hema Testname', items: [{
      id: 'i1', assetId: null, assetCode: null, unregistered: true, enteredAssetCode: 'L-99', assetTypeName: 'LAPTOP', brandModel: 'Dell Latitude',
      specification: null, serialNumber: 'DL-555', ownership: 'RENTED', entityName: 'VRN', chargerIncluded: true, outcome: 'PENDING_REVIEW',
      issueDate: new Date('2026-11-12'), returnDate: new Date('2026-11-12'), employeeCondition: 'Good', employeeRemark: null, ...item,
    }],
  });

  it('sends it to HR with a likely match when the serial number is in the registry', async () => {
    const { tx, service } = setup();
    tx.companyAsset.findMany.mockResolvedValue([]);
    tx.companyAsset.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'asset-l12', assetCode: 'L-12' });

    await service.submit({ id: 'emp-1' }, 'form-1', body([unlisted()]));

    expect(tx.assetFormItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      assetId: null, unregistered: true, enteredAssetCode: 'L-99', assetTypeName: 'LAPTOP', suggestedAssetId: 'asset-l12', suggestedAssetCode: 'L-12',
      outcome: 'PENDING_REVIEW', active: true, response: 'RECEIVED', chargerIncluded: true,
    }) });
    expect(tx.assetAllocation.create).not.toHaveBeenCalled();
    expect(tx.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', status: 'SENT' }, data: expect.objectContaining({ status: 'SUBMITTED' }) });
  });

  it('sends the employee back to the list when the sticker Asset ID is in Apex', async () => {
    const { tx, service } = setup();
    tx.companyAsset.findMany.mockResolvedValue([]);
    tx.companyAsset.findFirst.mockResolvedValueOnce({ assetCode: 'L-36' });
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body([unlisted({ enteredAssetCode: 'l-36' })]))).rejects.toThrow('L-36 is in Apex');
  });

  it('needs the serial number, even with a sticker', async () => {
    const { service } = setup();
    await expect(service.submit({ id: 'emp-1' }, 'form-1', body([unlisted({ serialNumber: '' })]))).rejects.toThrow('Enter the serial number of asset 1');
  });

  it('HR registers it as a new asset and it is assigned to the employee', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue(reviewForm('ASSIGN'));
    tx.assetAllocation.findFirst.mockResolvedValue(null);

    await service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'REGISTER', assetCode: 'l-99' }] });

    expect(tx.companyAsset.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      assetCode: 'L-99', assetTypeId: 'type-laptop', brandModel: 'Dell Latitude', modelNumber: 'DL-555', ownership: 'RENTED', vendorName: 'VRN', status: 'ALLOCATED',
    }), select: { id: true, assetCode: true } });
    expect(tx.assetAllocation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetId: 'asset-new', employeeId: 'emp-1' }) });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ assetId: 'asset-new', assetCode: 'L-99', outcome: 'ASSIGNED' }) });
  });

  it('HR cannot register it under an Asset ID that is taken', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue(reviewForm('ASSIGN'));
    tx.companyAsset.findFirst.mockResolvedValue({ id: 'asset-l99' });
    await expect(service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'REGISTER', assetCode: 'L-99' }] })).rejects.toThrow('L-99 is already in Apex');
  });

  it('HR links it to an existing asset, moving it from whoever Apex showed', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue(reviewForm('ASSIGN'));
    tx.companyAsset.findUnique.mockResolvedValue({ id: 'asset-l12', assetCode: 'L-12', formItems: [] });
    tx.assetAllocation.findFirst.mockResolvedValue({ id: 'alloc-old', employeeId: 'someone', remarks: null });

    await service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'LINK', assetId: 'asset-l12' }] });

    expect(tx.companyAsset.create).not.toHaveBeenCalled();
    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'alloc-old' }, data: expect.objectContaining({ returned: true }) });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ assetId: 'asset-l12', assetCode: 'L-12', outcome: 'ASSIGNED' }) });
  });

  it('asks HR to link, register or reject it', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue(reviewForm('ASSIGN'));
    await expect(service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'ASSIGN' }] })).rejects.toThrow('link, register or reject L-99');
  });

  it('a handed-back asset HR registers goes into stock', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue(reviewForm('HANDOVER'));
    tx.assetAllocation.findFirst.mockResolvedValue(null);
    tx.companyAsset.findMany.mockResolvedValue([{ assetCode: 'L-57' }, { assetCode: 'l-09' }, { assetCode: 'LX-99' }]);

    // No Asset ID from HR: the next one for laptops (the sticker L-99 is only a hint).
    await service.verify({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'REGISTER' }] });

    expect(tx.companyAsset.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetCode: 'L-58', status: 'AVAILABLE' }), select: { id: true, assetCode: true } });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ assetId: 'asset-new', outcome: 'RETURNED' }) });
  });
});

describe('AssetFormsService review, verify and cancel', () => {
  it('HR moves a flagged asset to the employee, closing the old assignment', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', status: 'SUBMITTED', recipientId: 'emp-1', recipientName: 'Shalini', issuedByName: 'Hema Testname', items: [
      { id: 'i1', assetId: 'asset-l36', assetCode: 'L-36', outcome: 'PENDING_REVIEW', issueDate: new Date('2026-11-12'), employeeCondition: 'Good', chargerIncluded: true, employeeRemark: null },
      { id: 'i2', assetId: 'asset-m04', assetCode: 'M-04', outcome: 'PENDING_REVIEW', issueDate: new Date('2026-11-12'), employeeCondition: 'Good', chargerIncluded: null, employeeRemark: null },
    ] });
    tx.assetAllocation.findFirst.mockResolvedValue({ id: 'alloc-old', remarks: null });

    await service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'ASSIGN' }, { itemId: 'i2', decision: 'REJECT', note: 'Not ours' }] });

    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'alloc-old' }, data: expect.objectContaining({ returned: true, remarks: 'Moved to Shalini by Hema Testname via form AF-1' }) });
    expect(tx.assetAllocation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetId: 'asset-l36', employeeId: 'emp-1' }) });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i2' }, data: expect.objectContaining({ outcome: 'REJECTED' }) });
  });

  it('asks HR to decide every flagged asset', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', purpose: 'ASSIGN', status: 'SUBMITTED', items: [{ id: 'i1', assetCode: 'L-36', outcome: 'PENDING_REVIEW' }] });
    await expect(service.review({ id: 'hr-1' }, 'form-1', { items: [] })).rejects.toThrow('Choose whether to assign or reject L-36.');
  });

  it('checking a handover in closes the open assignment and frees or repairs the asset', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-2', formCode: 'AF-2', purpose: 'HANDOVER', status: 'SUBMITTED', recipientId: 'emp-1', items: [
      { id: 'i1', assetId: 'asset-l36', brandModel: 'Lenovo', specification: null, returnDate: new Date('2026-11-12'), employeeCondition: 'Good' },
      { id: 'i2', assetId: 'asset-m04', brandModel: 'HP', specification: null, returnDate: new Date('2026-11-12'), employeeCondition: 'Good' },
    ] });
    tx.assetAllocation.findFirst.mockResolvedValueOnce({ id: 'alloc-1' }).mockResolvedValueOnce(null);

    await service.verify({ id: 'hr-1' }, 'form-2', { items: [{ itemId: 'i2', condition: 'Scroll wheel broken', needsRepair: true }] });

    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'alloc-1' }, data: expect.objectContaining({ returned: true, workflowStatus: 'CLOSED' }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-l36' }, data: { status: 'AVAILABLE' } });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-m04' }, data: { status: 'IN_REPAIR' } });
    expect(tx.assetRepair.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetId: 'asset-m04', issues: 'Scroll wheel broken' }) });
  });

  it('cancelling puts any reserved asset back', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-3', formCode: 'AF-3', purpose: 'ASSIGN', status: 'SENT', recipientId: 'emp-1', items: [{ id: 'i1', assetId: 'asset-l36', priorAssetStatus: 'AVAILABLE' }] });

    await service.cancel({ id: 'hr-1' }, 'form-3', { reason: 'Wrong person' });

    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: { active: false, outcome: 'CANCELLED' } });
    expect(tx.companyAsset.updateMany).toHaveBeenCalledWith({ where: { id: 'asset-l36', status: 'RESERVED' }, data: { status: 'AVAILABLE' } });
  });
});

describe('AssetFormsService.sendDueReminders', () => {
  const NOW = new Date('2026-11-18T04:30:00.000Z'); // 10:00 IST
  const waiting = (over: any = {}) => ({
    id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', status: 'SENT', recipientId: 'emp-1', recipientName: 'Shalini', recipientEmail: 'shalini@example.test',
    sentByName: 'Hema', sentAt: new Date('2026-11-16T09:00:00.000Z'), emailSentAt: new Date('2026-11-16T09:00:00.000Z'), lastReminderAt: null, reminderCount: 0, ...over,
  });
  function reminders(forms: any[], emailed = true) {
    const { prisma, email, notifications, service } = setup();
    prisma.assetForm.findMany = jest.fn().mockResolvedValue(forms);
    prisma.assetForm.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    prisma.user.findMany = jest.fn().mockResolvedValue([{ id: 'emp-1' }]);
    email.canSend = true;
    email.sendAssetFormReminder = jest.fn().mockResolvedValue(emailed);
    return { prisma, email, notifications, service };
  }

  it('does nothing when no email provider is configured', async () => {
    const { prisma, email, service } = reminders([waiting()]);
    email.canSend = false;
    const out = await service.sendDueReminders(NOW);
    expect(out.sent).toBe(0);
    expect(out.skipped).toMatch(/no email provider/);
    expect(prisma.assetForm.findMany).not.toHaveBeenCalled();
  });

  it('claims the reminder, emails the employee and tells them in Apex', async () => {
    const { prisma, email, notifications, service } = reminders([waiting()]);
    expect(await service.sendDueReminders(NOW)).toEqual({ sent: 1, failed: 0 });
    expect(prisma.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', status: 'SENT', reminderCount: 0 }, data: { reminderCount: 1, lastReminderAt: NOW } });
    expect(email.sendAssetFormReminder).toHaveBeenCalledWith('shalini@example.test', expect.objectContaining({ formCode: 'AF-1', reminderNumber: 1, reminderLimit: 3, sentOn: '16 Nov 2026' }));
    expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-form-reminder:form-1:1' }));
  });

  it('undoes the claim when the email fails, so the next run retries', async () => {
    const { prisma, notifications, service } = reminders([waiting()], false);
    expect(await service.sendDueReminders(NOW)).toEqual({ sent: 0, failed: 1 });
    expect(prisma.assetForm.updateMany).toHaveBeenLastCalledWith({ where: { id: 'form-1', reminderCount: 1 }, data: { reminderCount: 0, lastReminderAt: null } });
    expect(notifications.sendNotification).not.toHaveBeenCalled();
  });

  it('skips a form another server already claimed', async () => {
    const { prisma, email, service } = reminders([waiting()]);
    prisma.assetForm.updateMany.mockResolvedValue({ count: 0 });
    expect(await service.sendDueReminders(NOW)).toEqual({ sent: 0, failed: 0 });
    expect(email.sendAssetFormReminder).not.toHaveBeenCalled();
  });

  it('does not chase someone who is no longer active', async () => {
    const { prisma, email, service } = reminders([waiting()]);
    prisma.user.findMany.mockResolvedValue([]);
    await service.sendDueReminders(NOW);
    expect(email.sendAssetFormReminder).not.toHaveBeenCalled();
  });

  it('leaves forms that are not due yet alone', async () => {
    const { email, service } = reminders([waiting({ sentAt: new Date('2026-11-18T03:00:00.000Z'), emailSentAt: new Date('2026-11-18T03:00:00.000Z') })]);
    await service.sendDueReminders(NOW);
    expect(email.sendAssetFormReminder).not.toHaveBeenCalled();
  });
});

describe('Assets HR picked on the ticket (pre-filled issuance form)', () => {
  const pickedItem = (overrides: any = {}) => ({
    id: 'i1', assetId: 'asset-l36', assetCode: 'L-36', assetTypeName: 'LAPTOP', brandModel: 'Lenovo', active: true, outcome: null,
    issueDate: new Date('2026-11-20T00:00:00.000Z'), conditionAtIssue: 'Good', chargerIncluded: true, priorAssetStatus: 'AVAILABLE', ...overrides,
  });
  const confirmBody = (confirm: any[]) => ({ acknowledged: true, details: DETAILS, issuedById: 'hr-1', confirm });

  it('picking assets needs an issuance form sent from an asset ticket', async () => {
    const { prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(HR).mockResolvedValueOnce(RECIPIENT);
    await expect(service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', assetIds: ['asset-l36'] }))
      .rejects.toThrow('Assets can be picked only for an issuance form sent from an asset ticket.');
  });

  it('the employee confirms: the asset is assigned and the form completes', async () => {
    const { tx, service } = setup();
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Shalini', sentById: 'hr-1', items: [pickedItem()] });
    tx.companyAsset.findUnique.mockResolvedValue({ id: 'asset-l36', assetCode: 'L-36', status: 'RESERVED', allocations: [] });

    await service.submit({ id: 'emp-1' }, 'form-1', confirmBody([{ itemId: 'i1', ok: true }]));

    expect(tx.assetAllocation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetId: 'asset-l36', employeeId: 'emp-1', conditionAtIssue: 'Good', accessories: { charger: true } }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-l36' }, data: { status: 'ALLOCATED' } });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ active: false, outcome: 'ASSIGNED', response: 'RECEIVED' }) });
    expect(tx.assetForm.updateMany.mock.calls[0][0].data.status).toBe('COMPLETED');
  });

  it('"Something is wrong" needs a reason and waits for HR, still held', async () => {
    const { tx, service } = setup();
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Shalini', sentById: 'hr-1', items: [pickedItem()] });

    await expect(service.submit({ id: 'emp-1' }, 'form-1', confirmBody([{ itemId: 'i1', ok: false, remark: ' ' }]))).rejects.toThrow('Say what is wrong with L-36.');
    await service.submit({ id: 'emp-1' }, 'form-1', confirmBody([{ itemId: 'i1', ok: false, remark: 'Serial does not match' }]));

    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ response: 'PROBLEM', employeeRemark: 'Serial does not match', outcome: 'PENDING_REVIEW' }) });
    expect(tx.assetAllocation.create).not.toHaveBeenCalled();
    expect(tx.companyAsset.update).not.toHaveBeenCalled();
    expect(tx.assetForm.updateMany.mock.calls[0][0].data.status).toBe('SUBMITTED');
  });

  it('every picked asset needs an answer, and no extra assets can be typed in', async () => {
    const { tx, service } = setup();
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', purpose: 'ASSIGN', scope: 'MULTIPLE', status: 'SENT', recipientId: 'emp-1', items: [pickedItem(), pickedItem({ id: 'i2', assetCode: 'M-04' })] });
    await expect(service.submit({ id: 'emp-1' }, 'form-1', confirmBody([{ itemId: 'i1', ok: true }]))).rejects.toThrow('Confirm M-04');
    await expect(service.submit({ id: 'emp-1' }, 'form-1', { ...confirmBody([]), items: [entry()] })).rejects.toThrow('Ask for one more asset');
  });

  it('HR taking a flagged asset back puts it back in stock', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', status: 'SUBMITTED', recipientId: 'emp-1', recipientName: 'Shalini', items: [
      pickedItem({ outcome: 'PENDING_REVIEW', response: 'PROBLEM', employeeRemark: 'Damaged screen' }),
    ] });

    await service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'REJECT' }] });

    expect(tx.companyAsset.updateMany).toHaveBeenCalledWith({ where: { id: 'asset-l36', status: 'RESERVED' }, data: { status: 'AVAILABLE' } });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ active: false, outcome: 'REJECTED' }) });
  });
});
