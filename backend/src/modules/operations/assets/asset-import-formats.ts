/**
 * The asset import in three formats: Excel (.xlsx), CSV and JSON.
 *
 * One list of sheets and headings (the workbook's) drives all three
 * templates, the three AI prompts and the reading. A CSV or JSON upload is
 * turned into the same workbook shape as an Excel upload, so every check and
 * the import itself stay exactly the same whatever the format.
 *
 *   CSV   one table; the first column "Sheet" says which sheet a row belongs to.
 *   JSON  { "sheets": { "<sheet name>": [ { "<heading>": value } ] }, "issues": [...] }
 *
 * Rows the AI was unsure about go to an ISSUES sheet (Excel), rows with Sheet
 * = ISSUES (CSV) or "issues" (JSON). Apex never imports them; it shows them.
 * The templates and prompts carry no employee data.
 */
import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { CURRENT_STATUS_CHOICES } from './asset-workbook-plan';

export type ImportFormat = 'xlsx' | 'csv' | 'json';
export interface TemplateSheet { name: string; headers: string[] }

/** Every row says where it came from in HR's original sheet. Apex shows them; the import ignores them. */
export const SOURCE_COLUMNS = ['Source sheet', 'Source row'] as const;
export const ISSUES_SHEET = 'ISSUES';
export const ISSUE_COLUMNS = ['Source sheet', 'Source row', 'Problem'] as const;
export const MAX_ROWS = 20_000;

export function formatOf(fileName: string | undefined): ImportFormat | null {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.json')) return 'json';
  return null;
}

