import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { PrivateFileStorage, safeStoredFileName, sniffImageOrPdf } from '../../../shared/storage/private-file.storage';
import { ASSET_PHOTO_MAX_BYTES, ASSET_PHOTO_MAX_COUNT, ASSET_PHOTO_TYPES, canReportDamage, photoDeletable, photoRights } from './asset-request-photo-rules';
import { AssetTicketsService } from './asset-tickets.service';

/** The shared private store, in its own Cloudinary folder. Never base64, never a public URL. */
@Injectable()
export class AssetRequestPhotoStorage extends PrivateFileStorage {
  constructor(config: ConfigService) {
    super(config, {
      folder: 'apex/assets/requests',
      unconfiguredMessage: 'Photo storage is not configured, so the photo was not added. The request itself is unaffected.',
    });
  }
}

type UploadedFile = { buffer?: Buffer; originalname?: string; mimetype?: string; size?: number } | undefined;

const DAMAGE_NOTE_MAX = 500;

/** Declared types that mean the same thing as the sniffed one. */
const SAME_TYPE: Record<string, string> = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg' };

/**
 * Photos on asset requests (schema proposal 2.3). Every check is made here from
 * the stored request, never from ids the client sends: the requester and HR (the
 * asset-ticket deciders) add while the request is open; they and admins view;
 * only the uploader removes, while the request is open. The storage key and the
 * file bytes are never logged, and the key is never returned.
 */
@Injectable()
export class AssetRequestPhotosService {
  private readonly logger = new Logger(AssetRequestPhotosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tickets: AssetTicketsService,
    private readonly storage: AssetRequestPhotoStorage,
  ) {}

  /** Office supplies already received: a note (and a photo, if there is one to take) goes on the ticket, and HR is told. */
  async reportDamage(user: any, requestId: string, file: UploadedFile, note: unknown) {
    const request = await this.request(requestId);
    if (!user?.id || request.employeeId !== user.id) throw new ForbiddenException('Only the person who raised this request can report damage.');
    if (!canReportDamage(user.id, request)) throw new ConflictException('You can report damage on office supplies once you have received them.');
    const text = String(note ?? '').trim().replace(/\s+/g, ' ');
    if (!text) throw new BadRequestException('Say what is damaged.');
    if (text.length > DAMAGE_NOTE_MAX) throw new BadRequestException(`The note can be at most ${DAMAGE_NOTE_MAX} characters.`);
    const photo = file ? await this.add(user, requestId, file, text) : null;
    const reportId = photo?.id ?? await this.damageNote(user, request, text);
    await this.tickets.tellHr(request, user, { title: 'reported damage on request', message: text, key: `asset-ticket-damage:${reportId}`, warning: true });
    return photo ?? { reported: true };
  }

  /** Not everything damaged can be shown in a photo (a pen that does not write), so the note alone is enough. */
  private async damageNote(user: any, request: any, damage: string): Promise<string> {
    return this.prisma.$transaction(async (tx: any) => {
      await tx.comment.create({ data: { ticketId: request.ticketId!, authorId: user.id, content: `Damaged: ${damage}` } });
      const event = await tx.assetAuditEvent.create({ data: {
        actorId: user.id, actorName: user.name ?? null, entityType: 'REQUEST', entityId: request.id, action: 'DAMAGE_REPORTED', metadata: { damage, requestCode: request.requestCode },
      } });
      return event.id;
    });
  }

