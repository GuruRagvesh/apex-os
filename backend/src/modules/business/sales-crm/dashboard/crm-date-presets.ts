import { addDays, addMonths, format, startOfMonth, startOfWeek } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

/**
 * The shared Date filter of the team Dashboard and every Analytics report (2026-12-07). Pure: no database, no clock and no config
 * of its own, so every boundary is unit-tested.
 *
 * Every preset resolves to whole local calendar days in the organisation's time zone: `from` and `to` are inclusive local dates
 * (shown to the person), and the instants are [fromInstant, toExclusive) — the upper bound is the start of the day AFTER `to`.
 *
 * Financial year and quarters: the financial year starts on `fyStartMonth` (TVAService.financialYearStartMonth, config
 * FINANCIAL_YEAR_START_MONTH, default April). Quarters are three-month blocks counted from that month. With the configured April
 * start they coincide with calendar quarters (Apr-Jun, Jul-Sep, Oct-Dec, Jan-Mar).
 */
export const DATE_PRESETS = [
  'all-time',
  'today',
  'yesterday',
  'last-week',
  'last-10-days',
  'last-month',
  'last-3-months',
  'this-quarter',
  'last-quarter',
  'this-fy',
  'last-fy',
  'date',
  'custom',
] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  'all-time': 'All time',
  today: 'Today',
  yesterday: 'Yesterday',
  'last-week': 'Last week',
  'last-10-days': 'Last 10 days',
  'last-month': 'Last one month',
  'last-3-months': 'Last three months',
  'this-quarter': 'This quarter',
  'last-quarter': 'Last quarter',
  'this-fy': 'This financial year',
  'last-fy': 'Last financial year',
  date: 'A particular date',
  custom: 'Custom range',
};

/** The owner confirmed (2026-12-07) that the Date filter opens on Today. */
export const DEFAULT_DATE_PRESET: DatePreset = 'today';

/**
 * Presets whose meaning is NOT confirmed by the owner: never resolved to dates; the page shows "definition pending owner
 * confirmation" instead of a number. Empty since 2026-12-07: the owner confirmed Last week, Last one month and Last three months as
 * CALENDAR periods (see `presetDays`). Kept so a future unconfirmed preset can be isolated the same way.
 */
export const PENDING_DATE_PRESETS: ReadonlySet<DatePreset> = new Set<DatePreset>([]);

/**
 * All time (owner 2026-12-10, the default of every report page): from this day to today. It is earlier than any CRM record, so
 * nothing is cut off; the five-year limit below is for hand-picked ranges and does not apply to it.
 */
export const ALL_TIME_START = '2000-01-01';

/** The longest custom range accepted (about five years), so a hand-edited address cannot ask for an unbounded scan. */
export const MAX_RANGE_DAYS = 1830;

export interface DateFilterInput { datePreset?: string; date?: string; from?: string; to?: string }

export type ResolvedDateFilter =
  | { status: 'ok'; preset: DatePreset; label: string; from: string; to: string; fromInstant: Date; toExclusive: Date; timezone: string }
  | { status: 'pending'; preset: DatePreset; label: string; timezone: string };

export class DateFilterError extends Error {}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (date: Date) => format(date, 'yyyy-MM-dd');

