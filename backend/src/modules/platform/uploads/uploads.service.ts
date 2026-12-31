import { BadGatewayException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { v2 as cloudinary } from 'cloudinary';

/** How long a signed download request for a Sales CRM file stays valid. */
export const CRM_DOWNLOAD_VALID_SECONDS = 60;

@Injectable()
export class UploadsService {
  private configured = false;

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {
    const cloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.configService.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.configService.get<string>('CLOUDINARY_API_SECRET');

    if (cloudName && apiKey && apiSecret) {
      cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
      this.configured = true;
    } else {
      console.warn('[UploadsService] Cloudinary not configured â€” file uploads will be skipped');
    }
  }

  /**
   * Stores a ticket file and returns its storage reference. Writes no
   * database row: the attachment row (owner, purpose, cycle, lock) is written
   * by TicketsService under the ticket row lock, which discards the stored
   * file through discardStoredFile() if that write fails.
   */
  async storeTicketFile(ticketId: string, file: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
    return this.store(`apex/tickets/${ticketId}`, file);
  }

  /** The same storage for a file of a project; ProjectSpaceService writes its row. */
  async storeProjectFile(projectId: string, file: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
    return this.store(`apex/projects/${projectId}`, file);
  }

  private async store(folder: string, file: { mimetype: string; buffer: Buffer }) {
    let url = '';

    if (this.configured) {
      const result = await new Promise<any>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder, resource_type: 'auto', type: 'authenticated' },
          (err, result) => (err ? reject(err) : resolve(result)),
        );
        stream.end(file.buffer);
      });
      url = this.toCloudinaryReference(result);
    } else {
      // Fallback: store as base64 data URL so the browser can display/download it
      console.warn('[UploadsService] Cloudinary not configured — using base64 fallback');
      url = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
    }

    return url;
  }

  /**
   * Stores a Sales CRM file in authenticated object storage. CRM documents
   * deliberately do not use the ticket module's inline/base64 fallback.
   * This low-level method writes no database row.
   */
  async storeCrmFile(
    folder: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    if (!/^apex\/sales-crm\/(requirements|trainers|imports|followups)\/[A-Za-z0-9_-]+$/.test(folder)) {
      throw new BadGatewayException('Sales CRM upload folder is invalid');
    }
    if (!this.configured) {
      throw new ServiceUnavailableException(
        'Sales CRM file storage is not configured. Configure authenticated Cloudinary storage and try again.',
      );
    }
    const result = await new Promise<any>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder, resource_type: 'auto', type: 'authenticated', use_filename: false, unique_filename: true },
        (err, stored) => (err ? reject(err) : resolve(stored)),
      );
      stream.end(file.buffer);
    });
    return this.toCloudinaryReference(result);
  }

  /**
   * Reads a Sales CRM file back through Cloudinary's authenticated download API. The request is signed here and valid for
   * a minute at most (CRM_DOWNLOAD_VALID_SECONDS), used once on the server, and neither the address nor any provider detail is
   * returned or logged; the caller has already decided that this person may read the file. This path does not depend on the
   * account's public delivery settings, so the files stay private. Only references of the CRM requirement folder are
   * readable, at most 10 MB, within a short timeout. A missing object is a 404; every other provider failure (rejected or
   * expired authorization, rate limit, server error, network, timeout) is a generic 503.
   */
  async readCrmFile(reference: string): Promise<Buffer> {
    const { resourceType, publicId } = this.parseCrmReference(reference);
    if (!this.configured) throw new ServiceUnavailableException('Sales CRM file storage is not configured.');
    const format = reference.split(':')[4] ? decodeURIComponent(reference.split(':')[4]) : undefined;
    const remoteUrl = cloudinary.utils.private_download_url(publicId, format as string, {
      resource_type: resourceType,
      type: 'authenticated',
      attachment: false,
      expires_at: Math.floor(Date.now() / 1000) + CRM_DOWNLOAD_VALID_SECONDS,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await (globalThis as any).fetch(remoteUrl, { signal: controller.signal });
      if (response?.status === 404) throw new NotFoundException('The stored file is no longer available.');
      if (!response?.ok) throw new ServiceUnavailableException('File storage could not be reached');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 10 * 1024 * 1024) throw new ServiceUnavailableException('The stored file is larger than expected');
      return bytes;
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('File storage could not be reached');
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Removes a Sales CRM object. Unlike discardStoredFile() this refuses to pretend: it throws when storage is not configured
   * or the removal fails, and it only ever deletes inside the requirement folder. An object that is already gone counts as removed.
   */
  async discardCrmFile(reference: string): Promise<'deleted' | 'not found'> {
    const { resourceType, publicId } = this.parseCrmReference(reference);
    if (!this.configured) throw new ServiceUnavailableException('Sales CRM file storage is not configured.');
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, type: 'authenticated' });
    if (result?.result === 'ok') return 'deleted';
    if (result?.result === 'not found') return 'not found';
    throw new BadGatewayException('File storage did not confirm the removal');
  }

  private parseCrmReference(reference: string): { resourceType: string; publicId: string } {
    const [scheme, kind, resourceType, encodedId] = (reference ?? '').split(':');
    const publicId = encodedId ? decodeURIComponent(encodedId) : '';
    if (scheme !== 'cloudinary' || kind !== 'authenticated' || !/^(image|raw|video)$/.test(resourceType ?? '') || !/^apex\/sales-crm\/(requirements|followups)\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(publicId)) {
      throw new BadGatewayException('Stored file reference is invalid');
    }
    return { resourceType, publicId };
  }

  /**
   * Undoes storeTicketFile() for a file whose attachment row was never
   * written (a refused or failed upload/submission). Never called for a file
   * that has a row. Inline (base64) storage has nothing to remove.
   */
  async discardStoredFile(reference: string) {
    if (!this.configured || !reference?.startsWith('cloudinary:authenticated:')) return;
    const [, , resourceType, publicId] = reference.split(':');
    if (!publicId) return;
    await cloudinary.uploader.destroy(decodeURIComponent(publicId), {
      resource_type: resourceType || 'raw',
      type: 'authenticated',
    });
  }

  async readAttachment(attachment: { url: string; mimeType?: string | null }) {
    const storedUrl = attachment.url ?? '';
    if (storedUrl.startsWith('data:')) {
      const match = storedUrl.match(/^data:([^;,]+)?;base64,(.*)$/);
      if (!match) throw new BadGatewayException('Stored attachment data is invalid');
      return {
        buffer: Buffer.from(match[2], 'base64'),
        contentType: match[1] || attachment.mimeType || 'application/octet-stream',
      };
    }

    const remoteUrl = storedUrl.startsWith('cloudinary:authenticated:')
      ? this.signedCloudinaryUrl(storedUrl)
      : storedUrl;

    if (!/^https?:\/\//i.test(remoteUrl)) {
      throw new BadGatewayException('Stored attachment location is invalid');
    }

    const response = await (globalThis as any).fetch(remoteUrl);
    if (!response?.ok) {
      throw new BadGatewayException('Attachment storage could not be reached');
    }

    return {
      buffer: Buffer.from(await response.arrayBuffer()),
      contentType: response.headers?.get?.('content-type') || attachment.mimeType || 'application/octet-stream',
    };
  }

  private toCloudinaryReference(result: any) {
    const resourceType = result.resource_type || 'raw';
    const publicId = encodeURIComponent(result.public_id || '');
    const format = encodeURIComponent(result.format || '');
    return `cloudinary:authenticated:${resourceType}:${publicId}:${format}`;
  }

  private signedCloudinaryUrl(reference: string) {
    const [, , resourceType, publicId, format] = reference.split(':');
    if (!publicId) throw new BadGatewayException('Stored attachment reference is invalid');
    return cloudinary.url(decodeURIComponent(publicId), {
      resource_type: resourceType || 'raw',
      type: 'authenticated',
      secure: true,
      sign_url: true,
      format: format ? decodeURIComponent(format) : undefined,
    });
  }
}
