import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AssetFormsService } from './asset-forms.service';

const HR = { id: 'hr-1', name: 'Hema Testname', email: 'hr@example.test', isHR: true, isActive: true, role: { name: 'EMPLOYEE' } };
const EMPLOYEE = { id: 'emp-1', name: 'Sana', isHR: false, isActive: true, role: { name: 'INTERN' } };
const RECIPIENT = {
  id: 'emp-1', name: 'Sana ', email: 'sana@example.test', employeeId: 'TE-21', designation: 'AI & R&D Intern',
  reportingManager: 'Gita.Example@example.test', isActive: true, isSystemAccount: false, department: { name: 'AI and R&D' },
};
const DETAILS = { name: 'Sana Sample', employeeCode: 'TE-21', department: 'AI and R&D', designation: 'Intern', manager: 'Gita Example' };
const asset = (overrides: any = {}) => ({
  id: 'asset-l36', assetCode: 'L-36', brandModel: 'Lenovo', specification: 'i5 / 8 GB', modelNumber: 'SER-36', ownership: 'OWNED',
  vendorName: 'TL', status: 'AVAILABLE', chargerIncluded: false, assetType: { name: 'LAPTOP' }, allocations: [], formItems: [], ...overrides,
});
const entry = (overrides: any = {}) => ({
  assetId: 'asset-l36', brandModel: 'Lenovo ThinkPad', serialNumber: 'SER-36', ownership: 'OWNED', entityName: 'Company',
  condition: 'Good', date: '2026-11-12', chargerIncluded: true, ...overrides,
});

function setup(form: any = {}) {
  const baseForm = { id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'MULTIPLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Sana', recipientDepartment: 'AI and R&D', sentById: 'hr-1', ...form };
  const tx = {
    user: { findUnique: jest.fn().mockResolvedValue(HR), findMany: jest.fn().mockResolvedValue([HR]) },
    // Who issues assets (asset-issuers.ts): Hema only, in these tests.
    appSetting: { findUnique: jest.fn().mockResolvedValue({ value: { emails: ['hr@example.test'] } }) },
    companyAsset: { findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'asset-new', assetCode: 'L-99' }) },
    assetType: { findFirst: jest.fn().mockResolvedValue({ id: 'type-laptop', codePrefix: 'L' }) },
    assetForm: { create: jest.fn(), findUnique: jest.fn().mockResolvedValue(baseForm), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetFormItem: { create: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
    assetAllocation: { create: jest.fn().mockResolvedValue({ id: 'alloc-new' }), update: jest.fn(), findFirst: jest.fn() },
    assetRepair: { create: jest.fn() },
    assetRequest: { findUnique: jest.fn().mockResolvedValue(null) },
    // The photo the employee took on this form (asset-form-signatures.spec.ts covers it).
    assetSignature: { findFirst: jest.fn().mockResolvedValue({ id: 'photo-1' }) },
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

describe('AssetFormsService.types', () => {
  it('adds the approved items the employee typed on the ticket to the Apex types', async () => {
    const { prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(EMPLOYEE);
    prisma.assetForm.findUnique.mockResolvedValue({ id: 'form-1', recipientId: 'emp-1', assetRequestId: 'req-1', items: [] });
    prisma.assetType = { findMany: jest.fn().mockResolvedValue([{ name: 'Laptop' }, { name: 'LAPTOP' }]) };
    prisma.assetRequest = { findUnique: jest.fn().mockResolvedValue({ requestedItems: [
      { assetType: 'Laptop', given: true }, { assetType: 'HDMI cable', custom: true, given: true }, { assetType: 'Pendrive', custom: true, given: false },
    ] }) };
    await expect(service.types({ id: 'emp-1' }, 'form-1')).resolves.toEqual(['HDMI CABLE', 'LAPTOP']);
  });
});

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
    tx.assetForm.create.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', recipientName: 'Sana', recipientEmail: RECIPIENT.email, sentByName: SUPER_ADMIN.name, items: [] });

    await service.send({ id: 'sa-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1' });

    expect(tx.assetForm.create.mock.calls[0][0].data).toMatchObject({ sentById: 'sa-1', sentByName: 'Sudhir SuperAdmin' });
  });

  it('sent without an item that has none spare: the request remembers what is still to give', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(HR).mockResolvedValueOnce(RECIPIENT);
    prisma.assetRequest = { findUnique: jest.fn().mockResolvedValue({ id: 'req-1', decision: 'ACCEPTED', employeeId: 'emp-1', requestType: 'ASSET_REQUEST' }) };
    tx.assetRequest = { findUnique: jest.fn().mockResolvedValue({ requestedItems: [{ assetType: 'Desktop', given: true }, { assetType: 'Laptop', given: true }] }), update: jest.fn() } as any;
    tx.assetForm.create.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', sentAt: new Date('2026-12-29T05:00:00Z'), recipientId: 'emp-1', recipientName: 'Sana', recipientEmail: RECIPIENT.email, sentByName: HR.name, items: [] });

    await service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', assetRequestId: 'req-1', later: ['DESKTOP'] });

    expect((tx.assetRequest as any).update).toHaveBeenCalledWith({ where: { id: 'req-1' }, data: { requestedItems: [{ assetType: 'Desktop', given: true, leftAt: '2026-12-29T05:00:00.001Z' }, { assetType: 'Laptop', given: true }] } });
  });

  it('sends an empty form for the employee to fill in and notifies them', async () => {
    const { tx, prisma, email, notifications, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(HR).mockResolvedValueOnce(RECIPIENT);
    prisma.user.findFirst.mockResolvedValue({ name: 'Gita Example' });
    tx.assetForm.create.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', recipientName: 'Sana', recipientEmail: RECIPIENT.email, sentByName: HR.name, items: [] });

    await service.send({ id: 'hr-1' }, { purpose: 'assign', scope: 'single', recipientId: 'emp-1' });

    const data = tx.assetForm.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', recipientName: 'Sana', recipientManager: 'Gita Example', sentById: 'hr-1' });
    expect(data.items).toBeUndefined();
    expect(email.sendAssetForm).toHaveBeenCalledWith(RECIPIENT.email, expect.objectContaining({ scope: 'SINGLE', formUrl: 'http://localhost:3000/asset-forms/form-1' }));
    expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ link: '/asset-forms/form-1' }));
  });
});

