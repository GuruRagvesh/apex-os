/**
 * Analytics -> Work and Productivity and Team: the one dictionary
 * (work-analytics.definitions.ts). Owner rules of 9 Dec 2026 (Step 0, Q1-Q15).
 * Pure functions, no database.
 */
import {
  finishedOn,
  isActiveSession,
  isAutoClosed,
  isCancelled,
  isComparableDay,
  isCountedTicket,
  isGeneralWorkType,
  isLongTimer,
  isOpen,
  isReviewOverTwoDays,
  isSelfApproved,
  isWaitingForReview,
  needsReview,
  rateOf,
  reviewAgeHours,
  ticketBucket,
  trackedSeconds,
  TRACKED_WORK_LOGS,
  unmatchedMinutes,
  workCoverage,
  type WorkTicketRow,
} from '../../src/modules/platform/work-analytics/work-analytics.definitions';

const at = (iso: string) => new Date(iso);
const ticket = (over: Partial<WorkTicketRow> = {}): WorkTicketRow => ({
  status: 'OPEN',
  isBlocked: false,
  scheduledStartAt: null,
  actualCompletedAt: null,
  resolvedAt: null,
  closedAt: null,
  cancelledAt: null,
  isMeeting: false,
  ...over,
});
const done = (iso: string) => ({ actualCompletedAt: at(iso), resolvedAt: at(iso), closedAt: at(iso) });

describe('tickets: which count and what they are', () => {
  it('meeting tickets and tickets waiting for creation approval are never counted', () => {
    expect(isCountedTicket(ticket({ isMeeting: true, status: 'DONE' }))).toBe(false);
    expect(isCountedTicket(ticket({ status: 'PENDING_APPROVAL' }))).toBe(false);
    expect(ticketBucket(ticket({ isMeeting: true, status: 'DONE', ...done('2026-11-02T05:00:00Z') }))).toBeNull();
    for (const status of ['OPEN', 'IN_PROGRESS', 'REVIEW', 'DONE', 'CLOSED']) expect(isCountedTicket(ticket({ status }))).toBe(true);
  });

  it('maps statuses to the page labels; blocked stays in its status', () => {
    expect(ticketBucket(ticket({ status: 'OPEN' }))).toBe('TO_DO');
    expect(ticketBucket(ticket({ status: 'IN_PROGRESS', isBlocked: true }))).toBe('IN_PROGRESS');
    expect(ticketBucket(ticket({ status: 'REVIEW' }))).toBe('WAITING_FOR_REVIEW');
    expect(ticketBucket(ticket({ status: 'DONE', ...done('2026-11-02T05:00:00Z') }))).toBe('FINISHED');
  });

  it('Done is finished; CLOSED after DONE is finished; CLOSED without DONE is cancelled', () => {
    const closedAfterDone = ticket({ status: 'CLOSED', ...done('2026-11-02T05:00:00Z'), cancelledAt: at('2026-11-03T05:00:00Z') });
    const cancelled = ticket({ status: 'CLOSED', cancelledAt: at('2026-11-03T05:00:00Z'), closedAt: at('2026-11-03T05:00:00Z') });
    expect(ticketBucket(closedAfterDone)).toBe('FINISHED');
    expect(isCancelled(closedAfterDone)).toBe(false);
    expect(ticketBucket(cancelled)).toBe('CANCELLED');
    expect(isCancelled(cancelled)).toBe(true);
    expect(finishedOn(cancelled, null)).toBeNull();
  });

  it('a reopened ticket is dated by its first DONE (history), not the latest', () => {
    const redone = ticket({ status: 'DONE', ...done('2026-11-20T05:00:00Z') });
    expect(finishedOn(redone, at('2026-11-02T05:00:00Z'))).toEqual(at('2026-11-02T05:00:00Z'));
    expect(finishedOn(redone, null)).toEqual(at('2026-11-20T05:00:00Z'));
    // A history row later than the stamps never moves the date forward.
    expect(finishedOn(redone, at('2026-11-25T05:00:00Z'))).toEqual(at('2026-11-20T05:00:00Z'));
    // A reopened ticket that is open now is not finished, whatever history says.
    expect(finishedOn(ticket({ status: 'IN_PROGRESS' }), at('2026-11-02T05:00:00Z'))).toBeNull();
  });

  it('open equals the Kanban rule: OPEN, IN_PROGRESS, REVIEW, no meeting tickets', () => {
    expect(['OPEN', 'IN_PROGRESS', 'REVIEW'].every((status) => isOpen(ticket({ status })))).toBe(true);
    expect(['PENDING_APPROVAL', 'DONE', 'CLOSED'].some((status) => isOpen(ticket({ status })))).toBe(false);
    expect(isOpen(ticket({ status: 'OPEN', isMeeting: true }))).toBe(false);
  });

  it('"General" is the seeded global work type only', () => {
    expect(isGeneralWorkType({ name: 'General', isGlobal: true })).toBe(true);
    expect(isGeneralWorkType({ name: 'General', isGlobal: false })).toBe(false);
    expect(isGeneralWorkType({ name: 'general', isGlobal: true })).toBe(false);
    expect(isGeneralWorkType(null)).toBe(false);
  });
});

