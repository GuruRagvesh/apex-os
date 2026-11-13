import { BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, SalesCrmFileStorageKind } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { UploadsService } from '../../../platform/uploads/uploads.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { runIdempotently } from '../common/sales-crm-idempotent-run';
import { RequirementAccessPolicy } from '../requirements/requirement-access.policy';
import { isStorageContentRejection, verifyRequirementFile, type RequirementFileInput } from '../requirements/requirement-file.rules';
import { RequirementsService } from '../requirements/requirements.service';
import { UploadRequirementDocumentDto } from './dto/sourcing.dto';

const SCOPE = 'requirement-file-upload';

/** The metadata a person may see about a document. Never the storage key, the checksum's origin path or a delivery URL. */
export interface RequirementDocumentView {
  id: string;
  category: string;
  status: string;
  version: number;
  createdAt: Date;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKind: 'EXTERNAL_LINK' | 'STORED_FILE';
  /** The link target for an external link; always `null` for a stored file (it is read through the content route). */
  url: string | null;
  /** True when this person may read the content of this document (a stored file in a category they may see). */
  canDownload: boolean;
}

/**
 * Requirement files (WP-12 file slice): upload, list, authorised content and stored-file removal.
 *
 * Every operation resolves the parent requirement first (out of scope is 404) and decides authority from the person,
 * the requirement and the document category, never from a file or document id alone. Bytes are verified before the
 * object store is touched, the folder is derived from the requirement id, and the object is never left without its rows
 * or the rows without their object (see `upload` and `deleteStored` for the order and the clean-up).
 */
@Injectable()
export class RequirementFilesService {
  private readonly logger = new Logger(RequirementFilesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: RequirementAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly requirements: RequirementsService,
    private readonly idempotency: SalesCrmIdempotencyService,
    private readonly uploads: UploadsService,
  ) {}

  // ── list ───────────────────────────────────────────────────────────────────

  async list(id: string, actor: any): Promise<RequirementDocumentView[]> {
    const requirement = await this.requirements.findVisible(id, actor);
    const rows = await this.prisma.salesCrmRequirementDocument.findMany({ where: { requirementId: id }, orderBy: [{ category: 'asc' }, { version: 'desc' }], include: { file: true } });
    const eligible = await this.policy.isActiveSourcerInScope(actor, id);
    return rows.map((row: any) => this.view(row, requirement, actor, eligible));
  }

  // ── upload ─────────────────────────────────────────────────────────────────