describe('AssetFormsService.detail pre-fill', () => {
  const PROFILE = {
    name: 'Sana Sample ', employeeId: 'TE-21', designation: 'AI & R&D Intern', reportingManager: 'Gita.Example@example.test',
    department: { name: 'AI and R&D' }, organizationReportsTo: [{ supervisor: { name: 'Gita Example', email: 'gita.example@integration.invalid' } }],
  };
  const open = async (profile: any, managerByEmail: any = null) => {
    const { prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(EMPLOYEE).mockResolvedValueOnce(profile);
    prisma.user.findFirst.mockResolvedValue(managerByEmail);
    return service.detail({ id: 'emp-1' }, 'form-1');
  };

  it('fills the employee details from their Apex profile and org chart', async () => {
    const form: any = await open(PROFILE, { name: 'Gita Example' });
    expect(form.prefill).toEqual({ name: 'Sana Sample', employeeCode: 'TE-21', department: 'AI and R&D', designation: 'AI & R&D Intern', manager: 'Gita Example' });
  });

  it('uses the org chart manager when the profile names someone else', async () => {
    const form: any = await open({ ...PROFILE, reportingManager: 'someone.else@example.test' }, { name: 'Someone Else' });
    expect(form.prefill.manager).toBe('Gita Example');
  });

  it('falls back to the profile manager for people not on the org chart', async () => {
    const form: any = await open({ ...PROFILE, organizationReportsTo: [] }, { name: 'Gita Example' });
    expect(form.prefill.manager).toBe('Gita Example');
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
  const body = (overrides: any = {}) => ({ acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', issuedDate: '2026-11-12', items: [entry()], ...overrides });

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
      assetId: 'asset-l36', employeeId: 'emp-1', employeeName: 'Sana', fromDate: new Date('2026-11-12T00:00:00.000Z'), conditionAtIssue: 'Good',
      hodManagerName: 'Gita Example', accessories: { charger: true }, remarks: expect.stringContaining('issued by Hema Testname'),
    }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-l36' }, data: { status: 'ALLOCATED', chargerIncluded: true } });
    expect(tx.assetFormItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ brandModel: 'Lenovo ThinkPad', outcome: 'ASSIGNED', active: false, allocationId: 'alloc-new' }) });
    expect(tx.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', status: 'SENT' }, data: expect.objectContaining({
      status: 'COMPLETED', enteredName: 'Sana Sample', enteredEmployeeCode: 'TE-21', issuedByName: 'Hema Testname', acknowledgementText: expect.stringContaining('I, Sana Sample, acknowledge that I have received the asset(s)'),
    }) });
    expect(notifications.sendNotification).toHaveBeenCalledWith('hr-1', 'assetForm', expect.objectContaining({ message: 'Assigned: L-36.' }));
  });

  it('flags an asset Apex shows as held by someone else for HR review', async () => {
    const { tx, notifications, service } = setup();
    tx.companyAsset.findMany.mockResolvedValue([asset({ status: 'ALLOCATED', allocations: [{ id: 'alloc-old', employeeId: null, employeeName: 'Arun Middle Sampleton' }] })]);

    await service.submit({ id: 'emp-1' }, 'form-1', body());

    expect(tx.assetAllocation.create).not.toHaveBeenCalled();
    expect(tx.assetFormItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ outcome: 'PENDING_REVIEW', active: true, heldByName: 'Arun Middle Sampleton', conflictAllocationId: 'alloc-old' }) });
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
  const body = (item: any = {}) => ({ acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', issuedDate: '2026-11-12', items: [entry(item)] });

  it('puts handed-over assets into Return pending until HR checks them in', async () => {
    const { tx, service } = setup({ purpose: 'HANDOVER' });
    tx.companyAsset.findMany.mockResolvedValue([asset({ status: 'ALLOCATED', allocations: [{ id: 'alloc-1', employeeId: 'emp-1', employeeName: 'Sana', fromDate: new Date('2026-05-29') }] })]);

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
  const body = (items: any[]) => ({ acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', issuedDate: '2026-11-12', items });
  const reviewForm = (purpose: string, item: any = {}) => ({
    id: 'form-1', formCode: 'AF-1', purpose, status: 'SUBMITTED', recipientId: 'emp-1', recipientName: 'Sana', issuedByName: 'Hema Testname', items: [{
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

  it('an approved "Other" item may have no serial number; the rest of the ticket does not change the rule', async () => {
    const requestedItems = [{ assetType: 'HDMI cable', custom: true, given: true }, { assetType: 'Pendrive', custom: true, given: false }, { assetType: 'Laptop', given: true }];
    const submit = async (assetType: string) => {
      const { tx, service } = setup({ assetRequestId: 'req-1' });
      (tx as any).assetRequest = { findUnique: jest.fn().mockResolvedValue({ requestedItems }) };
      tx.companyAsset.findMany.mockResolvedValue([]);
      await service.submit({ id: 'emp-1' }, 'form-1', body([unlisted({ assetType, serialNumber: '' })]));
      return tx;
    };
    const tx = await submit('HDMI cable');
    expect(tx.assetFormItem.create.mock.calls[0][0].data).toMatchObject({ assetTypeName: 'HDMI CABLE', serialNumber: null, unregistered: true });
    await expect(submit('Pendrive')).rejects.toThrow('Enter the serial number of asset 1');
    await expect(submit('Laptop')).rejects.toThrow('Enter the serial number of asset 1');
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
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', status: 'SUBMITTED', recipientId: 'emp-1', recipientName: 'Sana', issuedByName: 'Hema Testname', items: [
      { id: 'i1', assetId: 'asset-l36', assetCode: 'L-36', outcome: 'PENDING_REVIEW', issueDate: new Date('2026-11-12'), employeeCondition: 'Good', chargerIncluded: true, employeeRemark: null },
      { id: 'i2', assetId: 'asset-m04', assetCode: 'M-04', outcome: 'PENDING_REVIEW', issueDate: new Date('2026-11-12'), employeeCondition: 'Good', chargerIncluded: null, employeeRemark: null },
    ] });
    tx.assetAllocation.findFirst.mockResolvedValue({ id: 'alloc-old', remarks: null });

    await service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'ASSIGN' }, { itemId: 'i2', decision: 'REJECT', note: 'Not ours' }] });

    expect(tx.assetAllocation.update).toHaveBeenCalledWith({ where: { id: 'alloc-old' }, data: expect.objectContaining({ returned: true, remarks: 'Moved to Sana by Hema Testname via form AF-1' }) });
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

  it('a return for a repair request sends the asset to Repairs with what the employee said, unless HR unticks it', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    const item = (id: string, assetId: string) => ({ id, assetId, brandModel: 'Lenovo', specification: null, returnDate: new Date('2026-11-12'), employeeCondition: 'Damaged' });
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-2', formCode: 'AF-2', purpose: 'HANDOVER', status: 'SUBMITTED', recipientId: 'emp-1', assetRequestId: 'req-1', items: [item('i1', 'asset-l36'), item('i2', 'asset-m04')] });
    tx.assetRequest.findUnique.mockResolvedValue({ requestType: 'ASSET_REPAIR', requestedItems: [{ assetId: 'asset-l36', problem: 'Screen cracked' }] });

    await service.verify({ id: 'hr-1' }, 'form-2', { items: [{ itemId: 'i2', needsRepair: false }] });

    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-l36' }, data: { status: 'IN_REPAIR' } });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-m04' }, data: { status: 'AVAILABLE' } });
    expect(tx.assetRepair.create).toHaveBeenCalledTimes(1);
    expect(tx.assetRepair.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetId: 'asset-l36', issues: 'Screen cracked' }) });
  });

  it('an ordinary return: a damaged item goes to Repairs unless HR unticks it or finds it good', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    const item = (id: string, employeeCondition: string) => ({ id, assetId: `asset-${id}`, brandModel: 'Lenovo', specification: null, returnDate: new Date('2026-11-12'), employeeCondition, employeeRemark: id === 'i1' ? 'Hinge broken' : null });
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-2', formCode: 'AF-2', purpose: 'HANDOVER', status: 'SUBMITTED', recipientId: 'emp-1', assetRequestId: null, items: [item('i1', 'Damaged'), item('i2', 'Damaged'), item('i3', 'Damaged'), item('i4', 'Good'), item('i5', 'Good')] });

    await service.verify({ id: 'hr-1' }, 'form-2', { items: [{ itemId: 'i2', needsRepair: false }, { itemId: 'i3', condition: 'Good' }, { itemId: 'i5', condition: 'Damaged' }] });

    const status = Object.fromEntries(tx.companyAsset.update.mock.calls.map(([call]: any) => [call.where.id, call.data.status]));
    expect(status).toEqual({ 'asset-i1': 'IN_REPAIR', 'asset-i2': 'AVAILABLE', 'asset-i3': 'AVAILABLE', 'asset-i4': 'AVAILABLE', 'asset-i5': 'IN_REPAIR' });
    expect(tx.assetRepair.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetId: 'asset-i1', issues: 'Hinge broken' }) });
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
    id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', status: 'SENT', recipientId: 'emp-1', recipientName: 'Sana', recipientEmail: 'sana@example.test',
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
    expect(email.sendAssetFormReminder).toHaveBeenCalledWith('sana@example.test', expect.objectContaining({ formCode: 'AF-1', reminderNumber: 1, reminderLimit: 3, sentOn: '16 Nov 2026' }));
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
  const confirmBody = (confirm: any[]) => ({ acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', confirm });

  it('picking assets needs an issuance form sent from an asset ticket', async () => {
    const { prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(HR).mockResolvedValueOnce(RECIPIENT);
    await expect(service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'emp-1', assetIds: ['asset-l36'] }))
      .rejects.toThrow('Assets can be picked only for an issuance form sent from an asset ticket.');
  });

  it('the employee confirms: the asset is assigned and the form completes', async () => {
    const { tx, service } = setup();
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Sana', sentById: 'hr-1', items: [pickedItem()] });
    tx.companyAsset.findUnique.mockResolvedValue({ id: 'asset-l36', assetCode: 'L-36', status: 'RESERVED', allocations: [] });

    await service.submit({ id: 'emp-1' }, 'form-1', confirmBody([{ itemId: 'i1', ok: true }]));

    expect(tx.assetAllocation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assetId: 'asset-l36', employeeId: 'emp-1', conditionAtIssue: 'Good', accessories: { charger: true } }) });
    expect(tx.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'asset-l36' }, data: { status: 'ALLOCATED' } });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ active: false, outcome: 'ASSIGNED', response: 'RECEIVED' }) });
    expect(tx.assetForm.updateMany.mock.calls[0][0].data.status).toBe('COMPLETED');
  });

  it('"Something is wrong" needs a reason and waits for HR, still held', async () => {
    const { tx, service } = setup();
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Sana', sentById: 'hr-1', items: [pickedItem()] });

    await expect(service.submit({ id: 'emp-1' }, 'form-1', confirmBody([{ itemId: 'i1', ok: false, remark: ' ' }]))).rejects.toThrow('Say what is wrong with L-36.');
    await service.submit({ id: 'emp-1' }, 'form-1', confirmBody([{ itemId: 'i1', ok: false, remark: 'Serial does not match' }]));

    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ response: 'NOT_RECEIVED', employeeRemark: 'Serial does not match', outcome: 'PENDING_REVIEW' }) });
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
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', status: 'SUBMITTED', recipientId: 'emp-1', recipientName: 'Sana', items: [
      pickedItem({ outcome: 'PENDING_REVIEW', response: 'NOT_RECEIVED', employeeRemark: 'Damaged screen' }),
    ] });

    await service.review({ id: 'hr-1' }, 'form-1', { items: [{ itemId: 'i1', decision: 'REJECT' }] });

    expect(tx.companyAsset.updateMany).toHaveBeenCalledWith({ where: { id: 'asset-l36', status: 'RESERVED' }, data: { status: 'AVAILABLE' } });
    expect(tx.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: expect.objectContaining({ active: false, outcome: 'REJECTED' }) });
  });
});

