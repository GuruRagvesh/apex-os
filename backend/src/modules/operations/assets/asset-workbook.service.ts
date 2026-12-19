import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../../prisma/prisma.service';
import { mergeWorkbookPlans, MergeReport } from './asset-workbook-merge';
import { buildChecks, nameChecks, type CheckItem } from './asset-checks';
import { apexEditChecks, keptValues, loadApexEdits, sheetOwnership } from './asset-apex-edits';
import { asDate, money } from './asset-sheet-values';
import { ASSET_STATES, CURRENT_STATUS_CHOICES, MasterRow, masterStatus, planAssets, SheetRow } from './asset-workbook-plan';
import { assetImportPrompt, csvTemplate, csvToWorkbook, formatOf, ISSUE_COLUMNS, ISSUES_SHEET, issuesFromWorksheet, jsonTemplate, jsonToWorkbook, NOT_AN_ASSET_SHEET, unreadableExcelReason, SOURCE_COLUMNS, type ConvertedUpload, type ImportFormat, type TemplateSheet } from './asset-import-formats';

const SHEETS = {
  MASTER: ['ASSET MASTER SHEET', 'ASSET MASTER'],
  ALLOCATION: ['ASSET ALLOCATION SHEET', 'ASSET ALLOCATION'],
  LAPTOPS: ['NEW LAPTOP LIST'],
  RENT: ['RENT SHEET'],
  RECHARGE: ['RECHARGE SHEET'],
  TYPES: ['LIST OF ASSETS'],
  REPAIRS: ['REPAIR LAPTOP LIST'],
} as const;

const HEADERS: Record<keyof typeof SHEETS, string[]> = {
  MASTER: ['Asset ID', 'Asset Type', 'Brand/Model', 'Specification', 'Model Number', 'Owned/Rent', 'Vendor Name', 'Purchase/Issue Date', 'Date of Return', 'Purchase Cost', 'Monthly Rent', 'Current Status', 'Current Employee', 'Employee ID'],
  ALLOCATION: ['From Date', 'To Date', 'Asset ID', 'Employee Name', 'Employee ID', 'Branch', 'Returned?', 'Vendor Name', 'Condition', 'Repairing Cost', 'Repairing Date', 'HOD/Manager'],
  LAPTOPS: ['Asset ID', 'Asset Type', 'Brand/Model', 'Specification', 'Model Number', 'Owned/Rent', 'Vendor Name', 'Purchase/Issue Date', 'Date of Return', 'Purchase Cost', 'Monthly Rent', 'Current Status', 'Current Employee', 'Employee ID', 'Charger'],
  RENT: ['Date', 'Month', 'Asset ID', 'Vendor', 'Employee Name', 'Specification', 'Model Name', 'Monthly Rent', 'Branch', 'Approved by', 'Paid?'],
  RECHARGE: ['Employee Name', 'Branch', 'Model', 'SIM', 'Number', 'Month', 'Last Recharge Date', 'Due Date', 'Plan', 'Amount'],
  TYPES: ['Asset Type'],
  REPAIRS: ['Company', 'Specification', 'Issues'],
};

type SheetKey = keyof typeof SHEETS;

/** Template columns with fixed choices: a drop-down in the Excel template, listed in the prompts. */
export const TEMPLATE_CHOICES: Record<string, readonly string[]> = {
  'Current Status': CURRENT_STATUS_CHOICES,
  'Owned/Rent': ['Owned', 'Rent'],
  'Returned?': ['Yes', 'No'],
  'Paid?': ['Yes', 'No'],
  'Charger': ['Yes', 'No'],
};
/** Rows of the Excel template that carry the drop-downs. */
const TEMPLATE_ROWS = 2000;

/** An empty template (any format), or a file whose tables have no rows. */
const NO_RECORDS = 'The file has headings but no asset rows. Nothing was imported.';

