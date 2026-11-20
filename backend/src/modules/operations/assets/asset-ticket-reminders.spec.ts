import { HR_REMINDER_LIMIT, hrReminderDue } from './asset-ticket-reminders';

const at = (iso: string) => new Date(iso);
const waiting = (over: Partial<Parameters<typeof hrReminderDue>[0]> = {}) => ({
  createdAt: at('2026-11-18T05:00:00Z'), decision: null, status: 'SUBMITTED', hrReminderCount: 0, hrLastReminderAt: null, ...over,
});

describe('HR reminders for waiting asset tickets', () => {
  it('sends nothing by email on the day the ticket is raised', () => {
    expect(hrReminderDue(waiting(), at('2026-11-18T12:00:00Z'))).toBe(false);
  });

  it('first email when the ticket is 1 day old, then one a day', () => {
    expect(hrReminderDue(waiting(), at('2026-11-19T04:30:00Z'))).toBe(true);
    expect(hrReminderDue(waiting({ hrReminderCount: 1, hrLastReminderAt: at('2026-11-19T04:30:00Z') }), at('2026-11-19T10:00:00Z'))).toBe(false);
    expect(hrReminderDue(waiting({ hrReminderCount: 1, hrLastReminderAt: at('2026-11-19T04:30:00Z') }), at('2026-11-20T04:30:00Z'))).toBe(true);
    expect(hrReminderDue(waiting({ hrReminderCount: 2, hrLastReminderAt: at('2026-11-20T04:30:00Z') }), at('2026-11-21T04:30:00Z'))).toBe(true);
  });

  it(`stops after ${HR_REMINDER_LIMIT} emails`, () => {
    expect(hrReminderDue(waiting({ hrReminderCount: HR_REMINDER_LIMIT, hrLastReminderAt: at('2026-11-21T04:30:00Z') }), at('2026-11-25T04:30:00Z'))).toBe(false);
  });

  it('a decided ticket gets no reminders', () => {
    for (const over of [{ decision: 'ACCEPTED' }, { decision: 'REJECTED' }, { status: 'COMPLETED' }]) {
      expect(hrReminderDue(waiting(over), at('2026-11-20T04:30:00Z'))).toBe(false);
    }
  });

  it('after a weekend, one reminder per run, not three at once', () => {
    const friday = waiting({ createdAt: at('2026-11-20T05:00:00Z') });
    expect(hrReminderDue(friday, at('2026-11-23T04:30:00Z'))).toBe(true);
    expect(hrReminderDue({ ...friday, hrReminderCount: 1, hrLastReminderAt: at('2026-11-23T04:30:00Z') }, at('2026-11-23T05:00:00Z'))).toBe(false);
  });
});
