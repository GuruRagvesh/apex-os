/**
 * The attendance sheet import in three formats: Excel (.xlsx), CSV and JSON.
 *
 * One row per person per day. Every heading is one the any-layout reader
 * already knows (guessField), so a filled template is read like HR's own
 * daily sheet: the code meanings HR confirms, the matching of people, the
 * KEPT rows and every check stay the same. Source sheet / Source row are kept
 * as extra columns, so each row can be traced to HR's sheet.
 */
import type { TemplateSpec, ImportFormat } from './template-upload';
import { outputRules } from './template-upload';

export const ATTENDANCE_SHEET = 'ATTENDANCE';
export const ATTENDANCE_HEADINGS = ['Employee ID', 'Employee Name', 'Date', 'Status', 'In time', 'Out time', 'Half day', 'Leave type', 'Reason', 'Source sheet', 'Source row'] as const;

export const ATTENDANCE_SPEC: TemplateSpec = {
  sheet: ATTENDANCE_SHEET,
  headings: ATTENDANCE_HEADINGS,
  jsonFormat: 'apex-attendance-import',
  textHeadings: ['Employee ID', 'Date', 'In time', 'Out time'],
};

/** The prompt HR copies into ChatGPT or Claude with the template and their own attendance sheet. No employee data. */
export function attendanceImportPrompt(format: ImportFormat): string {
  return [
    'You are moving data from my attendance sheet into the Apex OS attendance template. I have attached two files: my original attendance sheet and the Apex template.',
    '',
    'Accuracy matters more than anything else. A wrong or invented value is worse than an empty cell.',
    '',
    `THE TEMPLATE HEADINGS: ${ATTENDANCE_HEADINGS.join(' | ')}`,
    'One output row = one person on one day.',
    '- Employee ID and Employee Name: the person, exactly as written.',
    '- Date: the day, as yyyy-mm-dd (for example 2026-11-03).',
    '- Status: the attendance code or word for that day EXACTLY as written in my sheet (for example P, A, WO, CL, H, HD, ½, Present). Do not translate or change codes: Apex asks me what each code means.',
    '- In time and Out time: the punch times as written, as HH:MM in 24-hour time (9:05 AM = 09:05, 6:30 PM = 18:30). Do not calculate hours.',
    '- Half day: which half (First half / Second half) only if my sheet says so.',
    '- Leave type and Reason: only if my sheet has them for that day, exactly as written (remarks go in Reason).',
    '- Source sheet and Source row: the name of the sheet of my file the value came from, and its row number there.',
    '',
    'RULES:',
    '1. Use code (a script) to read my file and write the output. Do not retype values by hand.',
    '2. Copy every value exactly. Do not correct names, IDs, codes or times. Do not guess, fill gaps or invent anything. If a value is not in my file, leave the cell empty.',
    '3. DAYS AS COLUMNS: if my sheet has one row per person and one column per day (1, 2, 3 … 31), write one output row for each person and each day cell that has something in it. The Date is that day of the month the sheet is for. Source row is the person\'s row.',
    '4. THE MONTH: take the month and year from the sheet itself (its title, its headings or its file name). If the month or year is not written anywhere, do not guess: write nothing and say so at the top of your answer.',
    '5. A day cell that is empty in my sheet gets no output row and is not a doubt.',
    '6. Every person-day with something in it must appear exactly once, or be listed in the issues. Do not drop, merge, sort or remove duplicates.',
    '7. Keep Employee IDs exactly as written, including leading zeros and tails such as OWN0049_A.',
    '8. If a cell has a formula, use the value the sheet shows. Do not list formulas as doubts.',
    '9. MERGED CELLS: if a cell is merged down several rows (one name covering many rows), write its value on every row it covers.',
    '10. Totals and summary columns (such as Present days, Total absent, Working days, Late count) are not days: leave them out and do not list them.',
    '11. Leave out blank rows and the first heading row, and do not list them. Leave out titles, repeated heading rows and total rows, and list each one in the issues (one line each).',
    '12. A sheet of my file with no daily attendance at all (such as a staff list or a leave summary): leave it out and list it ONCE in the issues, with Source row empty. Do not list its rows one by one.',
    '13. When you are unsure about anything else, do not decide: leave the cell empty and list it in the issues with the source sheet, source row and what the doubt is.',
    '',
    outputRules(format, ATTENDANCE_SPEC),
    '',
    'BEFORE YOU ANSWER, CHECK:',
    '- Filled day cells (or day rows) in my file = rows in the output + rows listed in the issues.',
    '- No value appears in the output that is not in my file.',
    '- Every Date falls in the month the sheet is for.',
    '',
    'ANSWER WITH: the file to download, then a short report: the month you used and where you found it; which column of my file you used for each template heading; people found; rows written; codes found with how many times each; number of issues. Nothing else.',
    'If you could not finish (the file was too long, or you were cut off), say so clearly at the top and say where you stopped. Never send a partial file as if it were complete.',
  ].join('\n');
}
