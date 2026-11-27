import { istDaysBetween, reminderDue, REMINDER_LIMIT } from './asset-form-reminders';

const ist = (local: string) => new Date(`${local}+05:30`);
const form = (over: Partial<Parameters<typeof reminderDue>[0]> = {}) => ({
  status: 'SENT', sentAt: ist('2026-11-16T15:00:00'), emailSentAt: ist('2026-11-16T15:00:00'), lastReminderAt: null, reminderCount: 0, ...over,
});

describe('asset form reminders', () => {
  it('counts India calendar days, not 24-hour blocks', () => {
    expect(istDaysBetween(ist('2026-11-16T23:30:00'), ist('2026-11-17T10:00:00'))).toBe(1);
  });

  it('is not due on the day the form was sent', () => {
    expect(reminderDue(form(), ist('2026-11-16T22:00:00'))).toBe(false);
  });

  it('sends the first reminder the next day', () => {
    expect(reminderDue(form(), ist('2026-11-17T10:00:00'))).toBe(true);
  });

  it('waits 2 days between later reminders', () => {
    const after1 = form({ reminderCount: 1, lastReminderAt: ist('2026-11-17T10:00:00') });
    expect(reminderDue(after1, ist('2026-11-18T10:00:00'))).toBe(false);
    expect(reminderDue(after1, ist('2026-11-19T10:00:00'))).toBe(true);
  });

  it('stops after the limit', () => {
    expect(reminderDue(form({ reminderCount: REMINDER_LIMIT, lastReminderAt: ist('2026-11-10T10:00:00') }), ist('2026-11-20T10:00:00'))).toBe(false);
  });

  it('never reminds about a submitted or cancelled form', () => {
    for (const status of ['SUBMITTED', 'COMPLETED', 'CANCELLED']) expect(reminderDue(form({ status }), ist('2026-11-20T10:00:00'))).toBe(false);
  });

  it('restarts the wait when HR presses Send again', () => {
    const resent = form({ reminderCount: 1, lastReminderAt: ist('2026-11-17T10:00:00'), emailSentAt: ist('2026-11-18T12:00:00') });
    expect(reminderDue(resent, ist('2026-11-19T10:00:00'))).toBe(false);
    expect(reminderDue(resent, ist('2026-11-20T10:00:00'))).toBe(true);
  });

  it('catches up on Monday when the due day was a weekend', () => {
    const friday = form({ sentAt: ist('2026-11-20T15:00:00'), emailSentAt: ist('2026-11-20T15:00:00') });
    expect(reminderDue(friday, ist('2026-11-23T10:00:00'))).toBe(true);
  });
});
