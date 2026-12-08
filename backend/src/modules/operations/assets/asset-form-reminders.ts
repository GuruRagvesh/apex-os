/**
 * When an unfilled asset form gets an automatic reminder email.
 *
 * Agreed with HR (17 Nov 2026): first reminder 1 day after the form was sent,
 * then every 2 days, at most 3 reminders, employee only. The job runs at 10:00 IST
 * on weekdays, so a day that falls on a weekend is caught up on Monday.
 * After the 3rd reminder Apex stops; HR can still press "Send again".
 * Only SENT forms are chased: once HR marks a form PRINTED (paper signature) or a
 * signed copy arrives (SIGNED_COPY_RECEIVED), no "fill in your form" email is sent.
 */
export const REMINDER_LIMIT = 3;
export const FIRST_REMINDER_AFTER_DAYS = 1;
export const REMINDER_EVERY_DAYS = 2;

const istDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);

/** Whole calendar days (India time) from `from` to `to`. */
export function istDaysBetween(from: Date, to: Date) {
  return Math.round((Date.parse(istDay(to)) - Date.parse(istDay(from))) / 86_400_000);
}

export interface ReminderState {
  status: string;
  sentAt: Date;
  emailSentAt: Date | null;
  lastReminderAt: Date | null;
  reminderCount: number;
}

/** True when the form is still waiting for the employee and the next reminder is due today. */
export function reminderDue(form: ReminderState, now: Date) {
  if (form.status !== 'SENT' || form.reminderCount >= REMINDER_LIMIT) return false;
  // Count from the most recent email the employee got: the original, HR's "Send again", or the last reminder.
  const last = [form.sentAt, form.emailSentAt, form.lastReminderAt]
    .filter((date): date is Date => date instanceof Date)
    .reduce((a, b) => (b > a ? b : a));
  const wait = form.reminderCount === 0 ? FIRST_REMINDER_AFTER_DAYS : REMINDER_EVERY_DAYS;
  return istDaysBetween(last, now) >= wait;
}
