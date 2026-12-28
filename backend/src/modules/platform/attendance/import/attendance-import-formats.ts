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
import { standaloneOutputRules } from './template-upload';

export const ATTENDANCE_SHEET = 'ATTENDANCE';
export const ATTENDANCE_HEADINGS = ['Employee ID', 'Employee Name', 'Date', 'Status', 'Punch In', 'Punch Out', 'Half Day', 'Total Work Time', 'Leave Type', 'Reason/Note', 'Source Sheet', 'Source Row'] as const;

/** A typed 12-hour time. A real Excel time (a number) is fine too: the reader takes its clock time. */
const CLOCK_CHECK = 'OR(ISNUMBER({cell}),AND(ISNUMBER(TIMEVALUE({cell})),OR(RIGHT(UPPER(TRIM({cell})),2)="AM",RIGHT(UPPER(TRIM({cell})),2)="PM")))';
const DURATION_CHECK = 'AND(LEN({cell})=8,MID({cell},3,1)=":",MID({cell},6,1)=":",ISNUMBER(TIMEVALUE({cell})))';
const seconds = (h: string) => `IF(ISNUMBER({${h}}),{${h}},TIMEVALUE({${h}}))`;
const FILLED = `COUNTA(${['Employee ID', 'Employee Name', 'Date', 'Status', 'Punch In', 'Punch Out', 'Leave Type', 'Reason/Note'].map((h) => `{${h}}`).join(',')})>0`;