describe('reviews', () => {
  const start = at('2026-11-02T05:00:00Z');
  it('waiting for review = REVIEW with an undecided round', () => {
    expect(isWaitingForReview('REVIEW', { decision: null })).toBe(true);
    expect(isWaitingForReview('REVIEW', { decision: 'APPROVED' })).toBe(false);
    expect(isWaitingForReview('REVIEW', null)).toBe(false);
    expect(isWaitingForReview('IN_PROGRESS', { decision: null })).toBe(false);
  });

  it('over 2 days means strictly more than 48 elapsed hours', () => {
    expect(isReviewOverTwoDays({ reviewStartedAt: start }, at('2026-11-04T05:00:00Z'))).toBe(false);
    expect(isReviewOverTwoDays({ reviewStartedAt: start }, at('2026-11-04T05:00:00.001Z'))).toBe(true);
    expect(reviewAgeHours({ reviewStartedAt: start }, at('2026-11-03T05:00:00Z'))).toBe(24);
  });

  it('self-approved = approved by the assignee kept on the round', () => {
    expect(isSelfApproved({ decision: 'APPROVED', reviewerId: 'a', assigneeId: 'a' })).toBe(true);
    expect(isSelfApproved({ decision: 'APPROVED', reviewerId: 'b', assigneeId: 'a' })).toBe(false);
    expect(isSelfApproved({ decision: 'REWORK', reviewerId: 'a', assigneeId: 'a' })).toBe(false);
    expect(isSelfApproved({ decision: 'APPROVED', reviewerId: null, assigneeId: null })).toBe(false);
  });
});

describe('tracked ticket time', () => {
  it('counts the worker\'s WORK and REWORK rows only (same rows as the export)', () => {
    expect(TRACKED_WORK_LOGS).toEqual({ ownerType: 'ASSIGNEE', stage: { in: ['WORK', 'REWORK'] }, countsAsWork: true });
  });

  it('stored duration wins; a running timer adds nothing to past totals', () => {
    expect(trackedSeconds({ startedAt: at('2026-11-02T05:00:00Z'), endedAt: at('2026-11-02T06:00:00Z'), durationSeconds: 1800 })).toBe(1800);
    expect(trackedSeconds({ startedAt: at('2026-11-02T05:00:00Z'), endedAt: at('2026-11-02T06:00:00Z'), durationSeconds: null })).toBe(3600);
    expect(trackedSeconds({ startedAt: at('2026-11-02T05:00:00Z'), endedAt: null, durationSeconds: null })).toBe(0);
  });

  it('long timer = one entry strictly over 10 hours, running or finished', () => {
    const now = at('2026-11-02T15:00:00Z');
    expect(isLongTimer({ startedAt: at('2026-11-02T05:00:00Z'), endedAt: null, durationSeconds: null }, now)).toBe(false);
    expect(isLongTimer({ startedAt: at('2026-11-02T04:59:59Z'), endedAt: null, durationSeconds: null }, now)).toBe(true);
    expect(isLongTimer({ startedAt: now, endedAt: now, durationSeconds: 36_000 }, now)).toBe(false);
    expect(isLongTimer({ startedAt: now, endedAt: now, durationSeconds: 36_001 }, now)).toBe(true);
  });
});

describe('workday', () => {
  it('active = started and not ended', () => {
    expect(isActiveSession({ status: 'WORKING', startWorkAt: at('2026-11-02T04:00:00Z') })).toBe(true);
    expect(isActiveSession({ status: 'ON_BREAK', startWorkAt: at('2026-11-02T04:00:00Z') })).toBe(true);
    expect(isActiveSession({ status: 'LOGGED_IN', startWorkAt: null })).toBe(false);
    expect(isActiveSession({ status: 'LOGGED_OUT', startWorkAt: at('2026-11-02T04:00:00Z') })).toBe(false);
    expect(isActiveSession({ status: 'AUTO_CLOSED', startWorkAt: at('2026-11-02T04:00:00Z') })).toBe(false);
  });

  it('auto-closed covers the midnight close and the inactivity logout', () => {
    expect(isAutoClosed({ autoClosed: true, closureReason: 'AUTO_CLOSE' })).toBe(true);
    expect(isAutoClosed({ autoClosed: false, closureReason: 'AUTO_LOGOUT_INACTIVE' })).toBe(true);
    expect(isAutoClosed({ autoClosed: false, closureReason: null })).toBe(false);
  });

  it('needs review: over 960 minutes of work or a past-day session still open', () => {
    expect(needsReview({ workMinutes: 960, hasOpenPastSession: false })).toBe(false);
    expect(needsReview({ workMinutes: 961, hasOpenPastSession: false })).toBe(true);
    expect(needsReview({ workMinutes: 10, hasOpenPastSession: true })).toBe(true);
  });
});

describe('productivity and rates', () => {
  it('a comparable day has a session and no auto-close', () => {
    expect(isComparableDay({ hasSession: true, hasAutoClosed: false, needsReview: false })).toBe(true);
    expect(isComparableDay({ hasSession: true, hasAutoClosed: true, needsReview: false })).toBe(false);
    expect(isComparableDay({ hasSession: true, hasAutoClosed: false, needsReview: true })).toBe(false);
    expect(isComparableDay({ hasSession: false, hasAutoClosed: false, needsReview: false })).toBe(false);
  });

  it('a rate with no denominator is null (shown "—"), never 0% or 100%', () => {
    expect(rateOf(0, 0)).toEqual({ value: null, numerator: 0, denominator: 0 });
    expect(workCoverage(0, 0).value).toBeNull();
    expect(rateOf(585, 1744).value).toBeCloseTo(33.54, 2);
  });

  it('coverage adds minutes first, never averages people\'s percentages', () => {
    // Person A: 60 of 60 (100%); person B: 0 of 540 (0%). Average of % would be 50%.
    expect(workCoverage(60 + 0, 60 + 540).value).toBe(10);
    expect(unmatchedMinutes(60, 600)).toBe(540);
    expect(unmatchedMinutes(700, 600)).toBe(0);
  });
});
