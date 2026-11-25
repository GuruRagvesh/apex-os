import { REQUIREMENT_FILE_TYPES } from '../../src/modules/business/sales-crm/requirements/requirement-file.rules';

const pad = (head: Buffer, extra = 64) => Buffer.concat([head, Buffer.alloc(extra, 0x41)]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** Smallest bodies that pass the content check of each approved type (not real documents). */
export const VALID_BODIES: Record<string, { extension: string; body: Buffer }> = {
  'application/pdf': { extension: 'pdf', body: Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n') },
  'application/msword': { extension: 'doc', body: pad(OLE) },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { extension: 'docx', body: pad(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('[Content_Types].xml word/document.xml')])) },
  'application/vnd.ms-excel': { extension: 'xls', body: pad(OLE) },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { extension: 'xlsx', body: pad(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('[Content_Types].xml xl/workbook.xml')])) },
  'image/png': { extension: 'png', body: pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { extension: 'jpg', body: pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0])) },
};

export function fileOf(mime: string, name?: string, body?: Buffer) {
  const valid = VALID_BODIES[mime];
  const buffer = body ?? valid.body;
  return { originalname: name ?? `po.${valid.extension}`, mimetype: mime, size: buffer.length, buffer };
}

export const ALLOWED_MIME_TYPES = Object.keys(REQUIREMENT_FILE_TYPES);
