/**
 * CSV for analytics downloads. One rule, so every new export is safe the same
 * way: a cell a spreadsheet would read as a formula (=, +, -, @, tab, carriage
 * return at the start) gets a leading apostrophe; cells with a comma, quote or
 * line break are quoted. A real number is written as it is, so -6.5 stays a
 * number. Lines end with CRLF and the file starts with a BOM so
 * Excel reads UTF-8 names correctly.
 *
 * Existing exports keep their own copies of this rule (not changed here).
 */
export function safeCsvCell(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines = [header.map(safeCsvCell).join(','), ...rows.map((row) => row.map(safeCsvCell).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}
