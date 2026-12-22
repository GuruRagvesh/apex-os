import { createHash } from 'crypto';
import { ASSET_STATES, CURRENT_STATUS_CHOICES, masterStatus } from './asset-workbook-plan';
import { dateDoubt, monthIndex, moneyDoubt } from './asset-sheet-values';

export { monthIndex };

/**
 * Inventory's "To check" list: what HR should look at after a workbook import.
 *
 * Two sources:
 *  - AI: the AI's ISSUES list (notes beside a row, odd values). Layout lines
 *    (headings, titles, totals, helper tables, single stray letters) are left
 *    out: they are not data.
 *  - APEX: Apex's own checks on the rows (a rent listed twice, a recharge whose
 *    Month column does not match its date, a Yes/No column with another value,
 *    a date or amount it could not read, an asset row typed twice, a note
 *    beside a row, a column Apex does not know).
 *
 * Nothing here changes a record: HR fixes it in Inventory, then closes the item.
 */

export interface CheckRow { [heading: string]: unknown; __row: number; __srcSheet?: string; __srcRow?: string; __notes?: string[] }
export interface CheckSheet { key: string; name: string; rows: CheckRow[]; unknownColumns?: Array<{ heading: string; row: number; values: number }> }
export interface ImportIssue { sheet: string; row: string; problem: string }
export interface CheckItem { key: string; source: 'AI' | 'APEX'; sheet: string; row: string | null; assetCode: string | null; person: string | null; text: string }

const text = (v: unknown) => String(v ?? '').trim();
const norm = (v: unknown) => text(v).replace(/\s+/g, ' ').toUpperCase();
const YES = ['YES', 'Y', 'TRUE', '1', 'PAID', 'RETURNED'];
const NO = ['NO', 'N', 'FALSE', '0', 'NOT RETURNED', 'NOT PAID', 'UNPAID'];
const dayText = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthText = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Words that make a sheet note worth HR's time (a title such as "New Laptop Details" is not). */
const ACTION = /pending|handover|hand over|damage|repair|missing|lost|not working|submitted|sent to|signature|broken|stolen|change/i;
/** Values that are layout or HR's own ticks, never data. */
const NOISE = new Set(['UPDATE DONE', 'AS IT IS', 'GRAND TOTAL', 'TOTAL', 'MONTH', 'DONE', 'OK', 'NA', 'N/A']);

/** A value worth showing: a word of 3+ letters that is not a month, a number, a date or a known tick. */
function meaningful(value: string): boolean {
  const v = norm(value);
  if (!v || NOISE.has(v)) return false;
  if (/^[\d\s.,:/-]+$/.test(v)) return false;
  return v.split(/[^A-Z]+/).some((w) => w.length >= 3 && monthIndex(w) === null);
}

/** "Unmapped N38 (no matching heading): x; Unmapped AC38 (…): y" → the values x and y. */
function parts(problem: string): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  for (const piece of problem.split(/;\s*/)) {
    const at = piece.indexOf(':');
    if (at < 0) { out.push({ label: '', value: piece.trim() }); continue; }
    let value = piece.slice(at + 1).trim();
    const cell = value.match(/^[A-Z]{1,3}\d+=(.*)$/);
    if (cell) value = cell[1].trim();
    out.push({ label: piece.slice(0, at).trim(), value });
  }
  return out;
}

/** Layout lines in the AI's words: titles, heading rows, totals, blank rows. */
const LAYOUT = /^(section title|title row|title|column headings?( row)?|heading row|headings?|repeated heading|(grand |sub)?total( row)?|blank row|empty row)\b(?!,)/i;
/** The AI's doubts about a date ("Ambiguous Purchase/Issue Date: 04/05/2026"). */
const AI_DATE = /^(ambiguous|unrecognized|unrecognised|unclear|invalid|unreadable)\b[^:]*\bdate\b/i;

