/**
 * Local date utilities to avoid UTC timezone drift when handling YYYY-MM-DD boundaries.
 */

export function getLocalTodayISO(): string {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** YYYY-MM-DD of an ISO instant in the browser's local time zone, or null when it is not a date. */
export function getLocalDateString(isoDate: string): string | null {
  const parsed = new Date(isoDate);
  if (isNaN(parsed.getTime())) return null;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalTomorrowISO(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, '0');
  const day = String(tomorrow.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDate(dateStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const parts = dateStr.split("-");
  if (parts.length !== 3) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const d = new Date(year, month, day);
  if (
    isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month ||
    d.getDate() !== day
  ) return null;
  return d;
}

export function isStrictFutureDate(dateStr: string): boolean {
  if (!dateStr) return false;
  const inputDateOnly = parseLocalDate(dateStr);
  if (!inputDateOnly) return false;

  const today = new Date();
  const todayDateOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  return inputDateOnly > todayDateOnly;
}

/** Today or a later day (scheduling fields: a client can say "this evening"). */
export function isTodayOrFutureDate(dateStr: string): boolean {
  if (!dateStr) return false;
  const inputDateOnly = parseLocalDate(dateStr);
  if (!inputDateOnly) return false;
  const today = new Date();
  return inputDateOnly >= new Date(today.getFullYear(), today.getMonth(), today.getDate());
}

/** HH:MM of the current local time, for a time input's min when the chosen day is today. */
export function getLocalTimeHHMM(now: Date = new Date()): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/** The earliest time to offer for a scheduling date: now when the date is today, otherwise any time. */
export function minTimeForDate(dateStr: string): string | undefined {
  return dateStr && dateStr === getLocalTodayISO() ? getLocalTimeHHMM() : undefined;
}

/** True when the local date and HH:MM time is later than now. */
export function isFutureDateTime(dateStr: string, timeStr: string): boolean {
  const day = parseLocalDate(dateStr);
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr || '');
  if (!day || !match) return false;
  day.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return day.getTime() > Date.now();
}

export function isTodayOrPastDate(dateStr: string): boolean {
  if (!dateStr) return false;
  const inputDateOnly = parseLocalDate(dateStr);
  if (!inputDateOnly) return false;

  const today = new Date();
  const todayDateOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  return inputDateOnly <= todayDateOnly;
}
