/**
 * The company holiday list as a sheet: its template (Excel, CSV and JSON), the
 * AI prompt that fills it, and how a filled one, or HR's own list, is read.
 *
 * Pure: nothing here knows the database. The three formats themselves are the
 * shared template-upload helper, as for attendance and leave balances.
 */
import type { Cell } from '../../import/import-rows';
import { guessDateOrder, toIsoDate, type DateOrder } from '../../import/sheet-layout';
import {
  csvTemplate as csvOf, jsonTemplate as jsonOf, readTemplateUpload, standaloneOutputRules, xlsxTemplate as xlsxOf,
  type ImportFormat, type TemplateSpec, type UploadIssue, type UploadSheet,
} from '../../import/template-upload';

export const HOLIDAY_SHEET = 'HOLIDAYS';
export const HOLIDAY_HEADINGS = ['Sr. No.', 'Date', 'Day', 'Occasion', 'Status', 'Source Sheet', 'Source Row'] as const;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const HOLIDAY_STATUSES = ['Holiday', 'Optional Holiday'] as const;
export type HolidayStatus = (typeof HOLIDAY_STATUSES)[number];
export const MAX_OCCASION = 120;

const FILLED = 'COUNTA({Date},{Day},{Occasion},{Status})>0';

export const HOLIDAY_SPEC: TemplateSpec = {
  sheet: HOLIDAY_SHEET,
  headings: HOLIDAY_HEADINGS,
  jsonFormat: 'apex-holiday-import',
  numberHeadings: ['Sr. No.', 'Source Row'],
  textHeadings: ['Day', 'Occasion', 'Status', 'Source Sheet'],
  columns: {
    'Sr. No.': { width: 9, numFmt: '0', check: 'AND(ISNUMBER({cell}),{cell}=INT({cell}))', format: 'Whole number', example: '1', fill: 'Optional', help: 'The number of the row in your list.' },
    'Date': { required: true, width: 15, numFmt: 'yyyy-mm-dd', check: 'OR(ISNUMBER({cell}),ISNUMBER(DATEVALUE({cell})))', format: 'yyyy-mm-dd', example: '2027-01-26', fill: 'Always', help: 'The date of the holiday. One row for each date.' },
    'Day': { width: 14, choices: WEEKDAYS, format: 'Day of the week', example: 'Tuesday', fill: 'When known', help: 'Apex checks that it matches the date, so a wrong date is found.' },
    'Occasion': { required: true, width: 38, format: 'Text', example: 'Republic Day', fill: 'Always', help: 'The name of the holiday, as people should see it in Apex.' },
    'Status': { required: true, width: 18, choices: HOLIDAY_STATUSES, format: 'One of the choices', example: 'Holiday', fill: 'Always', help: 'Holiday: the office is closed for everyone. Optional Holiday: it is shown in the list, but it stays a working day.' },
    'Source Sheet': { width: 18, format: 'Text', example: 'Holiday list 2027', fill: 'Optional', help: 'The sheet or page this row was copied from.' },
    'Source Row': { width: 12, numFmt: '0', check: 'AND(ISNUMBER({cell}),{cell}=INT({cell}))', format: 'Whole number', example: '2', fill: 'Optional', help: 'Its row number there.' },
  },
  marks: [
    ...['Date', 'Occasion', 'Status'].map((h) => ({ headings: [h], when: `AND(${FILLED},{${h}}="")`, level: 'fix' as const })),
    { headings: ['Date'], when: 'AND({Date}<>"",COUNTIF({Date:all},{Date})>1)', level: 'fix' },
    { headings: ['Date', 'Day'], when: `AND(ISNUMBER({Date}),{Day}<>"",{Day}<>CHOOSE(WEEKDAY({Date}),${WEEKDAYS.map((d) => `"${d}"`).join(',')}))`, level: 'fix' },
  ],
  notes: [
    ['What Apex saves', 'The date, the occasion and the status go to the company holiday calendar. Attendance and leave use it from then on.'],
    ['One row each', 'One row for each date. For a holiday of several days, write one row for each day.'],
    ['Red cell', 'Must be fixed: a missing date, occasion or status, the same date twice, or a day that does not match the date.'],
    ['ISSUES sheet', 'For rows that could not be filled with certainty. Apex shows them and never imports them. Leave it empty if there are none.'],
    ['Headings', 'Keep the headings in row 1 as they are.'],
  ],
};