/** The AI's issue, in plain words, or null when it is layout and not data. */
export function issueText(problem: string): string | null {
  const p = problem.trim();
  if (!p) return null;
  if (/^(repeated )?heading\b/i.test(p) || /^section title, repeated heading or total/i.test(p) || /^no matching record fields/i.test(p)) return null;
  // Yes/No columns are checked by Apex itself (yesNoChecks), with or without an AI.
  if (/^nonstandard\b/i.test(p)) return null;
  if (/^section title, note or filter metadata/i.test(p)) {
    const notes = p.replace(/^[^:]*:\s*/, '').split(/;\s*(?=[A-Z]{1,3}\d+=)/).map((x) => x.replace(/^[A-Z]{1,3}\d+=/, '').trim()).filter((x) => ACTION.test(x));
    return notes.length ? `Note in the sheet: ${notes.map((n) => `"${n}"`).join('; ')}` : null;
  }
  // The AI's own words for layout differ ("Section title: …", "Total row", "Column heading row").
  // Dates are checked by Apex itself (valueChecks), so the AI's date doubts are not repeated.
  const columns: string[] = [];
  const pieces = p.split(/;\s*/).filter((piece) => {
    const unknownHeadings = piece.match(/^unmapped headings?:\s*(.+)$/i);
    if (unknownHeadings) { columns.push(...unknownHeadings[1].split(/,\s*/).map((h) => h.trim()).filter(Boolean)); return false; }
    if (LAYOUT.test(piece) || AI_DATE.test(piece)) return false;
    // "Unmapped column Insurance No.: INS-7781": the column is listed once, from its heading row.
    const named = piece.match(/^unmapped column (.+?):/i);
    return !(named && !/^[A-Z]{1,3}\d*$/.test(named[1].trim()));
  });
  if (columns.length) return columns.map((h) => `Column "${h}" is not an Apex column, so it was left out.`).join(' ');
  if (!pieces.length) return null;
  const rest = pieces.join('; ');
  const kept = parts(rest).filter((x) => meaningful(x.value));
  if (!kept.length) return null;
  if (kept.every((x) => /^unmapped\b/i.test(x.label))) return `Note beside the row: ${kept.map((x) => `"${x.value}"`).join('; ')}`;
  return rest;
}

const keyOf = (...bits: unknown[]) => createHash('sha256').update(bits.map(text).join('|')).digest('hex').slice(0, 64);
const where = (sheet: CheckSheet, row: CheckRow) => ({ sheet: row.__srcSheet || sheet.name, row: row.__srcRow || String(row.__row) });
const assetOf = (sheet: CheckSheet, row: CheckRow) => text(row['Asset ID']) || null;
const personOf = (row: CheckRow) => text(row['Current Employee'] ?? row['Employee Name']) || null;

export function checkItem(source: CheckItem['source'], sheet: CheckSheet, row: CheckRow, body: string): CheckItem {
  return item(source, sheet, row, body);
}

function item(source: CheckItem['source'], sheet: CheckSheet, row: CheckRow, body: string): CheckItem {
  const at = where(sheet, row);
  // The asset and person are part of the key: the same words on the same row of another file (another asset) are a new item.
  return { key: keyOf(source, at.sheet, at.row, body, assetOf(sheet, row), personOf(row)), source, sheet: at.sheet, row: at.row, assetCode: assetOf(sheet, row), person: personOf(row), text: body };
}

/** Columns that should only hold Yes or No (any other value is read as No). */
function yesNoChecks(sheets: CheckSheet[]): CheckItem[] {
  const out: CheckItem[] = [];
  for (const sheet of sheets) for (const row of sheet.rows) for (const column of ['Returned?', 'Paid?', 'Charger']) {
    const v = text(row[column]);
    if (!v || YES.includes(norm(v)) || NO.includes(norm(v))) continue;
    out.push(item('APEX', sheet, row, `${column.replace('?', '')} says "${v}", not Yes or No. Apex read it as No.`));
  }
  return out;
}

