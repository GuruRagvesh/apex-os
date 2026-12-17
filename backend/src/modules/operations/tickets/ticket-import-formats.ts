/**
 * The ticket import in three formats: Excel (.xlsx), CSV and JSON.
 *
 * One row per ticket. The headings are the ticket template's own, plus the
 * assignee's name (the email decides the account; the name double-checks it,
 * or finds the person when the sheet has no email) and where the row came
 * from. The three formats themselves are the shared template-upload helper.
 */
import { outputRules, type ImportFormat, type TemplateSpec } from '../../platform/attendance/import/template-upload';

export const TICKET_SHEET = 'TICKETS';
export const TICKET_HEADINGS = [
  'Type', 'Title', 'Description', 'Department', 'Task Type / Category', 'Subtype',
  'Assigned To Name', 'Assigned To Email', 'Priority', 'Due Date', 'Due Time',
  'Est Hours', 'Est Minutes', 'Project', 'Schedule Start', 'Schedule End', 'Notes',
  'Source sheet', 'Source row',
] as const;

export const TICKET_SPEC: TemplateSpec = {
  sheet: TICKET_SHEET,
  headings: TICKET_HEADINGS,
  jsonFormat: 'apex-ticket-import',
  numberHeadings: ['Est Hours', 'Est Minutes'],
  textHeadings: ['Assigned To Email', 'Due Date', 'Due Time', 'Schedule Start', 'Schedule End'],
};

/** Most tickets one file may hold (the bulk create limit). */
export const MAX_TICKET_ROWS = 100;

/** The prompt a person copies into ChatGPT or Claude with the template and their own task list. No employee data. */
export function ticketImportPrompt(format: ImportFormat): string {
  return [
    'You are moving tasks from my sheet into the Apex OS ticket template. I have attached two files: my original sheet and the Apex template.',
    '',
    'Accuracy matters more than anything else. A wrong or invented value is worse than an empty cell.',
    '',
    `THE TEMPLATE HEADINGS: ${TICKET_HEADINGS.join(' | ')}`,
    'One output row = one ticket.',
    '- Type: TASK, QUERY or HELP, only if my sheet says which. Otherwise leave it empty (Apex uses TASK).',
    '- Title: the task\'s short name, exactly as written. Description: the longer text, exactly as written.',
    '- Department, Task Type / Category, Subtype, Project: exactly as written in my sheet. Do not pick one that is not there.',
    '- Assigned To Name and Assigned To Email: the person the task is for, exactly as written. Fill each only if my sheet has it.',
    '- Priority: LOW, MEDIUM, HIGH or URGENT, only if my sheet says it (High = HIGH and so on). Otherwise leave it empty.',
    '- Due Date: yyyy-mm-dd. Due Time: HH:MM in 24-hour time (6 PM = 18:00), only if my sheet has a time.',
    '- Est Hours and Est Minutes: the estimated time, only if my sheet has it (1.5 hours = 1 hour 30 minutes).',
    '- Schedule Start and Schedule End: yyyy-mm-dd HH:MM, only if my sheet has them.',
    '- Notes: any other remark for that task, exactly as written.',
    '- Source sheet and Source row: the name of the sheet of my file the task came from, and its row number there.',
    '',
    'RULES:',
    '1. Use code (a script) to read my file and write the output. Do not retype values by hand.',
    '2. Copy every value exactly. Do not correct spellings, names or emails. Do not guess, fill gaps or invent anything. If a value is not in my file, leave the cell empty.',
    '3. Every task row of my file must appear exactly once, or be listed in the issues. Do not drop, merge, split, sort or remove duplicates.',
    `4. Apex takes at most ${MAX_TICKET_ROWS} tickets per file. If my sheet has more, write the first ${MAX_TICKET_ROWS} and say at the top of your answer where you stopped.`,
    '5. If a date could be read two ways (such as 04/05/2026), keep it as written and list the row in the issues.',
    '6. If a cell has a formula, use the value the sheet shows. Do not list formulas as doubts.',
    '7. MERGED CELLS: if a cell is merged down several rows (one person or department covering many rows), write its value on every row it covers.',
    '8. Columns of my file that match no template heading (such as Status or % Done) are left out. Do not list them as doubts.',
    '9. Leave out blank rows and the first heading row, and do not list them. Leave out titles, repeated heading rows and totals, and list each one in the issues (one line each).',
    '10. A sheet of my file with no tasks (such as a list of people): leave it out and list it ONCE in the issues, with Source row empty.',
    '11. When you are unsure about anything else, do not decide: leave the cell empty and list it in the issues with the source sheet, source row and what the doubt is.',
    '',
    outputRules(format, TICKET_SPEC),
    '',
    'BEFORE YOU ANSWER, CHECK:',
    '- Task rows in my file = rows in the output + rows listed in the issues.',
    '- No value appears in the output that is not in my file.',
    '',
    'ANSWER WITH: the file to download, then a short report: which column of my file you used for each template heading; rows read; rows written; number of issues. Nothing else.',
    'If you could not finish (the file was too long, or you were cut off), say so clearly at the top and say where you stopped. Never send a partial file as if it were complete.',
  ].join('\n');
}