export const holidayXlsxTemplate = () => xlsxOf(HOLIDAY_SPEC);
export const holidayCsvTemplate = () => csvOf(HOLIDAY_SPEC);
export const holidayJsonTemplate = () => jsonOf(HOLIDAY_SPEC);
export const readHolidayUpload = (buffer: Buffer, fileName: string): Promise<{ sheets: UploadSheet[]; issues: UploadIssue[] }> => readTemplateUpload(buffer, fileName, HOLIDAY_SPEC);

/** The prompt HR copies into ChatGPT or Claude with their holiday list; it works with or without the template attached. */
export function holidayImportPrompt(format: ImportFormat): string {
  return [
    'You are moving my company\'s holiday list into the Apex OS holiday template layout. I have attached my list: it can be a PDF, a picture, an Excel or CSV file, a Word file, or text I pasted. The Apex template itself is optional: this message describes it completely, so work without it if it is not attached. If it is attached, it is a layout to fill, not a holiday list.',
    '',
    'Accuracy matters more than anything else. A wrong or invented holiday is worse than an empty cell.',
    '',
    `THE TEMPLATE HEADINGS: ${HOLIDAY_HEADINGS.join(' | ')}`,
    'One output row = one holiday on one date.',
    '- Sr. No.: the serial number in my list. If my list has none, number the rows 1, 2, 3 in the order of my list.',
    '- Date: the date of the holiday, as yyyy-mm-dd (for example 26-Jan-27 = 2027-01-26).',
    `- Day: the day of the week as my list writes it, in full (${WEEKDAYS.join(', ')}). "Tue" = Tuesday. If my list has no day, leave it empty.`,
    '- Occasion: the name of the holiday, exactly as my list writes it, with anything in brackets.',
    `- Status: ${HOLIDAY_STATUSES.join(' or ')}. See STATUS below.`,
    '- Source Sheet and Source Row: the name of the sheet or page of my file the row came from, and its row number there (for a PDF or a picture, the row of the table, counting the heading as row 1).',
    '',
    'RULES:',
    '1. For an Excel or CSV file use code (a script) to read it and write the output. For a PDF or a picture read every row of the table, then compare your rows with it once more, one by one.',
    '2. Copy every value exactly; only the way a date, a day or a status is written changes, as described here. Do not correct names or dates. Do not add a holiday that is not in my list, even a well-known one, and do not use a holiday list from the internet or from memory.',
    '3. YEAR: take it from the date, or from the title or file name when the dates have only a day and a month. If no year is written anywhere, leave Date empty and list the rows in the issues. Never guess the year.',
    '4. DAY OR MONTH FIRST: dates such as 03/10/2026 are day first unless my list shows otherwise (a second number above 12, or the day of the week). If the day of the week in my list does not match the date, keep both exactly as written and list the row in the issues.',
    '5. STATUS: write Holiday when the office is closed, also when my list has no status column. Write Optional Holiday only when my list calls that day optional, restricted, floating or a choice. If my list says something else (such as half day, working or to be confirmed), leave Status empty and list the row in the issues with the exact words.',
    '6. A HOLIDAY OF SEVERAL DAYS (such as 08 to 11 Nov): write one row for each date, with the same occasion.',
    '7. TWO OCCASIONS ON ONE DATE: write one row with both names joined by " / ", and list it in the issues.',
    '8. THE SAME OCCASION ON TWO DATES is not a mistake: keep both rows.',
    '9. SEVERAL YEARS OR SEVERAL SHEETS: put every holiday in the one output sheet, in the order of my file. If my file has different lists for different places or teams, stop and ask me which one to use.',
    '10. Every holiday in my list must appear exactly once, or be listed in the issues. Do not drop, merge or sort rows. Holidays on a Saturday or a Sunday stay in too.',
    '11. Leave out titles, the company name, blank rows, repeated headings, notes and total lines (such as "17 holidays, 8 weekdays"). If my list gives a total, compare it with your rows.',
    '12. When you are unsure about any value, do not decide: leave the cell empty and list it in the issues with the source sheet, the source row and what the doubt is.',
    '',
    standaloneOutputRules(format, HOLIDAY_SPEC),
    '',
    'BEFORE YOU ANSWER, CHECK:',
    '- Holidays in my list = rows in the output + rows that are only in the issues.',
    '- No date appears twice.',
    '- Every Date is a real date in the year of my list, and its day of the week matches Day, or the row is in the issues.',
    `- Every Status is exactly ${HOLIDAY_STATUSES.join(' or ')}, or empty with a line in the issues.`,
    '',
    'ANSWER WITH: the file to download, then a short report: the year or years; holidays found; rows written; how many are Optional Holiday; number of issues. Nothing else.',
    'If you could not finish, say so clearly at the top and say where you stopped. Never send a partial file as if it were complete.',
  ].join('\n');
}

