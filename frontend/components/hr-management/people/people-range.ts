// Month ranges for the People date picker (design quick picks). Pure, so it
// is tested on its own. Months are 'yyyy-MM'; the financial year starts in
// `fyStartMonth` (from the server's response, April in production).

export type QuickPick = 'thisMonth' | 'last3' | 'last6' | 'thisFy' | 'lastFy' | 'custom';

export const QUICK_PICKS: Array<{ key: Exclude<QuickPick, 'custom'>; label: string }> = [
  { key: 'thisMonth', label: 'This month' },
  { key: 'last3', label: 'Last 3 months' },
  { key: 'last6', label: 'Last 6 months' },
  { key: 'thisFy', label: 'This financial year' },
  { key: 'lastFy', label: 'Last financial year' },
];

/**
 * Age picks (Assets only, owner 17 Dec 2026): items by how long ago they were bought or rented,
 * in place of the old Year added and Age filters. Each is a month range ending `n` years ago.
 */
export type AgePick = 'age0' | 'age1' | 'age2' | 'age3' | 'age4';
export const AGE_PICKS: Array<{ key: AgePick; label: string }> = [
  { key: 'age0', label: 'Under 1 year old' },
  { key: 'age1', label: '1–2 years old' },
  { key: 'age2', label: '2–3 years old' },
  { key: 'age3', label: '3–4 years old' },
  { key: 'age4', label: '4+ years old' },
];
/** The months an age pick covers. 4+ runs back to `oldest` (the first month the page can show). */
export function ageRange(pick: AgePick, thisMonth: string, oldest: string): { from: string; to: string } {
  const n = Number(pick.slice(3));
  const to = addMonths(thisMonth, -12 * n);
  // The Assets server takes at most 60 months, so 4+ goes back at most 60 months from its end.
  if (n === 4) {
    const floor = addMonths(to, -59);
    const from = oldest < to ? oldest : to;
    return { from: from < floor ? floor : from, to };
  }
  return { from: addMonths(thisMonth, -12 * n - 11), to };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function fyStartOf(month: string, fyStartMonth: number): string {
  const [y, m] = month.split('-').map(Number);
  const year = m >= fyStartMonth ? y : y - 1;
  return `${year}-${String(fyStartMonth).padStart(2, '0')}`;
}

export function quickRange(pick: Exclude<QuickPick, 'custom'>, thisMonth: string, fyStartMonth: number): { from: string; to: string } {
  switch (pick) {
    case 'thisMonth':
      return { from: thisMonth, to: thisMonth };
    case 'last3':
      return { from: addMonths(thisMonth, -2), to: thisMonth };
    case 'last6':
      return { from: addMonths(thisMonth, -5), to: thisMonth };
    case 'thisFy':
      return { from: fyStartOf(thisMonth, fyStartMonth), to: thisMonth };
    case 'lastFy': {
      const start = addMonths(fyStartOf(thisMonth, fyStartMonth), -12);
      return { from: start, to: addMonths(start, 11) };
    }
  }
}

/** Which quick pick a range is, or 'custom'. */
export function pickOf(from: string, to: string, thisMonth: string, fyStartMonth: number): QuickPick {
  return QUICK_PICKS.find((p) => {
    const r = quickRange(p.key, thisMonth, fyStartMonth);
    return r.from === from && r.to === to;
  })?.key ?? 'custom';
}

export const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** "Apr – Nov 2026", "Nov 2025 – Feb 2026", "Nov 2026". */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return monthLabel(from);
  if (from.slice(0, 4) === to.slice(0, 4)) return `${MONTHS[Number(from.slice(5, 7)) - 1]} – ${monthLabel(to)}`;
  return `${monthLabel(from)} – ${monthLabel(to)}`;
}

/** The months a person can pick: from `earliest` up to this month, newest first. */
export function monthOptions(thisMonth: string, count = 60): string[] {
  return Array.from({ length: count }, (_, i) => addMonths(thisMonth, -i));
}

/** "28 Nov" from 'yyyy-MM-dd'; "—" for none. */
export function dayMonth(date: string | null): string {
  if (!date) return '—';
  return `${date.slice(8, 10)} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
}
