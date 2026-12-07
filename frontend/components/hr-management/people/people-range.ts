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
