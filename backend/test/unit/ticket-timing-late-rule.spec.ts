import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { dueDayEnd } from '../../src/common/tickets/ticket-due';
import { ticketOverduePhase } from '../../src/modules/platform/dashboard/team-insights.service';

// "Overdue" on the ticket list, dashboards and analytics is the shared late
// rule (common/tickets/ticket-due.ts): the due date, never the running deadline.

const CONFIG = { execution: { URGENT: 4, HIGH: 8, MEDIUM: 24, LOW: 72 }, review: { URGENT: 2, HIGH: 4, MEDIUM: 24, LOW: 48 } };
const NOW = new Date('2026-12-30T06:30:00.000Z'); // 12:00 IST
const at = (iso: string) => new Date(iso);
const timing = new TicketTimingService({} as any, { now: () => NOW } as any);
const state = (t: Record<string, unknown>, now = NOW) => timing.getTimingState({
  status: 'IN_PROGRESS', priority: 'MEDIUM', isBlocked: false, createdAt: at('2026-12-01T06:00:00Z'), updatedAt: at('2026-12-01T06:00:00Z'),
  actualStartAt: at('2026-12-01T06:00:00Z'), dueDate: null, ...t,
}, CONFIG, now);

describe('overdue follows the shared late rule', () => {
  it('a passed running deadline is not late while the due date is ahead', () => {
    const s = state({ executionDueAt: at('2026-12-29T06:00:00Z'), dueDate: at('2027-01-04T00:00:00Z') });
    expect(s).toMatchObject({ isOverdue: false, overdueMs: 0 });
  });

  it('a passed due date is late even when the running deadline is ahead', () => {
    const s = state({ executionDueAt: at('2027-01-04T06:00:00Z'), dueDate: at('2026-12-28T00:00:00Z') });
    expect(s).toMatchObject({ isOverdue: true, remainingMs: 0, progressPercent: 100 });
    expect(s.dueAt).toEqual(at('2026-12-28T18:30:00Z')); // the end of 28 Dec in company time
    expect(s.overdueMs).toBe(NOW.getTime() - at('2026-12-28T18:30:00Z').getTime());
  });

  it('the due day itself is on time until 23:59 IST', () => {
    const dueDate = at('2026-12-30T03:30:00Z'); // 09:00 IST, already passed at noon
    expect(state({ dueDate }).isOverdue).toBe(false);
    expect(state({ dueDate }, at('2026-12-30T18:29:59Z')).isOverdue).toBe(false);
    expect(state({ dueDate }, at('2026-12-30T18:30:00Z')).isOverdue).toBe(true);
  });

  it('no due date is never late, however long the work has run', () => {
    expect(state({}).isOverdue).toBe(false);
    expect(state({ status: 'OPEN' }).isOverdue).toBe(false);
  });

  it('a blocked ticket past its due date is late and still says blocked', () => {
    expect(state({ isBlocked: true, blockedAt: at('2026-12-20T06:00:00Z'), dueDate: at('2026-12-28T00:00:00Z') }))
      .toMatchObject({ isOverdue: true, timerType: 'blocked' });
  });

  it('a slow review is the reviewer’s: never a late ticket, flagged on its own', () => {
    const s = state({ status: 'REVIEW', reviewStartedAt: at('2026-12-28T06:30:00Z'), dueDate: at('2026-12-20T00:00:00Z') });
    expect(s).toMatchObject({ isOverdue: false, reviewLate: true, timerType: 'review', remainingMs: 0 });
    expect(s.overdueMs).toBe(24 * 3_600_000);
    expect(state({ status: 'REVIEW', reviewStartedAt: at('2026-12-30T05:30:00Z') })).toMatchObject({ isOverdue: false, reviewLate: false });
  });

  it('done and closed tickets are never late', () => {
    for (const status of ['DONE', 'CLOSED']) expect(state({ status, dueDate: at('2026-12-01T00:00:00Z') }).isOverdue).toBe(false);
  });

  it('dueDayEnd is the midnight after the due day, in company time', () => {
    expect(dueDayEnd('2026-12-31')).toEqual(at('2026-12-31T18:30:00Z'));
  });

  it('Team Insights uses the same rule at the end of the period', () => {
    const t = { status: 'IN_PROGRESS', createdAt: at('2026-12-01T06:00:00Z'), actualStartAt: at('2026-12-01T06:00:00Z'), history: [], executionDueAt: at('2026-12-10T06:00:00Z'), dueDate: at('2026-12-28T00:00:00Z') };
    expect(ticketOverduePhase(t, at('2026-12-28T12:00:00Z'))).toBeNull();
    expect(ticketOverduePhase(t, NOW)).toBe('EXECUTION');
  });
});
