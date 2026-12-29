/**
 * The leave balance import in three formats: Excel (.xlsx), CSV and JSON.
 *
 * The template's headings are ones Apex already recognises, so a filled
 * template is read by the same any-layout reader as HR's own sheet: the matching
 * of people and every check stay the same. One row per person, with the day the
 * balance was counted. A file made from the earlier template (Month, Days left)
 * still reads. The three formats themselves (templates,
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
export const LEAVE_HEADINGS = ['Employee ID', 'Employee Name', 'Balance Date', 'Leave Given', 'Leave Used', 'Leave Left', 'Reason/Note', 'Source Sheet', 'Source Row'] as const;

/** Whole or half days, as Apex stores a balance. */
const daysCheck = (lowest: number) => `AND(ISNUMBER({cell}),{cell}>=${lowest},{cell}<=366,INT({cell}*2)={cell}*2)`;
const FILLED = `COUNTA(${['Employee ID', 'Employee Name', 'Balance Date', 'Leave Given', 'Leave Used', 'Leave Left', 'Reason/Note'].map((h) => `{${h}}`).join(',')})>0`;

export const LEAVE_SPEC: TemplateSpec = {
  sheet: LEAVE_SHEET,
  headings: LEAVE_HEADINGS,
  jsonFormat: 'apex-leave-balance-import',
  numberHeadings: ['Leave Given', 'Leave Used', 'Leave Left', 'Source Row'],
  textHeadings: ['Employee ID', 'Employee Name', 'Reason/Note', 'Source Sheet'],
  columns: {
    'Employee ID': { required: true, width: 15, format: 'Text', example: 'OWN0000', fill: 'Always', help: 'The ID exactly as in Apex. Apex finds the person by it.' },
    'Employee Name': { required: true, width: 26, format: 'Text', example: 'Asha Example', fill: 'Always', help: 'The full name. Apex finds the person by it when there is no ID.' },
    'Balance Date': { required: true, width: 15, numFmt: 'yyyy-mm-dd', check: 'OR(ISNUMBER({cell}),ISNUMBER(DATEVALUE({cell})))', format: 'yyyy-mm-dd', example: '2026-11-30', fill: 'Always', help: 'The day this balance was counted, the same day for everyone. Leave taken after it comes off the balance.' },
    'Leave Given': { width: 13, check: daysCheck(0), format: 'Days, in whole or half days', example: '14', fill: 'When known', help: 'Leave given for the year, up to the balance date. For checking only.' },
    'Leave Used': { width: 13, check: daysCheck(0), format: 'Days, in whole or half days', example: '8.5', fill: 'When known', help: 'All leave used from 1 April to the balance date. For checking only.' },
    'Leave Left': { required: true, width: 13, check: daysCheck(-366), format: 'Days, in whole or half days', example: '5.5', fill: 'Always', help: 'The balance Apex saves. Write a minus when more was used than given, for example -2.5.' },
    'Reason/Note': { width: 40, format: 'Text', example: '1.5 days brought forward', fill: 'If any', help: 'For example why Leave Left is not Leave Given minus Leave Used. It is kept with the balance.' },
    'Source Sheet': { width: 18, format: 'Text', example: 'Leave Summary', fill: 'Optional', help: 'The sheet this row was copied from.' },
    'Source Row': { width: 12, check: 'AND(ISNUMBER({cell}),{cell}=INT({cell}))', numFmt: '0', format: 'Whole number', example: '25', fill: 'Optional', help: 'Its row number in that sheet.' },
  },
  marks: [
    ...['Employee ID', 'Employee Name', 'Balance Date', 'Leave Left'].map((h) => ({ headings: [h], when: `AND(${FILLED},{${h}}="")`, level: 'fix' as const })),
    { headings: ['Employee ID', 'Balance Date'], when: 'AND({Employee ID}<>"",{Balance Date}<>"",COUNTIFS({Employee ID:all},{Employee ID},{Balance Date:all},{Balance Date})>1)', level: 'fix' },
    { headings: ['Leave Left'], when: 'AND(ISNUMBER({Leave Given}),ISNUMBER({Leave Used}),ISNUMBER({Leave Left}),{Leave Given}-{Leave Used}<>{Leave Left},{Reason/Note}="")', level: 'check' },
  ],
  notes: [
    ['What Apex saves', 'Leave Left on the Balance Date. Leave Given and Leave Used are shown for checking and are not saved.'],
    ['One row each', 'One row for each person. If the file has several balance dates, Apex uses the latest one and lets you pick another.'],
    ['Red cell', 'Must be fixed: a missing ID, name, date or balance, or the same person and date twice.'],
    ['Yellow cell', 'Please check: Leave Left is not Leave Given minus Leave Used. If that is right, say why in Reason/Note.'],
    ['ISSUES sheet', 'For rows that could not be filled with certainty. Apex shows them and never imports them. Leave it empty if there are none.'],
    ['Size', 'The checks cover 6,000 rows. Keep the headings in row 1 as they are.'],
  ],
};

export const xlsxTemplate = () => xlsxOf(LEAVE_SPEC);
export const csvTemplate = () => csvOf(LEAVE_SPEC);
export const jsonTemplate = () => jsonOf(LEAVE_SPEC);

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const same = (a: unknown, b: string) => text(a).toUpperCase() === b.toUpperCase();

/** An upload as sheets of cells, ready for the any-layout reader, and the AI's doubts taken out. */
export async function readLeaveUpload(buffer: Buffer, fileName: string): Promise<{ sheets: Array<{ name: string; grid: Cell[][] }>; issues: UploadIssue[] }> {
  const read = await readTemplateUpload(buffer, fileName, LEAVE_SPEC);
  return { ...read, sheets: read.sheets.map(withoutEmptyMonth) };
}

