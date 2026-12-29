/**
 * One-table imports in three formats: Excel (.xlsx), CSV and JSON.
 *
 * An import that reads one table (leave balances, attendance) names its sheet
 * and its headings once in a TemplateSpec; this builds the three empty
 * templates, the OUTPUT part of the AI prompt, and reads what comes back into
 * sheets of cells for that import's own any-layout reader. Nothing here knows
 * what the columns mean.
 *
 * Rows the AI was unsure about go to an ISSUES sheet (Excel), rows with
 * Sheet = ISSUES (CSV) or "issues" (JSON): returned apart, never imported.
 * HR's own .xlsx / .csv passes through unchanged. No employee data in a template.
 */
import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { MAX_IMPORT_BYTES, type Cell } from './import-rows';
import { readWorkbookSheets } from './read-workbook';

export type ImportFormat = 'xlsx' | 'csv' | 'json';
export const ISSUES_SHEET = 'ISSUES';
export const ISSUE_COLUMNS = ['Source sheet', 'Source row', 'Problem'] as const;
/** The instructions sheet of an Excel template: for people, never read as data. */
export const HELP_SHEET = 'HOW TO FILL';
export const SOURCE_COLUMNS = ['Source sheet', 'Source row'] as const;
export interface UploadIssue { sheet: string; row: string; problem: string }
export type UploadSheet = { name: string; grid: Cell[][] };

/** How one column is filled, for the template's drop-downs, checks and instructions. */
export interface TemplateColumn {
  /** The format in words, such as "hh:mm AM/PM". */
  format: string;
  example: string;
  fill: string;
  help: string;
  required?: boolean;
  /** Offered as a drop-down in Excel and listed in the JSON template. */
  choices?: readonly string[];
  width?: number;
  /** Excel number format; text ("@") for textHeadings. */
  numFmt?: string;
  /** Excel formula a typed value must meet; {cell} is the cell in row 2. */
  check?: string;
}

/** One import's template: its sheet name, its headings (Source columns last) and the JSON "format" tag. */
export interface TemplateSpec {
  sheet: string;
  headings: readonly string[];
  jsonFormat: string;
  /** Headings whose JSON values may be numbers; every other value is a string. */
  numberHeadings?: readonly string[];
  /** Headings kept as text in Excel (IDs, dates, times). */
  textHeadings?: readonly string[];
  /** How each heading is filled. Without it the template holds headings only. */
  columns?: Readonly<Record<string, TemplateColumn>>;
  /** Cells to mark in Excel while the sheet is filled. {Heading} in a formula is that column in row 2, {Heading:all} the whole column. */
  marks?: ReadonlyArray<{ headings: readonly string[]; when: string; level: 'fix' | 'check' }>;
  /** Extra lines under the column list of the instructions sheet. */
  notes?: ReadonlyArray<readonly [string, string]>;
}

/** Rows of an Excel template that carry drop-downs and checks. */
const TEMPLATE_ROWS = 6000;
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb }, bgColor: { argb } });

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const same = (a: unknown, b: string) => text(a).toUpperCase() === b.toUpperCase();
const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function formatOf(fileName: string | undefined): ImportFormat | null {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.json')) return 'json';
  return null;
}

export function xlsxTemplate(spec: TemplateSpec): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Apex OS';
  const add = (name: string, headings: readonly string[], asText: readonly string[] = []) => {
    const ws = wb.addWorksheet(name);
    ws.addRow([...headings]);
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    headings.forEach((h, i) => {
      const col = ws.getColumn(i + 1);
      col.width = Math.max(14, h.length + 3);
      if (asText.includes(h)) col.numFmt = '@';
    });
  };
  add(spec.sheet, spec.headings, spec.textHeadings);
  add(ISSUES_SHEET, ISSUE_COLUMNS);
  if (spec.columns) {
    guideColumns(wb.worksheets[0], spec, spec.columns);
    addHelpSheet(wb, spec, spec.columns);
  }
  return wb;
}