// ─────────────────────────────── reading ───────────────────────────────

export interface SheetHoliday {
  /** Stable for one file: "sheet number:row". */
  id: string;
  sheet: string;
  row: number;
  date: string | null;
  /** The date as written, when it could not be read. */
  rawDate: string;
  day: string;
  occasion: string;
  status: HolidayStatus | null;
  rawStatus: string;
}

const text = (v: unknown) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'object' ? richText(v) : String(v)).replace(/\s+/g, ' ').trim();
/** Excel cells with mixed fonts or links. */
const richText = (v: any): string => (Array.isArray(v.richText) ? v.richText.map((t: any) => t.text).join('') : v.text !== undefined ? text(v.text) : '');
const key = (v: unknown) => text(v).toLowerCase().replace(/[^a-z]/g, '');

type Columns = { date: number; day: number; occasion: number; status: number };

/** The headings row of a holiday list, in HR's own words too. Null when the sheet is not one. */
export function holidayColumns(row: Cell[] | undefined): Columns | null {
  const names = (row ?? []).map(key);
  const find = (re: RegExp) => names.findIndex((n) => re.test(n));
  const date = find(/^(holiday)?dates?(of(the)?holiday)?$/);
  if (date < 0) return null;
  let occasion = find(/^(occasions?|festivals?|events?|(holiday|occasion|festival|event)(name|s)|nameof(the)?(holiday|occasion|festival)|holidayoccasion|occasionholiday|description|particulars|name|reason)$/);
  let status = find(/^(status|(holiday)?type|holidaystatus|category)$/);
  // "Holiday" heads the names in some lists, and the status in others, where the names have their own heading.
  const holiday = find(/^holidays?$/);
  if (occasion < 0) occasion = holiday;
  else if (status < 0) status = holiday;
  return occasion < 0 ? null : { date, occasion, status, day: find(/^(week)?days?(oftheweek)?$/) };
}

/** Empty means a holiday: most lists have no status. Null when the words say something Apex cannot store. */
export function holidayStatusOf(raw: string): HolidayStatus | null {
  const k = key(raw);
  if (k === '' || /^(public|company|national|state|gazetted|bank|festival|fixed|mandatory|general|full(day)?)?holiday$/.test(k) || /^(closed|officeclosed|off|yes|fixed|mandatory|gazetted|public|national)$/.test(k)) return 'Holiday';
  if (/^(optional|restricted|floating|flexi|rh)(holiday)?$/.test(k)) return 'Optional Holiday';
  return null;
}

/** Every holiday row of the workbook, and whether any sheet looked like a holiday list at all. */
export function readHolidaySheets(sheets: UploadSheet[]): { found: boolean; rows: SheetHoliday[] } {
  const rows: SheetHoliday[] = [];
  let found = false;
  sheets.forEach(({ name, grid }, sheetNo) => {
    const at = grid.slice(0, 30).findIndex((r) => holidayColumns(r) !== null);
    if (at < 0) return;
    found = true;
    const cols = holidayColumns(grid[at])!;
    const order: DateOrder = guessDateOrder(grid.slice(at + 1).map((r) => r?.[cols.date]));
    grid.slice(at + 1).forEach((r, i) => {
      const get = (c: number) => (c < 0 ? '' : text(r?.[c]));
      const [rawDate, occasion, rawStatus, day] = [get(cols.date), get(cols.occasion), get(cols.status), get(cols.day)];
      if (!rawDate && !occasion) return;
      if (holidayColumns(r)) return;
      const cell = r?.[cols.date];
      rows.push({ id: `${sheetNo}:${at + i + 2}`, sheet: name, row: at + i + 2, date: toIsoDate(cell !== null && typeof cell === 'object' && !(cell instanceof Date) ? rawDate : cell, order), rawDate, day, occasion, status: holidayStatusOf(rawStatus), rawStatus });
    });
  });
  return { found, rows };
}

export const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()];
/** False only when the sheet names a weekday and it is another one. */
export const dayMatches = (date: string, day: string) => {
  const k = key(day).slice(0, 3);
  return k === '' || weekdayOf(date).toLowerCase().startsWith(k);
};
/** Occasions that are the same words, whatever the spacing, capitals and signs. */
export const occasionKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