const cellText = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const csvCell = (v: string) => (/[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const same = (a: unknown, b: string) => String(a ?? '').trim().toUpperCase() === b.toUpperCase();

/** All headings in sheet order, each once (sheets share some, such as Asset ID). */
export function allHeadings(sheets: TemplateSheet[]): string[] {
  const out: string[] = [];
  for (const s of sheets) for (const h of s.headers) if (!out.includes(h)) out.push(h);
  return out;
}

/** CSV template: the headings row only. Starts with a BOM so Excel opens it as UTF-8. */
export function csvTemplate(sheets: TemplateSheet[]): string {
  return `﻿${['Sheet', ...allHeadings(sheets), ...SOURCE_COLUMNS, 'Problem'].map(csvCell).join(',')}\r\n`;
}

/** JSON template: every sheet's headings, and empty lists to fill. */
export function jsonTemplate(sheets: TemplateSheet[]): string {
  return `${JSON.stringify({
    format: 'apex-asset-import',
    version: 1,
    columns: Object.fromEntries(sheets.map((s) => [s.name, [...s.headers, ...SOURCE_COLUMNS]])),
    sheets: Object.fromEntries(sheets.map((s) => [s.name, []])),
    issues: [],
  }, null, 2)}\n`;
}

/** RFC 4180: quoted fields, doubled quotes, CRLF or LF. */
export function readCsv(buffer: Buffer): string[][] {
  const content = buffer.toString('utf8').replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (quoted) {
      if (ch === '"') {
        if (content[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { row.push(field); field = ''; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && content[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (rows.length > MAX_ROWS + 1) throw new BadRequestException(`The file has more than ${MAX_ROWS} rows. Split it into smaller uploads.`);
      continue;
    }
    field += ch;
  }
  if (quoted) throw new BadRequestException('The CSV has a quote (") that is never closed. Nothing was read.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** A worksheet name Excel accepts, kept unique. */
function sheetName(wb: ExcelJS.Workbook, wanted: string) {
  const base = (wanted.replace(/[\\/?*[\]:]/g, ' ').trim() || 'Sheet').slice(0, 31);
  let name = base;
  for (let n = 2; wb.getWorksheet(name); n += 1) name = `${base.slice(0, 27)} (${n})`;
  return name;
}

/** Headings a known sheet keeps; an unknown sheet keeps every heading that has a value. */
function headingsFor(sheets: TemplateSheet[], name: string, rows: Array<Record<string, string>>, offered: string[]) {
  const known = sheets.find((s) => same(s.name, name));
  if (known) return [...known.headers, ...SOURCE_COLUMNS];
  return offered.filter((h) => rows.some((r) => r[h]?.trim()));
}

export interface ConvertedUpload { workbook: ExcelJS.Workbook; issues: Array<{ sheet: string; row: string; problem: string }> }

/**
 * A CSV upload as a workbook: one worksheet per Sheet value. Each row keeps
 * its CSV line number, so a problem is reported on the line HR sees.
 */
export function csvToWorkbook(buffer: Buffer, sheets: TemplateSheet[]): ConvertedUpload {
  const grid = readCsv(buffer);
  const headerAt = grid.findIndex((r) => r.some((c) => c.trim()));
  if (headerAt < 0) throw new BadRequestException('The CSV is empty.');
  const header = grid[headerAt].map((h) => h.trim());
  const sheetCol = header.findIndex((h) => same(h, 'Sheet'));
  if (sheetCol < 0) throw new BadRequestException('The CSV needs a "Sheet" column first, as in the CSV template.');
  const groups = new Map<string, Array<{ line: number; values: Record<string, string> }>>();
  const issues: ConvertedUpload['issues'] = [];
  for (let i = headerAt + 1; i < grid.length; i += 1) {
    const cells = grid[i];
    if (!cells.some((c) => c.trim())) continue;
    const values: Record<string, string> = {};
    header.forEach((h, c) => { if (h && c !== sheetCol) values[h] = cells[c] ?? ''; });
    const name = (cells[sheetCol] ?? '').trim();
    if (same(name, ISSUES_SHEET)) {
      issues.push({ sheet: values['Source sheet'] ?? '', row: values['Source row'] ?? '', problem: values['Problem'] ?? '' });
      continue;
    }
    if (!name) throw new BadRequestException(`CSV line ${i + 1}: the Sheet column is empty. Every row needs its sheet name.`);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push({ line: i + 1, values });
  }
  const workbook = new ExcelJS.Workbook();
  for (const [name, rows] of groups) {
    const ws = workbook.addWorksheet(sheetName(workbook, name));
    const headings = headingsFor(sheets, name, rows.map((r) => r.values), header.filter((_, c) => c !== sheetCol));
    ws.getRow(1).values = ['', ...headings];
    for (const r of rows) ws.getRow(r.line).values = ['', ...headings.map((h) => r.values[h] ?? '')];
  }
  return { workbook, issues };
}

/**
 * A JSON upload as a workbook: { "sheets": { name: [ { heading: value } ] } }.
 * Item n of a sheet becomes row n + 1 (the headings are row 1), the same
 * numbering as the Excel template.
 */
export function jsonToWorkbook(buffer: Buffer, sheets: TemplateSheet[]): ConvertedUpload {
  let body: any;
  try {
    body = JSON.parse(buffer.toString('utf8').replace(/^﻿/, ''));
  } catch (e: any) {
    throw new BadRequestException(`The JSON could not be read (${String(e?.message ?? 'not valid JSON').slice(0, 120)}). Nothing was read.`);
  }
  const data = body?.sheets;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new BadRequestException('The JSON needs a "sheets" object, as in the JSON template.');
  const workbook = new ExcelJS.Workbook();
  let total = 0;
  for (const [name, items] of Object.entries<any>(data)) {
    if (!Array.isArray(items)) throw new BadRequestException(`JSON sheet "${name}" must be a list of rows.`);
    if (!items.length) continue;
    total += items.length;
    if (total > MAX_ROWS) throw new BadRequestException(`The file has more than ${MAX_ROWS} rows. Split it into smaller uploads.`);
    const rows = items.map((item, i) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new BadRequestException(`JSON sheet "${name}" row ${i + 2}: each row must be an object of heading: value.`);
      return Object.fromEntries(Object.entries(item).map(([k, v]) => [k.trim(), cellText(v)]));
    });
    const offered = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const headings = headingsFor(sheets, name, rows, offered);
    const ws = workbook.addWorksheet(sheetName(workbook, name));
    ws.getRow(1).values = ['', ...headings];
    rows.forEach((r, i) => { ws.getRow(i + 2).values = ['', ...headings.map((h) => r[h] ?? '')]; });
  }
  const issues = (Array.isArray(body?.issues) ? body.issues : []).map((x: any) => ({
    sheet: cellText(x?.['Source sheet'] ?? x?.sourceSheet), row: cellText(x?.['Source row'] ?? x?.sourceRow), problem: cellText(x?.Problem ?? x?.problem),
  }));
  return { workbook, issues };
}

/** Rows of an ISSUES worksheet in an Excel upload. */
export function issuesFromWorksheet(ws: ExcelJS.Worksheet, read: (cell: ExcelJS.Cell) => unknown): ConvertedUpload['issues'] {
  const header = ws.getRow(1);
  const col = (name: string) => {
    for (let c = 1; c <= Math.max(ws.columnCount, 1); c += 1) if (same(read(header.getCell(c)), name)) return c;
    return 0;
  };
  const [s, r, p] = ISSUE_COLUMNS.map(col);
  const out: ConvertedUpload['issues'] = [];
  for (let n = 2; n <= ws.rowCount; n += 1) {
    const row = ws.getRow(n);
    const get = (c: number) => (c ? cellText(read(row.getCell(c))).trim() : '');
    const item = { sheet: get(s), row: get(r), problem: get(p) };
    if (item.sheet || item.row || item.problem) out.push(item);
  }
  return out;
}

const FORMAT_RULES: Record<ImportFormat, string> = {
  xlsx: [
    'OUTPUT: one Excel workbook (.xlsx) shaped exactly like the template I attached.',
    '- Keep every sheet name and every heading exactly as in the template, in the same order. Headings stay in row 1; data starts in row 2.',
    `- Put every row you are unsure about, or could not place, on a sheet named ${ISSUES_SHEET} with the headings: ${ISSUE_COLUMNS.join(', ')}.`,
    '- Format every cell as text, so leading zeros and long numbers are kept.',
  ].join('\n'),
  csv: [
    'OUTPUT: one CSV file (UTF-8, comma separated) with exactly the headings row of the template I attached.',
    '- The first column is "Sheet": write the template sheet name the row belongs to (for example ASSET MASTER SHEET).',
    '- Leave the cells of headings that do not belong to that sheet empty.',
    '- Put any cell that contains a comma, a quote or a line break in double quotes; write a quote inside as two quotes.',
    `- For every row you are unsure about, or could not place, add a row with Sheet = ${ISSUES_SHEET} and fill only ${ISSUE_COLUMNS.join(', ')}. Leave Problem empty on every other row.`,
  ].join('\n'),
  json: [
    'OUTPUT: one JSON file shaped exactly like the template I attached.',
    '- Keep "format" and "version". Fill "sheets": for each sheet name, a list of rows; each row is an object whose keys are exactly that sheet\'s headings from "columns".',
    '- Every value is a string (write "" for an empty cell). Never write numbers or true/false without quotes.',
    `- Put every row you are unsure about, or could not place, in "issues" as { ${ISSUE_COLUMNS.map((c) => `"${c}": "…"`).join(', ')} }.`,
    '- The file must be valid JSON: no comments, no trailing commas.',
  ].join('\n'),
};

/**
 * The prompt HR copies into ChatGPT or Claude together with the template and
 * their own sheet. No employee data: only the headings and the rules.
 */
export function assetImportPrompt(format: ImportFormat, sheets: TemplateSheet[]): string {
  const sheetList = sheets.map((s) => `- ${s.name}: ${s.headers.join(' | ')}`).join('\n');
  return [
    'You are moving data from my asset workbook into the Apex OS asset import template. I have attached two files: my original workbook and the Apex template.',
    '',
    'Accuracy matters more than anything else. A wrong or invented value is worse than an empty cell.',
    '',
    'THE TEMPLATE SHEETS AND THEIR HEADINGS:',
    sheetList,
    `Every sheet also has two last columns: ${SOURCE_COLUMNS.join(' and ')}.`,
    '',
    'RULES:',
    '1. Use code (a script) to read my file and write the output. Do not retype values by hand.',
    '2. Copy every value exactly as it is in my file. Do not correct spellings, names, IDs or amounts. Do not guess, fill gaps or invent anything. If a value is not in my file, leave the cell empty.',
    '3. Every data row of my file must appear exactly once in the output, or be listed in the issues. Do not drop, merge, split, sort or remove duplicates.',
    `4. In ${SOURCE_COLUMNS[0]} write the name of the sheet of my file the row came from, and in ${SOURCE_COLUMNS[1]} its row number there.`,
    '5. Put each column of my file under the template heading that means the same thing. If no heading fits, leave that column out and say so in the issues.',
    '6. MERGED CELLS: if a cell is merged down several rows (one Asset ID or name covering many rows), write its value on EVERY row it covers. That is what the sheet shows, not a guess. A cell merged across a whole row (such as "MOBILE - JUNE" or a company name) is a title, not a record.',
    '7. Dates: write them as yyyy-mm-dd (for example 2026-04-15). If a date could be read two ways (such as 04/05/2026), keep it as written and list the row in the issues. Text that is not a date (such as NA) stays as written.',
    '8. Month columns (Month in RENT SHEET and RECHARGE SHEET) are not dates: keep them as written (for example AUGUST or Aug-26).',
    '9. Keep Employee IDs, asset IDs, phone and serial numbers exactly as written, including leading zeros, letters and dashes.',
    `10. Some columns have fixed choices. These values are fine as written in any capital letters, so do NOT list them as doubts: Current Status = ${CURRENT_STATUS_CHOICES.join(', ')}, Active (same as With employee) or Not Active (a person who had it before); Owned/Rent = Owned, Rent or Rented; Returned? = Yes, No, Returned or Not Returned; Paid? = Yes, No, Paid or Not Paid; Charger = Yes or No. Any other value in these columns: keep it as written and list the row in the issues.`,
    '11. For a cell with a formula, use the value the sheet shows. Do not list formulas as doubts.',
    '12. Leave out blank rows and do not list them. Leave out section titles, repeated heading rows and totals, and list each one in the issues (one line each) so nothing is lost silently.',
    '13. When you are unsure about anything else, do not decide: list it in the issues with the source sheet, source row and what the doubt is.',
    '',
    FORMAT_RULES[format],
    '',
    'BEFORE YOU ANSWER, CHECK:',
    '- For each sheet of my file: data rows in my file = rows in the output + rows listed in the issues.',
    '- No value appears in the output that is not in my file.',
    '- No row that sits inside a merged area has that merged column empty.',
    '',
    'ANSWER WITH: the file to download, then a short report: rows read per sheet of my file, rows written per template sheet, merged cells filled, number of issues. Nothing else.',
    'If you could not finish (the file was too long, or you were cut off), say so clearly at the top and say where you stopped. Never send a partial file as if it were complete.',
  ].join('\n');
}

/**
 * Why an .xlsx upload could not be opened, in HR's words: a real .xlsx is a zip ("PK");
 * a password-locked one, or an old .xls, is an Office "compound file" (D0 CF 11 E0),
 * and a locked one holds an "EncryptedPackage" part. Anything else is not Excel at all.
 */
export function unreadableExcelReason(buffer: Buffer): string {
  const b = Buffer.from(buffer ?? []);
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b) return 'This Excel file could not be opened. It may be damaged: open it in Excel, save it again, then upload it.';
  if (b.length >= 4 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) {
    return b.includes(Buffer.from('EncryptedPackage', 'utf16le'))
      ? 'This Excel file has a password. Remove the password in Excel, then upload it again.'
      : 'This is an old Excel file (.xls). Open it in Excel, save it as .xlsx, then upload it.';
  }
  return 'This is not an Excel file. Choose an .xlsx file, or a CSV or JSON file.';
}

/** The upload has no sheet Apex knows (for example an attendance sheet). */
export const NOT_AN_ASSET_SHEET = 'This does not look like an asset sheet: Apex found no Asset ID column. Check you picked the right file, or start from the Excel template.';
