/**
 * Asset form statuses PRINTED and SIGNED_COPY_RECEIVED (Block 7 item 4 follow-up).
 * Synthetic people and data only; Prisma and the private store are mocked, no database.
 */
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetFormsController } from './asset-forms.controller';
import { AssetFormsService } from './asset-forms.service';
import { AssetFormFilesService } from './asset-form-files.service';
import { reminderDue } from './asset-form-reminders';
import { ACTIVE_FORM_STATUSES, ASSET_FORM_STATUSES, OPEN_FORM_STATUSES } from './asset-form-statuses';

const HR = { id: 'hr-1', name: 'Hema Testname', email: 'hr@integration.invalid', isHR: true, isActive: true, role: { name: 'EMPLOYEE' } };
const EMPLOYEE = { id: 'emp-1', name: 'Asha Testname', isHR: false, isActive: true, role: { name: 'EMPLOYEE' } };
const DETAILS = { name: 'Asha Testname', employeeCode: 'EMP-001', department: 'Testing', designation: 'Analyst', manager: 'Mira Testname' };
const freeAsset = { id: 'asset-1', assetCode: 'L-1', brandModel: 'Test', specification: null, modelNumber: 'SER-1', ownership: 'OWNED', vendorName: null, status: 'AVAILABLE', chargerIncluded: false, assetType: { name: 'LAPTOP' }, allocations: [], formItems: [] };
const entry = { assetId: 'asset-1', brandModel: 'Test Laptop', serialNumber: 'SER-1', ownership: 'OWNED', entityName: 'Company', condition: 'Good', date: '2026-12-01', chargerIncluded: true };
const PDF = Buffer.from('%PDF-1.7 test');
const KEY = 'local-private:11111111-2222-3333-4444-555555555555.pdf:application%2Fpdf';

function formsSetup(form: any = {}) {
  const baseForm = { id: 'form-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', status: 'SENT', recipientId: 'emp-1', recipientName: 'Asha Testname', recipientEmail: 'asha@integration.invalid', recipientDepartment: 'Testing', sentById: 'hr-1', sentByName: 'Hema Testname', signedAt: null, items: [], ...form };
  const tx: any = {
    user: { findUnique: jest.fn().mockResolvedValue(HR), findMany: jest.fn().mockResolvedValue([HR]) },
    appSetting: { findUnique: jest.fn().mockResolvedValue({ value: { emails: ['hr@integration.invalid'] } }) },
    companyAsset: { findMany: jest.fn().mockResolvedValue([freeAsset]), update: jest.fn(), updateMany: jest.fn() },
    assetForm: { create: jest.fn(), findUnique: jest.fn().mockResolvedValue(baseForm), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetFormItem: { create: jest.fn(), update: jest.fn() },
    assetFormDocument: { findFirst: jest.fn().mockResolvedValue({ createdAt: new Date('2026-12-07T09:00:00Z') }) },
    assetAllocation: { create: jest.fn().mockResolvedValue({ id: 'alloc-1' }), update: jest.fn(), findFirst: jest.fn() },
    assetAuditEvent: { create: jest.fn() },
    assetSignature: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue({ id: 'photo-1' }) },
  };
  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue(HR), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    assetForm: { findUnique: jest.fn().mockResolvedValue(baseForm), findMany: jest.fn().mockResolvedValue([]), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetAuditEvent: { create: jest.fn() },
    assetSignature: { findMany: jest.fn().mockResolvedValue([]) },
    assetFormDocument: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((work: any) => work(tx)),
  };
  const email: any = { canSend: true, sendAssetForm: jest.fn().mockResolvedValue(true), sendAssetFormReminder: jest.fn().mockResolvedValue(true) };
  const notifications: any = { sendNotification: jest.fn().mockResolvedValue({}) };
  const config: any = { get: jest.fn((_key: string, fallback: string) => fallback) };
  return { tx, prisma, email, service: new AssetFormsService(prisma, email, notifications, config) };
}

