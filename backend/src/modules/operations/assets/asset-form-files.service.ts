import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { safeStoredFileName, sniffImageOrPdf } from '../../../shared/storage/private-file.storage';
import { AssetFormFileStorage } from './asset-form-file.storage';
import { EMPLOYEE_PHOTO_MAX_BYTES, EMPLOYEE_PHOTO_TYPES, formFileRights, SIGNATURE_MAX_BYTES, SIGNATURE_TYPES, SIGNED_COPY_MAX_BYTES, SIGNED_COPY_MAX_COUNT, SIGNED_COPY_TYPES } from './asset-form-file-rules';
import { AssetFormsService } from './asset-forms.service';
import { AWAITING_SIGNATURE_STATUSES, isOpenForm } from './asset-form-statuses';

type UploadedFile = { buffer?: Buffer; originalname?: string; mimetype?: string; size?: number } | undefined;

/** Declared types that mean the same thing as the sniffed one. */
const SAME_TYPE: Record<string, string> = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg' };
const sha256Of = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');

/**
 * Signed copies of asset forms and HR's saved signature (schema proposal 2.1,
 * 2.2 and "File access"). Every check is made here from the stored form, never
 * from ids the client sends: the employee the form was sent to and HR/admin
 * (AssetFormsService.actor, the same check as the rest of asset forms) see the
 * files; they add signed copies while the form is not cancelled. HR/admin keep
 * one live saved signature each.
 *
 * Retention (owner decision): nothing here deletes a signature or a signed copy.
 * Storage keys and file bytes are never logged, and keys are never returned.
 */
@Injectable()
export class AssetFormFilesService {
  private readonly logger = new Logger(AssetFormFilesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly forms: AssetFormsService,
    private readonly storage: AssetFormFileStorage,
  ) {}

  // ── Signed copies ────────────────────────────────────────────────────────

  async addDocument(user: any, formId: string, file: UploadedFile) {
    const { actor, form } = await this.viewer(user, formId);
    if (!formFileRights(actor, form).canUpload) throw new ConflictException('This form was cancelled, so no signed copy can be added.');

    const mimeType = this.checkFile(file, SIGNED_COPY_MAX_BYTES, SIGNED_COPY_TYPES, {
      missing: 'Choose the signed form to upload.', tooLarge: 'Signed copies are limited to 10 MB.', wrongType: 'The signed copy must be a PDF or a JPEG, PNG or WebP image.',
    });
    const buffer = file!.buffer!;
    if ((await this.prisma.assetFormDocument.count({ where: { formId } })) >= SIGNED_COPY_MAX_COUNT) {
      throw new BadRequestException(`A form can have at most ${SIGNED_COPY_MAX_COUNT} signed copies.`);
    }
    const sha256 = sha256Of(buffer);
    if (await this.prisma.assetFormDocument.findUnique({ where: { formId_sha256: { formId, sha256 } } })) {
      throw new ConflictException('This signed copy is already on the form.');
    }

    // Stored under the employee, whoever uploads it, so the file follows the person's records.
    const storageKey = await this.storage.upload(form.recipientId, buffer, mimeType);
    const byRecipient = form.recipientId === actor.id;
    // A form waiting for a signature (SENT or PRINTED) now waits for HR to check the copy.
    const movesStatus = AWAITING_SIGNATURE_STATUSES.includes(form.status);
    let created: any;
    try {
      created = await this.prisma.$transaction(async (tx: any) => {
        const row = await tx.assetFormDocument.create({
          data: { formId, uploadedById: actor.id, fileName: safeStoredFileName(file!.originalname, mimeType, `signed-${form.formCode}`), mimeType, sizeBytes: buffer.length, sha256, storageKey },
        });
        // The employee signing on paper: recorded as UPLOADED_COPY unless they already signed another way.
        if (byRecipient) await tx.assetForm.updateMany({ where: { id: formId, signedAt: null }, data: { signatureMethod: 'UPLOADED_COPY', signedAt: new Date() } });
        // Claimed by status: if the employee submitted online meanwhile, the form keeps that status.
        const moved = movesStatus
          ? (await tx.assetForm.updateMany({ where: { id: formId, status: { in: [...AWAITING_SIGNATURE_STATUSES] } }, data: { status: 'SIGNED_COPY_RECEIVED' } })).count > 0
          : false;
        await tx.assetAuditEvent.create({ data: {
          actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: formId, action: 'SIGNED_COPY_ADDED',
          metadata: { documentId: row.id, formCode: form.formCode, mimeType, sizeBytes: row.sizeBytes, byRecipient, ...(moved && { statusFrom: form.status, statusTo: 'SIGNED_COPY_RECEIVED' }) },
        } });
        return row;
      });
    } catch (error: any) {
      await this.discard(storageKey, `asset form ${formId}`);
      if (error?.code === 'P2002') throw new ConflictException('This signed copy is already on the form.');
      throw error;
    }
    return this.documentView(created, await this.names([created.uploadedById]));
  }

