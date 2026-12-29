/**
 * The leave balance import in three formats: Excel (.xlsx), CSV and JSON.
 *
 * The template's headings are ones Apex already recognises, so a filled
 * template is read by the same any-layout reader as HR's own sheet: the month
 * picker, the matching of people and every check stay the same. One row per
 * person per month (HR's ledger). The three formats themselves (templates,
 * reading, the AI's doubts) are the shared template-upload helper.
 */
import type { Cell } from '../../../platform/attendance/import/import-rows';
import {
  csvTemplate as csvOf, formatOf, ISSUES_SHEET, jsonTemplate as jsonOf, readTemplateUpload, standaloneOutputRules, xlsxTemplate as xlsxOf,
  type ImportFormat, type TemplateSpec, type UploadIssue,
} from '../../../platform/attendance/import/template-upload';

export { formatOf, ISSUES_SHEET };
export type { ImportFormat, UploadIssue };
export const LEAVE_SHEET = 'LEAVE BALANCES';
/** Headings Apex reads (guessBalanceField names each one), then where the row came from. */
export const LEAVE_HEADINGS = ['Employee ID', 'Employee Name', 'Month', 'Days allowed', 'Days used', 'Days left', 'Source sheet', 'Source row'] as const;
const SPEC: TemplateSpec = {
  sheet: LEAVE_SHEET,
  headings: LEAVE_HEADINGS,
  jsonFormat: 'apex-leave-balance-import',
  numberHeadings: ['Days allowed', 'Days used', 'Days left'],
  textHeadings: ['Employee ID', 'Month'],
};

export const xlsxTemplate = () => xlsxOf(SPEC);
export const csvTemplate = () => csvOf(SPEC);
export const jsonTemplate = () => jsonOf(SPEC);

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const same = (a: unknown, b: string) => text(a).toUpperCase() === b.toUpperCase();

/** An upload as sheets of cells, ready for the any-layout reader, and the AI's doubts taken out. */
export async function readLeaveUpload(buffer: Buffer, fileName: string): Promise<{ sheets: Array<{ name: string; grid: Cell[][] }>; issues: UploadIssue[] }> {
  const read = await readTemplateUpload(buffer, fileName, SPEC);
  return { ...read, sheets: read.sheets.map(withoutEmptyMonth) };
}

/**
 * A template-made sheet (it has a "Source row" heading) whose Month column is
 * empty on every row: one balance per person, not a month-by-month sheet. The
 * empty column is dropped so no row is refused for "No month". HR's own
 * sheets are never changed.
 */
export function withoutEmptyMonth(sheet: { name: string; grid: Cell[][] }) {
  const headerAt = sheet.grid.findIndex((r) => r?.some((c) => same(c, 'Source row')));
  if (headerAt < 0) return sheet;
  const monthCol = (sheet.grid[headerAt] ?? []).findIndex((c) => same(c, 'Month'));
  if (monthCol < 0 || sheet.grid.slice(headerAt + 1).some((r) => text(r?.[monthCol]) !== '')) return sheet;
  const grid = sheet.grid.map((r, i) => (i === headerAt ? r.map((c, j) => (j === monthCol ? '' : c)) : r));
  return { ...sheet, grid };
}

/** The prompt HR copies into ChatGPT or Claude with their own leave sheet; it works with or without the template attached. No employee data. */
export function leaveImportPrompt(format: ImportFormat): string {
  return [
    'You are moving data from my leave sheet into the Apex OS leave balance template layout. I have attached my leave sheet. The Apex template itself is optional: this message describes it completely, so work without it if it is not attached. If it is attached, it is a layout to fill, not leave data.',
    '',
    'Accuracy matters more than anything else. A wrong or invented value is worse than an empty cell.',
    '',
    `THE TEMPLATE HEADINGS: ${LEAVE_HEADINGS.join(' | ')}`,
    '- Employee ID and Employee Name: the person, exactly as written.',
    '- Month: the month the row is for, as yyyy-mm (for example 2026-11). If my sheet has one row per person and says the balance is the one at the end of a month (for example "as on 30 Nov 2026"), write that month on every row. If the day it gives is not the last day of a month, or there is no date at all, leave Month empty and say so at the top of your answer, with the day if there is one: I pick it in Apex.',
    '- Days left: the leave balance left at the end of that month (often called Closing Leave Balance or Balance).',
    '- Days used: the leave days taken off the balance in that month (often called Total Leave Deducted or Leaves Taken). If my sheet has both, use the total that was taken off the balance.',
    '- Days allowed: the leave days allowed for the whole year, only if my sheet states it per person. Otherwise leave it empty.',
    '- Source sheet and Source row: the name of the sheet of my file the row came from, and its row number there.',
    '',
    'RULES:',
    '1. Use code (a script) to read my file and write the output. Do not retype values by hand.',
    '2. Copy every value exactly. Do not correct names, IDs or numbers. Do not guess, round, calculate, fill gaps or invent anything. If a value is not in my file, leave the cell empty.',
    '3. One output row for every person-month row of my file: keep every month, not only the latest. Every data row must appear exactly once, or be listed in the issues. Do not drop, merge, split, sort or remove duplicates.',
    '4. Keep negative balances as they are (for example -2.5). Keep half days (0.5).',
    '5. Keep Employee IDs exactly as written, including leading zeros and tails such as OWN0049_A.',
    '6. If a cell has a formula, use the value the sheet shows. Do not list formulas as doubts.',
    '7. MERGED CELLS: if a cell is merged down several rows (one name or month covering many rows), write its value on every row it covers.',
    '8. Columns of my file that do not match a template heading (such as Employee Type or Late Punches) are left out. Do not list them as doubts.',
    '9. Leave out blank rows and the first heading row, and do not list them. Leave out titles, repeated heading rows and totals, and list each one in the issues (one line each).',
    '10. A sheet of my file with no leave days at all (such as a staff list): leave it out and list it ONCE in the issues, with Source row empty. Do not list its rows one by one.',
    '11. When you are unsure which of my columns means Days left, Days used or Days allowed, or about any value, do not decide: leave the cell empty and list it in the issues with the source sheet, source row and what the doubt is.',
    '',
    standaloneOutputRules(format, SPEC),
    '',
    'BEFORE YOU ANSWER, CHECK:',
    '- Person-month rows in my file = rows in the output + rows listed in the issues.',
    '- No value appears in the output that is not in my file.',
    '',
    'ANSWER WITH: the file to download, then a short report: which column of my file you used for Month, Days left, Days used and Days allowed; rows read; rows written; months found; number of issues. Nothing else.',
    'If you could not finish (the file was too long, or you were cut off), say so clearly at the top and say where you stopped. Never send a partial file as if it were complete.',
  ].join('\n');
}
