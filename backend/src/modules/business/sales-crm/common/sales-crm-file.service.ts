import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { createHash } from 'crypto';
import { SalesCrmFileStorageKind } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { UploadsService } from '../../../platform/uploads/uploads.service';
import { SALES_CRM_ERROR } from './sales-crm-errors';
import { SalesCrmStoredFileInput } from './sales-crm-common.types';

const DOCUMENT_MIME = new Set(['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','image/png','image/jpeg','text/plain']);
const VOICE_MIME = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg']);
export type SalesCrmFileArea = 'requirements' | 'trainers' | 'imports' | 'followups';

@Injectable()
export class SalesCrmFileService {
  constructor(private readonly prisma: PrismaService, private readonly uploads: UploadsService) {}

  async store(area: SalesCrmFileArea, ownerId: string, file: SalesCrmStoredFileInput, uploadedById: string) {
    this.validate(area, ownerId, file);
    const safeName = this.safeFileName(file.originalname);
    const reference = await this.uploads.storeCrmFile(`apex/sales-crm/${area}/${ownerId}`, { ...file, originalname: safeName });
    try {
      return await this.prisma.salesCrmFile.create({ data: { storageKind: SalesCrmFileStorageKind.CLOUDINARY_AUTHENTICATED, storageKey: reference, fileName: safeName, mimeType: file.mimetype, sizeBytes: BigInt(file.size), checksumSha256: createHash('sha256').update(file.buffer).digest('hex'), uploadedById } });
    } catch (error) {
      await this.uploads.discardStoredFile(reference).catch(() => undefined);
      throw error;
    }
  }

  async registerExternalLink(url: string, fileName: string, mimeType: string, uploadedById: string) {
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new BadRequestException({ code: SALES_CRM_ERROR.EXTERNAL_LINK_INVALID, message: 'A valid HTTP or HTTPS file URL is required.' }); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new BadRequestException({ code: SALES_CRM_ERROR.EXTERNAL_LINK_INVALID, message: 'A valid HTTP or HTTPS file URL is required.' });
    return this.prisma.salesCrmFile.create({ data: { storageKind: SalesCrmFileStorageKind.EXTERNAL_LINK, storageKey: `external:${createHash('sha256').update(url).digest('hex')}`, fileName: this.safeFileName(fileName), mimeType, sizeBytes: BigInt(0), url, uploadedById } });
  }

  async readStored(file: { storageKind: SalesCrmFileStorageKind; storageKey: string }) {
    if (file.storageKind !== SalesCrmFileStorageKind.CLOUDINARY_AUTHENTICATED) throw new BadRequestException('The Sales CRM file is not stored privately.');
    return this.uploads.readCrmFile(file.storageKey);
  }

  async removeStored(file: { id: string; storageKind: SalesCrmFileStorageKind; storageKey: string }) {
    if (file.storageKind !== SalesCrmFileStorageKind.CLOUDINARY_AUTHENTICATED) throw new BadRequestException('The Sales CRM file is not stored privately.');
    await this.uploads.discardCrmFile(file.storageKey);
    await this.prisma.salesCrmFile.deleteMany({ where: { id: file.id } });
  }

  private validate(area: SalesCrmFileArea, ownerId: string, file: SalesCrmStoredFileInput) {
    if (!['requirements', 'trainers', 'imports', 'followups'].includes(area) || !/^[A-Za-z0-9_-]+$/.test(ownerId)) throw new BadRequestException('Sales CRM file destination is invalid');
    const allowed = area === 'followups' ? VOICE_MIME : DOCUMENT_MIME;
    if (!allowed.has(file.mimetype)) throw new BadRequestException({ code: SALES_CRM_ERROR.FILE_TYPE_NOT_ALLOWED, message: area === 'followups' ? 'Use a WebM, OGG, MP4 or MP3 voice recording.' : 'This file type is not allowed in Sales CRM.' });
    const maximum = area === 'imports' || area === 'followups' ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    if (file.size > maximum || file.buffer.length > maximum) throw new PayloadTooLargeException({ code: SALES_CRM_ERROR.FILE_TOO_LARGE, message: 'The Sales CRM file is too large.' });
    if (file.size !== file.buffer.length) throw new BadRequestException('Sales CRM file size does not match its content');
  }

  private safeFileName(name: string) {
    const clean = name.replace(/[\\/\0-\x1F\x7F]+/g, '_').replace(/\.\.+/g, '.').trim().slice(0, 255);
    return clean || 'file';
  }
}
