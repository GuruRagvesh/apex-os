import 'reflect-metadata';
import * as ExcelJS from 'exceljs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SalesCrmImportQueryDto } from '../../src/modules/business/sales-crm/imports/dto/sales-crm-import.dto';
import { SalesCrmImportFileParser } from '../../src/modules/business/sales-crm/imports/import-file.parser';
import { SalesCrmExportsService } from '../../src/modules/business/sales-crm/exports/sales-crm-exports.service';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmImportsController } from '../../src/modules/business/sales-crm/imports/sales-crm-imports.controller';
import { SalesCrmExportsController } from '../../src/modules/business/sales-crm/exports/sales-crm-exports.controller';

function upload(name: string, mimetype: string, buffer: Buffer): Express.Multer.File {
  return { fieldname: 'file', originalname: name, encoding: '7bit', mimetype, size: buffer.length, buffer, destination: '', filename: name, path: '', stream: null as any };
}

describe('WP-15 import compatibility adapter', () => {
  const parser = new SalesCrmImportFileParser();

  it('strips BOM, lowercases lead headers, preserves quoted commas and source row numbers, and skips blank lines', async () => {
    const buffer = Buffer.from('\uFEFFCompany,POC,initial_notes\r\n  Acme  , Jane ,"hello, world"\r\n,,\r\nBeta,Bob,ok\n');
    const parsed = await parser.parse(upload('leads.csv', 'text/csv', buffer), 'lead');
    expect(parsed.headers).toEqual(['company', 'poc', 'initial_notes']);
    expect(parsed.rows).toEqual([
      { rowNumber: 2, data: { company: 'Acme', poc: 'Jane', initial_notes: 'hello, world' } },
      { rowNumber: 4, data: { company: 'Beta', poc: 'Bob', initial_notes: 'ok' } },
    ]);
  });

  it('normalizes CSV and XLSX into the same strings without date or numeric coercion', async () => {
    const csv = await parser.parse(upload('clients.csv', 'text/csv', Buffer.from('company_name,gst\nAcme,00123\n')), 'master');
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('Data');
    sheet.addRow(['company_name', 'gst']); sheet.addRow(['Acme', '00123']);
    const xlsx = Buffer.from(await workbook.xlsx.writeBuffer());
    const parsed = await parser.parse(upload('clients.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsx), 'master');
    expect(parsed.rows).toEqual(csv.rows);
  });

  it.each([
    ['blank header', 'company,,email\nA,x,a@b.com'],
    ['duplicate header', 'company,company\nA,B'],
  ])('rejects a %s before domain work', async (_label, text) => {
    await expect(parser.parse(upload('leads.csv', 'text/csv', Buffer.from(text)), 'lead')).rejects.toThrow();
  });

  it('rejects MIME/content mismatch and lead XLSX', async () => {
    await expect(parser.parse(upload('leads.csv', 'text/csv', Buffer.from([0x50, 0x4b, 0, 0])), 'lead')).rejects.toThrow('CSV content');
    await expect(parser.parse(upload('leads.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.from([0x50, 0x4b])), 'lead')).rejects.toThrow('Only CSV lead imports are supported');
  });

  it('rejects spreadsheet formulas instead of evaluating or importing them', async () => {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('Data');
    sheet.addRow(['company_name']); sheet.getCell('A2').value = { formula: 'HYPERLINK("https://example.test")', result: 'click' };
    const xlsx = Buffer.from(await workbook.xlsx.writeBuffer());
    await expect(parser.parse(upload('clients.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsx), 'master')).rejects.toThrow('formulas are not allowed');
  });
});

describe('WP-15 stable and safe master export', () => {
  it('uses the allow-list, CRLF, RFC quoting, spreadsheet-injection protection and logs only after generation', async () => {
    const master = { list: jest.fn(async () => ({ items: [{ company_name: '=Acme', industry: 'Training, IT', owner_id: 'secret-owner', status: 'Active' }], pagination: { total: 1, totalPages: 1 } })) };
    const tx = { salesCrmExportLog: { create: jest.fn(async ({ data }) => ({ id: 'e1', ...data })) } };
    const prisma = { $transaction: jest.fn(async (callback) => callback(tx)) };
    const audit = { record: jest.fn(async () => undefined) };
    const service = new SalesCrmExportsService(prisma as any, master as any, audit as any);
    const result = await service.masterCsv('clients', { id: 'u1' });
    const csv = result.content.toString('utf8');
    expect(csv).toContain("'=Acme"); expect(csv).toContain('"Training, IT"'); expect(csv).toContain('\r\n');
    expect(csv).not.toContain('secret-owner'); expect(csv).not.toContain('owner_id');
    expect(tx.salesCrmExportLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ collection: 'clients', rowCount: 1, createdById: 'u1' }) });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'crm.export.generated' }), tx);
  });
});

describe('WP-15 backend authorization contracts', () => {
  const actions = (target: any, method: string) => (Reflect.getMetadata(SALES_CRM_REQUIREMENTS, target.prototype[method]) ?? []).flatMap((item: any) => item.actions ?? []);
  it('requires the approved action on every mutation, history and export route', () => {
    expect(actions(SalesCrmImportsController, 'lead')).toEqual(['leads.import']);
    expect(actions(SalesCrmImportsController, 'master')).toEqual(['database.import']);
    expect(actions(SalesCrmImportsController, 'leadHistory')).toEqual(['leads.import']);
    expect(actions(SalesCrmImportsController, 'masterHistory')).toEqual(['database.import']);
    expect(actions(SalesCrmExportsController, 'master')).toEqual(['database.export']);
  });
});

describe('WP-15 parser hardening (review regressions)', () => {
  const parser = new SalesCrmImportFileParser();
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const book = async (build: (sheet: ExcelJS.Worksheet) => void) => { const workbook = new ExcelJS.Workbook(); build(workbook.addWorksheet('Data')); return Buffer.from(await workbook.xlsx.writeBuffer()); };

  it('keeps the real line number across blank lines and reads LF and CRLF identically', async () => {
    const crlf = await parser.parse(upload('a.csv', 'text/csv', Buffer.from('company\r\nAcme\r\n\r\nBeta\r\n')), 'lead');
    const lf = await parser.parse(upload('a.csv', 'text/csv', Buffer.from('company\nAcme\n\nBeta\n')), 'lead');
    expect(crlf.rows.map((row) => row.rowNumber)).toEqual([2, 4]);
    expect(lf.rows).toEqual(crlf.rows);
  });

  it('does no numeric, date or boolean coercion and never evaluates spreadsheet-looking text', async () => {
    const parsed = await parser.parse(upload('a.csv', 'text/csv', Buffer.from('company_name,gst,city,remarks\r\n0012,2026-01-02,1e3,=cmd|\' /c calc\'!A1\r\n+1,TRUE,@SUM(1),-5\r\n')), 'master');
    expect(parsed.rows[0].data).toEqual({ company_name: '0012', gst: '2026-01-02', city: '1e3', remarks: "=cmd|' /c calc'!A1" });
    expect(parsed.rows[1].data).toEqual({ company_name: '+1', gst: 'TRUE', city: '@SUM(1)', remarks: '-5' });
  });

  it('treats a lead header that differs only by case as a duplicate', async () => {
    await expect(parser.parse(upload('a.csv', 'text/csv', Buffer.from('Company,company\r\nA,B')), 'lead')).rejects.toThrow('Duplicate import headers');
  });

  it('refuses an oversize file, a file whose declared size disagrees, and unsupported extensions', async () => {
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 0x61);
    await expect(parser.parse(upload('a.csv', 'text/csv', big), 'master')).rejects.toMatchObject({ status: 413 });
    await expect(parser.parse({ ...upload('a.csv', 'text/csv', Buffer.from('a\n1')), size: 999 }, 'master')).rejects.toThrow('does not match');
    for (const name of ['a.xls', 'a.xlsm', 'a.xlsb', 'a.txt', 'a.csv.exe', 'a']) {
      await expect(parser.parse(upload(name, 'text/csv', Buffer.from('a\n1')), 'master')).rejects.toMatchObject({ status: 400 });
    }
    await expect(parser.parse(upload('../a.csv', 'text/csv', Buffer.from('a\n1')), 'master')).rejects.toThrow('filename');
  });

  it('enforces 1,000 Lead rows and 5,000 master rows, counting data rows only', async () => {
    const make = (count: number) => Buffer.from(['company_name', ...Array.from({ length: count }, (_v, i) => `Co ${i}`)].join('\r\n'));
    await expect(parser.parse(upload('l.csv', 'text/csv', Buffer.from(['company', ...Array.from({ length: 1001 }, (_v, i) => `Co ${i}`)].join('\n'))), 'lead')).rejects.toMatchObject({ status: 413, message: 'Lead CSV import is limited to 1000 rows' });
    expect((await parser.parse(upload('l.csv', 'text/csv', Buffer.from(['company', ...Array.from({ length: 1000 }, (_v, i) => `Co ${i}`)].join('\n'))), 'lead')).rows).toHaveLength(1000);
    await expect(parser.parse(upload('m.csv', 'text/csv', make(5001)), 'master')).rejects.toMatchObject({ status: 413 });
    expect((await parser.parse(upload('m.csv', 'text/csv', make(5000)), 'master')).rows).toHaveLength(5000);
  });

  it('refuses a malformed workbook with a 400, not a server error', async () => {
    const garbage = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('not really a workbook'.repeat(20))]);
    await expect(parser.parse(upload('bad.xlsx', XLSX, garbage), 'master')).rejects.toMatchObject({ status: 400, message: 'The workbook could not be read' });
    await expect(parser.parse(upload('bad.xlsx', 'text/csv', await book((sheet) => sheet.addRow(['a']))), 'master')).rejects.toThrow('XLSX content');
  });

  it('refuses spreadsheet error values, shared formulas and a file with no data rows; reads numeric cells as plain text', async () => {
    const withError = await book((sheet) => { sheet.addRow(['company_name']); sheet.getCell('A2').value = { error: '#REF!' } as any; });
    await expect(parser.parse(upload('e.xlsx', XLSX, withError), 'master')).rejects.toThrow('error values');
    await expect(parser.parse(upload('n.csv', 'text/csv', Buffer.from('company_name\r\n\r\n')), 'master')).rejects.toThrow('no data rows');
    const numeric = await book((sheet) => { sheet.addRow(['company_name', 'gst']); sheet.addRow(['Acme', 123]); });
    expect((await parser.parse(upload('n.xlsx', XLSX, numeric), 'master')).rows[0].data).toEqual({ company_name: 'Acme', gst: '123' });
  });
});

