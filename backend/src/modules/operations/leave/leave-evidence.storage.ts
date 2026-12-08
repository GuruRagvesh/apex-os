import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrivateFileStorage, safeStoredFileName, sniffImageOrPdf } from '../../../shared/storage/private-file.storage';

/**
 * Private storage for leave evidence files (Phase 3, Emergency Leave).
 *
 * The shared private file store (see PrivateFileStorage) with leave's own
 * Cloudinary folder and message: authenticated Cloudinary in deployed
 * environments, a private local directory only in development, and FAIL CLOSED
 * when neither is configured -- evidence is never embedded in the database and
 * never placed behind a public URL. The storage key is opaque and is never
 * returned to clients; files are read only through the authorized download
 * route.
 */

export const LEAVE_EVIDENCE_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export const LEAVE_EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;

@Injectable()
export class LeaveEvidenceStorage extends PrivateFileStorage {
  constructor(config: ConfigService) {
    super(config, {
      folder: 'apex/leave/evidence',
      unconfiguredMessage: 'Leave evidence storage is not configured, so the file was not accepted. The leave request itself is unaffected.',
    });
  }
}

/** Magic-byte check, so a renamed executable cannot pass as a PDF or photo. */
export const sniffEvidenceMime = sniffImageOrPdf;

/** A safe display file name: no path, no control characters, at most 120 characters. */
export function safeEvidenceFileName(name: unknown, mimeType: string): string {
  return safeStoredFileName(name, mimeType, 'evidence');
}