export const ATTENDANCE_SPEC: TemplateSpec = {
  sheet: ATTENDANCE_SHEET,
  headings: ATTENDANCE_HEADINGS,
  jsonFormat: 'apex-attendance-import',
  numberHeadings: ['Source Row'],
  textHeadings: ['Employee ID', 'Employee Name', 'Punch In', 'Punch Out', 'Total Work Time', 'Reason/Note', 'Source Sheet'],
  columns: {
    'Employee ID': { required: true, width: 15, format: 'Text', example: 'OWN0000', fill: 'Always', help: 'The ID exactly as in Apex. Apex finds the person by it.' },
    'Employee Name': { required: true, width: 26, format: 'Text', example: 'Asha Example', fill: 'Always', help: 'The full name, for checking.' },
    Date: { required: true, width: 13, numFmt: 'yyyy-mm-dd', check: 'OR(ISNUMBER({cell}),ISNUMBER(DATEVALUE({cell})))', format: 'yyyy-mm-dd', example: '2026-04-01', fill: 'Always', help: 'One row for each person for each day.' },
    Status: { required: true, width: 13, choices: ['Present', 'Absent', 'Half Day', 'Leave', 'LWP'], format: 'Choose from the list', example: 'Present', fill: 'Always', help: 'Present includes work from home, client visits and a forgotten punch. Absent is a no-show. Leave is approved leave. LWP is unpaid leave.' },
    'Punch In': { width: 13, check: CLOCK_CHECK, format: 'hh:mm AM/PM', example: '09:30 AM', fill: 'When known', help: 'Always write AM or PM. Leave it empty if it is not known; do not guess.' },
    'Punch Out': { width: 13, check: CLOCK_CHECK, format: 'hh:mm AM/PM', example: '06:42 PM', fill: 'When known', help: 'Always write AM or PM. Leave it empty if it is not known; do not guess.' },
    'Half Day': { width: 14, choices: ['First half', 'Second half'], format: 'Choose from the list', example: 'First half', fill: 'For Half Day, if known', help: 'Only when Status is Half Day.' },
    'Total Work Time': { width: 17, check: DURATION_CHECK, format: 'hh:mm:ss', example: '09:12:00', fill: 'Optional', help: 'For checking only. Apex calculates the hours from Punch In and Punch Out.' },
    'Leave Type': { width: 14, choices: ['Casual', 'Emergency', 'Sick', 'Comp-off'], format: 'Choose from the list', example: 'Casual', fill: 'For Leave', help: 'Also for a Half Day, when the other half was approved leave.' },
    'Reason/Note': { width: 40, format: 'Text', example: 'Work from home', fill: 'If any', help: 'For example work from home, client visit or forgot to punch.' },
    'Source Sheet': { width: 16, format: 'Text', example: 'April 2026', fill: 'Optional', help: 'The sheet this row was copied from.' },
    'Source Row': { width: 12, check: 'AND(ISNUMBER({cell}),{cell}=INT({cell}))', numFmt: '0', format: 'Whole number', example: '25', fill: 'Optional', help: 'Its row number in that sheet.' },
  },
  marks: [
    ...['Employee ID', 'Employee Name', 'Date', 'Status'].map((h) => ({ headings: [h], when: `AND(${FILLED},{${h}}="")`, level: 'fix' as const })),
    { headings: ['Employee ID', 'Date'], when: 'AND({Employee ID}<>"",{Date}<>"",COUNTIFS({Employee ID:all},{Employee ID},{Date:all},{Date})>1)', level: 'fix' },
    { headings: ['Punch In', 'Punch Out'], when: `AND({Punch In}<>"",{Punch Out}<>"",IFERROR(${seconds('Punch Out')}<=${seconds('Punch In')},TRUE))`, level: 'fix' },
    { headings: ['Half Day'], when: 'AND({Half Day}<>"",{Status}<>"Half Day")', level: 'fix' },
    { headings: ['Leave Type'], when: 'AND({Leave Type}<>"",{Status}<>"Leave",{Status}<>"Half Day")', level: 'fix' },
    { headings: ['Punch In'], when: 'AND({Status}="Present",{Punch In}="")', level: 'check' },
    { headings: ['Punch Out'], when: 'AND({Status}="Present",{Punch Out}="")', level: 'check' },
    { headings: ['Leave Type'], when: 'AND({Status}="Leave",{Leave Type}="")', level: 'check' },
  ],
  notes: [
    ['Do not enter', 'Late: Apex works it out from Punch In. Weekly offs and holidays: Apex takes them from its own calendar.'],
    ['Red cell', 'Must be fixed: a missing ID, name, date or status, the same person and date twice, or a Punch Out that is not after Punch In.'],
    ['Yellow cell', 'Please check: Present without a punch time, or Leave without a leave type.'],
    ['ISSUES sheet', 'For rows that could not be filled with certainty. Apex shows them and never imports them. Leave it empty if there are none.'],
    ['Size', 'Lists and checks cover 6,000 rows. Keep the headings in row 1 as they are.'],
  ],
};