describe('the status list', () => {
  it('has the two new statuses; open and active sets are subsets', () => {
    expect([...ASSET_FORM_STATUSES]).toEqual(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED', 'COMPLETED', 'CANCELLED']);
    for (const status of [...OPEN_FORM_STATUSES, ...ACTIVE_FORM_STATUSES]) expect(ASSET_FORM_STATUSES).toContain(status);
  });

  it('matches the CHECK constraint in the newest asset_forms status migration (additive: drop and re-add, nothing else)', () => {
    const root = join(__dirname, '../../../../prisma/migrations');
    const folder = readdirSync(root).filter((name) => name.endsWith('_asset_form_statuses')).sort().pop();
    expect(folder).toBeDefined();
    // No later migration may change the asset_forms constraints. (Later migrations
    // about other tables, e.g. meeting notes or attendance imports, are fine.)
    const newest = readdirSync(root)
      .filter((name) => /^\d{14}_/.test(name))
      .filter((name) => {
        try { return /asset_forms_(status|acknowledged)_check/.test(readFileSync(join(root, name, 'migration.sql'), 'utf8')); } catch { return false; }
      })
      .sort()
      .pop();
    expect(folder).toBe(newest);
    const sql = readFileSync(join(root, folder!, 'migration.sql'), 'utf8');
    const statuses = (name: string) => {
      const match = new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK \\(([^;]+)\\);`).exec(sql);
      return match ? [...match[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]) : null;
    };
    expect(statuses('asset_forms_status_check')).toEqual([...ASSET_FORM_STATUSES]);
    expect(statuses('asset_forms_acknowledged_check')).toEqual(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'CANCELLED']);
    const code = sql.replace(/--.*$/gm, '');
    expect(code).not.toMatch(/\b(UPDATE|DELETE|INSERT|DROP TABLE|DROP COLUMN|ALTER COLUMN|TRUNCATE)\b/i);
  });
});

describe('POST /asset-forms/:id/printed (markPrinted)', () => {
  it('HR marks a SENT form printed: claimed by status, audited', async () => {
    const { prisma, tx, service } = formsSetup();
    prisma.assetForm.findUnique.mockResolvedValueOnce({ id: 'form-1', formCode: 'AF-1', status: 'SENT' }).mockResolvedValueOnce({ id: 'form-1', status: 'PRINTED', items: [] });
    const out: any = await service.markPrinted({ id: 'hr-1' }, 'form-1');
    expect(tx.assetForm.updateMany).toHaveBeenCalledWith({ where: { id: 'form-1', status: 'SENT' }, data: { status: 'PRINTED' } });
    expect(tx.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ actorId: 'hr-1', entityType: 'ASSET_FORM', entityId: 'form-1', action: 'PRINTED' });
    expect(out.status).toBe('PRINTED');
  });

  it('marking an already printed form again changes nothing', async () => {
    const { prisma, tx, service } = formsSetup({ status: 'PRINTED' });
    await service.markPrinted({ id: 'hr-1' }, 'form-1');
    expect(tx.assetForm.updateMany).not.toHaveBeenCalled();
    expect(tx.assetAuditEvent.create).not.toHaveBeenCalled();
  });

  it('a non-HR user gets 403 and nothing changes', async () => {
    const { prisma, tx, service } = formsSetup();
    prisma.user.findUnique.mockResolvedValue(EMPLOYEE);
    await expect(service.markPrinted({ id: 'emp-1' }, 'form-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.assetForm.updateMany).not.toHaveBeenCalled();
  });

  it.each(['COMPLETED', 'CANCELLED', 'SUBMITTED', 'SIGNED_COPY_RECEIVED'])('a %s form gets 409', async (status) => {
    const { prisma, tx, service } = formsSetup({ status });
    await expect(service.markPrinted({ id: 'hr-1' }, 'form-1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.assetForm.updateMany).not.toHaveBeenCalled();
  });

  it('missing form 404; a form that changed meanwhile 409', async () => {
    const { prisma, tx, service } = formsSetup();
    prisma.assetForm.findUnique.mockResolvedValueOnce(null);
    await expect(service.markPrinted({ id: 'hr-1' }, 'nope')).rejects.toBeInstanceOf(NotFoundException);
    tx.assetForm.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.markPrinted({ id: 'hr-1' }, 'form-1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.assetAuditEvent.create).not.toHaveBeenCalled();
  });
});

describe('online submit, cancel and resend with the new statuses', () => {
  const submitBody = { acknowledged: true, signature: { method: 'PHOTO', photoId: 'photo-1' }, details: DETAILS, issuedById: 'hr-1', items: [entry] };

  it.each(['PRINTED', 'SIGNED_COPY_RECEIVED'])('the employee can still submit a %s form online; the claim uses that status', async (status) => {
    const { tx, service } = formsSetup({ status });
    await service.submit({ id: 'emp-1' }, 'form-1', submitBody);
    expect(tx.assetForm.updateMany.mock.calls[0][0].where).toEqual({ id: 'form-1', status });
    expect(tx.assetForm.updateMany.mock.calls[0][0].data).toMatchObject({ status: 'COMPLETED', acknowledgedAt: expect.any(Date) });
  });

  it('a completed form cannot be submitted again', async () => {
    const { tx, service } = formsSetup({ status: 'COMPLETED' });
    await expect(service.submit({ id: 'emp-1' }, 'form-1', submitBody)).rejects.toThrow('already submitted');
    expect(tx.assetForm.updateMany).not.toHaveBeenCalled();
  });

  it.each(['PRINTED', 'SIGNED_COPY_RECEIVED'])('HR can cancel a %s form', async (status) => {
    const { tx, service } = formsSetup({ status });
    tx.assetForm.findUnique.mockResolvedValue({ id: 'form-1', status, recipientId: 'emp-1', formCode: 'AF-1', items: [] });
    await service.cancel({ id: 'hr-1' }, 'form-1', { reason: 'Printed by mistake' });
    expect(tx.assetForm.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'form-1', status }, data: { status: 'CANCELLED' } });
  });

  it('a submitted form still cannot be cancelled', async () => {
    const { tx, service } = formsSetup({ status: 'SUBMITTED' });
    await expect(service.cancel({ id: 'hr-1' }, 'form-1', {})).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.assetForm.updateMany).not.toHaveBeenCalled();
  });

  it('HR can send a printed form again, but not once a signed copy is in', async () => {
    const printed = formsSetup({ status: 'PRINTED' });
    await printed.service.resend({ id: 'hr-1' }, 'form-1');
    expect(printed.email.sendAssetForm).toHaveBeenCalled();
    const signed = formsSetup({ status: 'SIGNED_COPY_RECEIVED' });
    await expect(signed.service.resend({ id: 'hr-1' }, 'form-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(signed.email.sendAssetForm).not.toHaveBeenCalled();
  });

  it('the employee gets the pre-fill on a printed form (they may still fill it in online)', async () => {
    const { prisma, service } = formsSetup({ status: 'PRINTED' });
    prisma.user.findUnique.mockResolvedValueOnce(EMPLOYEE).mockResolvedValue({ name: 'Asha Testname', employeeId: null, designation: null, reportingManager: null, department: null, organizationReportsTo: [] });
    const out: any = await service.detail({ id: 'emp-1' }, 'form-1');
    expect(out.prefill).not.toBeNull();
  });
});

describe('reminders stop once a form is printed or a signed copy is in', () => {
  const ist = (local: string) => new Date(`${local}+05:30`);
  it.each(['PRINTED', 'SIGNED_COPY_RECEIVED'])('%s: no "fill in your form" reminder', (status) => {
    expect(reminderDue({ status, sentAt: ist('2026-11-16T15:00:00'), emailSentAt: null, lastReminderAt: null, reminderCount: 0 }, ist('2026-11-20T10:00:00'))).toBe(false);
  });
  it('the daily job only reads SENT forms', async () => {
    const { prisma, service } = formsSetup();
    await service.sendDueReminders(new Date('2026-12-08T04:30:00Z'));
    expect(prisma.assetForm.findMany.mock.calls[0][0].where).toMatchObject({ status: 'SENT' });
  });
});

describe('HR completes a form from its signed copy (POST /asset-forms/:id/verify)', () => {
  it('SIGNED_COPY_RECEIVED → COMPLETED: acknowledged when it was signed, verified by HR, audited', async () => {
    const signedAt = new Date('2026-12-06T08:00:00Z');
    const { tx, service } = formsSetup({ status: 'SIGNED_COPY_RECEIVED', signedAt });
    await service.verify({ id: 'hr-1' }, 'form-1', { adminRemark: 'Signatures checked' });
    expect(tx.assetForm.updateMany).toHaveBeenCalledWith({
      where: { id: 'form-1', status: 'SIGNED_COPY_RECEIVED' },
      data: { status: 'COMPLETED', acknowledgedAt: signedAt, verifiedAt: expect.any(Date), verifiedById: 'hr-1', verifiedByName: 'Hema Testname', adminRemark: 'Signatures checked' },
    });
    expect(tx.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ action: 'VERIFIED', entityId: 'form-1', metadata: { adminRemark: 'Signatures checked', signedCopy: true } });
  });

  it('a copy HR uploaded (no signedAt): acknowledged when the first copy arrived', async () => {
    const { tx, service } = formsSetup({ purpose: 'HANDOVER', status: 'SIGNED_COPY_RECEIVED' });
    await service.verify({ id: 'hr-1' }, 'form-1', {});
    expect(tx.assetFormDocument.findFirst).toHaveBeenCalledWith({ where: { formId: 'form-1' }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
    expect(tx.assetForm.updateMany.mock.calls[0][0].data.acknowledgedAt).toEqual(new Date('2026-12-07T09:00:00Z'));
  });

  it('no signed copy on record, or assets still waiting in Apex: 409, nothing changes', async () => {
    const noCopy = formsSetup({ status: 'SIGNED_COPY_RECEIVED' });
    noCopy.tx.assetFormDocument.findFirst.mockResolvedValue(null);
    await expect(noCopy.service.verify({ id: 'hr-1' }, 'form-1', {})).rejects.toBeInstanceOf(ConflictException);
    expect(noCopy.tx.assetForm.updateMany).not.toHaveBeenCalled();
    const picked = formsSetup({ status: 'SIGNED_COPY_RECEIVED', items: [{ id: 'i1', active: true, assetCode: 'L-1' }] });
    await expect(picked.service.verify({ id: 'hr-1' }, 'form-1', {})).rejects.toThrow('confirm them online');
    expect(picked.tx.assetForm.updateMany).not.toHaveBeenCalled();
  });

  it('a non-HR user gets 403; a PRINTED form without a copy cannot be completed', async () => {
    const { prisma, tx, service } = formsSetup({ status: 'SIGNED_COPY_RECEIVED' });
    prisma.user.findUnique.mockResolvedValue(EMPLOYEE);
    await expect(service.verify({ id: 'emp-1' }, 'form-1', {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.assetForm.updateMany).not.toHaveBeenCalled();
    const printed = formsSetup({ status: 'PRINTED' });
    await expect(printed.service.verify({ id: 'hr-1' }, 'form-1', {})).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('uploading a signed copy moves SENT / PRINTED to SIGNED_COPY_RECEIVED', () => {
  function filesSetup(status: string) {
    const prisma: any = {
      assetForm: { findUnique: jest.fn().mockResolvedValue({ id: 'form-1', formCode: 'AF-1', status, recipientId: 'emp-1', signedAt: null }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      assetFormDocument: {
        count: jest.fn().mockResolvedValue(0), findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }: any) => Promise.resolve({ ...data, id: 'doc-1', createdAt: new Date('2026-12-08T05:00:00Z') })),
      },
      assetAuditEvent: { create: jest.fn() },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    prisma.$transaction = jest.fn((work: any) => work(prisma));
    const people: Record<string, any> = { 'emp-1': { id: 'emp-1', name: 'Asha Testname', isManager: false }, 'hr-1': { id: 'hr-1', name: 'Hema Testname', isManager: true } };
    const forms: any = { actor: jest.fn((user: any) => Promise.resolve(people[user.id])) };
    const storage: any = { upload: jest.fn().mockResolvedValue(KEY), remove: jest.fn() };
    return { prisma, service: new AssetFormFilesService(prisma, forms, storage) };
  }
  const upload = { buffer: PDF, originalname: 'signed.pdf', mimetype: 'application/pdf', size: PDF.length };
  const statusMove = (prisma: any) => prisma.assetForm.updateMany.mock.calls.find((call: any) => call[0].data.status);

  it.each([['SENT', 'emp-1'], ['PRINTED', 'emp-1'], ['PRINTED', 'hr-1']])('%s, uploaded by %s → SIGNED_COPY_RECEIVED (claimed by status, in the audit)', async (status, uploader) => {
    const { prisma, service } = filesSetup(status);
    await service.addDocument({ id: uploader }, 'form-1', upload);
    expect(statusMove(prisma)[0]).toEqual({ where: { id: 'form-1', status: { in: ['SENT', 'PRINTED'] } }, data: { status: 'SIGNED_COPY_RECEIVED' } });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data.metadata).toMatchObject({ statusFrom: status, statusTo: 'SIGNED_COPY_RECEIVED' });
  });

  it.each(['SUBMITTED', 'COMPLETED', 'SIGNED_COPY_RECEIVED'])('a copy added to a %s form keeps its status', async (status) => {
    const { prisma, service } = filesSetup(status);
    await service.addDocument({ id: 'hr-1' }, 'form-1', upload);
    expect(statusMove(prisma)).toBeUndefined();
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data.metadata.statusTo).toBeUndefined();
  });
});

describe('AssetFormsController: the printed route', () => {
  it('is POST :id/printed under the class-level JwtAuthGuard and goes through the service', async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AssetFormsController)).toEqual([JwtAuthGuard]);
    const handler = (AssetFormsController.prototype as any).markPrinted;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(':id/printed');
    const forms: any = { markPrinted: jest.fn().mockResolvedValue({ id: 'form-1', status: 'PRINTED' }) };
    await new AssetFormsController(forms, {} as any).markPrinted(HR, 'form-1');
    expect(forms.markPrinted).toHaveBeenCalledWith(HR, 'form-1');
  });
});