/** Current Status problems: a word Apex does not know, a holder with no name, a person on a row that says nobody holds it. */
function statusChecks(sheets: CheckSheet[]): CheckItem[] {
  const out: CheckItem[] = [];
  const choices = CURRENT_STATUS_CHOICES.join(', ');
  const rows = sheets.filter((s) => s.key === 'MASTER' || s.key === 'LAPTOPS').flatMap((sheet) => sheet.rows.map((row) => ({ sheet, row })));
  const holders = new Map<string, string>();
  for (const { row } of rows) if (masterStatus(text(row['Current Status'])) === 'ACTIVE' && text(row['Current Employee'])) holders.set(text(row['Asset ID']).toUpperCase(), text(row['Current Employee']));
  for (const { sheet, row } of rows) {
    const v = text(row['Current Status']);
    const person = text(row['Current Employee']);
    const code = text(row['Asset ID']);
    if (!v || !code) continue;
    const status = masterStatus(v);
    const said = `Current Status says "${v}"`;
    if (status === 'UNKNOWN') out.push(item('APEX', sheet, row, `${said}. Use one of: ${choices}.${person ? ` ${code} was not given to ${person}.` : ''}`));
    else if (status === 'ACTIVE' && !person) out.push(item('APEX', sheet, row, `${said}, but Current Employee is empty. ${code} was not given to anyone.`));
    else if (ASSET_STATES.includes(status)) {
      const holder = holders.get(code.toUpperCase());
      if (holder) out.push(item('APEX', sheet, row, `${said}, but another row says ${holder} has ${code}. Apex kept ${holder} as the holder.`));
      else if (person) out.push(item('APEX', sheet, row, `${said}, so ${code} was not given to ${person}. If ${person} has it, set Current Status to With employee.`));
    }
  }
  return out;
}

