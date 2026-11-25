import { addDays, format, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { SALES_CRM_TIMEZONE } from '../common/sales-crm-errors';
import { DashboardRange } from './dashboard.constants';

/** The actor's time zone; Apex users carry none today, so this is the workspace's (Asia/Kolkata). */
export function timezoneOf(user: any): string {
  const zone = typeof user?.timezone === 'string' && user.timezone.trim() ? user.timezone.trim() : SALES_CRM_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return SALES_CRM_TIMEZONE;
  }
}

/** Start of the reporting range in the actor's zone, as an instant (`undefined` for all time). Weeks start on Monday. */
export function rangeStart(range: DashboardRange, timezone: string, now: Date): Date | undefined {
  if (range === 'all') return undefined;
  const zoned = toZonedTime(now, timezone);
  const localStart = range === 'today' ? startOfDay(zoned) : range === 'week' ? startOfWeek(zoned, { weekStartsOn: 1 }) : startOfMonth(zoned);
  return fromZonedTime(localStart, timezone);
}

/** [start, end) of the actor's calendar day, as instants. */
export function todayBounds(timezone: string, now: Date): { start: Date; end: Date } {
  const zonedStart = startOfDay(toZonedTime(now, timezone));
  return { start: fromZonedTime(zonedStart, timezone), end: fromZonedTime(addDays(zonedStart, 1), timezone) };
}

/** HH:mm of an instant in the actor's zone (the work list's time column). */
export function clockTime(instant: Date, timezone: string): string {
  return format(toZonedTime(instant, timezone), 'HH:mm');
}