/**
 * A template-made sheet (it has a "Source row" heading) whose Balance Date (or,
 * in the earlier template, Month) is empty on every row: the sheet did not say
 * the day, and HR picks it in Apex. The empty column is dropped so no row is refused. HR's own
 * sheets are never changed.
 */
export function withoutEmptyMonth(sheet: { name: string; grid: Cell[][] }) {
  const headerAt = sheet.grid.findIndex((r) => r?.some((c) => same(c, 'Source row')));
  if (headerAt < 0) return sheet;
  const monthCol = (sheet.grid[headerAt] ?? []).findIndex((c) => same(c, 'Balance Date') || same(c, 'Month'));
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
    'One output row = one person and their leave balance on one day.',
    '- Employee ID and Employee Name: the person, exactly as written. If my sheet has no ID for someone, leave it empty for them and say so once in the issues: Apex then finds them by name.',
    '- Balance Date: the day the balance was counted, as yyyy-mm-dd, the same on every row of one sheet. See THE BALANCE DATE below.',
    '- Leave Given: the leave days given or credited for the year (often called Leave credited, Entitlement, Opening balance or Total leaves allowed).',
    '- Leave Used: the total leave days used up to the balance date (often called Total leaves, Leaves taken, Availed or Total leave deducted). If my sheet has both the days taken and a total taken off the balance, use the total taken off the balance.',
    '- Leave Left: the leave balance on the balance date (often called Leave balance, Closing balance, Remaining or Available).',
    '- Reason/Note: a note, remark or comment about that person\'s leave, exactly as written, if there is one, even in a column without a heading.',
    '- Source Sheet and Source Row: the name of the sheet of my file the row came from, and its row number there.',
    '',
    'RULES:',
    '1. Use code (a script) to read my file and write the output. Do not retype values by hand.',
    '2. Copy every value exactly; only the way a date or a number is written changes, as described here. Do not correct names, IDs or numbers. Do not guess, round, calculate, fill gaps or invent anything. If a value is not in my file, leave the cell empty. This includes Leave Left: never work it out from Leave Given and Leave Used.',
    '3. THE BALANCE DATE: take it from my file, in this order: a date in the row or in the heading of the balance column; a date in the sheet\'s title or file name (for example "as on 30 Nov 2026" = 2026-11-30); a month or a range of months in the title, which means the last day of the last month (for example "April to November 2026" = 2026-11-30). If none of these is there, or the year is not written, leave Balance Date empty on every row and say so at the top of your answer: I pick it in Apex. Never use today\'s date.',
    '4. MONTHS AS COLUMNS: columns such as April, May, June that hold the leave used in each month are not balances. Do not write them and do not write one row per month. List them once in the issues as left out.',
    '5. A BALANCE FOR EACH MONTH: if my sheet has a row for each person for each month, and each row has its own balance, write every row, with the last day of its month as Balance Date. Keep every month, not only the latest.',
    '6. SEVERAL SHEETS: use the sheet that holds the final balance of each person (often called Summary or Final). Sheets that only show how it was worked out (such as calculation, reconciliation, monthly data, checks, method or notes) are not copied: list each one ONCE in the issues, with its Source row empty. Do not list its rows one by one. If one of them gives a different balance for a person than the final sheet, keep the final sheet\'s value and list the difference in the issues.',
    '7. Every person row of the sheet you use must appear exactly once, or be listed in the issues. Do not drop, merge or sort rows. If the same person is there twice for the same date, write both rows and list it in the issues.',
    '8. NUMBERS: write days as a plain number: "6.5 days" = 6.5. A balance below zero has a minus in front: (2.5), 2.5- and -2.5 are all -2.5. Keep half days (0.5). If the cell holds a word (such as NIL or NA), leave it empty and list it in the issues with the word.',
    '9. Keep Employee IDs exactly as written, including leading zeros and tails such as OWN0049_A.',
    '10. If a cell has a formula, use the value the sheet shows. If it shows an error (such as #REF!), leave it empty and list it. Do not list working formulas as doubts.',
    '11. MERGED CELLS: if a cell is merged down several rows, write its value on every row it covers.',
    '12. Leave out blank rows and the heading row, and do not list them. Leave out titles, repeated heading rows and total rows, and list each one in the issues (one line each).',
    '13. OTHER COLUMNS that fit no template heading (such as joining date, probation, department or late punches): do not write them. List each such column once in the issues, not once per row.',
    '14. When you are unsure which of my columns means Leave Given, Leave Used or Leave Left, or about any value, do not decide: leave the cell empty and list it in the issues with the source sheet, source row and what the doubt is.',
    '15. If Leave Given minus Leave Used is not Leave Left, keep all three as written and list the row in the issues.',
    '',
    standaloneOutputRules(format, LEAVE_SPEC),
    '',
    'BEFORE YOU ANSWER, CHECK:',
    '- Person rows in the sheet you used = rows in the output + rows that are only in the issues.',
    '- No value appears in the output that is not in my file.',
    '- Every Balance Date is a date my file gives, never today\'s date.',
    '- No person has two rows for the same Balance Date, unless my file has them twice.',
    '- Every balance below zero in my file is below zero in the output.',
    '',
    'ANSWER WITH: the file to download, then a short report: the balance date you used and where you found it; the sheet you used; which column of my file you used for each template heading; people found; rows written; people with a balance below zero; number of issues. Nothing else.',
    'If you could not finish (the file was too long, or you were cut off), say so clearly at the top and say where you stopped. Never send a partial file as if it were complete.',
  ].join('\n');
}