/** The same asset's rent for the same month more than once. */
function rentChecks(sheets: CheckSheet[], asDate: (v: unknown) => Date | null): CheckItem[] {
  const out: CheckItem[] = [];
  const seen = new Map<string, { sheet: CheckSheet; row: CheckRow; amount: string }>();
  for (const sheet of sheets.filter((s) => s.key === 'RENT')) for (const row of sheet.rows) {
    const d = asDate(row['Date']);
    const code = text(row['Asset ID']);
    if (!d || !code) continue;
    const k = `${code.toUpperCase()}|${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    const before = seen.get(k);
    const amount = text(row['Monthly Rent']);
    if (!before) { seen.set(k, { sheet, row, amount }); continue; }
    const first = where(before.sheet, before.row).row;
    out.push(item('APEX', sheet, row, before.amount === amount
      ? `Rent for ${code}, ${monthText(d)} is listed twice (rows ${first} and ${where(sheet, row).row}). Delete one in the sheet.`
      : `Rent for ${code}, ${monthText(d)} is listed twice with different amounts (₹${before.amount} on row ${first}, ₹${amount} here). Apex kept this row; check which is right.`));
  }
  return out;
}

/**
 * Recharges: the Month column against the recharge date, and the same phone
 * recharged twice in one month. A row of 0 with an old date ("not recharged
 * this month") is not a recharge and is not flagged.
 */
function rechargeChecks(sheets: CheckSheet[], asDate: (v: unknown) => Date | null, money: (v: unknown) => number | null): CheckItem[] {
  const out: CheckItem[] = [];
  const badMonths = new Set<string>();
  const seen = new Map<string, { sheet: CheckSheet; row: CheckRow }>();
  for (const sheet of sheets.filter((s) => s.key === 'RECHARGE')) for (const row of sheet.rows) {
    const amount = money(row['Amount']);
    const d = asDate(row['Last Recharge Date']);
    const monthCell = text(row['Month']);
    if (monthCell && monthIndex(monthCell) === null && !asDate(monthCell) && !badMonths.has(norm(monthCell))) {
      badMonths.add(norm(monthCell));
      out.push(item('APEX', sheet, row, `Month "${monthCell}" is not a month name (from this row on). Correct it in the sheet.`));
    }
    if (!d || !amount) continue;
    const m = monthIndex(monthCell);
    const number = text(row['Number']);
    const k = `${number}|${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    const before = seen.get(k);
    if (before) {
      const b = before.row;
      const same = text(b['Last Recharge Date']) === text(row['Last Recharge Date']) && money(b['Amount']) === amount;
      out.push(item('APEX', sheet, row, same
        ? `The recharge of ${number} on ${dayText(d)} (₹${amount}) is listed twice: row ${where(before.sheet, b).row} (Month ${text(b['Month']) || '—'}) and this row (Month ${monthCell || '—'}). Delete one in the sheet.`
        : `${number} has two recharges in ${monthText(d)} (rows ${where(before.sheet, b).row} and ${where(sheet, row).row}). Apex keeps one recharge a month and kept row ${where(before.sheet, b).row}; check which is right.`));
      continue;
    }
    seen.set(k, { sheet, row });
    if (m !== null && m !== d.getUTCMonth()) {
      out.push(item('APEX', sheet, row, `${number}: Month says "${monthCell}", but the recharge date is ${dayText(d)}. Apex filed it under ${monthText(d)}.`));
    }
  }
  return out;
}

const DATE_COLUMNS = ['Purchase/Issue Date', 'Date of Return', 'From Date', 'To Date', 'Repairing Date', 'Date', 'Last Recharge Date', 'Due Date'];
const MONEY_COLUMNS = ['Purchase Cost', 'Monthly Rent', 'Repairing Cost', 'Amount'];

/** Dates and amounts Apex left empty: unclear (04/05/2026), misspelt ("Oactober"), "NA" or words. */
function valueChecks(sheets: CheckSheet[]): CheckItem[] {
  const out: CheckItem[] = [];
  for (const sheet of sheets) for (const row of sheet.rows) {
    for (const column of DATE_COLUMNS) {
      const doubt = column in row ? dateDoubt(row[column]) : null;
      if (doubt) out.push(item('APEX', sheet, row, doubt.startsWith('says')
        ? `${column} ${doubt}. Apex left it empty.`
        : `${column} ${doubt}. Apex left it empty; write the date with the month as a word, such as 4-May-2026.`));
    }
    for (const column of MONEY_COLUMNS) {
      const doubt = column in row ? moneyDoubt(row[column]) : null;
      if (doubt) out.push(item('APEX', sheet, row, `${column} ${doubt}, not an amount. Apex left it empty.`));
    }
  }
  return out;
}

/**
 * A row typed twice on one asset sheet (every cell the same): imported once,
 * listed here. The same Asset ID on several rows with different holders is
 * HR's history, not a mistake.
 */
function duplicateChecks(sheets: CheckSheet[]): CheckItem[] {
  const out: CheckItem[] = [];
  const fields = (row: CheckRow) => JSON.stringify(Object.keys(row).filter((k) => !k.startsWith('__')).sort().map((k) => [k, norm(row[k])]));
  for (const sheet of sheets.filter((s) => s.key === 'MASTER' || s.key === 'LAPTOPS' || s.key === 'ALLOCATION')) {
    const seen = new Map<string, CheckRow>();
    for (const row of sheet.rows) {
      const code = text(row['Asset ID']);
      if (!code) continue;
      const k = fields(row);
      const before = seen.get(k);
      if (!before) { seen.set(k, row); continue; }
      out.push(item('APEX', sheet, row, `${code} is typed twice on ${sheet.name} (rows ${where(sheet, before).row} and ${where(sheet, row).row}). Apex counted it once; delete one in the sheet.`));
    }
  }
  return out;
}

/** Notes written beside a row, and columns Apex does not know (left out, listed once each). */
function sideChecks(sheets: CheckSheet[]): CheckItem[] {
  const out: CheckItem[] = [];
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      const notes = (row.__notes ?? []).filter(meaningful);
      if (notes.length) out.push(item('APEX', sheet, row, `Note beside the row: ${notes.map((n) => `"${n}"`).join('; ')}`));
    }
    for (const c of sheet.unknownColumns ?? []) {
      const body = `Column "${c.heading}" is not an Apex column, so it was left out (${c.values} ${c.values === 1 ? 'row has' : 'rows have'} a value). Add it to Inventory by hand if it is needed.`;
      out.push({ key: keyOf('APEX', sheet.name, c.row, body), source: 'APEX', sheet: sheet.name, row: String(c.row), assetCode: null, person: null, text: body });
    }
  }
  return out;
}

