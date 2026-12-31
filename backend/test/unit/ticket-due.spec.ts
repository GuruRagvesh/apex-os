import { AcceptedInput, DueInput, dueState, isAccepted, isDueThisWeek } from '../../src/common/tickets/ticket-due';

// Wednesday 30 Dec 2026, 12:00 IST.
const NOW = new Date('2026-12-30T06:30:00.000Z');
const t = (over: Partial<DueInput> = {}): DueInput => ({
  status: 'OPEN', dueDate: new Date('2026-12-29T13:00:00.000Z'), isBlocked: false, lastActivityAt: new Date('2026-12-28T00:00:00.000Z'), ...over,
});

describe('dueState: the one late rule', () => {
  it('a due date runs to 23:59 IST of its day, whatever its own clock time', () => {
    const due = { dueDate: new Date('2026-12-30T04:00:00.000Z') }; // 09:30 IST, already past
    expect(dueState(t(due), NOW).state).toBe('ON_TIME');
    expect(dueState(t(due), new Date('2026-12-30T18:29:59.000Z')).state).toBe('ON_TIME'); // 23:59:59 IST
    expect(dueState(t(due), new Date('2026-12-30T18:30:00.000Z')).state).toBe('LATE'); // 00:00 IST next day
  });

  it('uses the IST day of the due date, not the UTC day', () => {
    // 29 Dec 20:00 UTC is 30 Dec 01:30 IST: due on the 30th.
    expect(dueState(t({ dueDate: new Date('2026-12-29T20:00:00.000Z') }), NOW)).toMatchObject({ state: 'ON_TIME', dueDay: '2026-12-30' });
  });

  it.each(['OPEN', 'IN_PROGRESS'])('%s past its due date is late', (status) => {
    expect(dueState(t({ status }), NOW).state).toBe('LATE');
  });

  it.each(['REVIEW', 'DONE', 'CLOSED', 'PENDING_APPROVAL'])('%s is never late', (status) => {
    expect(dueState(t({ status }), NOW).state).toBe('NOT_APPLICABLE');
  });

  it('a blocked ticket past its due date is late, and carries the blocked label', () => {
    expect(dueState(t({ isBlocked: true }), NOW)).toMatchObject({ state: 'LATE', blocked: true });
  });

  it('no due date is its own state, never late', () => {
    expect(dueState(t({ dueDate: null }), NOW)).toMatchObject({ state: 'NO_DUE_DATE', dueDay: null });
  });

  it('late becomes stale after 30 days without activity', () => {
    const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
    expect(dueState(t({ lastActivityAt: daysAgo(29.9) }), NOW).state).toBe('LATE');
    expect(dueState(t({ lastActivityAt: daysAgo(30) }), NOW).state).toBe('STALE');
  });

  it('a quiet ticket that is not past its due date is not stale', () => {
    expect(dueState(t({ dueDate: new Date('2027-01-20T13:00:00.000Z'), lastActivityAt: new Date('2026-09-01T00:00:00.000Z') }), NOW).state).toBe('ON_TIME');
  });
});

describe('isDueThisWeek: Monday to Sunday IST, not already late', () => {
  const due = (iso: string, over: Partial<DueInput> = {}) => isDueThisWeek(t({ dueDate: new Date(iso), ...over }), NOW);
  it('counts today up to Sunday', () => {
    expect(due('2026-12-30T04:00:00.000Z')).toBe(true);
    expect(due('2027-01-03T18:29:00.000Z')).toBe(true); // Sunday 23:59 IST
  });
  it('leaves out next Monday, the late ones, and tickets in review', () => {
    expect(due('2027-01-03T18:30:00.000Z')).toBe(false); // Monday 00:00 IST
    expect(due('2026-12-29T13:00:00.000Z')).toBe(false);
    expect(due('2026-12-30T04:00:00.000Z', { status: 'REVIEW' })).toBe(false);
  });
  it('on a Sunday the week ends that day', () => {
    expect(isDueThisWeek(t({ dueDate: new Date('2027-01-04T13:00:00.000Z') }), new Date('2027-01-03T06:30:00.000Z'))).toBe(false);
  });
});

describe('isAccepted: done, with an approved review by someone else', () => {
  const a = (over: Partial<AcceptedInput> = {}): AcceptedInput => ({ status: 'DONE', assignedToId: 'worker', reviewCycles: [{ decision: 'APPROVED', reviewerId: 'lead' }], ...over });
  it('accepts it', () => expect(isAccepted(a())).toBe(true));
  it('not when the worker approved their own work', () => expect(isAccepted(a({ reviewCycles: [{ decision: 'APPROVED', reviewerId: 'worker' }] }))).toBe(false));
  it('not when the reviewer is unknown, the review sent it back, or there was no review', () => {
    expect(isAccepted(a({ reviewCycles: [{ decision: 'APPROVED', reviewerId: null }] }))).toBe(false);
    expect(isAccepted(a({ reviewCycles: [{ decision: 'REWORK', reviewerId: 'lead' }] }))).toBe(false);
    expect(isAccepted(a({ reviewCycles: [] }))).toBe(false);
  });
  it('not before it is done', () => expect(isAccepted(a({ status: 'REVIEW' }))).toBe(false));
});
