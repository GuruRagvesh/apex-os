/**
 * Asset forms: signatures, signed copies and batches (Block 7 item 4).
 * Synthetic people and data only. Prisma, the private store and the forms
 * service's actor lookup are mocked; no database.
 */
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, RequestMethod, ServiceUnavailableException } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { createHash } from 'crypto';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetFormsService } from './asset-forms.service';
import { AssetFormsController } from './asset-forms.controller';
import { AssetFormFilesService } from './asset-form-files.service';
import { formFileRights } from './asset-form-file-rules';

const HR = { id: 'hr-1', name: 'Hema Testname', email: 'hr@integration.invalid', isHR: true, isActive: true, role: { name: 'EMPLOYEE' } };
const EMPLOYEE = { id: 'emp-1', name: 'Asha Testname', isHR: false, isActive: true, role: { name: 'EMPLOYEE' } };
const OTHER = { id: 'oth-1', name: 'Ravi Testname', isHR: false, isActive: true, role: { name: 'EMPLOYEE' } };
const DETAILS = { name: 'Asha Testname', employeeCode: 'EMP-001', department: 'Testing', designation: 'Analyst', manager: 'Mira Testname' };

const PNG = (n = 1) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([n, 0, 0, 0])]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const PDF = Buffer.from('%PDF-1.7 test');
const dataUrl = (buffer: Buffer) => `data:image/png;base64,${buffer.toString('base64')}`;
const KEY = 'local-private:11111111-2222-3333-4444-555555555555.png:image%2Fpng';
const sha = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');

const entry = { assetId: 'asset-1', brandModel: 'Test Laptop', serialNumber: 'SER-1', ownership: 'OWNED', entityName: 'Company', condition: 'Good', date: '2026-12-01', chargerIncluded: true };
const freeAsset = { id: 'asset-1', assetCode: 'L-1', brandModel: 'Test', specification: null, modelNumber: 'SER-1', ownership: 'OWNED', vendorName: null, status: 'AVAILABLE', chargerIncluded: false, assetType: { name: 'LAPTOP' }, allocations: [], formItems: [] };

