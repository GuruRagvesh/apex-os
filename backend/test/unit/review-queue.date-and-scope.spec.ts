import {
  defaultQueueScope,
  nextDateSort,
  requestForDate,
  requestForEndDate,
  sortByRequestForDate,
} from '../../../frontend/components/attendance/review-queue-presentation';

/**
 * Team Review Corrections: the Date column shows the day a request is FOR
 * (not the day it was raised), sorts on it, and HR/Admin open on All pending.
 */
describe('review queue: the day a request is for', () => {
  const item = (details: Record<string, unknown>) => ({ details });

  it('reads the corrected day, the first leave day, or the effective date', () => {
    expect(requestForDate(item({ businessDate: '2026-11-06' }))).toBe('2026-11-06');
    expect(requestForDate(item({ startDate: '2026-11-20T00:00:00.000Z', endDate: '2026-11-22' }))).toBe('2026-11-20');
    expect(requestForDate(item({ effectiveOn: '2026-12-01' }))).toBe('2026-12-01');
    expect(requestForDate(item({ reason: 'no date' }))).toBeNull();
  });

  it('gives the last leave day only when it differs from the first', () => {
    expect(requestForEndDate(item({ startDate: '2026-11-20', endDate: '2026-11-22' }))).toBe('2026-11-22');
    expect(requestForEndDate(item({ startDate: '2026-11-20', endDate: '2026-11-20' }))).toBeNull();
  });

  it('sorts both ways, keeps undated requests last, and leaves server order alone when unsorted', () => {
    const rows = [
      item({ businessDate: '2026-11-06' }),
      item({}),
      item({ businessDate: '2026-11-02' }),
      item({ startDate: '2026-11-10' }),
    ];
    const days = (list: typeof rows) => list.map((r) => requestForDate(r));
    expect(days(sortByRequestForDate(rows, 'none'))).toEqual(['2026-11-06', null, '2026-11-02', '2026-11-10']);
    expect(days(sortByRequestForDate(rows, 'asc'))).toEqual(['2026-11-02', '2026-11-06', '2026-11-10', null]);
    expect(days(sortByRequestForDate(rows, 'desc'))).toEqual(['2026-11-10', '2026-11-06', '2026-11-02', null]);
    expect(nextDateSort('none')).toBe('asc');
    expect(nextDateSort('asc')).toBe('desc');
    expect(nextDateSort('desc')).toBe('asc');
  });
});

describe('review queue: which list opens first', () => {
  it('opens All pending for anyone who can see the company queue', () => {
    expect(defaultQueueScope(null, true)).toBe('company');
    expect(defaultQueueScope(null, false)).toBe('team');
  });

  it('respects an explicit choice, but never shows the company list to someone who cannot see it', () => {
    expect(defaultQueueScope('team', true)).toBe('team');
    expect(defaultQueueScope('company', false)).toBe('team');
  });
});
