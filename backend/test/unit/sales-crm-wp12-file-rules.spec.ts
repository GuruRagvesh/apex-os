import { createHash } from 'crypto';
import { isStorageContentRejection, MAX_REQUIREMENT_FILE_BYTES, normalizeFileName, REQUIREMENT_FILE_MIME_TYPES, verifyRequirementFile } from '../../src/modules/business/sales-crm/requirements/requirement-file.rules';
import { ALLOWED_MIME_TYPES, fileOf, VALID_BODIES } from '../helpers/sales-crm-file-fixtures';

const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e: any) { return e.getStatus?.() ?? 500; } };
const code = (fn: () => unknown) => { try { fn(); return null; } catch (e: any) { return e.getResponse?.()?.code ?? null; } };

describe('WP-12 requirement file rules (checked before any storage call)', () => {
  it('the approved list is exactly PDF, Word, Excel, PNG and JPEG; octet-stream, text, csv and html are not on it', () => {
    expect([...REQUIREMENT_FILE_MIME_TYPES].sort()).toEqual([
      'application/msword', 'application/pdf', 'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png',
    ]);
    for (const mime of ['application/octet-stream', 'text/plain', 'text/csv', 'text/html', 'image/svg+xml', 'application/zip', 'application/x-msdownload', '']) {
      expect({ mime, status: status(() => verifyRequirementFile({ originalname: 'po.pdf', mimetype: mime, size: 10, buffer: Buffer.alloc(10, 1) }, 10)) }).toEqual({ mime, status: 415 });
    }
  });

  it.each(ALLOWED_MIME_TYPES)('accepts a valid %s file and returns its verified size, name and SHA-256', (mime) => {
    const file = fileOf(mime);
    const verified = verifyRequirementFile(file, file.buffer.length);
    expect(verified).toEqual({ fileName: file.originalname, mimeType: mime, sizeBytes: file.buffer.length, sha256: createHash('sha256').update(file.buffer).digest('hex') });
  });

  it('is case-insensitive about the declared type and the extension', () => {
    const file = fileOf('application/pdf', 'PO-2026.PDF');
    expect(verifyRequirementFile({ ...file, mimetype: 'Application/PDF' }, file.buffer.length).fileName).toBe('PO-2026.PDF');
  });

  it('rejects an empty file (400) and a missing file (400)', () => {
    expect(code(() => verifyRequirementFile({ originalname: 'po.pdf', mimetype: 'application/pdf', size: 0, buffer: Buffer.alloc(0) }, 0))).toBe('SALES_CRM_FILE_EMPTY');
    expect(code(() => verifyRequirementFile(undefined, 0))).toBe('SALES_CRM_FILE_EMPTY');
  });

  it('accepts exactly 10 MB and rejects one byte more with 413', () => {
    const head = VALID_BODIES['application/pdf'].body;
    const atLimit = Buffer.concat([head, Buffer.alloc(MAX_REQUIREMENT_FILE_BYTES - head.length, 0x20)]);
    expect(status(() => verifyRequirementFile({ originalname: 'po.pdf', mimetype: 'application/pdf', size: atLimit.length, buffer: atLimit }, atLimit.length))).toBe(200);
    const over = Buffer.concat([atLimit, Buffer.from(' ')]);
    expect([status(() => verifyRequirementFile({ originalname: 'po.pdf', mimetype: 'application/pdf', size: over.length, buffer: over }, over.length)), code(() => verifyRequirementFile({ originalname: 'po.pdf', mimetype: 'application/pdf', size: over.length, buffer: over }, over.length))]).toEqual([413, 'SALES_CRM_FILE_TOO_LARGE']);
  });

  it('rejects a declared size that differs from the bytes received (either way) with 400', () => {
    const file = fileOf('application/pdf');
    expect(code(() => verifyRequirementFile(file, file.buffer.length + 1))).toBe('SALES_CRM_FILE_SIZE_MISMATCH');
    expect(code(() => verifyRequirementFile(file, file.buffer.length - 1))).toBe('SALES_CRM_FILE_SIZE_MISMATCH');
    expect(code(() => verifyRequirementFile({ ...file, size: file.buffer.length + 5 }, file.buffer.length))).toBe('SALES_CRM_FILE_SIZE_MISMATCH');
  });

  it('rejects content that is not what the declared type says (a renamed text file, a zip as a PDF, a png as a jpeg)', () => {
    for (const [mime, body] of [
      ['application/pdf', Buffer.from('just some text, not a pdf')], ['image/png', VALID_BODIES['image/jpeg'].body], ['image/jpeg', VALID_BODIES['image/png'].body],
      ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', VALID_BODIES['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].body],
      ['application/msword', VALID_BODIES['application/pdf'].body],
    ] as Array<[string, Buffer]>) {
      const ext = VALID_BODIES[mime].extension;
      expect({ mime, code: code(() => verifyRequirementFile(fileOf(mime, `po.${ext}`, body), body.length)) }).toEqual({ mime, code: 'SALES_CRM_FILE_CONTENT_NOT_ALLOWED' });
    }
  });

  it('rejects executable content whatever type it claims (PE, ELF, script, Java class, Mach-O)', () => {
    const heads: Array<[string, number[]]> = [['pe', [0x4d, 0x5a, 0x90, 0x00]], ['elf', [0x7f, 0x45, 0x4c, 0x46]], ['script', [0x23, 0x21, 0x2f, 0x62]], ['class', [0xca, 0xfe, 0xba, 0xbe]], ['macho', [0xcf, 0xfa, 0xed, 0xfe]]];
    for (const mime of ALLOWED_MIME_TYPES) {
      for (const [label, head] of heads) {
        const body = Buffer.concat([Buffer.from(head), Buffer.alloc(64, 0x41)]);
        expect({ mime, label, code: code(() => verifyRequirementFile(fileOf(mime, `po.${VALID_BODIES[mime].extension}`, body), body.length)) }).toEqual({ mime, label, code: 'SALES_CRM_FILE_CONTENT_NOT_ALLOWED' });
      }
    }
  });

  it('rejects scripted PDFs and macro-carrying Office files', () => {
    const scripted = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Action /S /JavaScript /JS (app.alert(1)) >>\nendobj\n');
    expect(code(() => verifyRequirementFile(fileOf('application/pdf', 'po.pdf', scripted), scripted.length))).toBe('SALES_CRM_FILE_CONTENT_NOT_ALLOWED');
    const launch = Buffer.from('%PDF-1.4\n<< /S /Launch /F (cmd.exe) >>\n');
    expect(code(() => verifyRequirementFile(fileOf('application/pdf', 'po.pdf', launch), launch.length))).toBe('SALES_CRM_FILE_CONTENT_NOT_ALLOWED');
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const macro = Buffer.concat([VALID_BODIES[mime].body, Buffer.from('word/vbaProject.bin')]);
    expect(code(() => verifyRequirementFile(fileOf(mime, 'po.docx', macro), macro.length))).toBe('SALES_CRM_FILE_CONTENT_NOT_ALLOWED');
    const ole = Buffer.concat([VALID_BODIES['application/msword'].body, Buffer.from('_VBA_PROJECT', 'utf16le')]);
    expect(code(() => verifyRequirementFile(fileOf('application/msword', 'po.doc', ole), ole.length))).toBe('SALES_CRM_FILE_CONTENT_NOT_ALLOWED');
  });

  it('a PDF that merely mentions /JSON or a name containing Launch text is not mistaken for active content', () => {
    const benign = Buffer.from('%PDF-1.4\n/Producer (JSONLaunchpad report)\n/JSON true\n');
    expect(status(() => verifyRequirementFile(fileOf('application/pdf', 'po.pdf', benign), benign.length))).toBe(200);
  });
});

