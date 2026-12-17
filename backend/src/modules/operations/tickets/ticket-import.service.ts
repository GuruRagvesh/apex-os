import { BadRequestException, Injectable } from '@nestjs/common';
import type { Cell } from '../../platform/attendance/import/import-rows';
import { csvTemplate, jsonTemplate, readTemplateUpload, xlsxTemplate, type ImportFormat, type UploadIssue } from '../../platform/attendance/import/template-upload';
import { TICKET_SPEC } from './ticket-import-formats';

// Header lookup is case-insensitive and accepts a few common header variants, so
// a re-ordered or lightly renamed copy of the template (ticket-import-formats) still maps.
const HEADER_TO_KEY: Record<string, string> = {
  'type': 'type', 'request type': 'type',
  'title': 'title',
  'description': 'description',
  'department': 'department',
  'task type / category': 'taskType', 'task type': 'taskType', 'category': 'taskType',
  'subtype': 'subtype',
  'assigned to email': 'assigneeEmail', 'assignee email': 'assigneeEmail',
  'assigned to name': 'assigneeName', 'assignee name': 'assigneeName', 'assigned to': 'assigneeName', 'assignee': 'assigneeName',
  'source sheet': 'sourceSheet', 'source row': 'sourceRow',
  'priority': 'priority',
  'due date': 'dueDate',
  'due time': 'dueTime',
  'est hours': 'estHours', 'estimated hours': 'estHours',
  'est minutes': 'estMinutes', 'estimated minutes': 'estMinutes',
  'project': 'project',
  'schedule start': 'scheduleStart', 'scheduled start': 'scheduleStart',
  'schedule end': 'scheduleEnd', 'scheduled end': 'scheduleEnd',
  'notes': 'notes',
};

// exceljs gives back a JS Date for any cell Excel treats as a date/time, built
// from the cell's UTC-serialized components — read those components back
// literally (don't re-interpret through any timezone) so "2026-06-26" typed
// into a date cell round-trips as that exact calendar date, not shifted by
// whatever timezone happens to be running this process.
function cellText(cell: any): string {
  const value = cell?.value;
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    const hh = value.getUTCHours();
    const mm = value.getUTCMinutes();
    if (hh === 0 && mm === 0) return `${y}-${m}-${d}`;
    return `${y}-${m}-${d}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  if (typeof value === 'object') {
    if ('text' in value) return String(value.text).trim();
    if ('richText' in value) return value.richText.map((t: any) => t.text).join('').trim();
    if ('result' in value) return String(value.result ?? '').trim();
  }
  return String(value).trim();
}

export interface ImportRawRow {
  row: number; // 1-based data row number, header excluded (row 1 in the sheet = data row 1)
  raw: Record<string, string>;
}

@Injectable()
export class TicketImportService {
  /** The Excel template (headings only, no example row, plus an ISSUES sheet for an AI's doubts). */
  async generateTemplate(): Promise<Buffer> {
    return Buffer.from(await xlsxTemplate(TICKET_SPEC).xlsx.writeBuffer());
  }

  /** The template in one format, as a download body. */
  async template(format: ImportFormat): Promise<{ filename: string; type: string; body: Buffer | string }> {
    if (format === 'csv') return { filename: 'apex-ticket-import-template.csv', type: 'text/csv; charset=utf-8', body: csvTemplate(TICKET_SPEC) };
    if (format === 'json') return { filename: 'apex-ticket-import-template.json', type: 'application/json; charset=utf-8', body: jsonTemplate(TICKET_SPEC) };
    return { filename: 'apex-ticket-import-template.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: await this.generateTemplate() };
  }

  async parseRows(buffer: Buffer, fileName = 'tickets.xlsx'): Promise<ImportRawRow[]> {
    return (await this.parseUpload(buffer, fileName)).rows;
  }

  /**
   * The ticket rows of an Excel, CSV or JSON file (the template, or a filled
   * copy from an AI), and the AI's doubts apart (never imported). The headings
   * row is the first row with two or more ticket headings; row numbers count
   * data rows from 1, as before.
   */
  async parseUpload(buffer: Buffer, fileName = 'tickets.xlsx'): Promise<{ rows: ImportRawRow[]; issues: UploadIssue[] }> {
    const { sheets, issues } = await readTemplateUpload(buffer, fileName, TICKET_SPEC);
    const sheet = sheets.find((x) => x.name.trim().toUpperCase() === TICKET_SPEC.sheet) ?? sheets[0];
    if (!sheet) throw new BadRequestException('The file has no sheets.');
    const grid = sheet.grid;
    const keysOf = (row: Cell[] | undefined) => (row ?? []).map((c) => HEADER_TO_KEY[gridText(c).toLowerCase()]);
    let headerAt = grid.slice(0, 10).findIndex((r) => keysOf(r).filter(Boolean).length >= 2);
    if (headerAt < 0) headerAt = Math.max(0, grid.findIndex((r) => (r ?? []).some((c) => gridText(c))));

    const colIndexByKey: Record<string, number> = {};
    keysOf(grid[headerAt]).forEach((key, i) => { if (key && colIndexByKey[key] === undefined) colIndexByKey[key] = i; });

    const rows: ImportRawRow[] = [];
    for (let i = headerAt + 1; i < grid.length; i += 1) {
      const raw: Record<string, string> = {};
      for (const [key, col] of Object.entries(colIndexByKey)) raw[key] = DATE_KEYS.has(key) ? dateText(grid[i]?.[col]) : gridText(grid[i]?.[col]);
      const data = Object.entries(raw).filter(([k]) => k !== 'sourceSheet' && k !== 'sourceRow');
      if (data.every(([, v]) => !v)) continue;
      rows.push({ row: i - headerAt, raw });
    }
    return { rows, issues };
  }
}

const DATE_KEYS = new Set(['dueDate', 'scheduleStart', 'scheduleEnd']);
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

/**
 * A date column's cell as text. A real date put into a text-formatted cell
 * comes back as Excel's day number (46199 = 2026-06-26): read it as that day,
 * with its time when it has one. Any other value is read as text.
 */
function dateText(value: Cell | any): string {
  if (typeof value === 'number' && value >= 20_000 && value <= 80_000) {
    return gridText(new Date(EXCEL_EPOCH_UTC + Math.round(value * 86_400) * 1000));
  }
  return gridText(value);
}

/** A cell of a read sheet as text: dates as yyyy-mm-dd (with THH:MM when a time is set), links and rich text as their text. */
function gridText(value: Cell | any): string {
  return cellText({ value });
}