function formsSetup(form: any = {}) {
  const baseForm = { id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Asha Testname', recipientDepartment: 'Testing', sentById: 'hr-1', items: [], ...form };
  const tx: any = {
    user: { findUnique: jest.fn().mockResolvedValue(HR), findMany: jest.fn().mockResolvedValue([HR]) },
    appSetting: { findUnique: jest.fn().mockResolvedValue({ value: { emails: ['hr@integration.invalid'] } }) },
    companyAsset: { findMany: jest.fn().mockResolvedValue([freeAsset]), update: jest.fn(), updateMany: jest.fn() },
    assetForm: { create: jest.fn(), findUnique: jest.fn().mockResolvedValue(baseForm), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetFormItem: { create: jest.fn(), update: jest.fn() },
    assetAllocation: { create: jest.fn().mockResolvedValue({ id: 'alloc-1' }), update: jest.fn() },
    assetAuditEvent: { create: jest.fn() },
    assetSignature: { findFirst: jest.fn().mockResolvedValue({ id: 'photo-1' }), create: jest.fn().mockResolvedValue({ id: 'sig-1' }), deleteMany: jest.fn(), delete: jest.fn() },
    assetFormDocument: { deleteMany: jest.fn(), delete: jest.fn() },
  };
  const prisma: any = {
    user: { findUnique: jest.fn(), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    assetForm: { findUnique: jest.fn().mockResolvedValue(baseForm), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    assetSignature: { findMany: jest.fn().mockResolvedValue([]) },
    assetFormDocument: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((work: any) => work(tx)),
  };
  const email: any = { sendAssetForm: jest.fn().mockResolvedValue(true) };
  const notifications: any = { sendNotification: jest.fn().mockResolvedValue({}) };
  const config: any = { get: jest.fn((_key: string, fallback: string) => fallback) };
  const service = new AssetFormsService(prisma, email, notifications, config);
  return { tx, prisma, service };
}

const submitBody = (overrides: any = {}) => ({ acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', items: [entry], ...overrides });
const formUpdate = (tx: any) => tx.assetForm.updateMany.mock.calls[0][0].data;

describe('rules', () => {
  it('file rights by recipient or HR', () => {
    expect(formFileRights({ id: 'emp-1', isManager: false }, { recipientId: 'emp-1', status: 'SENT' })).toEqual({ canView: true, canUpload: true });
    expect(formFileRights({ id: 'oth-1', isManager: false }, { recipientId: 'emp-1', status: 'SENT' })).toEqual({ canView: false, canUpload: false });
    expect(formFileRights({ id: 'hr-1', isManager: true }, { recipientId: 'emp-1', status: 'CANCELLED' })).toEqual({ canView: true, canUpload: false });
  });
});

describe('AssetFormsService.submit with the employee photo', () => {
  it('needs a photo: nothing, and every older way to sign, is refused before anything is read', async () => {
    const { prisma, service } = formsSetup();
    for (const signature of [undefined, null, 'PHOTO', { method: 'PHOTO' }, { method: 'TICK_BOX' }, { method: 'TYPED', typedName: 'Asha Testname' }, { method: 'DRAWN', image: dataUrl(PNG()) }, { method: 'UPLOADED_COPY', photoId: 'p' }, { method: 'PHOTO', photoId: 'photo-1', storageKey: 'x' }]) {
      await expect(service.submit({ id: 'emp-1' }, 'form-1', submitBody({ signature }))).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('records PHOTO with signedAt; the photo must be this employee\'s latest on this form', async () => {
    const { tx, service } = formsSetup();
    await service.submit({ id: 'emp-1' }, 'form-1', submitBody());
    expect(tx.assetSignature.findFirst).toHaveBeenCalledWith({ where: { id: 'photo-1', formId: 'form-1', ownerUserId: 'emp-1', kind: 'EMPLOYEE_FORM', mimeType: { in: ['image/jpeg'] }, revokedAt: null }, select: { id: true } });
    expect(formUpdate(tx)).toMatchObject({ signatureMethod: 'PHOTO', signedAt: expect.any(Date) });
    expect(JSON.stringify(tx.assetAuditEvent.create.mock.calls)).not.toContain('local-private');
  });

  it('a photo from another form, person or an earlier take is refused and nothing moves', async () => {
    const { tx, service } = formsSetup();
    tx.assetSignature.findFirst.mockResolvedValue(null);
    await expect(service.submit({ id: 'emp-1' }, 'form-1', submitBody())).rejects.toThrow('Take your photo again');
    expect(tx.assetForm.updateMany).not.toHaveBeenCalled();
    expect(tx.assetAllocation.create).not.toHaveBeenCalled();
  });

  it('someone else cannot submit it', async () => {
    const { service } = formsSetup();
    await expect(service.submit({ id: 'oth-1' }, 'form-1', submitBody())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('cancelling a form keeps its signatures and signed copies (retention)', async () => {
    const { tx, prisma, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValue(HR);
    await service.cancel({ id: 'hr-1' }, 'form-1', { reason: 'Sent by mistake' });
    for (const fn of [tx.assetSignature.deleteMany, tx.assetSignature.delete, tx.assetFormDocument.deleteMany, tx.assetFormDocument.delete]) expect(fn).not.toHaveBeenCalled();
  });
});

describe('AssetFormsService batch send and batch filter', () => {
  const RECIPIENT = (id: string, name: string) => ({ id, name, email: `${id}@integration.invalid`, employeeId: null, designation: null, reportingManager: null, isActive: true, isSystemAccount: false, department: { name: 'Testing' } });

  it('several people at once: one form each, all with the same batchId', async () => {
    const { tx, prisma, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValueOnce(HR);
    prisma.user.findMany.mockResolvedValueOnce([RECIPIENT('emp-1', 'Asha Testname'), RECIPIENT('emp-2', 'Ravi Testname')]);
    tx.assetForm.create.mockImplementation(({ data }: any) => Promise.resolve({ ...data, id: `form-${data.recipientId}`, items: [] }));
    prisma.assetForm.findMany.mockResolvedValue([{ id: 'form-emp-1' }, { id: 'form-emp-2' }]);

    const out: any = await service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientIds: ['emp-1', 'emp-2'] });

    expect(tx.assetForm.create).toHaveBeenCalledTimes(2);
    const batchIds = tx.assetForm.create.mock.calls.map((call: any) => call[0].data.batchId);
    expect(batchIds[0]).toMatch(/^AFB-\d{8}-[0-9A-F]{6}$/);
    expect(batchIds[1]).toBe(batchIds[0]);
    expect(out.batchId).toBe(batchIds[0]);
    expect(out.forms).toHaveLength(2);
  });

  it('a batch cannot carry ticket picks, refuses duplicates, and checks every person before creating any form', async () => {
    const { tx, prisma, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValue(HR);
    await expect(service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientIds: ['emp-1', 'emp-2'], assetRequestId: 'req-1' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientIds: ['emp-1', 'emp-1'] })).rejects.toThrow('twice');
    prisma.user.findMany.mockResolvedValueOnce([RECIPIENT('emp-1', 'Asha Testname')]);
    await expect(service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientIds: ['emp-1', 'gone-1'] })).rejects.toThrow('not an active Apex user');
    expect(tx.assetForm.create).not.toHaveBeenCalled();
  });

  it('New asset forms: issuance forms filled from spare stock hold each asset for its person', async () => {
    const { tx, prisma, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValueOnce(HR);
    prisma.user.findMany.mockResolvedValueOnce([RECIPIENT('emp-1', 'Asha Testname'), RECIPIENT('emp-2', 'Ravi Testname')]);
    prisma.companyAsset = { findMany: jest.fn().mockResolvedValue([freeAsset, { ...freeAsset, id: 'asset-2', assetCode: 'L-2' }]) };
    tx.assetForm.create.mockImplementation(({ data }: any) => Promise.resolve({ ...data, id: `form-${data.recipientId}`, items: [] }));
    tx.companyAsset.updateMany.mockResolvedValue({ count: 1 });
    prisma.assetForm.findMany.mockResolvedValue([{ id: 'form-emp-1' }, { id: 'form-emp-2' }]);

    await service.send({ id: 'hr-1' }, { purpose: 'ASSIGN', scope: 'MULTIPLE', recipientIds: ['emp-1', 'emp-2'], picks: { 'emp-1': ['asset-1'] } });

    expect(tx.companyAsset.updateMany).toHaveBeenCalledWith({ where: { id: 'asset-1', status: 'AVAILABLE' }, data: { status: 'RESERVED' } });
    expect(tx.assetFormItem.create).toHaveBeenCalledTimes(1);
    expect(tx.assetFormItem.create.mock.calls[0][0].data).toMatchObject({ formId: 'form-emp-1', assetId: 'asset-1', assetCode: 'L-1', conditionAtIssue: 'Good' });
    const scopes = tx.assetForm.create.mock.calls.map((call: any) => [call[0].data.recipientId, call[0].data.scope]);
    expect(scopes).toEqual([['emp-1', 'SINGLE'], ['emp-2', 'MULTIPLE']]);
  });

  it('picks: issuance forms only, people in the batch only, never an asset twice, and only while still spare', async () => {
    const { tx, prisma, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValue(HR);
    const send = (body: any) => service.send({ id: 'hr-1' }, { scope: 'MULTIPLE', recipientIds: ['emp-1', 'emp-2'], ...body });
    await expect(send({ purpose: 'HANDOVER', picks: { 'emp-1': ['asset-1'] } })).rejects.toThrow('only on issuance forms');
    await expect(send({ purpose: 'ASSIGN', picks: { 'emp-9': ['asset-1'] } })).rejects.toThrow('not on this batch');
    await expect(send({ purpose: 'ASSIGN', picks: { 'emp-1': ['asset-1'], 'emp-2': ['asset-1'] } })).rejects.toThrow('twice');
    prisma.companyAsset = { findMany: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ assetCode: 'L-1' }]) };
    await expect(send({ purpose: 'ASSIGN', picks: { 'emp-1': ['asset-1'] } })).rejects.toThrow('L-1 is no longer spare');
    expect(tx.assetForm.create).not.toHaveBeenCalled();
  });

  it('an employee cannot batch-send', async () => {
    const { prisma, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValue(EMPLOYEE);
    await expect(service.send({ id: 'emp-1' }, { purpose: 'ASSIGN', scope: 'SINGLE', recipientIds: ['emp-1', 'emp-2'] })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('HR\'s list filters by batch', async () => {
    const { prisma, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValue(HR);
    await service.list({ id: 'hr-1' }, { batchId: 'AFB-20261208-ABC123' });
    expect(prisma.assetForm.findMany.mock.calls[0][0].where).toEqual({ batchId: 'AFB-20261208-ABC123' });
    await service.list({ id: 'hr-1' });
    expect(prisma.assetForm.findMany.mock.calls[1][0].where).toBeUndefined();
  });
});

describe('AssetFormsService.detail: signatures and signed copies', () => {
  it('lists them without storage keys or hashes', async () => {
    const { prisma, service } = formsSetup({ status: 'COMPLETED', signatureMethod: 'DRAWN' });
    prisma.user.findUnique.mockResolvedValue(HR);
    prisma.assetSignature.findMany.mockResolvedValue([{ id: 'sig-1', kind: 'EMPLOYEE_FORM', mimeType: 'image/png', sizeBytes: 12, createdAt: new Date('2026-12-08T05:00:00Z') }]);
    prisma.assetFormDocument.findMany.mockResolvedValue([{ id: 'doc-1', fileName: 'signed.pdf', mimeType: 'application/pdf', sizeBytes: 10, uploadedById: 'emp-1', createdAt: new Date('2026-12-08T06:00:00Z') }]);
    prisma.user.findMany.mockResolvedValue([{ id: 'emp-1', name: 'Asha Testname' }]);

    const out: any = await service.detail({ id: 'hr-1' }, 'form-1');

    const sigSelect = prisma.assetSignature.findMany.mock.calls[0][0];
    expect(sigSelect.where).toEqual({ formId: 'form-1', kind: 'EMPLOYEE_FORM', revokedAt: null });
    expect(sigSelect.select.storageKey).toBeUndefined();
    expect(prisma.assetFormDocument.findMany.mock.calls[0][0].select.storageKey).toBeUndefined();
    expect(out.signatures).toEqual([{ id: 'sig-1', kind: 'EMPLOYEE_FORM', mimeType: 'image/png', sizeBytes: 12, createdAt: new Date('2026-12-08T05:00:00Z') }]);
    expect(out.documents).toEqual([{ id: 'doc-1', fileName: 'signed.pdf', mimeType: 'application/pdf', sizeBytes: 10, uploadedBy: 'Asha Testname', createdAt: new Date('2026-12-08T06:00:00Z') }]);
    expect(JSON.stringify(out)).not.toContain('storageKey');
  });

  it('a return carries no earlier photo, and says when it is for a repair', async () => {
    const { prisma, service } = formsSetup({ purpose: 'HANDOVER', assetRequestId: 'req-1', items: [{ assetId: 'a1' }] });
    prisma.user.findUnique.mockResolvedValue(HR);
    prisma.assetRequest = { findUnique: jest.fn().mockResolvedValue({ requestType: 'ASSET_REPAIR', requestedItems: [{ assetId: 'a1', problem: 'Screen cracked' }] }) };
    const out: any = await service.detail({ id: 'hr-1' }, 'form-1');
    expect(out).not.toHaveProperty('issuePhotos');
    expect(out.forRepair).toBe(true);
    expect(out.asked).toEqual([{ assetId: 'a1', condition: 'Damaged', remark: 'Screen cracked' }]);
    prisma.assetRequest.findUnique.mockResolvedValue({ requestType: 'ASSET_RETURN', requestedItems: [{ assetId: 'a1', condition: 'GOOD' }, { assetId: 'a2', condition: 'DAMAGED', note: 'Scratch' }] });
    expect(await service.detail({ id: 'hr-1' }, 'form-1')).toMatchObject({ forRepair: false, asked: [{ assetId: 'a1', condition: 'Good', remark: null }, { assetId: 'a2', condition: 'Damaged', remark: 'Scratch' }] });
  });
});

// ── AssetFormFilesService ──────────────────────────────────────────────────

function filesSetup(form: any = {}) {
  const baseForm = { id: 'form-1', formCode: 'AF-1', status: 'SENT', recipientId: 'emp-1', signedAt: null, ...form };
  const prisma: any = {
    assetForm: { findUnique: jest.fn().mockResolvedValue(baseForm), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetFormDocument: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(({ data }: any) => Promise.resolve({ ...data, id: 'doc-1', createdAt: new Date('2026-12-08T05:00:00Z') })),
    },
    assetSignature: {
      findFirst: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn(({ data }: any) => Promise.resolve({ ...data, id: 'sig-new', createdAt: new Date('2026-12-08T05:00:00Z'), revokedAt: null })),
    },
    assetAuditEvent: { create: jest.fn().mockResolvedValue({}) },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'emp-1', name: 'Asha Testname' }]) },
  };
  prisma.$transaction = jest.fn((work: any) => work(prisma));
  const people: Record<string, any> = { 'emp-1': EMPLOYEE, 'hr-1': HR, 'oth-1': OTHER };
  const forms: any = { actor: jest.fn((user: any) => {
    const row = people[user?.id];
    if (!row) return Promise.reject(new ForbiddenException('Your account cannot use asset forms.'));
    return Promise.resolve({ id: row.id, name: row.name, isManager: row.isHR });
  }) };
  const storage: any = { upload: jest.fn().mockResolvedValue(KEY), read: jest.fn().mockResolvedValue({ content: PDF }), remove: jest.fn().mockResolvedValue(undefined) };
  return { prisma, storage, forms, service: new AssetFormFilesService(prisma, forms, storage) };
}
const upload = (buffer: Buffer, extra: Record<string, unknown> = {}) => ({ buffer, originalname: 'signed-form.pdf', mimetype: 'application/pdf', size: buffer.length, ...extra });

describe('AssetFormFilesService: signed copies', () => {
  it('the employee uploads a signed copy of their own form: private store, row, UPLOADED_COPY when not yet signed, audit; no key back', async () => {
    const { prisma, storage, service } = filesSetup();
    const out = await service.addDocument(EMPLOYEE, 'form-1', upload(PDF));

    expect(storage.upload).toHaveBeenCalledWith('emp-1', PDF, 'application/pdf');
    expect(prisma.assetFormDocument.create.mock.calls[0][0].data).toMatchObject({ formId: 'form-1', uploadedById: 'emp-1', fileName: 'signed-form.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, sha256: sha(PDF), storageKey: KEY });
    expect(prisma.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', signedAt: null }, data: { signatureMethod: 'UPLOADED_COPY', signedAt: expect.any(Date) } });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ actorId: 'emp-1', entityType: 'ASSET_FORM', entityId: 'form-1', action: 'SIGNED_COPY_ADDED' });
    expect(JSON.stringify(prisma.assetAuditEvent.create.mock.calls)).not.toContain('local-private');
    expect(out).toEqual({ id: 'doc-1', fileName: 'signed-form.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, uploadedBy: 'Asha Testname', createdAt: new Date('2026-12-08T05:00:00Z') });
  });

  it('HR may upload one too; that does not change how the employee signed', async () => {
    const { prisma, storage, service } = filesSetup();
    await service.addDocument(HR, 'form-1', upload(JPEG, { originalname: 'scan.jpg', mimetype: 'image/jpeg' }));
    expect(storage.upload).toHaveBeenCalledWith('emp-1', JPEG, 'image/jpeg');
    // Only the status moves (SENT -> SIGNED_COPY_RECEIVED); the signature method is left alone.
    expect(prisma.assetForm.updateMany.mock.calls.map((call: any) => call[0].data)).toEqual([{ status: 'SIGNED_COPY_RECEIVED' }]);
  });

  it('someone else\'s form: 403; missing form: 404; cancelled form: 409', async () => {
    const { service, storage } = filesSetup();
    await expect(service.addDocument(OTHER, 'form-1', upload(PDF))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.addDocument({}, 'form-1', upload(PDF))).rejects.toBeInstanceOf(ForbiddenException);
    const missing = filesSetup();
    missing.prisma.assetForm.findUnique.mockResolvedValue(null);
    await expect(missing.service.addDocument(EMPLOYEE, 'nope', upload(PDF))).rejects.toBeInstanceOf(NotFoundException);
    const cancelled = filesSetup({ status: 'CANCELLED' });
    await expect(cancelled.service.addDocument(EMPLOYEE, 'form-1', upload(PDF))).rejects.toBeInstanceOf(ConflictException);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('checks the file: present, at most 10 MB, PDF or image by its bytes, matching its declared type, not a duplicate', async () => {
    const { prisma, service, storage } = filesSetup();
    await expect(service.addDocument(EMPLOYEE, 'form-1', undefined)).rejects.toThrow('Choose');
    await expect(service.addDocument(EMPLOYEE, 'form-1', upload(Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)])))).rejects.toThrow('10 MB');
    await expect(service.addDocument(EMPLOYEE, 'form-1', upload(Buffer.from('MZ fake exe'), { originalname: 'x.pdf' }))).rejects.toThrow('PDF');
    await expect(service.addDocument(EMPLOYEE, 'form-1', upload(PDF, { mimetype: 'image/png' }))).rejects.toThrow('does not match');
    prisma.assetFormDocument.findUnique.mockResolvedValueOnce({ id: 'doc-0' });
    await expect(service.addDocument(EMPLOYEE, 'form-1', upload(PDF))).rejects.toBeInstanceOf(ConflictException);
    prisma.assetFormDocument.count.mockResolvedValueOnce(10);
    await expect(service.addDocument(EMPLOYEE, 'form-1', upload(PDF))).rejects.toThrow('at most 10');
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('a duplicate that slips in at the same moment is a 409 and the stored copy is removed', async () => {
    const { prisma, storage, service } = filesSetup();
    prisma.assetFormDocument.create.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(service.addDocument(EMPLOYEE, 'form-1', upload(PDF))).rejects.toBeInstanceOf(ConflictException);
    expect(storage.remove).toHaveBeenCalledWith(KEY);
  });

  it('list and download: the recipient and HR only; a document of another form is not found', async () => {
    const { prisma, service } = filesSetup();
    await service.listDocuments(EMPLOYEE, 'form-1');
    expect(prisma.assetFormDocument.findMany.mock.calls[0][0]).toMatchObject({ where: { formId: 'form-1' } });
    expect(prisma.assetFormDocument.findMany.mock.calls[0][0].select.storageKey).toBeUndefined();
    await expect(service.listDocuments(OTHER, 'form-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.readDocument(OTHER, 'form-1', 'doc-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.readDocument(HR, 'form-1', 'doc-9')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.assetFormDocument.findFirst).toHaveBeenLastCalledWith({ where: { id: 'doc-9', formId: 'form-1' } });
    prisma.assetFormDocument.findFirst.mockResolvedValueOnce({ id: 'doc-1', formId: 'form-1', fileName: 'signed-form.pdf', mimeType: 'application/pdf', storageKey: KEY });
    expect(await service.readDocument(HR, 'form-1', 'doc-1')).toEqual({ content: PDF, fileName: 'signed-form.pdf', mimeType: 'application/pdf' });
  });
});

describe('AssetFormFilesService.addPhoto', () => {
  const setup = (form: any = {}, moved = 1) => {
    const out = filesSetup(form);
    const tx: any = {
      assetForm: { updateMany: jest.fn().mockResolvedValue({ count: moved }) },
      assetSignature: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn().mockResolvedValue({ id: 'photo-2', mimeType: 'image/jpeg', sizeBytes: JPEG.length, createdAt: new Date(0), storageKey: KEY }) },
      assetAuditEvent: { create: jest.fn() },
    };
    out.prisma.$transaction = jest.fn((work: any) => work(tx));
    return { ...out, tx };
  };
  const photo = (buffer: Buffer = JPEG) => upload(buffer, { mimetype: 'image/jpeg', originalname: 'me.jpg' });

  it('stores it privately, revokes the earlier take, and never returns the key', async () => {
    const { tx, storage, service } = setup();
    const out = await service.addPhoto(EMPLOYEE, 'form-1', photo());
    expect(storage.upload).toHaveBeenCalledWith('emp-1', JPEG, 'image/jpeg');
    expect(tx.assetSignature.updateMany).toHaveBeenCalledWith({ where: { formId: 'form-1', ownerUserId: 'emp-1', kind: 'EMPLOYEE_FORM', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(tx.assetSignature.create.mock.calls[0][0].data).toMatchObject({ ownerUserId: 'emp-1', kind: 'EMPLOYEE_FORM', formId: 'form-1', mimeType: 'image/jpeg', sha256: sha(JPEG) });
    expect(out).toEqual({ id: 'photo-2', mimeType: 'image/jpeg', sizeBytes: JPEG.length, createdAt: new Date(0) });
  });

  it('only the employee, not HR or anyone else, and only a JPEG', async () => {
    const { storage, service } = setup();
    await expect(service.addPhoto(HR, 'form-1', photo())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.addPhoto(OTHER, 'form-1', photo())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.addPhoto(EMPLOYEE, 'form-1', photo(PDF))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.addPhoto(EMPLOYEE, 'form-1', undefined)).rejects.toThrow('Take your photo first.');
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('a submitted form keeps its photo; one submitted meanwhile removes the new file again', async () => {
    await expect(setup({ status: 'COMPLETED' }).service.addPhoto(EMPLOYEE, 'form-1', photo())).rejects.toBeInstanceOf(ConflictException);
    const { storage, service } = setup({}, 0);
    await expect(service.addPhoto(EMPLOYEE, 'form-1', photo())).rejects.toBeInstanceOf(ConflictException);
    expect(storage.remove).toHaveBeenCalledWith(KEY);
  });
});

describe('AssetFormFilesService: the employee\'s photo or signature on a form', () => {
  it('the recipient and HR read it; others 403; only this form\'s EMPLOYEE_FORM signature', async () => {
    const { prisma, storage, service } = filesSetup();
    storage.read.mockResolvedValue({ content: PNG() });
    prisma.assetSignature.findFirst.mockResolvedValueOnce({ id: 'sig-1', fileName: 'signature-AF-1.png', mimeType: 'image/png', storageKey: KEY });
    expect(await service.readFormSignature(EMPLOYEE, 'form-1', 'sig-1')).toEqual({ content: PNG(), fileName: 'signature-AF-1.png', mimeType: 'image/png' });
    expect(prisma.assetSignature.findFirst).toHaveBeenLastCalledWith({ where: { id: 'sig-1', formId: 'form-1', kind: 'EMPLOYEE_FORM' } });
    await expect(service.readFormSignature(HR, 'form-1', 'sig-2')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.readFormSignature(OTHER, 'form-1', 'sig-1')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('AssetFormFilesService: HR\'s saved signature', () => {
  it('only HR and admins have one', async () => {
    const { service } = filesSetup();
    await expect(service.mySignature(EMPLOYEE)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.saveMySignature(EMPLOYEE, upload(PNG(), { mimetype: 'image/png', originalname: 's.png' }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.readMySignature(EMPLOYEE)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('saving revokes the live one first (history kept, nothing deleted), then stores the new one', async () => {
    const { prisma, storage, service } = filesSetup();
    const out = await service.saveMySignature(HR, upload(PNG(), { mimetype: 'image/png', originalname: 's.png' }));
    expect(storage.upload).toHaveBeenCalledWith('hr-1', PNG(), 'image/png');
    expect(prisma.assetSignature.updateMany).toHaveBeenCalledWith({ where: { ownerUserId: 'hr-1', kind: 'ADMIN_SAVED', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(prisma.assetSignature.updateMany.mock.invocationCallOrder[0]).toBeLessThan(prisma.assetSignature.create.mock.invocationCallOrder[0]);
    expect(prisma.assetSignature.create.mock.calls[0][0].data).toMatchObject({ ownerUserId: 'hr-1', kind: 'ADMIN_SAVED', formId: null, mimeType: 'image/png', sha256: sha(PNG()), storageKey: KEY });
    expect(out).toEqual({ id: 'sig-new', mimeType: 'image/png', sizeBytes: PNG().length, createdAt: new Date('2026-12-08T05:00:00Z') });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ entityType: 'ASSET_SIGNATURE', action: 'SAVED_SIGNATURE_REPLACED' });
  });

  it('an image only, 200 KB at most; a failed save removes the stored file', async () => {
    const { prisma, storage, service } = filesSetup();
    await expect(service.saveMySignature(HR, upload(PDF))).rejects.toThrow('PNG or JPEG');
    await expect(service.saveMySignature(HR, upload(Buffer.concat([PNG(), Buffer.alloc(201 * 1024)]), { mimetype: 'image/png' }))).rejects.toThrow('200 KB');
    prisma.assetSignature.create.mockRejectedValueOnce(new Error('db down'));
    await expect(service.saveMySignature(HR, upload(PNG(), { mimetype: 'image/png' }))).rejects.toThrow('db down');
    expect(storage.remove).toHaveBeenCalledWith(KEY);
  });

  describe('uploading a picture instead of drawing (same PUT, same revoke-old rule)', () => {
    const GIF = Buffer.from('GIF89a\x01\x00\x01\x00', 'binary');

    it('an uploaded PNG: the old one is revoked (not deleted), the new one is live', async () => {
      const { prisma, storage, service } = filesSetup();
      const out = await service.saveMySignature(HR, upload(PNG(7), { mimetype: 'image/png', originalname: 'my-signature.png' }));
      expect(prisma.assetSignature.updateMany).toHaveBeenCalledWith({ where: { ownerUserId: 'hr-1', kind: 'ADMIN_SAVED', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
      expect(prisma.assetSignature.create.mock.calls[0][0].data).toMatchObject({ kind: 'ADMIN_SAVED', fileName: 'signature.png', mimeType: 'image/png', sha256: sha(PNG(7)) });
      expect(prisma.assetSignature.create.mock.calls[0][0].data.revokedAt).toBeUndefined();
      expect(storage.upload).toHaveBeenCalledWith('hr-1', PNG(7), 'image/png');
      expect(out).toMatchObject({ id: 'sig-new', mimeType: 'image/png' });
    });

    it('an uploaded JPEG is accepted (also when declared image/jpg) and stored as .jpg', async () => {
      const { prisma, service } = filesSetup();
      prisma.assetSignature.updateMany.mockResolvedValue({ count: 0 });
      await service.saveMySignature(HR, upload(JPEG, { mimetype: 'image/jpg', originalname: 'sig.jpg' }));
      expect(prisma.assetSignature.create.mock.calls[0][0].data).toMatchObject({ fileName: 'signature.jpg', mimeType: 'image/jpeg' });
      expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ action: 'SAVED_SIGNATURE_ADDED' });
    });

    it('refuses a GIF, a fake PNG (text named .png) and anything over 200 KB, before storing', async () => {
      const { prisma, storage, service } = filesSetup();
      await expect(service.saveMySignature(HR, upload(GIF, { mimetype: 'image/gif', originalname: 's.gif' }))).rejects.toThrow('PNG or JPEG');
      await expect(service.saveMySignature(HR, upload(Buffer.from('not really a png'), { mimetype: 'image/png', originalname: 's.png' }))).rejects.toThrow('PNG or JPEG');
      await expect(service.saveMySignature(HR, upload(JPEG, { mimetype: 'image/png', originalname: 's.png' }))).rejects.toThrow('does not match');
      await expect(service.saveMySignature(HR, upload(Buffer.concat([JPEG, Buffer.alloc(200 * 1024)]), { mimetype: 'image/jpeg' }))).rejects.toThrow('200 KB');
      expect(storage.upload).not.toHaveBeenCalled();
      expect(prisma.assetSignature.updateMany).not.toHaveBeenCalled();
    });

    it('a non-HR user uploading a picture gets 403 and nothing is stored', async () => {
      const { prisma, storage, service } = filesSetup();
      await expect(service.saveMySignature(EMPLOYEE, upload(JPEG, { mimetype: 'image/jpeg' }))).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.saveMySignature(OTHER, upload(PNG(), { mimetype: 'image/png' }))).rejects.toBeInstanceOf(ForbiddenException);
      expect(storage.upload).not.toHaveBeenCalled();
      expect(prisma.assetSignature.updateMany).not.toHaveBeenCalled();
    });
  });

  it('reads only the caller\'s own live signature', async () => {
    const { prisma, storage, service } = filesSetup();
    expect(await service.mySignature(HR)).toBeNull();
    expect(prisma.assetSignature.findFirst).toHaveBeenLastCalledWith({ where: { ownerUserId: 'hr-1', kind: 'ADMIN_SAVED', revokedAt: null } });
    await expect(service.readMySignature(HR)).rejects.toBeInstanceOf(NotFoundException);
    prisma.assetSignature.findFirst.mockResolvedValue({ id: 'sig-a', ownerUserId: 'hr-1', fileName: 'signature.png', mimeType: 'image/png', sizeBytes: 12, createdAt: new Date('2026-12-08T05:00:00Z'), storageKey: KEY });
    storage.read.mockResolvedValue({ content: PNG() });
    expect(await service.mySignature(HR)).toEqual({ id: 'sig-a', mimeType: 'image/png', sizeBytes: 12, createdAt: new Date('2026-12-08T05:00:00Z') });
    expect((await service.readMySignature(HR)).content.equals(PNG())).toBe(true);
  });
});

describe('AssetFormsController', () => {
  it('every route needs a signed-in user (class-level JwtAuthGuard), and no route deletes a signature or signed copy', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AssetFormsController)).toEqual([JwtAuthGuard]);
    const methods = Object.getOwnPropertyNames(AssetFormsController.prototype).filter((name) => name !== 'constructor');
    for (const name of methods) expect(Reflect.getMetadata(METHOD_METADATA, (AssetFormsController.prototype as any)[name])).not.toBe(RequestMethod.DELETE);
  });

  it('file downloads are no-store, nosniff and an attachment with a safe name', async () => {
    const headers: Record<string, string> = {};
    const res: any = { setHeader: (k: string, v: string) => { headers[k] = v; }, send: jest.fn() };
    const files: any = { readDocument: jest.fn().mockResolvedValue({ content: PDF, fileName: 'signed\r\nform.pdf', mimeType: 'application/pdf' }) };
    await new AssetFormsController({} as any, files).downloadDocument(EMPLOYEE, 'form-1', 'doc-1', res);
    expect(files.readDocument).toHaveBeenCalledWith(EMPLOYEE, 'form-1', 'doc-1');
    expect(headers['Cache-Control']).toBe('no-store');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Content-Type']).toBe('application/pdf');
    expect(headers['Content-Disposition']).not.toMatch(/[\r\n]/);
    expect(res.send).toHaveBeenCalledWith(PDF);
  });
});