describe('WP-12 requirement file names', () => {
  const pdf = 'application/pdf';
  it.each([
    ['PO 2026 (final).pdf', 'PO 2026 (final).pdf'],
    ['report.v2.pdf', 'report.v2.pdf'],
    ['..\\..\\windows\\po.pdf', 'po.pdf'],
    ['../../etc/passwd.pdf', 'passwd.pdf'],
    ['C:\\fakepath\\po.pdf', 'po.pdf'],
    ['  .hidden.pdf', 'hidden.pdf'],
    ['po\u0000.pdf', 'po.pdf'],
    ['po\u202etxt.pdf', 'potxt.pdf'],
    ['po<script>.pdf', 'po_script_.pdf'],
    ['ＰＯ１.pdf', 'PO1.pdf'],
  ])('normalizes %j to %j', (raw, expected) => {
    expect(normalizeFileName(raw, pdf).fileName).toBe(expected);
  });

  it('rejects double extensions and executable extensions hidden behind an allowed one', () => {
    for (const name of ['po.pdf.docx', 'po.exe.pdf', 'po.docx.pdf', 'po.js.pdf', 'po.html.pdf', 'po.pdf.exe', 'po.php.pdf']) {
      expect({ name, status: status(() => normalizeFileName(name, pdf)) }).toEqual({ name, status: 400 });
    }
  });

  it('rejects a missing, empty or mismatching extension', () => {
    for (const name of ['po', '...', '', '   ', 'po.docx', 'po.exe', 'po.', '.pdf.']) {
      expect({ name, status: status(() => normalizeFileName(name, pdf)) }).toEqual({ name, status: 400 });
    }
    expect(code(() => normalizeFileName('po.docx', pdf))).toBe('SALES_CRM_FILE_NAME_NOT_ALLOWED');
  });

  it('keeps names within 255 characters and the extension intact', () => {
    const long = `${'a'.repeat(400)}.pdf`;
    const result = normalizeFileName(long, pdf).fileName;
    expect(result.length).toBeLessThanOrEqual(255);
    expect(result.endsWith('.pdf')).toBe(true);
  });
});