/** Colours, drop-downs and checks on the data sheet, so mistakes show while it is filled. */
function guideColumns(ws: ExcelJS.Worksheet, spec: TemplateSpec, columns: Readonly<Record<string, TemplateColumn>>) {
  const letter = (heading: string) => ws.getColumn(spec.headings.indexOf(heading) + 1).letter;
  const last = TEMPLATE_ROWS + 1;
  spec.headings.forEach((heading, i) => {
    const info = columns[heading];
    if (!info) return;
    const col = ws.getColumn(i + 1);
    if (info.width) col.width = info.width;
    if (info.numFmt) col.numFmt = info.numFmt;
    const head = ws.getCell(1, i + 1);
    head.numFmt = '@';
    head.fill = solid(info.required ? 'FFFED7AA' : 'FFE2E8F0');
    const rule = info.choices
      ? { type: 'list', formulae: [`"${info.choices.join(',')}"`] }
      : info.check
        ? { type: 'custom', formulae: [info.check.split('{cell}').join(`${col.letter}2`)] }
        : null;
    if (!rule) return;
    const message = info.choices ? `Choose: ${info.choices.join(', ')}.` : `Write it as ${info.format}, for example ${info.example}.`;
    // exceljs has range validations at run time but not in its types.
    (ws as any).dataValidations.add(`${col.letter}2:${col.letter}${last}`, {
      ...rule, allowBlank: true, showErrorMessage: true, errorStyle: 'stop', errorTitle: heading, error: message,
      showInputMessage: true, promptTitle: heading, prompt: message,
    });
  });
  (spec.marks ?? []).forEach((mark, i) => {
    const formula = mark.when
      .replace(/\{([^{}:]+):all\}/g, (_, h) => `$${letter(h)}$2:$${letter(h)}$${last}`)
      .replace(/\{([^{}:]+)\}/g, (_, h) => `$${letter(h)}2`);
    for (const h of mark.headings) {
      ws.addConditionalFormatting({
        ref: `${letter(h)}2:${letter(h)}${last}`,
        rules: [{ type: 'expression', priority: i + 1, formulae: [formula], style: { fill: solid(mark.level === 'fix' ? 'FFFECACA' : 'FFFDE68A') } }],
      });
    }
  });
}

