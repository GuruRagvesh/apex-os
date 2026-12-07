// Formatting only. Numbers are never worked out in the browser: these helpers
// turn what the server sent into text. null always renders as "—", never 0.
import { formatCompanyDate, getCompanyNow } from '@/lib/company-date';
import type { Coverage, OfCount } from './insights-types';

export const DASH = '—';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const numberFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
const rupeeFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Company today, 'yyyy-MM-dd'. */
export function companyToday(): string {
  return formatCompanyDate(getCompanyNow(), 'yyyy-MM-dd');
}

export function companyYear(): number {
  return Number(companyToday().slice(0, 4));
}

/** 1234.5 → "1,234.5"; null → "—". Indian grouping. */
export function formatNumber(value: number | null | undefined): string {
  return value == null ? DASH : numberFormat.format(value);
}

/** { value: 19, of: 22 } → "19 of 22". */
export function formatOf(count: OfCount | null | undefined): string {
  if (!count) return `${DASH} of ${DASH}`;
  return `${formatNumber(count.value)} of ${formatNumber(count.of)}`;
}

/** 465 → "7h 45m"; null → "—". */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes == null) return DASH;
  const total = Math.round(minutes);
  return `${Math.floor(total / 60)}h ${total % 60}m`;
}

/** 480 → "8h"; 450 → "7h 30m". For axis ticks and "out of" text. */
export function formatHoursShort(minutes: number | null | undefined): string {
  if (minutes == null) return DASH;
  const total = Math.round(minutes);
  const m = total % 60;
  return m === 0 ? `${Math.floor(total / 60)}h` : `${Math.floor(total / 60)}h ${m}m`;
}

/** 'HH:mm' stays as it is; null → "—". */
export function formatTime(value: string | null | undefined): string {
  return value ?? DASH;
}

/** ₹ with Indian grouping: 1234567 → "₹12,34,567". */
export function formatRupees(value: number | null | undefined): string {
  return value == null ? DASH : `₹${rupeeFormat.format(value)}`;
}

function parts(date: string): { y: number; m: number; d: number } {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d: d || 1 };
}

/** '2026-11-13' → "13 Nov"; another year → "13 Nov 2025". */
export function formatDate(date: string | null | undefined): string {
  if (!date) return DASH;
  const { y, m, d } = parts(date);
  const base = `${d} ${MONTHS_SHORT[m - 1]}`;
  return y === companyYear() ? base : `${base} ${y}`;
}

/** '2026-11-13' → "Fri, 13 Nov". */
export function formatDateWithDay(date: string | null | undefined): string {
  if (!date) return DASH;
  return `${weekdayShort(date)}, ${formatDate(date)}`;
}

/** '2026-11' → "November 2026". */
export function formatMonthLong(month: string | null | undefined): string {
  if (!month) return DASH;
  const { y, m } = parts(month);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** '2026-11' → "Nov". */
export function formatMonthShort(month: string | null | undefined): string {
  if (!month) return DASH;
  return MONTHS_SHORT[parts(month).m - 1];
}

/** '2026-11-13' → "Fri". */
export function weekdayShort(date: string): string {
  const { y, m, d } = parts(date);
  return WEEKDAYS_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** 0 = Monday … 6 = Sunday. For a Monday-first calendar. */
export function mondayIndex(date: string): number {
  const { y, m, d } = parts(date);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** '2026-11-13' → 13. */
export function dayOfMonth(date: string): number {
  return parts(date).d;
}

/**
 * A financial year the server sent → "Apr 2026 – Mar 2027". The months are read
 * off the dates: the year's start month is a server setting
 * (FINANCIAL_YEAR_START_MONTH, TVAService.financialYearBounds).
 */
export function formatYearSpan(span: { from: string; to: string } | null | undefined): string {
  if (!span) return DASH;
  const start = parts(span.from);
  const end = parts(span.to);
  return `${MONTHS_SHORT[start.m - 1]} ${start.y} – ${MONTHS_SHORT[end.m - 1]} ${end.y}`;
}

/** The company year (April to March) that holds today, as 'yyyy-yyyy'. */
export function currentYearKey(): string {
  const today = companyToday();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${start + 1}`;
}

/** 'yyyy-MM' of today. */
export function currentMonthKey(): string {
  return companyToday().slice(0, 7);
}

/** "1 day" / "3 days" / "— days". */
export function formatDays(value: number | null | undefined): string {
  if (value == null) return `${DASH} days`;
  return `${formatNumber(value)} ${value === 1 ? 'day' : 'days'}`;
}

/**
 * Record coverage, shown next to every rate built from stored day records:
 * "28 of 40 days have a record" (or "people", for one day). Days without a
 * record are "not evaluated", as on the attendance console, never absent.
 */
export function formatCoverage(coverage: Coverage | null | undefined, unit: 'days' | 'people' = 'days'): string {
  if (!coverage) return 'record coverage unknown';
  // "1 of 1 person has", "3 of 40 people have", "1 of 2 days has" (the verb follows the count of records).
  const noun = coverage.expected === 1 ? (unit === 'people' ? 'person' : 'day') : unit;
  const verb = coverage.recorded === 1 ? 'has' : 'have';
  return `${formatNumber(coverage.recorded)} of ${formatNumber(coverage.expected)} ${noun} ${verb} a record`;
}