const HEADER_ALIASES: Partial<Record<SheetKey, Record<string, string[]>>> = {
  MASTER: {
    'Asset ID': ['Asset Code', 'Asset No', 'Asset Number'],
    'Asset Type': ['Type', 'Category', 'Asset Category'],
    'Brand/Model': ['Brand', 'Make/Model', 'Brand Model'],
    'Specification': ['Specifications', 'Specs', 'Configuration'],
    'Model Number': ['Model No', 'Serial Number', 'Serial No'],
    'Owned/Rent': ['Owned/Rented', 'Ownership', 'Asset Ownership', 'Owned or Rented'],
    'Vendor Name': ['Vendor', 'Supplier', 'Supplier Name'],
    'Purchase/Issue Date': ['Purchase Date', 'Issue Date', 'Purchase Issue Date'],
    'Date of Return': ['Return Date', 'Vendor Return Date'],
    'Purchase Cost': ['Cost', 'Purchase Price'],
    'Monthly Rent': ['Rent', 'Monthly Rental'],
    'Current Status': ['Status', 'Asset Status'],
    'Current Employee': ['Assigned To', 'Employee', 'Employee Name', 'Current User'],
    'Employee ID': ['Emp ID', 'Employee Code', 'Emp Code', 'Company ID', 'Employee No'],
  },
  LAPTOPS: {
    'Asset ID': ['Asset Code', 'Asset No', 'Asset Number'],
    'Asset Type': ['Type', 'Category', 'Asset Category'],
    'Brand/Model': ['Brand', 'Make/Model', 'Brand Model'],
    'Specification': ['Specifications', 'Specs', 'Configuration'],
    'Model Number': ['Model No', 'Serial Number', 'Serial No'],
    'Owned/Rent': ['Owned/Rented', 'Ownership', 'Asset Ownership', 'Owned or Rented'],
    'Vendor Name': ['Vendor', 'Supplier', 'Supplier Name'],
    'Purchase/Issue Date': ['Purchase Date', 'Issue Date', 'Purchase Issue Date'],
    'Date of Return': ['Return Date', 'Vendor Return Date'],
    'Purchase Cost': ['Cost', 'Purchase Price'],
    'Monthly Rent': ['Rent', 'Monthly Rental'],
    'Current Status': ['Status', 'Asset Status'],
    'Current Employee': ['Assigned To', 'Employee', 'Employee Name', 'Current User'],
    'Employee ID': ['Emp ID', 'Employee Code', 'Emp Code', 'Company ID', 'Employee No'],
    'Charger': ['Charger Included', 'Charger Available'],
  },
  ALLOCATION: {
    'From Date': ['Issue Date', 'Assigned Date', 'Allocation Date'],
    'To Date': ['Employee Return Date', 'Returned Date'],
    'Asset ID': ['Asset Code', 'Asset No', 'Asset Number'],
    'Employee Name': ['Employees Name', 'Employee', 'Assigned To'],
    'Employee ID': ['Emp ID', 'Employee Code', 'Emp Code', 'Company ID', 'Employee No'],
    'Branch': ['Department', 'Location'],
    'Returned?': ['Returned', 'Is Returned', 'Return Status'],
    'Vendor Name': ['Vendor', 'Supplier'],
    'Condition': ['Asset Condition', 'Condition at Issue'],
    'Repairing Cost': ['Repair Cost', 'Repair Amount'],
    'Repairing Date': ['Repair Date'],
    'HOD/Manager': ['HOD', 'Manager', 'Reporting Manager'],
  },
  RENT: {
    'Date': ['Payment Date', 'Entry Date'],
    'Month': ['Rental Month', 'Billing Month'],
    'Asset ID': ['Asset Code', 'Asset No', 'Asset Number'],
    'Vendor': ['Vendor Name', 'Supplier'],
    'Employee Name': ['Employees Name', 'Employee', 'Assigned To'],
    'Specification': ['Specifications', 'Specs', 'Configuration'],
    'Model Name': ['Model', 'Brand/Model', 'Brand Model'],
    'Monthly Rent': ['Rent', 'Monthly Rental', 'Rental Amount'],
    'Branch': ['Department', 'Location'],
    'Approved by': ['Approved By', 'Approver'],
    'Paid?': ['Paid', 'Payment Status'],
  },
  RECHARGE: {
    'Employee Name': ['Employees Name', 'Employee', 'Assigned To'],
    'Branch': ['Department', 'Location'],
    'Model': ['Phone Model', 'Mobile Model', 'Device'],
    'SIM': ['SIM Provider', 'Network', 'Operator'],
    'Number': ['Phone Number', 'Mobile Number', 'SIM Number', 'Assigned Number'],
    'Month': ['Recharge Month', 'Billing Month'],
    'Last Recharge Date': ['Recharge Date', 'Last Recharged'],
    'Due Date': ['Next Due Date', 'Expiry Date'],
    'Plan': ['Recharge Plan'],
    'Amount': ['Recharge Amount', 'Cost'],
  },
  TYPES: { 'Asset Type': ['Type', 'Asset Category', 'Category', 'List of Assets'] },
  REPAIRS: {
    'Company': ['Brand', 'Laptop Brand', 'Make'],
    'Specification': ['Specifications', 'Specs', 'Configuration'],
    'Issues': ['Issue', 'Problem', 'Fault', 'Repair Issue'],
  },
};

const norm = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/').replace(/[?:]/g, '').toUpperCase();
const text = (v: unknown) => String(v ?? '').trim();
const assetLookupKey = (v: unknown) => text(v).toUpperCase().replace(/\s+/g, '').replace(/-0+(\d+)$/, '-$1');
const yes = (v: unknown) => ['YES', 'Y', 'TRUE', '1', 'PAID', 'RETURNED'].includes(norm(v));
const monthStart = (v: unknown, fallback?: unknown) => {
  const d = asDate(v) ?? asDate(fallback);
  return d ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)) : null;
};