  async listDocuments(user: any, formId: string) {
    await this.viewer(user, formId);
    const rows = await this.prisma.assetFormDocument.findMany({
      where: { formId }, orderBy: { createdAt: 'asc' },
      select: { id: true, fileName: true, mimeType: true, sizeBytes: true, uploadedById: true, createdAt: true },
    });
    const names = await this.names(rows.map((row: any) => row.uploadedById));
    return rows.map((row: any) => this.documentView(row, names));
  }

  /** The copy's bytes. A Cloudinary copy is fetched here, so no URL ever reaches the browser. */
  async readDocument(user: any, formId: string, documentId: string) {
    await this.viewer(user, formId);
    const row = await this.prisma.assetFormDocument.findFirst({ where: { id: documentId, formId } });
    if (!row) throw new NotFoundException('Signed copy not found.');
    return { content: await this.bytes(row.storageKey), fileName: row.fileName, mimeType: row.mimeType };
  }

  // ── The employee's photo (or older drawn signature) on a form ─────────────

  /**
   * The camera photo the employee takes while filling in the form, instead of a signature
   * (owner, 28 Dec 2026). Only the employee the form was sent to, while it is open. Taking
   * it again revokes the earlier one. Submitting the form then names the photo.
   */
  async addPhoto(user: any, formId: string, file: UploadedFile) {
    const { actor, form } = await this.viewer(user, formId);
    if (form.recipientId !== actor.id) throw new ForbiddenException('Only the employee this form was sent to can take the photo.');
    if (!isOpenForm(form.status)) throw new ConflictException('This form is already submitted or cancelled, so its photo cannot change.');
    const mimeType = this.checkFile(file, EMPLOYEE_PHOTO_MAX_BYTES, EMPLOYEE_PHOTO_TYPES, {
      missing: 'Take your photo first.', tooLarge: 'The photo is too large. Take it again.', wrongType: 'The photo could not be read. Take it again.',
    });
    const buffer = file!.buffer!;
    const storageKey = await this.storage.upload(actor.id, buffer, mimeType);
    try {
      const created = await this.prisma.$transaction(async (tx: any) => {
        // Checked again here: a submit in another tab locks the photo.
        const open = await tx.assetForm.updateMany({ where: { id: formId, status: form.status, submittedAt: null }, data: { updatedAt: new Date() } });
        if (!open.count) throw new ConflictException('This form changed while you took the photo. Refresh and check it.');
        await tx.assetSignature.updateMany({ where: { formId, ownerUserId: actor.id, kind: 'EMPLOYEE_FORM', revokedAt: null }, data: { revokedAt: new Date() } });
        const row = await tx.assetSignature.create({
          data: { ownerUserId: actor.id, kind: 'EMPLOYEE_FORM', formId, fileName: `photo-${form.formCode}.jpg`, mimeType, sizeBytes: buffer.length, sha256: sha256Of(buffer), storageKey },
        });
        await tx.assetAuditEvent.create({ data: {
          actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: formId, action: 'EMPLOYEE_PHOTO_TAKEN', metadata: { photoId: row.id, formCode: form.formCode, sizeBytes: row.sizeBytes },
        } });
        return row;
      });
      return this.signatureView(created);
    } catch (error) {
      await this.discard(storageKey, `asset form ${formId}`);
      throw error;
    }
  }


  async readFormSignature(user: any, formId: string, signatureId: string) {
    await this.viewer(user, formId);
    const row = await this.prisma.assetSignature.findFirst({ where: { id: signatureId, formId, kind: 'EMPLOYEE_FORM' } });
    if (!row) throw new NotFoundException('Signature not found.');
    return { content: await this.bytes(row.storageKey), fileName: row.fileName, mimeType: row.mimeType };
  }

  // ── HR / admin: their own saved signature ────────────────────────────────

  async mySignature(user: any) {
    const actor = await this.manager(user);
    const row = await this.liveSaved(actor.id);
    return row ? this.signatureView(row) : null;
  }

  async readMySignature(user: any) {
    const actor = await this.manager(user);
    const row = await this.liveSaved(actor.id);
    if (!row) throw new NotFoundException('You have no saved signature.');
    return { content: await this.bytes(row.storageKey), fileName: row.fileName, mimeType: row.mimeType };
  }

