import { addDays, differenceInCalendarDays, startOfDay } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { SALES_CRM_TIMEZONE } from '../common/sales-crm-errors';

export interface Period {
  from: Date;
  toExclusive: Date;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** The actor's time zone, else the workspace zone (Asia/Kolkata), the same rule as the Dashboard. */
export function analyticsTimezone(user: any): string {
  const zone = typeof user?.timezone === 'string' && user.timezone.trim() ? user.timezone.trim() : SALES_CRM_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return SALES_CRM_TIMEZONE;
  }
}

/**
 * [from, to] as whole calendar days in `timezone`, `to` inclusive (decision D8). A plain date is the local calendar date,
 * so the same request means the same days in every zone; a full timestamp is read as an instant and moved into the zone,
 * as the standalone CRM did.
 */
export function resolvePeriod(from: string, to: string, timezone: string): Period | null {
  const localStart = (value: string) => (DATE_ONLY.test(value) ? new Date(`${value}T00:00:00`) : startOfDay(toZonedTime(new Date(value), timezone)));
  const fromLocal = localStart(from);
  const toLocal = localStart(to);
  if (Number.isNaN(fromLocal.getTime()) || Number.isNaN(toLocal.getTime()) || fromLocal > toLocal) return null;
  return { from: fromZonedTime(fromLocal, timezone), toExclusive: fromZonedTime(addDays(toLocal, 1), timezone) };
}

export function inPeriod(date: Date, period: Period): boolean {
  return date >= period.from && date < period.toExclusive;
}

export function inPeriods(date: Date, periods: readonly Period[]): boolean {
  return periods.some((period) => inPeriod(date, period));
}

export function periodEnvelope(periods: readonly Period[]): Period {
  if (!periods.length) throw new Error('At least one reporting period is required');
  return {
    from: new Date(Math.min(...periods.map((period) => period.from.getTime()))),
    toExclusive: new Date(Math.max(...periods.map((period) => period.toExclusive.getTime()))),
  };
}

export function patternGranularity(period: Period): 'day' | 'week' | 'month' {
  const days = differenceInCalendarDays(period.toExclusive, period.from);
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * The local calendar day (`yyyy-MM-dd`) of an instant in a time zone. One cached formatter per zone: the date-fns-tz helpers build a
 * new formatter on every call, which dominated the manager analysis at tens of thousands of activities.
 */
export function localDateKey(date: Date, timezone: string): string {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    // en-CA writes a date as yyyy-MM-dd, so one format() call is the whole answer.
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(timezone, formatter);
  }
  return formatter.format(date);
}

/** The bucket (a local `yyyy-MM-dd`) an instant belongs to in the "recent pattern" chart; weeks start on Monday. */
export function patternBucket(date: Date, period: Period, timezone: string): string {
  return bucketOfDay(localDateKey(date, timezone), patternGranularity(period));
}

/** The bucket of an already-resolved local day. */
export function bucketOfDay(key: string, granularity: 'day' | 'week' | 'month'): string {
  if (granularity === 'day') return key;
  if (granularity === 'month') return `${key.slice(0, 8)}01`;
  const [year, month, day] = key.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0 = Sunday
  const monday = new Date(Date.UTC(year, month - 1, day - ((weekday + 6) % 7)));
  return monday.toISOString().slice(0, 10);
}
