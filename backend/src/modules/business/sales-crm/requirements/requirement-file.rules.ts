import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import { createHash } from 'crypto';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';

/** The most a requirement file may weigh. The upload interceptor enforces the same limit while reading. */
export const MAX_REQUIREMENT_FILE_BYTES = 10 * 1024 * 1024;

type Sniffer = (buffer: Buffer) => boolean;

const startsWith = (buffer: Buffer, bytes: number[]) => bytes.every((byte, index) => buffer[index] === byte);
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
// ZIP names are stored uncompressed in the local headers, so the package kind can be read without unpacking.
const ooxml = (folder: string): Sniffer => (buffer) => startsWith(buffer, ZIP) && buffer.includes('[Content_Types].xml') && buffer.includes(folder);

/**
 * The approved MIME categories for the purchase-order workflow. Every entry names the extensions it may carry and a
 * content check, so a declared type is never trusted on its own. `application/octet-stream` is deliberately absent.
 * PNG and JPEG are allowed for scanned purchase orders; remove those two entries to make the list documents-only.
 */
export const REQUIREMENT_FILE_TYPES: Readonly<Record<string, { extensions: readonly string[]; label: string; sniff: Sniffer }>> = {
  'application/pdf': { extensions: ['pdf'], label: 'PDF', sniff: (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]) },
  'application/msword': { extensions: ['doc'], label: 'Word (.doc)', sniff: (b) => startsWith(b, OLE) },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { extensions: ['docx'], label: 'Word (.docx)', sniff: ooxml('word/') },
  'application/vnd.ms-excel': { extensions: ['xls'], label: 'Excel (.xls)', sniff: (b) => startsWith(b, OLE) },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { extensions: ['xlsx'], label: 'Excel (.xlsx)', sniff: ooxml('xl/') },
  'image/png': { extensions: ['png'], label: 'PNG image', sniff: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  'image/jpeg': { extensions: ['jpg', 'jpeg'], label: 'JPEG image', sniff: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
};

export const REQUIREMENT_FILE_MIME_TYPES = Object.keys(REQUIREMENT_FILE_TYPES);
export const REQUIREMENT_FILE_EXTENSIONS = Array.from(new Set(Object.values(REQUIREMENT_FILE_TYPES).flatMap((type) => type.extensions)));

/** Extensions that make a second extension suspicious: an allowed one (`po.pdf.docx`) or a runnable/active one (`po.exe.pdf`). */
const SECOND_EXTENSION_WATCHLIST = new Set([
  ...REQUIREMENT_FILE_EXTENSIONS, 'exe', 'dll', 'com', 'bat', 'cmd', 'msi', 'scr', 'pif', 'cpl', 'jar', 'js', 'mjs', 'vbs', 'vbe', 'wsf', 'ps1', 'psm1', 'sh', 'bash', 'php', 'asp', 'aspx', 'jsp',
  'py', 'rb', 'pl', 'html', 'htm', 'xhtml', 'svg', 'swf', 'lnk', 'hta', 'reg', 'docm', 'xlsm', 'pptm', 'dotm', 'xltm', 'zip', 'rar', '7z', 'iso', 'apk', 'app', 'bin', 'txt', 'csv',
]);

/** Executable image signatures. Checked on every file, whatever type it claims to be. */
function looksExecutable(buffer: Buffer): boolean {
  return (
    startsWith(buffer, [0x4d, 0x5a]) || // MZ: Windows PE
    startsWith(buffer, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
    startsWith(buffer, [0x23, 0x21]) || // #! script
    startsWith(buffer, [0xca, 0xfe, 0xba, 0xbe]) || // Java class / Mach-O fat
    startsWith(buffer, [0xfe, 0xed, 0xfa, 0xce]) || startsWith(buffer, [0xfe, 0xed, 0xfa, 0xcf]) ||
    startsWith(buffer, [0xce, 0xfa, 0xed, 0xfe]) || startsWith(buffer, [0xcf, 0xfa, 0xed, 0xfe])
  );
}

/** Active content that has no place in a purchase order: PDF scripts and launch actions, Office macro projects. */
function hasActiveContent(mimeType: string, buffer: Buffer): boolean {
  if (mimeType === 'application/pdf') return /\/(JavaScript|JS|Launch)\b/.test(buffer.toString('latin1'));
  if (mimeType.includes('openxmlformats')) return buffer.includes('vbaProject.bin');
  if (mimeType === 'application/msword' || mimeType === 'application/vnd.ms-excel') return buffer.includes(Buffer.from('_VBA_PROJECT', 'utf16le')) || buffer.includes('_VBA_PROJECT');
  return false;
}

export interface NormalizedFileName {
  fileName: string;
  extension: string;
}

const bad = (code: string, message: string) => new BadRequestException({ code, message });

/**
 * A safe display name: no path parts, no control or direction characters, only letters, digits and `. _ - ( )` and
 * spaces, no leading dot, one allowed extension that matches the content type, and no second extension that could
 * hide what the file is (`po.pdf.docx`, `po.exe.pdf`). Dots in the base name (`report.v2.pdf`) are fine.
 */
export function normalizeFileName(raw: string, mimeType: string): NormalizedFileName {
  const type = REQUIREMENT_FILE_TYPES[mimeType];
  const base = (raw ?? '').normalize('NFKC').split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, '')
    .replace(/[^\p{L}\p{N} ._()-]/gu, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim();
  if (!cleaned) throw bad(SALES_CRM_ERROR.FILE_NAME_NOT_ALLOWED, 'Give the file a name.');
  const parts = cleaned.split('.');
  if (parts.length < 2) throw bad(SALES_CRM_ERROR.FILE_NAME_NOT_ALLOWED, `The file name needs an extension (${type?.extensions.join(', ') ?? 'pdf'}).`);
  const extension = parts[parts.length - 1].toLowerCase();
  const middle = parts.slice(1, -1).map((part) => part.toLowerCase());
  if (middle.some((part) => SECOND_EXTENSION_WATCHLIST.has(part))) {
    throw bad(SALES_CRM_ERROR.FILE_NAME_NOT_ALLOWED, 'The file name has more than one extension. Rename the file and try again.');
  }
  if (type && !type.extensions.includes(extension)) {
    throw bad(SALES_CRM_ERROR.FILE_NAME_NOT_ALLOWED, `The file extension .${extension} does not match its type.`);
  }
  const name = cleaned.slice(0, 255);
  return { fileName: name.toLowerCase().endsWith(`.${extension}`) ? name : `${name.slice(0, 250)}.${extension}`, extension };
}

export interface RequirementFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface VerifiedRequirementFile {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Everything that can be decided from the bytes alone, in the order that fails cheapest first. Runs before any
 * storage call. `declaredSize` is the size the browser reported; it must equal the bytes actually received.
 */
export function verifyRequirementFile(file: RequirementFileInput | undefined, declaredSize: number): VerifiedRequirementFile {
  if (!file || !Buffer.isBuffer(file.buffer)) throw bad(SALES_CRM_ERROR.FILE_EMPTY, 'Choose a file to upload.');
  const received = file.buffer.length;
  if (received === 0) throw bad(SALES_CRM_ERROR.FILE_EMPTY, 'The file is empty.');
  if (received > MAX_REQUIREMENT_FILE_BYTES) throw new PayloadTooLargeException({ code: SALES_CRM_ERROR.FILE_TOO_LARGE, message: 'The file is larger than 10 MB.' });
  if (declaredSize !== received || (file.size !== undefined && file.size !== received)) throw bad(SALES_CRM_ERROR.FILE_SIZE_MISMATCH, 'The file size does not match what was received. Try uploading again.');
  const mimeType = (file.mimetype ?? '').toLowerCase().trim();
  const type = REQUIREMENT_FILE_TYPES[mimeType];
  if (!type) {
    throw new UnsupportedMediaTypeException({ code: SALES_CRM_ERROR.FILE_TYPE_NOT_ALLOWED, message: 'This file type is not allowed. Use a PDF, Word, Excel, PNG or JPEG file.' });
  }
  if (looksExecutable(file.buffer)) throw bad(SALES_CRM_ERROR.FILE_CONTENT_NOT_ALLOWED, 'This file contains executable content and cannot be uploaded.');
  if (!type.sniff(file.buffer)) throw bad(SALES_CRM_ERROR.FILE_CONTENT_NOT_ALLOWED, `The file content is not a valid ${type.label} file.`);
  if (hasActiveContent(mimeType, file.buffer)) throw bad(SALES_CRM_ERROR.FILE_CONTENT_NOT_ALLOWED, 'This file contains scripts or macros and cannot be uploaded.');
  const { fileName } = normalizeFileName(file.originalname, mimeType);
  return { fileName, mimeType, sizeBytes: received, sha256: createHash('sha256').update(file.buffer).digest('hex') };
}

/**
 * Whether an error from the object store's upload call is a confirmed rejection of the file's own content (400 with one of the
 * messages the store uses for a file it cannot accept). Anything else (authentication, rate limit, server or network failure,
 * a 400 with an unknown message) is not the caller's doing and stays a storage failure.
 */
export function isStorageContentRejection(error: unknown): boolean {
  const e = error as { http_code?: unknown; message?: unknown } | null;
  if (!e || e.http_code !== 400 || typeof e.message !== 'string') return false;
  return [/^invalid (pdf|image|video|raw)? ?file/i, /^empty file/i, /file size too large/i, /^unsupported (image|file|video|pdf) ?(format|type)?/i, /^invalid (image|pdf) (data|format)/i].some((pattern) => pattern.test(e.message as string));
}

/** Document categories whose content carries client commercial terms or trainer rates. */
export const CLIENT_COMMERCIAL_CATEGORIES: readonly string[] = ['CLIENT_PO', 'CLIENT_INVOICE'];
export const TRAINER_COMMERCIAL_CATEGORIES: readonly string[] = ['TRAINER_PO', 'TRAINER_INVOICE'];
