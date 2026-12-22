/**
 * Reading dates and amounts from HR's asset sheets, and saying in plain words
 * when a cell could not be read. Nothing is guessed: a date that could be read
 * two ways (04/05/2026) or a word that is not a month ("Oactober") is left
 * empty and listed in "To check".
 */

const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A month word as 0–11 ("Sept", "AUGUST", "aug"), or null when it is not a month name. */
export function monthIndex(v: unknown): number | null {
  const m = String(v ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (m.length < 3) return null;
  const full = MONTH_NAMES.indexOf(m);
  if (full >= 0) return full;
  const short = MONTH_NAMES.findIndex((name) => name.slice(0, 3) === m.slice(0, 3));
  return short >= 0 && MONTH_NAMES[short].startsWith(m) ? short : null;
}

/** Words that mean "nothing here": kept empty, never turned into a value. */
const BLANK_WORDS = new Set(['NA', 'N/A', 'N.A', 'N.A.', 'NIL', 'NONE', '-', '--', 'NULL']);
export const isBlankWord = (v: unknown) => BLANK_WORDS.has(String(v ?? '').trim().toUpperCase());

const utc = (y: number, m: number, d: number): Date | null => {
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m && date.getUTCDate() === d ? date : null;
};

type Read = { date: Date | null; doubt: string | null };

/** The first year a real asset date can have. Older ones come from a 0 or a slip, never from a real purchase or repair. */
const FIRST_YEAR = 2000;

/**
 * A 0 in a date column means "no date" (Excel shows it as 30 Dec 1899): blank, not a date.
 * Any other date before 2000 is a slip: left empty and listed in "To check" (L-52, 19 Dec 2026).
 */
function readDate(v: unknown): Read {
  if (v === 0 || (typeof v === 'string' && /^["']?0+$/.test(v.trim()))) return { date: null, doubt: null };
  const read = readCell(v);
  if (read.date && read.date.getUTCFullYear() < FIRST_YEAR) {
    // Excel's day 0 (30 Dec 1899) and day 1 (31 Dec 1899) are an empty date cell, not a slip.
    if (read.date.getUTCFullYear() === 1899) return { date: null, doubt: null };
    return { date: null, doubt: `${dayText(read.date)} is before ${FIRST_YEAR}, so it is not a real date` };
  }
  return read;
}

function readCell(v: unknown): Read {
  if (v === null || v === undefined || v === '') return { date: null, doubt: null };
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? { date: null, doubt: null } : { date: new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())), doubt: null };
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return { date: Number.isNaN(d.getTime()) ? null : d, doubt: null };
  }
  const raw = String(v).trim().replace(/^["']/, '');
  if (!raw) return { date: null, doubt: null };
  if (isBlankWord(raw)) return { date: null, doubt: `says "${raw}"` };
  const unreadable: Read = { date: null, doubt: `"${raw}" is not a date Apex can read` };

  // 2026-03-10, 2026-03-10T00:00:00.000Z
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if (iso) { const d = utc(+iso[1], +iso[2] - 1, +iso[3]); return d ? { date: d, doubt: null } : unreadable; }

  // 15/01/2026, 15-01-26, 15.01.2026: day first (India); month first only when the day is over 12.
  const dmy = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const [a, b, y] = [+dmy[1], +dmy[2], +dmy[3]];
    if (a <= 12 && b <= 12 && a !== b) {
      const one = utc(y, b - 1, a); const two = utc(y, a - 1, b);
      return { date: null, doubt: `"${raw}" could be ${one ? dayText(one) : '?'} or ${two ? dayText(two) : '?'}` };
    }
    const d = a > 12 ? utc(y, b - 1, a) : utc(y, a - 1, b);
    return d ? { date: d, doubt: null } : unreadable;
  }

  // 12 October 2026, 12-Oct-2026, Oct 12, 2026, Oct-26, August 2026
  const words = raw.replace(/,/g, ' ').split(/[\s/-]+/).filter(Boolean);
  const letters = words.filter((w) => /[A-Za-z]/.test(w));
  const numbers = words.filter((w) => /^\d+$/.test(w)).map(Number);
  if (letters.length === 1 && letters.length + numbers.length === words.length) {
    const m = monthIndex(letters[0]);
    if (m === null) return { date: null, doubt: `"${raw}": "${letters[0]}" is not a month` };
    if (numbers.length === 1) { const d = utc(numbers[0], m, 1); return d ? { date: d, doubt: null } : unreadable; }
    if (numbers.length === 2) {
      const [x, y] = numbers;
      const d = x <= 31 && (y > 31 || String(y).length >= 2) ? utc(y, m, x) : utc(x, m, y);
      return d ? { date: d, doubt: null } : unreadable;
    }
  }
  return unreadable;
}

const dayText = (d: Date) => `${d.getUTCDate()} ${SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** The date in a cell, or null when it is empty, unclear or unreadable (never guessed). */
export const asDate = (v: unknown): Date | null => readDate(v).date;

/** Why a date cell was left empty, or null when it was read (or is simply blank). */
export const dateDoubt = (v: unknown): string | null => readDate(v).doubt;

/** An amount: "₹1,200" → 1200. Empty, "NA" or words → null (never made up). */
export const money = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const cleaned = String(v).replace(/[₹$,]|rs\.?|inr|\/-/gi, '').trim();
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
};

/** Why an amount cell was left empty, or null when it was read (or is simply blank). */
export const moneyDoubt = (v: unknown): string | null => {
  const raw = String(v ?? '').trim();
  if (!raw || money(v) !== null) return null;
  return `says "${raw}"`;
};