  /** Saves (or replaces) the caller's signature. The old one is revoked, never deleted. */
  async saveMySignature(user: any, file: UploadedFile) {
    const actor = await this.manager(user);
    const mimeType = this.checkFile(file, SIGNATURE_MAX_BYTES, SIGNATURE_TYPES, {
      missing: 'Draw or choose your signature first.', tooLarge: 'A signature picture is limited to 200 KB.', wrongType: 'The signature must be a PNG or JPEG picture.',
    });
    const buffer = file!.buffer!;
    const storageKey = await this.storage.upload(actor.id, buffer, mimeType);
    let created: any;
    try {
      created = await this.prisma.$transaction(async (tx: any) => {
        // Revoke first: a partial unique index allows one live saved signature per person.
        const revoked = await tx.assetSignature.updateMany({ where: { ownerUserId: actor.id, kind: 'ADMIN_SAVED', revokedAt: null }, data: { revokedAt: new Date() } });
        const row = await tx.assetSignature.create({
          data: { ownerUserId: actor.id, kind: 'ADMIN_SAVED', formId: null, fileName: `signature.${mimeType === 'image/png' ? 'png' : 'jpg'}`, mimeType, sizeBytes: buffer.length, sha256: sha256Of(buffer), storageKey },
        });
        await tx.assetAuditEvent.create({ data: {
          actorId: actor.id, actorName: actor.name, entityType: 'ASSET_SIGNATURE', entityId: row.id,
          action: revoked.count ? 'SAVED_SIGNATURE_REPLACED' : 'SAVED_SIGNATURE_ADDED', metadata: { mimeType, sizeBytes: row.sizeBytes, revoked: revoked.count },
        } });
        return row;
      });
    } catch (error: any) {
      await this.discard(storageKey, 'a saved signature');
      if (error?.code === 'P2002') throw new ConflictException('Your signature was just changed somewhere else. Refresh and try again.');
      throw error;
    }
    return this.signatureView(created);
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  /** The form's recipient or HR/admin; everyone else 403. */
  private async viewer(user: any, formId: string) {
    const actor = await this.forms.actor(user);
    const form = await this.prisma.assetForm.findUnique({ where: { id: formId }, select: { id: true, formCode: true, status: true, recipientId: true, signedAt: true } });
    if (!form) throw new NotFoundException('Asset form not found.');
    if (!formFileRights(actor, form).canView) throw new ForbiddenException('This asset form was sent to someone else.');
    return { actor, form };
  }

  private async manager(user: any) {
    const actor = await this.forms.actor(user);
    if (!actor.isManager) throw new ForbiddenException('Only HR and admins keep a saved signature.');
    return actor;
  }

  private liveSaved(userId: string) {
    return this.prisma.assetSignature.findFirst({ where: { ownerUserId: userId, kind: 'ADMIN_SAVED', revokedAt: null } });
  }

  /** Size and type by the file's own bytes; the declared type must agree. Returns the sniffed type. */
  private checkFile(file: UploadedFile, maxBytes: number, types: readonly string[], text: { missing: string; tooLarge: string; wrongType: string }) {
    if (!file?.buffer || file.buffer.length === 0) throw new BadRequestException(text.missing);
    if (file.buffer.length > maxBytes) throw new BadRequestException(text.tooLarge);
    const mimeType = sniffImageOrPdf(file.buffer);
    if (!mimeType || !types.includes(mimeType)) throw new BadRequestException(text.wrongType);
    const declared = String(file.mimetype ?? '').toLowerCase();
    if (declared && declared !== 'application/octet-stream' && (SAME_TYPE[declared] ?? declared) !== mimeType) {
      throw new BadRequestException('The file does not match its type. Choose it again.');
    }
    return mimeType;
  }

  private async bytes(storageKey: string): Promise<Buffer> {
    const stored = await this.storage.read(storageKey);
    if ('content' in stored) return stored.content;
    const response = await fetch(stored.url).catch(() => null);
    if (!response?.ok) throw new ServiceUnavailableException('The file could not be read from storage. Try again.');
    return Buffer.from(await response.arrayBuffer());
  }

  private async discard(storageKey: string, what: string) {
    // The row was not saved; a stored copy that cannot be removed now is only logged (never the key).
    await this.storage.remove(storageKey).catch(() => this.logger.warn(`A file uploaded for ${what} could not be removed after a failed save.`));
  }

  private async names(ids: string[]) {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return new Map<string, string>();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
    return new Map<string, string>(users.map((u: any) => [u.id, String(u.name ?? '').trim()]));
  }

  private documentView(row: any, names: Map<string, string>) {
    // Never the storage key or the hash.
    return { id: row.id, fileName: row.fileName, mimeType: row.mimeType, sizeBytes: row.sizeBytes, uploadedBy: names.get(row.uploadedById) || null, createdAt: row.createdAt };
  }

  private signatureView(row: any) {
    return { id: row.id, mimeType: row.mimeType, sizeBytes: row.sizeBytes, createdAt: row.createdAt };
  }
}