  /**
   * Order: parent and authority, then the bytes (type, size, content, name, hash), then the replay check, then the object
   * store, then ONE transaction under the requirement row lock (next version, file row, document row, activity, audit).
   * If the transaction fails for any reason the stored object is removed; if the object store fails nothing is written.
   */
  async upload(id: string, dto: UploadRequirementDocumentDto, file: RequirementFileInput | undefined, actor: any): Promise<RequirementDocumentView> {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const verified = verifyRequirementFile(file, dto.declaredSize);
    const payload = { requirementId: id, actorId: actor.id, category: dto.category, sha256: verified.sha256, sizeBytes: verified.sizeBytes, mimeType: verified.mimeType, fileName: verified.fileName };
    const claimKey = dto.uploadRequestId ? `${SCOPE}:${actor.id}:${dto.uploadRequestId}` : undefined;

    // An exact replay answers from the first result without touching storage; a different file under the same key is 409.
    if (claimKey) {
      const claimed = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key: claimKey } });
      if (claimed) return this.replayOrConflict(claimed, payload, id, dto.uploadRequestId as string, requirement, actor);
    }

    const reference = await this.store(id, file as RequirementFileInput, verified.fileName);
    let used = false;
    let documentId: string;
    try {
      const result = await runIdempotently<{ documentId: string }>({ prisma: this.prisma, idempotency: this.idempotency, events: this.events }, {
        scope: SCOPE,
        actorId: actor.id,
        rawKey: dto.uploadRequestId,
        payload,
        replay: async () => this.findByRequestKey(id, dto.uploadRequestId as string),
        run: async (tx) => {
          used = true;
          await this.lock(tx, id);
          const last = await tx.salesCrmRequirementDocument.aggregate({ where: { requirementId: id, category: dto.category }, _max: { version: true } });
          const stored = await tx.salesCrmFile.create({
            data: { storageKind: SalesCrmFileStorageKind.CLOUDINARY_AUTHENTICATED, storageKey: reference, fileName: verified.fileName, mimeType: verified.mimeType, sizeBytes: BigInt(verified.sizeBytes), checksumSha256: verified.sha256, uploadedById: actor.id },
          });
          const document = await tx.salesCrmRequirementDocument.create({ data: { requirementId: id, fileId: stored.id, category: dto.category, status: 'UPLOADED', version: (last._max.version ?? 0) + 1 } });
          await tx.salesCrmRequirementActivity.create({
            data: { requirementId: id, activityType: 'UPDATED', comment: `Document uploaded: ${dto.category} version ${document.version}`, metadata: { documentId: document.id, ...(dto.uploadRequestId ? { uploadRequestId: dto.uploadRequestId } : {}) }, createdById: actor.id },
          });
          // Neither the object reference nor any delivery address is copied into the audit trail or the notification.
          const envelopes = await this.events.record(tx, {
            eventType: 'requirement.document_added', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Requirement document added', message: `A ${dto.category} file was added to a requirement`,
            actionUrl: `/sales-crm/requirements-sourcing/${id}`, metadata: { requirementId: id, documentId: document.id, category: dto.category, version: document.version, stored: true },
          });
          return { result: { documentId: document.id }, envelopes };
        },
      });
      documentId = result.documentId;
    } catch (error) {
      // Nothing committed this object: remove it. (If a row does reference it, the commit succeeded and the object stays.)
      if (!(await this.isReferenced(reference))) await this.discard(id, reference);
      throw error;
    }
    // Another request with the same key committed first: this request's object is surplus.
    if (!used) await this.discard(id, reference);
    return this.viewById(id, documentId, requirement, actor);
  }

  // ── content ────────────────────────────────────────────────────────────────

  /**
   * The bytes of a stored document. The requirement is resolved from the caller's scope first, the document must belong to
   * it, and the caller must be allowed to see that category right now; only then is the stored reference read. The
   * storage address is built inside the storage layer from the stored reference and never leaves the server.
   */
  async content(id: string, documentId: string, actor: any): Promise<{ buffer: Buffer; fileName: string; mimeType: string; sizeBytes: number }> {
    const requirement = await this.requirements.findVisible(id, actor);
    const document: any = await this.prisma.salesCrmRequirementDocument.findFirst({ where: { id: documentId, requirementId: id }, include: { file: true } });
    if (!document) throw new NotFoundException('Document not found');
    const eligible = await this.policy.isActiveSourcerInScope(actor, id);
    if (!this.policy.canViewDocumentCategory(actor, requirement, document.category, { uploadedById: document.file.uploadedById, eligible })) {
      throw new ForbiddenException({ code: 'SALES_CRM_ACTION_REQUIRED', message: 'You are not allowed to open this kind of document for this requirement.' });
    }
    if (document.file.storageKind !== SalesCrmFileStorageKind.CLOUDINARY_AUTHENTICATED) {
      throw new NotFoundException({ code: SALES_CRM_ERROR.STORED_FILE_MISSING, message: 'This document is a link and has no stored file.' });
    }
    const buffer = await this.read(document.file.storageKey);
    if (document.file.checksumSha256 && createHash('sha256').update(buffer).digest('hex') !== document.file.checksumSha256) {
      this.logger.error(`Stored file failed its integrity check (requirement ${id}, document ${documentId})`);
      throw new BadGatewayException({ code: SALES_CRM_ERROR.STORED_FILE_MISSING, message: 'The stored file could not be verified.' });
    }
    return { buffer, fileName: document.file.fileName, mimeType: document.file.mimeType, sizeBytes: buffer.length };
  }

  // ── removal of a stored file ───────────────────────────────────────────────

  /**
   * Removes a stored document. Link documents are refused here (and a stored file is refused by the link route), so the
   * two can never delete each other's targets. Order, inside one transaction under the row lock: delete the document row,
   * the file row, write the activity and the audit record, and LAST remove the object. If anything before the object
   * removal fails nothing changed; if the object removal fails the transaction rolls back and the document stays. The only
   * window left is a failed commit after a successful removal; a repeat of the same request heals it (removing an object
   * that is already gone counts as removed).
   */
  async deleteStored(id: string, documentId: string, actor: any): Promise<{ id: string; removed: true }> {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const document: any = await this.prisma.salesCrmRequirementDocument.findFirst({ where: { id: documentId, requirementId: id }, include: { file: true } });
    if (!document) throw new NotFoundException('Document not found');
    if (document.file.storageKind !== SalesCrmFileStorageKind.CLOUDINARY_AUTHENTICATED) {
      throw new BadRequestException('This document is a link; remove it with the link route.');
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const current = await tx.salesCrmRequirementDocument.findFirst({ where: { id: documentId, requirementId: id }, select: { id: true } });
      if (!current) return null; // a concurrent removal already finished: nothing left to do
      await tx.salesCrmRequirementDocument.delete({ where: { id: documentId } });
      const stillUsed = await tx.salesCrmRequirementDocument.count({ where: { fileId: document.file.id } });
      if (stillUsed === 0) await tx.salesCrmFile.delete({ where: { id: document.file.id } });
      await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'UPDATED', comment: `Document removed: ${document.category} version ${document.version}`, createdById: actor.id } });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.updated', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Requirement document removed', message: 'A stored document was removed from a requirement',
        metadata: { requirementId: id, documentId, category: document.category, stored: true },
      });
      if (stillUsed === 0) await this.removeObject(document.file.storageKey);
      return { envelopes };
    });
    if (outcome) this.events.deliverAfterCommit(outcome.envelopes);
    return { id: documentId, removed: true };
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private view(row: any, requirement: any, actor: any, eligible: boolean): RequirementDocumentView {
    const stored = row.file.storageKind === SalesCrmFileStorageKind.CLOUDINARY_AUTHENTICATED;
    return {
      id: row.id, category: row.category, status: row.status, version: row.version, createdAt: row.createdAt, fileName: row.file.fileName, mimeType: row.file.mimeType, sizeBytes: Number(row.file.sizeBytes),
      storageKind: stored ? 'STORED_FILE' : 'EXTERNAL_LINK', url: stored ? null : row.file.url ?? null, canDownload: stored && this.policy.canViewDocumentCategory(actor, requirement, row.category, { uploadedById: row.file.uploadedById, eligible }),
    };
  }

  private async viewById(requirementId: string, documentId: string, requirement: any, actor: any): Promise<RequirementDocumentView> {
    const row = await this.prisma.salesCrmRequirementDocument.findFirst({ where: { id: documentId, requirementId }, include: { file: true } });
    if (!row) throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'The result of the first request is unavailable.' });
    return this.view(row, requirement, actor, await this.policy.isActiveSourcerInScope(actor, requirementId));
  }

  private async replayOrConflict(claimed: { scope: string; responseHash: string }, payload: unknown, requirementId: string, uploadRequestId: string, requirement: any, actor: any) {
    if (claimed.scope !== SCOPE || claimed.responseHash !== this.idempotency.fingerprint(payload)) {
      throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This upload key was already used for a different file or category.' });
    }
    const first = await this.findByRequestKey(requirementId, uploadRequestId);
    if (!first) throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'The result of the first upload is unavailable.' });
    return this.viewById(requirementId, first.documentId, requirement, actor);
  }

  private async findByRequestKey(requirementId: string, uploadRequestId: string): Promise<{ documentId: string } | null> {
    const activity: any = await this.prisma.salesCrmRequirementActivity.findFirst({
      where: { requirementId, metadata: { path: ['uploadRequestId'], equals: uploadRequestId } },
      orderBy: { createdAt: 'asc' },
      select: { metadata: true },
    });
    const documentId = activity?.metadata?.documentId;
    return typeof documentId === 'string' ? { documentId } : null;
  }

  private async isReferenced(reference: string): Promise<boolean> {
    try {
      return (await this.prisma.salesCrmFile.count({ where: { storageKey: reference } })) > 0;
    } catch {
      return true; // when in doubt keep the object: a leftover object is recoverable, a document without its object is not
    }
  }

  private async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM "sales_requirements" WHERE id = ${id} FOR UPDATE`;
  }

  /** Stores the bytes under a folder derived from the requirement id. A storage failure is a controlled 503 and writes nothing. */
  private async store(requirementId: string, file: RequirementFileInput, fileName: string): Promise<string> {
    try {
      return await this.uploads.storeCrmFile(`apex/sales-crm/requirements/${requirementId}`, { originalname: fileName, mimetype: file.mimetype, size: file.size, buffer: file.buffer });
    } catch (error) {
      throw this.storageError(error, 'store', requirementId);
    }
  }

  private async read(reference: string): Promise<Buffer> {
    try {
      return await this.uploads.readCrmFile(reference);
    } catch (error) {
      throw this.storageError(error, 'read');
    }
  }

  private async removeObject(reference: string): Promise<void> {
    try {
      await this.uploads.discardCrmFile(reference);
    } catch (error) {
      throw this.storageError(error, 'remove');
    }
  }

  /** Removes an object whose rows were never committed. Never throws; a failure is logged with the requirement id (no bytes, no addresses). */
  private async discard(requirementId: string, reference: string): Promise<void> {
    try {
      await this.uploads.discardCrmFile(reference);
    } catch (error) {
      this.logger.error(`Could not remove an uncommitted requirement file for requirement ${requirementId} (${(error as Error)?.name ?? 'error'}); it needs manual clean-up`);
    }
  }

  private storageError(error: unknown, action: string, requirementId?: string): Error {
    // The store itself refused the file's content: the caller's file is at fault, so say so without provider detail.
    if (action === 'store' && isStorageContentRejection(error)) {
      return new BadRequestException({ code: SALES_CRM_ERROR.FILE_CONTENT_NOT_ALLOWED, message: 'The file could not be accepted. Check that it is a valid, uncorrupted PDF, Word, Excel, PNG or JPEG file.' });
    }
    if (error instanceof NotFoundException) return new NotFoundException({ code: SALES_CRM_ERROR.STORED_FILE_MISSING, message: 'The stored file is no longer available.' });
    if (error instanceof ServiceUnavailableException) return new ServiceUnavailableException({ code: SALES_CRM_ERROR.STORAGE_UNAVAILABLE, message: 'File storage is not available right now. Try again later.' });
    this.logger.error(`File storage ${action} failed${requirementId ? ` for requirement ${requirementId}` : ''} (${(error as Error)?.name ?? 'error'})`);
    return new ServiceUnavailableException({ code: SALES_CRM_ERROR.STORAGE_UNAVAILABLE, message: 'File storage is not available right now. Try again later.' });
  }
}