  /** `damage`: set only by reportDamage, which has already checked who and when. */
  async add(user: any, requestId: string, file: UploadedFile, damage?: string) {
    const request = await this.request(requestId);
    const rights = photoRights(user?.id, request, await this.tickets.canDecide(user));
    if (!rights.canView) throw new ForbiddenException('Only the person who raised this request or HR can add photos.');
    if (!rights.canAdd && !damage) throw new ConflictException('This request is closed, so photos can no longer be added.');

    if (!file?.buffer || file.buffer.length === 0) throw new BadRequestException('Choose a photo to upload.');
    if (file.buffer.length > ASSET_PHOTO_MAX_BYTES) throw new BadRequestException('Photos are limited to 5 MB each.');
    const mimeType = sniffImageOrPdf(file.buffer);
    if (!mimeType || !(ASSET_PHOTO_TYPES as readonly string[]).includes(mimeType)) throw new BadRequestException('Photos must be JPEG, PNG or WebP images.');
    const declared = String(file.mimetype ?? '').toLowerCase();
    if (declared && (SAME_TYPE[declared] ?? declared) !== mimeType) throw new BadRequestException('The file does not match its type. Choose a JPEG, PNG or WebP photo.');

    if ((await this.prisma.assetRequestAttachment.count({ where: { requestId } })) >= ASSET_PHOTO_MAX_COUNT) {
      throw new BadRequestException(`A request can have at most ${ASSET_PHOTO_MAX_COUNT} photos.`);
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const duplicate = await this.prisma.assetRequestAttachment.findUnique({ where: { requestId_sha256: { requestId, sha256 } } });
    if (duplicate) throw new ConflictException('This photo is already on the request.');

    // Stored under the requester, whoever uploads it, so the file follows the person's records.
    const storageKey = await this.storage.upload(request.employeeId ?? user.id, file.buffer, mimeType);
    let created: any;
    try {
      created = await this.prisma.$transaction(async (tx: any) => {
        // Claims the request row while it is still open: this locks it, so two uploads at
        // once are counted one after the other and a sixth photo cannot slip in.
        const claimed = await tx.assetRequest.updateMany({
          // An undecided request has an empty decision, which a plain "not REJECTED" never matches in SQL.
          where: damage ? { id: requestId, cancelledAt: null, handedOverAt: { not: null } } : { id: requestId, cancelledAt: null, OR: [{ decision: null }, { decision: { not: 'REJECTED' } }], status: { notIn: ['CANCELLED', 'COMPLETED', 'REJECTED', 'CLOSED', 'FULFILLED'] } },
          data: { updatedAt: new Date() },
        });
        if (!claimed.count) throw new ConflictException('This request has just closed, so the photo was not added.');
        if ((await tx.assetRequestAttachment.count({ where: { requestId } })) >= ASSET_PHOTO_MAX_COUNT) {
          throw new BadRequestException(`A request can have at most ${ASSET_PHOTO_MAX_COUNT} photos.`);
        }
        const row = await tx.assetRequestAttachment.create({
          data: { requestId, uploadedById: user.id, fileName: safeStoredFileName(file.originalname, mimeType, 'photo'), mimeType, sizeBytes: file.buffer!.length, sha256, storageKey },
        });
        await tx.assetAuditEvent.create({ data: {
          actorId: user.id, actorName: user.name ?? null, entityType: 'REQUEST', entityId: requestId, action: 'PHOTO_ADDED',
          metadata: { ...(damage && { damage }), attachmentId: row.id, requestCode: request.requestCode, mimeType, sizeBytes: row.sizeBytes },
        } });
        if (damage) await tx.comment.create({ data: { ticketId: request.ticketId!, authorId: user.id, content: `Damaged: ${damage}` } });
        return row;
      });
    } catch (error: any) {
      // The file is already stored. Remove it again so no unreferenced copy is left behind;
      // if that also fails the copy is orphaned (as with leave evidence) and only a log line says so.
      await this.storage.remove(storageKey).catch(() => this.logger.warn(`An uploaded photo for asset request ${requestId} could not be removed after a failed save.`));
      if (error?.code === 'P2002') throw new ConflictException('This photo is already on the request.');
      throw error;
    }
    const names = await this.names([created.uploadedById]);
    return this.view(created, names);
  }

  async list(user: any, requestId: string) {
    const request = await this.request(requestId);
    await this.assertViewer(user, request);
    const rows = await this.prisma.assetRequestAttachment.findMany({
      where: { requestId }, orderBy: { createdAt: 'asc' },
      select: { id: true, fileName: true, mimeType: true, sizeBytes: true, uploadedById: true, createdAt: true },
    });
    const names = await this.names(rows.map((row: any) => row.uploadedById));
    return rows.map((row: any) => ({ ...this.view(row, names), canDelete: photoDeletable(user?.id, request, row.uploadedById) }));
  }

  /** The photo's bytes. A Cloudinary copy is fetched here, so no URL ever reaches the browser. */
  async read(user: any, requestId: string, attachmentId: string) {
    const request = await this.request(requestId);
    await this.assertViewer(user, request);
    const row = await this.prisma.assetRequestAttachment.findFirst({ where: { id: attachmentId, requestId } });
    if (!row) throw new NotFoundException('Photo not found.');
    const stored = await this.storage.read(row.storageKey);
    const content = 'content' in stored ? stored.content : await this.fetchSigned(stored.url);
    return { content, fileName: row.fileName, mimeType: row.mimeType };
  }

  async remove(user: any, requestId: string, attachmentId: string) {
    const request = await this.request(requestId);
    const row = await this.prisma.assetRequestAttachment.findFirst({ where: { id: attachmentId, requestId } });
    if (!row) throw new NotFoundException('Photo not found.');
    if (row.uploadedById !== user?.id) throw new ForbiddenException('Only the person who added this photo can remove it.');
    if (!photoDeletable(user?.id, request, row.uploadedById)) throw new ConflictException('This request is finished, so its photos stay.');
    await this.prisma.$transaction(async (tx: any) => {
      await tx.assetRequestAttachment.delete({ where: { id: row.id } });
      await tx.assetAuditEvent.create({ data: {
        actorId: user.id, actorName: user.name ?? null, entityType: 'REQUEST', entityId: requestId, action: 'PHOTO_REMOVED',
        metadata: { attachmentId: row.id, requestCode: request.requestCode, mimeType: row.mimeType, sizeBytes: row.sizeBytes },
      } });
    });
    // The row is gone; a stored copy that cannot be deleted now is only logged (never the key).
    await this.storage.remove(row.storageKey).catch(() => this.logger.warn(`A removed photo of asset request ${requestId} could not be deleted from storage.`));
    return { id: row.id, removed: true };
  }

  /** For the ticket panel: may this person see / add photos here. */
  async rights(user: any, request: any) {
    return photoRights(user?.id, request, await this.tickets.canDecide(user));
  }

  private async request(requestId: string) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset request not found.');
    return request;
  }

  private async assertViewer(user: any, request: any) {
    if (!photoRights(user?.id, request, await this.tickets.canDecide(user)).canView) {
      throw new ForbiddenException('Only the person who raised this request, HR and admins can see its photos.');
    }
  }

  private async names(ids: string[]) {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return new Map<string, string>();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
    return new Map<string, string>(users.map((u: any) => [u.id, String(u.name ?? '').trim()]));
  }

  private view(row: any, names: Map<string, string>) {
    // Never the storage key or the hash.
    return { id: row.id, fileName: row.fileName, mimeType: row.mimeType, sizeBytes: row.sizeBytes, uploadedBy: names.get(row.uploadedById) || null, createdAt: row.createdAt };
  }

  private async fetchSigned(url: string): Promise<Buffer> {
    const response = await fetch(url).catch(() => null);
    if (!response?.ok) throw new ServiceUnavailableException('The photo could not be read from storage. Try again.');
    return Buffer.from(await response.arrayBuffer());
  }
}