describe('WP-12 which object-store upload errors are the caller\'s file at fault', () => {
  const err = (http_code: number | undefined, message: unknown) => Object.assign(new Error(String(message)), { http_code, message });
  it('only a 400 with a known content-rejection message counts', () => {
    for (const message of ['Invalid PDF file', 'Invalid image file', 'Invalid video file', 'Empty file', 'File size too large. Got 11000000. Maximum is 10485760.', 'Unsupported image format', 'Invalid image data']) {
      expect({ message, hit: isStorageContentRejection(err(400, message)) }).toEqual({ message, hit: true });
    }
  });
  it('authentication, rate limit, server, network and unknown 400s stay storage failures', () => {
    expect(isStorageContentRejection(err(401, 'Invalid Signature abc'))).toBe(false);
    expect(isStorageContentRejection(err(401, 'Invalid PDF file'))).toBe(false); // wrong status
    expect(isStorageContentRejection(err(403, 'Invalid PDF file'))).toBe(false);
    expect(isStorageContentRejection(err(420, 'Rate limit exceeded'))).toBe(false);
    expect(isStorageContentRejection(err(429, 'Too many requests'))).toBe(false);
    expect(isStorageContentRejection(err(500, 'Invalid PDF file'))).toBe(false);
    expect(isStorageContentRejection(err(400, 'Invalid cloud_name testcloud'))).toBe(false);
    expect(isStorageContentRejection(err(400, 'Something we have not seen'))).toBe(false);
    expect(isStorageContentRejection(err(undefined, 'Invalid PDF file'))).toBe(false);
    expect(isStorageContentRejection(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))).toBe(false);
    expect(isStorageContentRejection(null)).toBe(false);
    expect(isStorageContentRejection('Invalid PDF file')).toBe(false);
    expect(isStorageContentRejection({ http_code: 400, message: 5 })).toBe(false);
  });
});