function addHelpSheet(wb: ExcelJS.Workbook, spec: TemplateSpec, columns: Readonly<Record<string, TemplateColumn>>) {
  const ws = wb.addWorksheet(HELP_SHEET);
  ws.addRow(['Column', 'Fill it?', 'Format', 'Example', 'Choices', 'What to write']);
  for (const h of spec.headings) {
    const c = columns[h];
    if (c) ws.addRow([h, c.fill, c.format, c.example, c.choices?.join(', ') ?? '', c.help]);
  }
  ws.addRow([]);
  for (const [name, note] of spec.notes ?? []) {
    const r = ws.addRow([name, note]);
    ws.mergeCells(r.number, 2, r.number, 6);
    r.height = 32;
  }
  [20, 24, 26, 18, 30, 62].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.eachRow((r) => r.eachCell((c, i) => {
    c.numFmt = '@';
    c.alignment = { wrapText: true, vertical: 'top' };
    if (r.number === 1 || i === 1) c.font = { bold: true };
    if (r.number === 1) c.fill = solid('FFE2E8F0');
  }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

/** CSV template: the headings row only, "Sheet" first, "Problem" last. BOM so Excel opens it as UTF-8. */
export function csvTemplate(spec: TemplateSpec): string {
  return `﻿${['Sheet', ...spec.headings, 'Problem'].map(csvCell).join(',')}\r\n`;
}

export function jsonTemplate(spec: TemplateSpec): string {
  // How each column is written; for whoever fills the file, not read back.
  const columnFormats = spec.columns && Object.fromEntries(Object.entries(spec.columns).map(([h, c]) => [h, {
    required: Boolean(c.required), format: c.format, example: c.example, ...(c.choices ? { choices: c.choices } : {}),
  }]));
  return `${JSON.stringify({ format: spec.jsonFormat, version: 1, columns: [...spec.headings], ...(columnFormats ? { columnFormats } : {}), rows: [], issues: [] }, null, 2)}\n`;
}

/** An upload as sheets of cells, the AI's doubts taken out. */
export async function readTemplateUpload(buffer: Buffer, fileName: string, spec: TemplateSpec): Promise<{ sheets: UploadSheet[]; issues: UploadIssue[] }> {
  const format = formatOf(fileName);
  if (!format) throw new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.');
  if (format === 'json') {
    if (buffer.byteLength > MAX_IMPORT_BYTES) {
      throw new BadRequestException(`That file is larger than ${Math.round(MAX_IMPORT_BYTES / 1024 / 1024)} MB. Split it into smaller uploads.`);
    }
    return jsonToSheets(buffer, spec);
  }
  const sheets = await readWorkbookSheets(buffer, fileName);
  const issues: UploadIssue[] = [];
  const kept: UploadSheet[] = [];
  for (const s of sheets) {
    if (same(s.name, HELP_SHEET)) continue;
    if (same(s.name, ISSUES_SHEET)) { issues.push(...issuesFromGrid(s.grid)); continue; }
    kept.push(format === 'csv' ? withoutIssueRows(s, issues) : s);
  }
  if (!kept.length) throw new BadRequestException('The file has no rows to import, only issues.');
  return { sheets: kept, issues };
}

/** The headings row's columns by name (first match). */
function headerIndex(row: Cell[] | undefined) {
  const at = new Map<string, number>();
  (row ?? []).forEach((c, i) => { const h = text(c).toUpperCase(); if (h && !at.has(h)) at.set(h, i); });
  return at;
}

function issuesFromGrid(grid: Cell[][]): UploadIssue[] {
  const at = headerIndex(grid[0]);
  const get = (row: Cell[], name: string) => { const i = at.get(name.toUpperCase()); return i === undefined ? '' : text(row[i]); };
  return grid.slice(1).map((r) => ({ sheet: get(r ?? [], 'Source sheet'), row: get(r ?? [], 'Source row'), problem: get(r ?? [], 'Problem') })).filter((x) => x.sheet || x.row || x.problem);
}

/** A CSV made from a template: rows with Sheet = ISSUES are doubts, not data. Other CSVs pass unchanged. */
function withoutIssueRows(sheet: UploadSheet, issues: UploadIssue[]): UploadSheet {
  const headerAt = sheet.grid.findIndex((r) => r?.some((c) => text(c)));
  if (headerAt < 0) return sheet;
  const at = headerIndex(sheet.grid[headerAt]);
  const sheetCol = at.get('SHEET');
  if (sheetCol === undefined) return sheet;
  const get = (row: Cell[], name: string) => { const i = at.get(name.toUpperCase()); return i === undefined ? '' : text(row[i]); };
  // Issue rows are blanked, not removed, so row numbers in messages match the CSV.
  const grid = sheet.grid.map((row, i) => {
    if (i <= headerAt || !same(row?.[sheetCol], ISSUES_SHEET)) return row;
    issues.push({ sheet: get(row, 'Source sheet'), row: get(row, 'Source row'), problem: get(row, 'Problem') });
    return [];
  });
  return { ...sheet, grid };
}

/** { "rows": [ { heading: value } ], "issues": [...] } as one sheet: headings in row 1, item n in row n + 1. */
function jsonToSheets(buffer: Buffer, spec: TemplateSpec): { sheets: UploadSheet[]; issues: UploadIssue[] } {
  let body: any;
  try {
    body = JSON.parse(buffer.toString('utf8').replace(/^﻿/, ''));
  } catch (e: any) {
    throw new BadRequestException(`The JSON could not be read (${String(e?.message ?? 'not valid JSON').slice(0, 120)}). Nothing was read.`);
  }
  if (!Array.isArray(body?.rows)) throw new BadRequestException('The JSON needs a "rows" list, as in the JSON template.');
  const rows = body.rows.map((item: any, i: number) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new BadRequestException(`JSON row ${i + 2}: each row must be an object of heading: value.`);
    return item as Record<string, unknown>;
  });
  const extra = [...new Set(rows.flatMap((r: Record<string, unknown>) => Object.keys(r)))].filter((k) => !spec.headings.includes(k as string)) as string[];
  // A file made from an earlier template has its old headings; an unused new one beside them would hide their values.
  const used = spec.headings.filter((h) => !extra.length || rows.some((r: Record<string, unknown>) => h in r));
  const headings = [...used, ...extra];
  const value = (v: unknown): Cell => (v === null || v === undefined ? '' : typeof v === 'number' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const grid: Cell[][] = [headings, ...rows.map((r: Record<string, unknown>) => headings.map((h) => value(r[h])))];
  const issues = (Array.isArray(body?.issues) ? body.issues : []).map((x: any) => ({
    sheet: text(x?.['Source sheet'] ?? x?.sourceSheet), row: text(x?.['Source row'] ?? x?.sourceRow), problem: text(x?.Problem ?? x?.problem),
  }));
  return { sheets: [{ name: spec.sheet, grid }], issues };
}

/**
 * The OUTPUT part of a prompt that works with or without the template attached:
 * the whole layout is written out, so the AI can build the file itself.
 */
export function standaloneOutputRules(format: ImportFormat, spec: TemplateSpec): string {
  const numbers = spec.numberHeadings?.length ? `, except that ${spec.numberHeadings.join(', ')} may be numbers` : '';
  const optional = (own: string) => `${own} The full layout is written here, so you do not need the template file. Never stop, wait or ask for it.`;
  const rules: Record<ImportFormat, string[]> = {
    xlsx: [
      optional('OUTPUT: one new Excel workbook (.xlsx) that you create in the Apex template layout.'),
      spec.columns
        ? `- If I did attach the Apex template, fill a copy of it instead and leave its ${HELP_SHEET} sheet as it is. If I did not, do not create a ${HELP_SHEET} sheet.`
        : '- If I did attach the Apex template, fill a copy of it instead.',
      `- First sheet, named ${spec.sheet}: these ${spec.headings.length} headings in row 1, one per column starting at column A, spelled and ordered exactly like this, with nothing above them: ${spec.headings.join(' | ')}. Data starts in row 2.`,
      `- Second sheet, named ${ISSUES_SHEET}: the headings ${ISSUE_COLUMNS.join(' | ')} in row 1, then every doubt, one per line. Create it even when there are no doubts.`,
      '- No other sheets, columns, title rows or total rows.',
      spec.textHeadings?.length ? `- Format ${spec.textHeadings.join(', ')} cells as text.` : '',
      `- Look: row 1 bold with a light fill and frozen${spec.columns ? `; column widths ${spec.headings.map((h) => `${h} ${spec.columns![h]?.width ?? 14}`).join(', ')}` : ''}.`,
    ],
    csv: [
      optional('OUTPUT: one CSV file (UTF-8, comma separated) in the Apex template layout.'),
      `- The first line is exactly: ${['Sheet', ...spec.headings, 'Problem'].map(csvCell).join(',')}`,
      `- Sheet: write ${spec.sheet} on every data row. Leave Problem empty on those rows.`,
      `- For every doubt add a row with Sheet = ${ISSUES_SHEET} and fill only ${ISSUE_COLUMNS.join(', ')}.`,
      '- Put any cell that contains a comma, a quote or a line break in double quotes; write a quote inside as two quotes.',
    ],
    json: [
      optional('OUTPUT: one JSON file in the Apex template layout.'),
      `- Start from exactly this: ${JSON.stringify({ format: spec.jsonFormat, version: 1, columns: [...spec.headings], rows: [], issues: [] })}`,
      '- Fill "rows": one object per row, whose keys are exactly the headings in "columns".',
      `- Write every value as a string ("" for an empty cell)${numbers}.`,
      `- Put every doubt in "issues" as { ${ISSUE_COLUMNS.map((c) => `"${c}": "…"`).join(', ')} }.`,
      '- The file must be valid JSON: no comments, no trailing commas.',
    ],
  };
  return rules[format].filter(Boolean).join('\n');
}

/** The OUTPUT part of an AI prompt: how to write the answer in the attached template. */
export function outputRules(format: ImportFormat, spec: TemplateSpec): string {
  const asText = spec.textHeadings?.length ? `- Format ${spec.textHeadings.join(', ')} cells as text.` : '';
  const numbers = spec.numberHeadings?.length ? `, except that ${spec.numberHeadings.join(', ')} may be numbers` : '';
  const rules: Record<ImportFormat, string[]> = {
    xlsx: [
      'OUTPUT: one Excel workbook (.xlsx) shaped exactly like the template I attached.',
      `- Sheet ${spec.sheet}: the headings in row 1 exactly as in the template, in the same order; data from row 2.`,
      `- Sheet ${ISSUES_SHEET} with the headings ${ISSUE_COLUMNS.join(', ')}: every doubt, one per line.`,
      asText,
      spec.columns ? `- Leave the sheet ${HELP_SHEET} as it is. It explains the columns and holds no data.` : '',
    ],
    csv: [
      'OUTPUT: one CSV file (UTF-8, comma separated) with exactly the headings row of the template I attached.',
      `- The first column is "Sheet": write ${spec.sheet} on every data row.`,
      `- For every doubt add a row with Sheet = ${ISSUES_SHEET} and fill only ${ISSUE_COLUMNS.join(', ')}. Leave Problem empty on every other row.`,
      '- Put any cell that contains a comma, a quote or a line break in double quotes; write a quote inside as two quotes.',
    ],
    json: [
      'OUTPUT: one JSON file shaped exactly like the template I attached.',
      '- Keep "format" and "version". Fill "rows": one object per row, whose keys are exactly the headings in "columns".',
      `- Write every value as a string ("" for an empty cell)${numbers}.`,
      `- Put every doubt in "issues" as { ${ISSUE_COLUMNS.map((c) => `"${c}": "…"`).join(', ')} }.`,
      '- The file must be valid JSON: no comments, no trailing commas.',
    ],
  };
  return rules[format].filter(Boolean).join('\n');
}