describe('WP-15 dryRun query parameter', () => {
  const parse = async (query: Record<string, unknown>) => {
    const dto = plainToInstance(SalesCrmImportQueryDto, query);
    return { dto, errors: await validate(dto) };
  };
  it('defaults to a dry-run and only an explicit true or false is accepted', async () => {
    expect((await parse({})).dto.dryRun).toBe(true);
    expect((await parse({ dryRun: 'true' })).dto.dryRun).toBe(true);
    expect((await parse({ dryRun: 'false' })).dto.dryRun).toBe(false);
    for (const value of ['garbage', '1', '0', 'TRUE', 'yes', '']) expect((await parse({ dryRun: value })).errors.length).toBeGreaterThan(0);
  });
});

describe('WP-15 export injection rules', () => {
  it('prefixes every dangerous leading character, including tab and carriage return', async () => {
    const rows = ['=1+1', '+1', '-1', '@x', '\tx', '\rx'].map((value) => ({ company_name: value }));
    const master = { list: jest.fn(async () => ({ items: rows, pagination: { total: rows.length, totalPages: 1 } })) };
    const tx = { salesCrmExportLog: { create: jest.fn(async ({ data }) => ({ id: 'e', ...data })) } };
    const service = new SalesCrmExportsService({ $transaction: async (callback: any) => callback(tx) } as any, master as any, { record: jest.fn() } as any);
    const text = (await service.masterCsv('vendors', { id: 'u' })).content.toString('utf8');
    for (const value of ["'=1+1", "'+1", "'-1", "'@x"]) expect(text).toContain(value);
    expect(text).toContain("'\tx"); expect(text).toContain("\"'\rx\"");
  });

  it('refuses more than 10,000 rows before generating anything or logging', async () => {
    const master = { list: jest.fn(async () => ({ items: [], pagination: { total: 10_001, totalPages: 101 } })) };
    const prisma = { $transaction: jest.fn() };
    await expect(new SalesCrmExportsService(prisma as any, master as any, { record: jest.fn() } as any).masterCsv('clients', { id: 'u' })).rejects.toMatchObject({ status: 413 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('WP-15 malformed CSV parity with the standalone parser', () => {
  const parser = new SalesCrmImportFileParser();
  it.each([
    ['a short row', 'company,poc,email\r\nAcme,Jane\r\n'],
    ['a long row', 'company,poc\r\nAcme,Jane,extra\r\n'],
    ['a stray quote in an unquoted field', 'company,poc\r\nAc"me,Jane\r\n'],
    ['an unclosed quote', 'company,poc\r\n"Acme,Jane\r\n'],
    ['text after a closing quote', 'company,poc\r\n"Acme"x,Jane\r\n'],
  ])('refuses %s as an unparseable file, like the standalone CRM', async (_label, text) => {
    await expect(parser.parse(upload('a.csv', 'text/csv', Buffer.from(text)), 'lead')).rejects.toMatchObject({ status: 400, message: 'Lead CSV file could not be parsed' });
    await expect(parser.parse(upload('a.csv', 'text/csv', Buffer.from(text)), 'master')).rejects.toMatchObject({ status: 400, message: 'CSV file could not be parsed' });
  });

  it('accepts doubled quotes, spaces around quoted fields, empty cells and a BOM', async () => {
    const parsed = await parser.parse(upload('a.csv', 'text/csv', Buffer.from('﻿company,poc\r\n "A ""q"" b" , \r\n,"x"\r\n')), 'master');
    expect(parsed.rows.map((row) => row.data)).toEqual([{ company: 'A "q" b', poc: '' }, { company: '', poc: 'x' }]);
  });

  it('refuses a workbook row that carries data beyond the header columns instead of silently dropping it', async () => {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('Data');
    sheet.addRow(['company_name']); sheet.addRow(['Acme', 'hidden extra']);
    await expect(parser.parse(upload('a.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.from(await workbook.xlsx.writeBuffer())), 'master')).rejects.toThrow('more cells than the header');
  });
});

describe('WP-15 export download response', () => {
  it('sends an attachment with the dated file name and exposes it to the browser, with no caching', async () => {
    const service = { masterCsv: jest.fn(async () => ({ fileName: 'clients-2026-11-16.csv', content: Buffer.from('a'), rowCount: 0 })) };
    const headers: Record<string, string> = {}; const sent: Buffer[] = [];
    const response: any = { setHeader: (name: string, value: string) => { headers[name] = value; }, send: (body: Buffer) => sent.push(body) };
    await new SalesCrmExportsController(service as any).master('clients', { id: 'u1' }, response);
    expect(headers['Content-Type']).toBe('text/csv; charset=utf-8');
    expect(headers['Content-Disposition']).toBe('attachment; filename="clients-2026-11-16.csv"');
    expect(headers['Access-Control-Expose-Headers']).toBe('Content-Disposition');
    expect(headers['Cache-Control']).toBe('private, no-store');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(sent).toHaveLength(1);
    await expect(new SalesCrmExportsController(service as any).master('nope', { id: 'u1' }, response)).rejects.toMatchObject({ status: 400 });
  });
});