/** __srcSheet / __srcRow: where an AI-filled row came from in HR's own sheet (the Source columns). */
type ParsedSheet = {
  key: keyof typeof SHEETS; name: string;
  rows: Array<Record<string, unknown> & { __row: number; __srcSheet?: string; __srcRow?: string; __notes?: string[] }>;
  /** Headed columns Apex does not know: left out, listed in To check. */
  unknownColumns?: Array<{ heading: string; row: number; values: number }>;
};
/** "TOTAL", "Grand total", "Sub-total": a report line, not a record. */
const TOTAL_WORD = /^(GRAND |SUB[- ]?)?TOTALS?( AMOUNT)?$/;
/** Serial-number columns (S.No, Sr No): layout, not worth listing. */
const SERIAL = /^(S|SR|SL)\.? ?NO\.?$|^#$|^NO\.?$/;

const safeCellValue = (cell: ExcelJS.Cell): unknown => {
  try {
    const value: any = cell.value;
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return value;
    if (typeof value !== 'object') return value;
    if (Array.isArray(value.richText)) return value.richText.map((part: any) => part?.text ?? '').join('');
    if (Object.prototype.hasOwnProperty.call(value, 'result')) return value.result ?? '';
    if (Object.prototype.hasOwnProperty.call(value, 'text')) return value.text ?? '';
    return '';
  } catch {
    // Some real-world workbooks contain orphaned merge references. ExcelJS's
    // Cell.text getter throws for those cells, so imports must never depend on it.
    return '';
  }
};

@Injectable()
export class AssetWorkbookService {
  constructor(private readonly prisma: PrismaService) {}

  /** The template's sheets and headings: one list for the three templates, the prompts and the reading. */
  templateSheets(): TemplateSheet[] {
    return (Object.keys(SHEETS) as SheetKey[]).map(key => ({ name: SHEETS[key][0], headers: [...HEADERS[key]] }));
  }

  template(): ExcelJS.Workbook {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Apex OS';
    const add = (name: string, headings: string[]) => {
      const ws = wb.addWorksheet(name);
      ws.addRow(headings);
      const header = ws.getRow(1);
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      headings.forEach((h, i) => ws.getColumn(i + 1).width = Math.max(16, h.length + 3));
      // Columns with fixed choices get a drop-down, so HR picks a word Apex reads.
      headings.forEach((h, i) => {
        const choices = TEMPLATE_CHOICES[h];
        if (!choices) return;
        const col = ws.getColumn(i + 1).letter;
        (ws as any).dataValidations.add(`${col}2:${col}${TEMPLATE_ROWS}`, {
          type: 'list', allowBlank: true, formulae: [`"${choices.join(',')}"`],
          showErrorMessage: true, errorStyle: 'stop', errorTitle: h, error: `Pick one: ${choices.join(', ')}`,
        });
      });
    };
    for (const key of Object.keys(SHEETS) as Array<keyof typeof SHEETS>) add(SHEETS[key][0], [...HEADERS[key], ...SOURCE_COLUMNS]);
    add(ISSUES_SHEET, [...ISSUE_COLUMNS]);
    return wb;
  }

  csvTemplate() { return csvTemplate(this.templateSheets()); }
  jsonTemplate() { return jsonTemplate(this.templateSheets()); }
  /** The three AI prompts. No employee data. */
  prompts(): Record<ImportFormat, string> {
    const sheets = this.templateSheets();
    return { xlsx: assetImportPrompt('xlsx', sheets), csv: assetImportPrompt('csv', sheets), json: assetImportPrompt('json', sheets) };
  }

  private aliases(key: SheetKey) {
    const aliases = new Map<string, string>();
    for (const header of HEADERS[key]) {
      aliases.set(norm(header), header);
      for (const alias of HEADER_ALIASES[key]?.[header] ?? []) aliases.set(norm(alias), header);
    }
    return aliases;
  }

  private columnsForRow(ws: ExcelJS.Worksheet, rowNo: number, key: SheetKey, skip?: Set<number>) {
    const aliases = this.aliases(key);
    const found = new Map<number, string>();
    const row = ws.getRow(rowNo);
    for (let col = 1; col <= Math.min(Math.max(ws.columnCount, 1), 80); col++) {
      if (skip?.has(col)) continue;
      const header = aliases.get(norm(safeCellValue(row.getCell(col))));
      if (header) found.set(col, header);
    }
    return found;
  }

  private bestHeader(ws: ExcelJS.Worksheet, key: SheetKey) {
    let headerRow = 0;
    let columns = new Map<number, string>();
    for (let rowNo = 1; rowNo <= Math.min(ws.rowCount, 60); rowNo++) {
      const found = this.columnsForRow(ws, rowNo, key);
      if (found.size > columns.size) { headerRow = rowNo; columns = found; }
    }
    return { headerRow, columns };
  }