/** The prompt HR copies into ChatGPT or Claude with their own attendance sheet; the template is optional. No employee data. */
export function attendanceImportPrompt(format: ImportFormat): string {
  return [
    'You are moving data from my attendance sheet into the Apex OS attendance template layout. I have attached my attendance sheet. The Apex template itself is optional: this message describes it completely, so work without it if it is not attached. If it is attached, it is a layout to fill, not attendance data.',
    '',
    'Accuracy matters more than anything else. A wrong or invented value is worse than an empty cell.',
    '',
    `THE TEMPLATE HEADINGS: ${ATTENDANCE_HEADINGS.join(' | ')}`,
    'One output row = one person on one day.',
    '- Employee ID and Employee Name: the person, exactly as written. If my sheet has no Employee ID, leave that column empty and list it once in the issues: Apex then finds people by name.',
    '- Date: the day, as yyyy-mm-dd (for example 2026-11-03).',
    '- Status: the attendance code or word for that day EXACTLY as written in my sheet (for example P, A, WO, CL, H, HD, ½, Present). Do not translate or change codes, even if the template offers a list for typing by hand: Apex asks me what each code means.',
    '- Punch In and Punch Out: the punch times as hh:mm AM/PM on the 12-hour clock (9:05 = 09:05 AM, 18:30 = 06:30 PM). A sheet uses the 24-hour clock if its times have no AM or PM and some are 13:00 or later. If my sheet does not make clear whether a time is AM or PM, leave it empty and list it in the issues with the time as written.',
    '- Half Day: which half (First half / Second half) only if my sheet says so.',
    '- Total Work Time: only if my sheet has it, as hh:mm:ss (9 hours 12 minutes = 09:12:00). Never calculate it.',
    '- Leave Type and Reason/Note: only if my sheet has them for that day, exactly as written (remarks go in Reason/Note).',
    '- Source Sheet and Source Row: the name of the sheet of my file the value came from, and its row number there.',
    '',
    'RULES:',
    '1. Use code (a script) to read my file and write the output. Do not retype values by hand.',
    '2. Copy every value exactly; only the way a date or a time is written changes, as described above. Do not correct names, IDs, codes or times. Do not guess, fill gaps or invent anything. If a value is not in my file, leave the cell empty.',
    '3. DAYS AS COLUMNS: if my sheet has one row per person and one column per day (1, 2, 3 … 31), write one output row for each person and each day cell that has something in it. The Date is that day of the month the sheet is for. Source Row is the person\'s row.',
    '4. THE MONTH: take the month and year from the sheet itself (its title, its headings or its file name). If the month or year is not written anywhere, do not guess: write nothing for that sheet and say so at the top of your answer. My file may hold several months: use each sheet\'s own month.',
    '5. A day cell that is empty in my sheet gets no output row and is not a doubt.',
    '6. Every person-day with something in it must appear exactly once, or be listed in the issues. Do not drop or sort rows. If the same person and day appears twice with different values, write the first one and list the other in the issues.',
    '7. SEVERAL PUNCHES: if one day of a person is split over several lines, each with its own in and out time, write one row: the earliest in time as Punch In, the latest out time as Punch Out, and Source Row = the first of those lines.',
    '8. STATUS AND REMARK DISAGREE: if a day is marked absent or on leave but its remark says the person worked (for example work from home, client visit, forgot to punch), copy both exactly as written and also list the row in the issues. Do not change the status.',
    '9. Keep Employee IDs exactly as written, including leading zeros and tails such as OWN0049_A.',
    '10. If a cell has a formula, use the value the sheet shows. Do not list formulas as doubts.',
    '11. MERGED CELLS: if a cell is merged down several rows (one name covering many rows), write its value on every row it covers.',
    '12. Totals and summary columns (such as Present days, Total absent, Working days, Late count) are not days: leave them out and do not list them.',
    '13. Leave out blank rows and the first heading row, and do not list them. Leave out titles, repeated heading rows and total rows, and list each one in the issues (one line each).',
    '14. A sheet of my file with no daily attendance at all (such as a staff list or a leave summary): leave it out and list it ONCE in the issues, with its Source row empty. Do not list its rows one by one.',
    '15. OTHER COLUMNS of my sheet (no heading, or a heading that fits none of the above): do not write them. List each such column once in the issues, not once per row.',
    '16. When you are unsure about anything else, do not decide: leave the cell empty and list it in the issues with the source sheet, source row and what the doubt is.',
    '',
    standaloneOutputRules(format, ATTENDANCE_SPEC),
    '',
    'BEFORE YOU ANSWER, CHECK:',
    '- Filled day cells (or day rows, with the punch lines of one day counted once) in my file = rows in the output + rows that are only in the issues.',
    '- No value appears in the output that is not in my file.',
    '- Every Date falls in the month its own sheet is for.',
    '- No person has two rows for the same Date.',
    '- Every Punch In and Punch Out ends with AM or PM.',
    '',
    'ANSWER WITH: the file to download, then a short report: the month or months you used and where you found them; which column of my file you used for each template heading; people found; rows written; codes found with how many times each; number of issues. Nothing else.',
    'If you could not finish (the file was too long, or you were cut off), say so clearly at the top and say where you stopped. Never send a partial file as if it were complete.',
  ].join('\n');
}