/** What the import could not link, from the assignment report (asset-workbook-merge). */
export interface NameReport { namesNotInApex: Record<string, number>; ambiguousNames: Record<string, number>; employeeIdsNotInApex?: Record<string, number> }

/**
 * Names Apex could not tie to one person, on the row where they are written:
 * a name that fits two or more people ("Tejas") on any row; a name not in Apex
 * ("Aniket Phapley") or an unknown Employee ID on a row that says the person
 * has the asset now (past holders who left before Apex are expected).
 */
export function nameChecks(sheets: CheckSheet[], report: NameReport | null): CheckItem[] {
  if (!report) return [];
  const out: CheckItem[] = [];
  const ambiguous = new Set(Object.keys(report.ambiguousNames).map(norm));
  const missing = new Set(Object.keys(report.namesNotInApex).map(norm));
  const ids = new Set(Object.keys(report.employeeIdsNotInApex ?? {}).map(norm));
  for (const sheet of sheets) {
    const master = sheet.key === 'MASTER' || sheet.key === 'LAPTOPS';
    if (!master && sheet.key !== 'ALLOCATION') continue;
    for (const row of sheet.rows) {
      const person = text(master ? row['Current Employee'] : row['Employee Name']);
      const id = text(row['Employee ID']);
      const code = text(row['Asset ID']) || 'the asset';
      const holdsNow = master
        ? ['ACTIVE', 'EMPTY'].includes(masterStatus(text(row['Current Status'])))
        : !text(row['To Date']) && !YES.includes(norm(row['Returned?']));
      if (id && ids.has(norm(id))) {
        if (holdsNow) out.push(item('APEX', sheet, row, `Employee ID "${id}" is not in Apex, so ${code} is not linked to anyone's account. Check the ID.`));
        continue;
      }
      if (!person) continue;
      if (ambiguous.has(norm(person))) out.push(item('APEX', sheet, row, `"${person}" fits more than one person in Apex, so ${code} is not linked to anyone's account. Add the Employee ID or the full name.`));
      else if (holdsNow && missing.has(norm(person))) out.push(item('APEX', sheet, row, `"${person}" does not match anyone in Apex, so ${code} is not linked to anyone's account. Check the spelling, or add the Employee ID.`));
    }
  }
  return out;
}

/** Every "To check" item for one workbook. */
export function buildChecks(
  sheets: CheckSheet[],
  issues: ImportIssue[],
  read: { asDate: (v: unknown) => Date | null; money: (v: unknown) => number | null },
): CheckItem[] {
  const bySource = new Map<string, { sheet: CheckSheet; row: CheckRow }>();
  for (const sheet of sheets) for (const row of sheet.rows) {
    const at = where(sheet, row);
    bySource.set(`${norm(at.sheet)}|${at.row}`, { sheet, row });
  }
  const out: CheckItem[] = [];
  for (const issue of issues) {
    const body = issueText(issue.problem);
    if (!body) continue;
    const hit = bySource.get(`${norm(issue.sheet)}|${text(issue.row)}`);
    out.push(hit ? item('AI', hit.sheet, hit.row, body) : { key: keyOf('AI', issue.sheet, issue.row, body), source: 'AI', sheet: text(issue.sheet) || 'Sheet', row: text(issue.row) || null, assetCode: null, person: null, text: body });
  }
  out.push(...sideChecks(sheets), ...valueChecks(sheets), ...duplicateChecks(sheets), ...yesNoChecks(sheets), ...statusChecks(sheets), ...rentChecks(sheets, read.asDate), ...rechargeChecks(sheets, read.asDate, read.money));
  const keys = new Set<string>();
  return out.filter((x) => (keys.has(x.key) ? false : (keys.add(x.key), true))).map((x) => ({ ...x, text: x.text.slice(0, 1000) }));
}