describe('Custom items HR types on the form', () => {
  const sendCustom = async (body: any, prepare: (tx: any) => void = () => undefined) => {
    const ctx = setup();
    const { tx, prisma } = ctx;
    prisma.user.findUnique.mockResolvedValue(HR);
    prisma.user.findMany.mockResolvedValue([RECIPIENT]);
    prisma.assetForm.findMany = jest.fn().mockResolvedValue([]);
    tx.assetForm.create.mockImplementation(async ({ data }: any) => ({ id: 'form-1', ...data, items: [] }));
    tx.companyAsset.findMany.mockResolvedValue([{ assetCode: 'OTH-04' }]);
    tx.companyAsset.updateMany.mockResolvedValue({ count: 1 });
    tx.companyAsset.create.mockImplementation(async ({ data }: any) => ({ id: 'asset-new', assetCode: data.assetCode }));
    tx.assetType = { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 'type-new' }), update: jest.fn(), findMany: jest.fn() } as any;
    prepare(tx);
    await ctx.service.send({ id: 'hr-1' }, { scope: 'MULTIPLE', recipientIds: ['emp-1'], ...body });
    return tx as any;
  };

  it('issue: registers the item with its own type and holds it for the person', async () => {
    const tx = await sendCustom({ purpose: 'ASSIGN', custom: { 'emp-1': [{ name: ' HDMI  cable ', serialNumber: 'SN-7' }] } });
    expect(tx.assetType.create.mock.calls[0][0].data).toEqual({ name: 'HDMI CABLE', isActive: true });
    expect(tx.companyAsset.create.mock.calls[0][0].data).toMatchObject({ assetCode: 'OTH-05', assetTypeId: 'type-new', brandModel: 'HDMI cable', serialNumber: 'SN-7', modelNumber: 'SN-7', status: 'AVAILABLE' });
    expect(tx.companyAsset.updateMany).toHaveBeenCalledWith({ where: { id: 'asset-new', status: 'AVAILABLE' }, data: { status: 'RESERVED' } });
    expect(tx.assetFormItem.create.mock.calls[0][0].data).toMatchObject({ assetId: 'asset-new', assetCode: 'OTH-05', assetTypeName: 'HDMI CABLE', serialNumber: 'SN-7', active: true, position: 1 });
    expect(tx.assetForm.create.mock.calls[0][0].data.scope).toBe('SINGLE');
  });

  it('issue: the serial number may be left out', async () => {
    const tx = await sendCustom({ purpose: 'ASSIGN', custom: { 'emp-1': [{ name: 'Pendrive' }] } });
    expect(tx.companyAsset.create.mock.calls[0][0].data.serialNumber).toBeNull();
  });

  it('return: goes on the form without touching the inventory', async () => {
    const tx = await sendCustom({ purpose: 'HANDOVER', custom: { 'emp-1': [{ name: 'HDMI cable', serialNumber: 'SN-7' }] } });
    expect(tx.companyAsset.create).not.toHaveBeenCalled();
    expect(tx.assetFormItem.create.mock.calls[0][0].data).toMatchObject({ assetId: null, unregistered: true, active: false, assetTypeName: 'HDMI CABLE', serialNumber: 'SN-7' });
  });

  it('refuses a missing name, a repeated serial number, one already in Apex, and someone not on the batch', async () => {
    const issue = (items: any[], prepare?: any, who = 'emp-1') => sendCustom({ purpose: 'ASSIGN', custom: { [who]: items } }, prepare);
    await expect(issue([{ name: ' ' }])).rejects.toThrow('Type the asset type');
    await expect(issue([{ name: 'A', serialNumber: 'x1' }, { name: 'B', serialNumber: 'X1' }])).rejects.toThrow('typed twice');
    await expect(issue([{ name: 'A', serialNumber: 'x1' }], (tx: any) => tx.companyAsset.findFirst.mockResolvedValue({ assetCode: 'L-12' }))).rejects.toThrow('already in Apex as L-12');
    await expect(issue([{ name: 'A' }], undefined, 'emp-9')).rejects.toThrow('not on this batch');
  });

  it('the employee\'s own "Other" item needs no serial number, unless it is an asset type Apex has', async () => {
    const submit = async (assetType: string) => {
      const { tx, service } = setup({ purpose: 'HANDOVER', items: [] });
      tx.companyAsset.findMany.mockResolvedValue([]);
      (tx.assetType as any).findMany = jest.fn().mockResolvedValue([{ name: 'Laptop' }]);
      await service.submit({ id: 'emp-1' }, 'form-1', { acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', items: [{ ...entry(), assetId: undefined, unregistered: true, custom: true, assetType, serialNumber: '' }] });
      return tx as any;
    };
    const tx = await submit('Pendrive');
    // HR's typed lines make way for what the employee sent back.
    expect(tx.assetFormItem.deleteMany).toHaveBeenCalledWith({ where: { formId: 'form-1', active: false, outcome: null } });
    expect(tx.assetFormItem.create.mock.calls[0][0].data).toMatchObject({ assetTypeName: 'PENDRIVE', response: 'HANDED_OVER', active: true });
    await expect(submit('laptop')).rejects.toThrow('serial number');
  });
});