/** A real calendar day written yyyy-MM-dd (2026-02-31 is not one). */
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** A local yyyy-MM-dd as a Date whose local fields are that day (the date-fns-tz convention). */
const localDate = (value: string) => {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** The first day of the financial year that contains `today` (local). */
export function financialYearStart(today: Date, fyStartMonth: number): Date {
  const month = today.getMonth() + 1;
  const year = month >= fyStartMonth ? today.getFullYear() : today.getFullYear() - 1;
  return new Date(year, fyStartMonth - 1, 1);
}

/** The first day of the financial quarter that contains `today` (quarters counted from the FY start month). */
export function financialQuarterStart(today: Date, fyStartMonth: number): Date {
  const fy = financialYearStart(today, fyStartMonth);
  const monthsIn = (today.getFullYear() - fy.getFullYear()) * 12 + (today.getMonth() - fy.getMonth());
  return addMonths(fy, Math.floor(monthsIn / 3) * 3);
}

/** Inclusive local [from, to] days of a confirmed preset. */
function presetDays(preset: DatePreset, today: Date, fyStartMonth: number, input: DateFilterInput): { from: Date; to: Date } {
  switch (preset) {
    case 'all-time': return { from: localDate(ALL_TIME_START), to: today };
    case 'today': return { from: today, to: today };
    case 'yesterday': { const y = addDays(today, -1); return { from: y, to: y }; }
    // Today and the nine days before it.
    case 'last-10-days': return { from: addDays(today, -9), to: today };
    // Calendar periods (owner, 2026-12-07). Last week: the previous Monday to Sunday (Monday 00:00 to this Monday 00:00).
    case 'last-week': { const monday = startOfWeek(today, { weekStartsOn: 1 }); return { from: addDays(monday, -7), to: addDays(monday, -1) }; }
    // Last one month: the whole previous calendar month (1st of last month to the 1st of this month).
    case 'last-month': { const first = startOfMonth(today); return { from: addMonths(first, -1), to: addDays(first, -1) }; }
    // Last three months: the previous three full calendar months (1st of the month three months back to the 1st of this month).
    case 'last-3-months': { const first = startOfMonth(today); return { from: addMonths(first, -3), to: addDays(first, -1) }; }
    // Quarter / FY "this" presets run to today (nothing in the future exists yet), "last" presets cover the whole closed period.
    case 'this-quarter': return { from: financialQuarterStart(today, fyStartMonth), to: today };
    case 'last-quarter': { const start = addMonths(financialQuarterStart(today, fyStartMonth), -3); return { from: start, to: addDays(addMonths(start, 3), -1) }; }
    case 'this-fy': return { from: financialYearStart(today, fyStartMonth), to: today };
    case 'last-fy': { const start = addMonths(financialYearStart(today, fyStartMonth), -12); return { from: start, to: addDays(addMonths(start, 12), -1) }; }
    case 'date': {
      if (!isCalendarDay(input.date)) throw new DateFilterError('Choose a valid date');
      return { from: localDate(input.date), to: localDate(input.date) };
    }
    case 'custom': {
      if (!isCalendarDay(input.from) || !isCalendarDay(input.to)) throw new DateFilterError('Choose a valid From and To date');
      if (input.from > input.to) throw new DateFilterError('From must not be later than To');
      return { from: localDate(input.from), to: localDate(input.to) };
    }
    default: throw new DateFilterError('This date choice is not available');
  }
}

/**
 * Resolve the Date filter. No preset means the default (Today). An unknown preset is refused; a pending one answers `pending`.
 */
export function resolveDateFilter(input: DateFilterInput, timezone: string, fyStartMonth: number, now: Date): ResolvedDateFilter {
  const raw = input.datePreset ?? DEFAULT_DATE_PRESET;
  if (!(DATE_PRESETS as readonly string[]).includes(raw)) throw new DateFilterError('This date choice is not available');
  const preset = raw as DatePreset;
  if (PENDING_DATE_PRESETS.has(preset)) return { status: 'pending', preset, label: DATE_PRESET_LABELS[preset], timezone };
  const zonedNow = toZonedTime(now, timezone);
  const today = new Date(zonedNow.getFullYear(), zonedNow.getMonth(), zonedNow.getDate());
  const { from, to } = presetDays(preset, today, fyStartMonth, input);
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (preset !== 'all-time' && span > MAX_RANGE_DAYS) throw new DateFilterError('Choose a range of five years or less');
  const fromDay = day(from);
  const toDay = day(to);
  return {
    status: 'ok',
    preset,
    label: preset === 'all-time' ? `${DATE_PRESET_LABELS[preset]} · to ${toDay}` : fromDay === toDay ? `${DATE_PRESET_LABELS[preset]} · ${fromDay}` : `${DATE_PRESET_LABELS[preset]} · ${fromDay} to ${toDay}`,
    from: fromDay,
    to: toDay,
    fromInstant: fromZonedTime(from, timezone),
    toExclusive: fromZonedTime(addDays(to, 1), timezone),
    timezone,
  };
}
