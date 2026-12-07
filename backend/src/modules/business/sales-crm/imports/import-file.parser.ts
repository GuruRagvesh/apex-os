import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { Readable } from 'stream';

export interface ParsedImportRow { rowNumber: number; data: Record<string, string>; }
export interface ParsedImportFile { headers: string[]; rows: ParsedImportRow[]; source: 'LEAD_CSV' | 'MASTER_CSV' | 'MASTER_XLSX'; }

const CSV_MIME = new Set(['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel']);
const XLSX_MIME = new Set(['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream']);
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_COLUMNS = 100;
/** A worksheet may declare far more rows than it holds data; refuse absurd extents before walking them. */
const MAX_SHEET_ROWS = 50_000;

@Injectable()
export class SalesCrmImportFileParser {
  async parse(file: Express.Multer.File, kind: 'lead' | 'master'): Promise<ParsedImportFile> {
    if (!file?.buffer?.length) throw new BadRequestException(kind === 'lead' ? 'CSV file is required' : 'An import file is required');
    if (file.size !== file.buffer.length) throw new BadRequestException('Import file size does not match its content');
    if (file.size > MAX_BYTES) throw new PayloadTooLargeException('Import file must not exceed 5 MB');
    if (file.originalname.length > 255 || /[\\/\0-\x1f\x7f]/.test(file.originalname)) throw new BadRequestException('Import filename is invalid');
    const extension = file.originalname.toLowerCase().split('.').pop();
    const isCsv = extension === 'csv';
    const isXlsx = extension === 'xlsx';
    if (kind === 'lead' && !isCsv) throw new BadRequestException('Only CSV lead imports are supported');
    if (!isCsv && !isXlsx) throw new BadRequestException('Import supports CSV and XLSX files only');
    if (isCsv && (!CSV_MIME.has(file.mimetype) || file.buffer.includes(0))) throw new BadRequestException('CSV content does not match its file type');
    if (isXlsx && (!XLSX_MIME.has(file.mimetype) || file.buffer[0] !== 0x50 || file.buffer[1] !== 0x4b)) throw new BadRequestException('XLSX content does not match its file type');

    const unreadable = kind === 'lead' ? 'Lead CSV file could not be parsed' : isCsv ? 'CSV file could not be parsed' : 'The workbook could not be read';
    if (isCsv && !this.wellFormedCsv(file.buffer.toString('utf8'))) throw new BadRequestException(unreadable);
    const workbook = new ExcelJS.Workbook();
    try {
      if (isCsv) await workbook.csv.read(Readable.from(file.buffer) as any, { map: (value: string) => value });
      else await workbook.xlsx.load(file.buffer as any, { ignoreNodes: ['dataValidations'] } as any);
    } catch {
      throw new BadRequestException(unreadable);
    }
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new BadRequestException('The workbook has no worksheet');
    if (sheet.rowCount > MAX_SHEET_ROWS) throw new PayloadTooLargeException('The worksheet is too large to import');
    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: true }, (cell, column) => {
      if (column > MAX_COLUMNS) throw new BadRequestException(`Import files are limited to ${MAX_COLUMNS} columns`);
      const raw = this.cell(cell, true).replace(/^\uFEFF/, '').trim();
      headers[column - 1] = kind === 'lead' ? raw.toLowerCase() : raw;
    });
    if (!headers.length || headers.every((header) => !header)) throw new BadRequestException('The import header row is empty');
    if (headers.some((header) => !header)) throw new BadRequestException('Import headers cannot be blank');
    const duplicates = headers.filter((header, index) => headers.indexOf(header) !== index);
    if (duplicates.length) throw new BadRequestException(`Duplicate import headers: ${[...new Set(duplicates)].join(', ')}`);
    const limit = kind === 'lead' ? 1000 : 5000;
    const rows: ParsedImportRow[] = [];
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
      const row = sheet.getRow(rowNumber);
      const blank = row.cellCount <= 1 && !this.cell(row.getCell(1), false).trim();
      // The standalone CRM refused a CSV whose rows do not all have the header's number of fields; so do we.
      if (isCsv && !blank && row.cellCount !== headers.length) throw new BadRequestException(unreadable);
      for (let column = headers.length + 1; column <= row.cellCount; column += 1) {
        if (this.cell(row.getCell(column), false).trim()) throw new BadRequestException('A data row has more cells than the header row');
      }
      const data = Object.fromEntries(headers.map((header, index) => [header, this.cell(row.getCell(index + 1), false).trim()]));
      if (!Object.values(data).some(Boolean)) continue;
      if (rows.length >= limit) throw new PayloadTooLargeException(kind === 'lead' ? 'Lead CSV import is limited to 1000 rows' : `Import is limited to ${limit} data rows`);
      rows.push({ rowNumber, data });
    }
    if (!rows.length) throw new BadRequestException('The import file has no data rows');
    return { headers, rows, source: kind === 'lead' ? 'LEAD_CSV' : isCsv ? 'MASTER_CSV' : 'MASTER_XLSX' };
  }

  /** RFC 4180 quoting only: a quote may open a field or be doubled inside one; a stray or unclosed quote is malformed. */
  private wellFormedCsv(text: string): boolean {
    type State = 'start' | 'plain' | 'quoted' | 'after';
    let state: State = 'start';
    for (let index = text.charCodeAt(0) === 0xfeff ? 1 : 0; index < text.length; index += 1) {
      const char = text[index];
      const newline = char === '\n' || char === '\r';
      if (state === 'start') {
        if (char === '"') state = 'quoted';
        else if (char !== ',' && !newline && char !== ' ' && char !== '\t') state = 'plain';
      } else if (state === 'plain') {
        if (char === '"') return false;
        if (char === ',' || newline) state = 'start';
      } else if (state === 'quoted') {
        if (char === '"') { if (text[index + 1] === '"') index += 1; else state = 'after'; }
      } else if (char === ',' || newline) state = 'start';
      else if (char !== ' ' && char !== '\t') return false;
    }
    return state !== 'quoted';
  }

  private cell(cell: ExcelJS.Cell, header: boolean): string {
    const value: any = cell.value;
    if (value == null) return '';
    if (typeof value === 'object') {
      if ('formula' in value || 'sharedFormula' in value) throw new BadRequestException('Spreadsheet formulas are not allowed in import files');
      if ('error' in value) throw new BadRequestException('Spreadsheet error values are not allowed in import files');
      if ('richText' in value) return value.richText.map((item: any) => item.text).join('');
      if ('text' in value && 'hyperlink' in value) return String(value.text);
      if (value instanceof Date) return value.toISOString();
      throw new BadRequestException(header ? 'Import headers must be plain text' : 'Unsupported spreadsheet cell value');
    }
    return String(value);
  }
}