  private inferSheetKey(ws: ExcelJS.Worksheet): SheetKey | null {
    const named = (Object.keys(SHEETS) as SheetKey[]).find(key => SHEETS[key].some(name => norm(ws.name) === norm(name)));
    if (named) return named;
    const ranked = (Object.keys(SHEETS) as SheetKey[])
      .map(key => ({ key, score: this.bestHeader(ws, key).columns.size }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const minimum = best?.key === 'TYPES' ? 1 : best?.key === 'REPAIRS' ? 2 : 3;
    if (!best || best.score < minimum || (ranked[1]?.score === best.score && best.score < 5)) return null;
    return best.key;
  }

  private parseSheet(ws: ExcelJS.Worksheet, key: SheetKey): ParsedSheet {
    let { headerRow, columns } = this.bestHeader(ws, key);
    const minimum = key === 'TYPES' ? 1 : key === 'REPAIRS' ? 2 : 3;
    if (columns.size < minimum) headerRow = 0;
    // The source workbook's "List of Assets" sheet may be a plain one-column
    // list beside unrelated reports. Read only its first contiguous column.
    if (!headerRow && key === 'TYPES') {
      const rows: ParsedSheet['rows'] = [];
      let started = false;
      for (let rowNo = 1; rowNo <= ws.rowCount; rowNo++) {
        const value = text(safeCellValue(ws.getRow(rowNo).getCell(1)));
        if (!value && started) break;
        if (value && !['LIST OF ASSETS', 'ASSET TYPES', 'ASSET TYPE'].includes(norm(value))) {
          started = true;
          rows.push({ __row: rowNo, 'Asset Type': value });
        }
      }
      return { key, name: ws.name, rows };
    }
    if (!headerRow) throw new BadRequestException(`${ws.name}: header row was not recognized.`);
    const sourceCols = new Set<number>();
    for (let col = 1; col <= Math.min(Math.max(ws.columnCount, 1), 80); col++) if (SOURCE_COLUMNS.some(h => norm(h) === norm(safeCellValue(ws.getRow(headerRow).getCell(col))))) sourceCols.add(col);
    const rows: ParsedSheet['rows'] = [];
    const lastCol = Math.min(Math.max(ws.columnCount, 1), 80);
    let headingRow = headerRow;
    const unknown = new Map<string, { heading: string; row: number; values: number }>();
    for (let rowNo = headerRow + 1; rowNo <= ws.rowCount; rowNo++) {
      // A row's own "Source sheet" value (such as "List of Assets") is data, never a heading.
      const repeatedHeader = this.columnsForRow(ws, rowNo, key, sourceCols);
      if (repeatedHeader.size >= minimum) { columns = repeatedHeader; headingRow = rowNo; continue; }
      const result: ParsedSheet['rows'][number] = { __row: rowNo };
      for (const col of sourceCols) {
        const which = norm(safeCellValue(ws.getRow(headerRow).getCell(col)));
        const value = text(safeCellValue(ws.getRow(rowNo).getCell(col)));
        if (value) result[which === norm(SOURCE_COLUMNS[0]) ? '__srcSheet' : '__srcRow'] = value;
      }
      const populatedValues: string[] = [];
      for (const [col, header] of columns) {
        const value = safeCellValue(ws.getRow(rowNo).getCell(col));
        result[header] = value;
        if (text(value)) populatedValues.push(norm(value));
      }
      if (!populatedValues.length) continue;
      // Ignore merged section titles and report totals without suppressing
      // genuinely incomplete data rows (those are returned as validation errors).
      const allSame = new Set(populatedValues).size === 1;
      // A title merged across the whole width ("MOBILE - JUNE") repeats in every
      // cell, its key column included: a title, not a record.
      if (allSame && populatedValues.length >= 3) continue;
      const anchor = ({ MASTER: 'Asset ID', LAPTOPS: 'Asset ID', ALLOCATION: 'Asset ID', RENT: 'Asset ID', RECHARGE: 'Number', REPAIRS: 'Issues', TYPES: 'Asset Type' } as Record<SheetKey, string>)[key];
      if (!text(result[anchor]) && (populatedValues.length <= 2 || allSame)) continue;
      // A "TOTAL" line under the table (Asset ID empty) is a report total, not an asset.
      if (!text(result[anchor]) && populatedValues.some(v => TOTAL_WORD.test(v))) continue;
      // Cells outside Apex's columns: under a heading Apex does not know (listed once per
      // column), or under no heading at all (a note written beside the row).
      const known = new Set(populatedValues);
      const notes: string[] = [];
      const heading = (col: number) => text(safeCellValue(ws.getRow(headingRow).getCell(col)));
      for (let col = 1; col <= lastCol; col++) {
        if (columns.has(col) || sourceCols.has(col)) continue;
        const raw = safeCellValue(ws.getRow(rowNo).getCell(col));
        const value = text(raw);
        if (!value || known.has(norm(value))) continue;
        // A bare date or number beside a row (a handover date, a total) is not a note.
        if (!heading(col) && (raw instanceof Date || typeof raw === 'number')) continue;
        const title = heading(col);
        if (!title) { notes.push(value); continue; }
        if (SERIAL.test(norm(title))) continue;
        const seen = unknown.get(norm(title)) ?? { heading: title, row: headingRow, values: 0 };
        seen.values++;
        unknown.set(norm(title), seen);
      }
      if (notes.length) result.__notes = notes;
      rows.push(result);
    }
    return { key, name: ws.name, rows, ...(unknown.size && { unknownColumns: [...unknown.values()] }) };
  }

  private async read(file: Express.Multer.File) {
    const format = formatOf(file?.originalname);
    if (!format) throw new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.');
    let wb: ExcelJS.Workbook;
    let issues: ConvertedUpload['issues'] = [];
    if (format === 'csv') ({ workbook: wb, issues } = csvToWorkbook(file.buffer, this.templateSheets()));
    else if (format === 'json') ({ workbook: wb, issues } = jsonToWorkbook(file.buffer, this.templateSheets()));
    else {
      wb = new ExcelJS.Workbook();
      // Dropdown lists (data validations) are skipped: HR's sheet has one down to row 1,048,576,
      // which ExcelJS expands cell by cell (~160 MB), enough to crash the staging server.
      try { await wb.xlsx.load(file.buffer as any, { ignoreNodes: ['dataValidations'] } as any); } catch { throw new BadRequestException(unreadableExcelReason(file.buffer)); }
    }
    const parsed: ParsedSheet[] = [];
    const ignoredSheets: string[] = [];
    for (const ws of wb.worksheets) {
      // The AI's list of doubts: shown to HR, never imported.
      if (norm(ws.name) === ISSUES_SHEET) { issues = [...issues, ...issuesFromWorksheet(ws, safeCellValue)]; continue; }
      const key = this.inferSheetKey(ws);
      if (!key) { ignoredSheets.push(ws.name); continue; }
      parsed.push(this.parseSheet(ws, key));
    }
    // A CSV or JSON with only headings (an empty template) has no tables at all: say so, as for Excel.
    const noRows = wb.worksheets.every((ws) => ws.actualRowCount <= 1);
    if (!parsed.length && format !== 'xlsx' && noRows && !issues.length) throw new BadRequestException(NO_RECORDS);
    if (!parsed.length) throw new BadRequestException(NOT_AN_ASSET_SHEET);
    if (parsed.every(sheet => sheet.rows.length === 0)) throw new BadRequestException(NO_RECORDS);
    return { parsed, ignoredSheets, issues };
  }

  private validate(parsed: ParsedSheet[]) {
    const errors: string[] = [];
    const required: Partial<Record<SheetKey, string[]>> = {
      MASTER: ['Asset ID', 'Brand/Model'], LAPTOPS: ['Asset ID', 'Brand/Model'],
      ALLOCATION: ['Asset ID', 'Employee Name'], RENT: ['Asset ID', 'Monthly Rent'],
      RECHARGE: ['Employee Name', 'SIM', 'Number'], REPAIRS: ['Company', 'Issues'], TYPES: ['Asset Type'],
    };
    for (const sheet of parsed) for (const row of sheet.rows) {
      for (const field of required[sheet.key] ?? []) if (!text(row[field])) errors.push(`${sheet.name} row ${row.__row}: ${field} is required.`);
      if (['MASTER', 'LAPTOPS'].includes(sheet.key) && text(row['Owned/Rent']) && !['OWNED', 'RENTED', 'RENT'].includes(norm(row['Owned/Rent']))) errors.push(`${sheet.name} row ${row.__row}: Owned/Rent must be Owned or Rent.`);
    }
    return errors;
  }

  /**
   * The workbook's assignment rows as the planner reads them: Asset Master and
   * New Laptop List rows (status per person) plus the Allocation sheet.
   */
  private plan(parsed: ParsedSheet[]) {
    // Rows with a person, and rows with no person that say what the asset is doing (In repair, Available...).
    const master: MasterRow[] = parsed.filter(s => s.key === 'MASTER' || s.key === 'LAPTOPS').flatMap(s => s.rows)
      .filter(row => text(row['Asset ID']) && (text(row['Current Employee']) || [...ASSET_STATES, 'RETURNED_TO_VENDOR'].includes(masterStatus(text(row['Current Status'])))))
      .map(row => ({ code: text(row['Asset ID']), person: text(row['Current Employee']), status: masterStatus(text(row['Current Status'])), issueDate: asDate(row['Purchase/Issue Date']), returnDate: asDate(row['Date of Return']), row: row.__row, employeeCode: text(row['Employee ID']) || null }));
    const sheet: SheetRow[] = parsed.filter(s => s.key === 'ALLOCATION').flatMap(s => s.rows)
      .filter(row => text(row['Asset ID']) && text(row['Employee Name']))
      .map(row => ({
        code: text(row['Asset ID']), person: text(row['Employee Name']), from: asDate(row['From Date']), to: asDate(row['To Date']), returned: yes(row['Returned?']),
        branch: text(row['Branch']) || null, condition: text(row['Condition']) || null, hod: text(row['HOD/Manager']) || null,
        repairingCost: money(row['Repairing Cost']), repairingDate: asDate(row['Repairing Date']), row: row.__row, employeeCode: text(row['Employee ID']) || null,
      }));
    return planAssets(master, sheet);
  }

  async analyze(file: Express.Multer.File) {
    const { parsed, ignoredSheets, issues } = await this.read(file);
    const errors = this.validate(parsed);
    const checks = this.checks(parsed, issues);
    // What the import would do to assignments, worked out without saving anything.
    const assignments = errors.length ? null : await mergeWorkbookPlans(this.prisma, this.plan(parsed), { apply: false, actor: { id: 'preview', name: 'Preview' } });
    // Names Apex could not tie to one person go to "To check" too, on their own row.
    checks.push(...nameChecks(parsed, assignments));
    // Details HR corrected in Apex stay; where the sheet still differs, HR is told.
    checks.push(...apexEditChecks(parsed, await loadApexEdits(this.prisma, this.assetCodes(parsed))));
    return {
      canImport: errors.length === 0,
      sheets: parsed.map(sheet => ({ name: sheet.name, category: SHEETS[sheet.key][0], rows: sheet.rows.length })),
      ignoredSheets,
      // Rows the AI listed as doubts (ISSUES): shown, never imported.
      issueCount: issues.length,
      issues: issues.slice(0, 100),
      // What goes to Inventory's "To check" list after the import.
      checkCount: checks.length,
      checks: checks.slice(0, 100).map(({ key: _key, ...c }) => c),
      errorCount: errors.length,
      errors: errors.slice(0, 50),
      assignments,
    };
  }

  /** The Asset IDs on the asset sheets. */
  private assetCodes(parsed: ParsedSheet[]): string[] {
    return parsed.filter(s => s.key === 'MASTER' || s.key === 'LAPTOPS').flatMap(s => s.rows.map(r => text(r['Asset ID']))).filter(Boolean);
  }

  /** The "To check" items for a workbook (asset-checks). */
  private checks(parsed: ParsedSheet[], issues: ConvertedUpload['issues']): CheckItem[] {
    return buildChecks(parsed, issues, { asDate, money });
  }

  /** Adds the workbook's "To check" items; one already listed (open or closed) is not added again. */
  private async saveChecks(db: any, checks: CheckItem[], batchId: string | null) {
    if (!checks.length) return 0;
    // Items saved before the key included the asset (16 Dec): the same asset, row and words are not added again.
    const listed = await db.assetCheckItem.findMany({
      where: { OR: checks.map((c) => ({ sheet: c.sheet, row: c.row, text: c.text, assetCode: c.assetCode })) },
      select: { sheet: true, row: true, text: true, assetCode: true },
    });
    const seen = new Set(listed.map((c: any) => [c.sheet, c.row, c.text, c.assetCode].join('|')));
    const fresh = checks.filter((c) => !seen.has([c.sheet, c.row, c.text, c.assetCode].join('|')));
    if (!fresh.length) return 0;
    const made = await db.assetCheckItem.createMany({ data: fresh.map((c) => ({ ...c, batchId })), skipDuplicates: true });
    return made.count as number;
  }

  async import(file: Express.Multer.File, user: any) {
    const { parsed, ignoredSheets, issues } = await this.read(file);
    const errors = this.validate(parsed);
    const checks = this.checks(parsed, issues);
    if (errors.length) throw new BadRequestException({ message: 'Nothing was imported. Correct the workbook errors and try again.', errors: errors.slice(0, 200), errorCount: errors.length });

    const summary: Record<string, number> = { assetTypes: 0, assets: 0, allocations: 0, rentals: 0, mobileSubscriptions: 0, recharges: 0, repairs: 0 };
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const existingBatch = await this.prisma.assetImportBatch.findFirst({ where: { fileSha256: sha256 }, orderBy: { createdAt: 'desc' } });
    if (existingBatch) return {
      // A file imported before the "To check" list existed still gets its items.
      checksAdded: await this.saveChecks(this.prisma, checks, existingBatch.id),
      batchId: existingBatch.id,
      fileName: existingBatch.fileName,
      summary: existingBatch.summary,
      sheets: existingBatch.sheets,
      ignoredSheets,
      alreadyImported: true,
      importedAt: existingBatch.createdAt,
      importedByName: (existingBatch as any).importedByName ?? null,
    };
    let mergeReport: MergeReport | null = null;
    return this.prisma.$transaction(async tx => {
      const assetByCode = new Map<string, any>();
      const loadAsset = async (code: unknown) => {
        const rawCode = text(code);
        const key = assetLookupKey(code);
        if (assetByCode.has(key)) return assetByCode.get(key);
        const asset = await tx.companyAsset.findUnique({ where: { assetCode: rawCode } });
        if (asset) assetByCode.set(key, asset);
        return asset;
      };

      for (const sheet of parsed.filter(s => s.key === 'TYPES')) for (const row of sheet.rows) {
        const name = text(row['Asset Type']);
        await tx.assetType.upsert({ where: { name }, update: { isActive: true }, create: { name } }); summary.assetTypes++;
      }
      // Details HR corrected in Apex (Edit) are kept; the sheet only fills the rest.
      const apexEdits = await loadApexEdits(tx, this.assetCodes(parsed));
      const editChecks = apexEditChecks(parsed, apexEdits);
      for (const sheet of parsed.filter(s => s.key === 'MASTER' || s.key === 'LAPTOPS')) for (const row of sheet.rows) {
        const typeName = text(row['Asset Type']);
        const type = typeName ? await tx.assetType.upsert({ where: { name: typeName }, update: {}, create: { name: typeName } }) : null;
        const ownership = sheetOwnership(row);
        const asset = await tx.companyAsset.upsert({ where: { assetCode: text(row['Asset ID']) }, update: {
          assetTypeId: type?.id, brandModel: text(row['Brand/Model']), specification: text(row['Specification']) || null,
          modelNumber: text(row['Model Number']) || null, ownership, vendorName: text(row['Vendor Name']) || null,
          acquisitionDate: asDate(row['Purchase/Issue Date']),
          purchaseCost: money(row['Purchase Cost']), monthlyRent: money(row['Monthly Rent']),
          // Status is worked out per asset from all its rows (asset-workbook-plan), not copied from one row.
          ...(sheet.key === 'LAPTOPS' && { chargerIncluded: yes(row['Charger']) }),
          ...keptValues(apexEdits.get(text(row['Asset ID']).toUpperCase())),
        }, create: {
          assetCode: text(row['Asset ID']), assetTypeId: type?.id, brandModel: text(row['Brand/Model']), specification: text(row['Specification']) || null,
          modelNumber: text(row['Model Number']) || null, ownership, vendorName: text(row['Vendor Name']) || null,
          acquisitionDate: asDate(row['Purchase/Issue Date']), vendorReturnDate: masterStatus(text(row['Current Status'])) === 'RETURNED_TO_VENDOR' ? asDate(row['Date of Return']) : null,
          purchaseCost: money(row['Purchase Cost']), monthlyRent: money(row['Monthly Rent']), status: 'AVAILABLE',
          chargerIncluded: sheet.key === 'LAPTOPS' ? yes(row['Charger']) : false,
        } });
        if (!assetByCode.has(assetLookupKey(asset.assetCode))) summary.assets++;
        assetByCode.set(assetLookupKey(asset.assetCode), asset);
      }
      for (const sheet of parsed.filter(s => s.key === 'ALLOCATION')) for (const row of sheet.rows) {
        if (!await loadAsset(row['Asset ID'])) throw new BadRequestException(`${sheet.name} row ${row.__row}: Asset ID ${text(row['Asset ID'])} does not exist.`);
      }
      // Assignments: worked out from both sheets, then merged into what Apex already has (no copies).
      const merge = await mergeWorkbookPlans(tx, this.plan(parsed), { apply: true, actor: { id: user.id, name: user.name } });
      summary.allocations = merge.created + merge.updated + merge.closed;
      mergeReport = merge;
      for (const sheet of parsed.filter(s => s.key === 'RENT')) for (const row of sheet.rows) {
        const asset = await loadAsset(row['Asset ID']);
        if (!asset) throw new BadRequestException(`${sheet.name} row ${row.__row}: Asset ID ${text(row['Asset ID'])} does not exist.`);
        const periodMonth = monthStart(row['Month'], row['Date']);
        if (!periodMonth) throw new BadRequestException(`${sheet.name} row ${row.__row}: Month or Date is invalid.`);
        await tx.assetRentalPayment.upsert({ where: { assetId_periodMonth: { assetId: asset.id, periodMonth } }, update: {
          employeeName: text(row['Employee Name']) || null, branch: text(row['Branch']) || null, vendorName: text(row['Vendor']) || null,
          specification: text(row['Specification']) || null, modelName: text(row['Model Name']) || null, monthlyRent: money(row['Monthly Rent'])!,
          approvedBy: text(row['Approved by']) || null, paid: yes(row['Paid?']),
        }, create: {
          asset: { connect: { id: asset.id } }, periodMonth, employeeName: text(row['Employee Name']) || null, branch: text(row['Branch']) || null,
          vendorName: text(row['Vendor']) || null, specification: text(row['Specification']) || null, modelName: text(row['Model Name']) || null,
          monthlyRent: money(row['Monthly Rent'])!, approvedBy: text(row['Approved by']) || null, paid: yes(row['Paid?']),
        } }); summary.rentals++;
      }
      // A row of 0 (or no amount) is "not recharged this month": it carries the last recharge's date
      // and must never overwrite that recharge. One recharge per phone a month: the first row wins
      // (a second one goes to the "To check" list).
      const rechargedThisImport = new Set<string>();
      const phones = new Set<string>();
      for (const sheet of parsed.filter(s => s.key === 'RECHARGE')) for (const row of sheet.rows) {
        const phoneNumber = text(row['Number']);
        const recharged = !!money(row['Amount']);
        const subscription = await tx.assetMobileSubscription.upsert({ where: { phoneNumber }, update: {
          employeeName: text(row['Employee Name']), branch: text(row['Branch']) || null, model: text(row['Model']) || null,
          simProvider: text(row['SIM']),
          ...(recharged && { plan: text(row['Plan']) || null, amount: money(row['Amount']), lastRechargeDate: asDate(row['Last Recharge Date']), dueDate: asDate(row['Due Date']) }),
        }, create: {
          employeeName: text(row['Employee Name']), branch: text(row['Branch']) || null, model: text(row['Model']) || null,
          simProvider: text(row['SIM']), phoneNumber, plan: text(row['Plan']) || null, amount: money(row['Amount']),
          lastRechargeDate: asDate(row['Last Recharge Date']), dueDate: asDate(row['Due Date']),
        } });
        // A phone listed in two monthly tables is one phone.
        if (!phones.has(phoneNumber)) { phones.add(phoneNumber); summary.mobileSubscriptions++; }
        // The recharge date decides the month; the Month column is checked against it ("To check").
        const billingMonth = monthStart(row['Last Recharge Date'], row['Month']);
        const rechargeAmount = money(row['Amount']);
        const monthKey = billingMonth ? `${phoneNumber}|${billingMonth.toISOString()}` : '';
        if (billingMonth && recharged && rechargeAmount !== null && !rechargedThisImport.has(monthKey)) {
          rechargedThisImport.add(monthKey); await tx.assetMobileRecharge.upsert({ where: { subscriptionId_billingMonth: { subscriptionId: subscription.id, billingMonth } }, update: {
          rechargeDate: asDate(row['Last Recharge Date']), dueDate: asDate(row['Due Date']), plan: text(row['Plan']) || null, amount: rechargeAmount,
        }, create: { subscription: { connect: { id: subscription.id } }, billingMonth, rechargeDate: asDate(row['Last Recharge Date']), dueDate: asDate(row['Due Date']), plan: text(row['Plan']) || null, amount: rechargeAmount } }); summary.recharges++; }
      }
      for (const sheet of parsed.filter(s => s.key === 'REPAIRS')) for (const row of sheet.rows) {
        const matches = await tx.companyAsset.findMany({ where: { brandModel: { contains: text(row['Company']), mode: 'insensitive' }, ...(text(row['Specification']) && { specification: { contains: text(row['Specification']), mode: 'insensitive' } }) }, take: 2 });
        // The same repair line in a re-uploaded workbook is not a new repair.
        const known = await tx.assetRepair.findFirst({ where: { brand: text(row['Company']), specification: text(row['Specification']) || null, issues: text(row['Issues']) }, select: { id: true } });
        if (known) continue;
        await tx.assetRepair.create({ data: { ...(matches.length === 1 && { asset: { connect: { id: matches[0].id } } }), brand: text(row['Company']), specification: text(row['Specification']) || null, issues: text(row['Issues']) } }); summary.repairs++;
      }
      const batch = await tx.assetImportBatch.create({ data: { fileName: file.originalname, fileSha256: sha256, sheets: parsed.map(s => ({ name: s.name, rows: s.rows.length })), summary, importedById: user.id, importedByName: user.name } });
      summary.checks = await this.saveChecks(tx, [...checks, ...nameChecks(parsed, mergeReport), ...editChecks], batch.id);
      await tx.assetAuditEvent.create({ data: { actorId: user.id, actorName: user.name, entityType: 'IMPORT_BATCH', entityId: batch.id, action: 'WORKBOOK_IMPORTED', metadata: { fileName: file.originalname, summary } } });
      return { batchId: batch.id, fileName: file.originalname, summary, sheets: parsed.map(s => ({ name: s.name, category: SHEETS[s.key][0], rows: s.rows.length })), ignoredSheets, assignments: mergeReport };
    }, { timeout: 120000 });
  }
}