describe('Return form: the assets HR ticked', () => {
  const HELD = { returned: false, userId: null, employeeId: 'emp-1', asset: asset({ status: 'ALLOCATED' }) };
  const send = async (body: any) => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    prisma.user.findMany.mockResolvedValue([RECIPIENT]);
    prisma.assetForm.findMany = jest.fn().mockResolvedValue([]);
    prisma.assetAllocation = { findMany: jest.fn().mockResolvedValue([HELD]) };
    tx.assetForm.create.mockImplementation(async ({ data }: any) => ({ id: 'form-1', ...data, items: [] }));
    await service.send({ id: 'hr-1' }, { scope: 'MULTIPLE', recipientIds: ['emp-1'], ...body });
    return tx as any;
  };

  it('go on the form with a custom item after them, and nothing moves yet', async () => {
    const tx = await send({ purpose: 'HANDOVER', returns: { 'emp-1': ['asset-l36'] }, custom: { 'emp-1': [{ name: 'HDMI cable' }] } });
    const [first, second] = tx.assetFormItem.create.mock.calls.map((call: any) => call[0].data);
    expect(first).toMatchObject({ assetId: 'asset-l36', assetCode: 'L-36', active: false, position: 1 });
    expect(second).toMatchObject({ assetId: null, assetTypeName: 'HDMI CABLE', position: 2 });
    expect(tx.companyAsset.updateMany).not.toHaveBeenCalled();
  });

  it('must be with that person now, and only on a return form', async () => {
    await expect(send({ purpose: 'HANDOVER', returns: { 'emp-1': ['asset-other'] } })).rejects.toThrow('no longer with that person');
    await expect(send({ purpose: 'ASSIGN', returns: { 'emp-1': ['asset-l36'] } })).rejects.toThrow('only on return forms');
  });

  it('cancelling the form leaves its assets alone', async () => {
    const { tx, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(HR);
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', status: 'SENT', purpose: 'HANDOVER', recipientId: 'emp-1', items: [{ id: 'i-1', assetId: 'asset-l36', active: false, priorAssetStatus: 'ALLOCATED' }] });
    await service.cancel({ id: 'hr-1' }, 'form-1', {});
    expect(tx.companyAsset.updateMany).not.toHaveBeenCalled();
  });

  it('a rental company typed by hand is accepted', async () => {
    const { tx, service } = setup({ purpose: 'HANDOVER', items: [] });
    tx.companyAsset.findMany.mockResolvedValue([asset({ status: 'ALLOCATED' })]);
    await service.submit({ id: 'emp-1' }, 'form-1', { acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', items: [entry({ ownership: 'RENTED', entityName: 'Rentex' })] });
    expect(tx.assetFormItem.create.mock.calls[0][0].data).toMatchObject({ ownership: 'RENTED', entityName: 'Rentex' });
  });
});
