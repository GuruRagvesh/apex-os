import { fairDays, ticketShare } from '@/components/attendance-v2/home/timeline-v2/model';
import type { RawSeg, TimelineDayData, TimelineV2Data } from '@/components/attendance-v2/home/timeline-v2/model';

// Best and low days (owner, 29 Dec 2026). A day runs 10:00 to 19:00 (540 minutes) unless said otherwise.
const seg = (a: number, b: number, k: string): RawSeg => [a, b, k, 't', '', ''];
const day = (work: number, over: Partial<TimelineDayData> = {}): TimelineDayData => ({ seg: [seg(600, 600 + work, 'work')], ev: [], ses: [], st: 'PRESENT', pin: 600, pout: 1140, ...over });
const make = (days: Record<number, TimelineDayData>, over: Partial<TimelineV2Data> = {}): TimelineV2Data => ({
  person: { id: 'u', name: 'A', dept: '', role: '' }, months: [], today: '2026-12-29', nowMinute: 0, off: {}, office: [600, 1140], tickets: {},
  days: Object.fromEntries(Object.entries(days).map(([d, x]) => [`2026-12-${d.padStart(2, '0')}`, x])), ...over,
});
const usual = { 1: day(270), 2: day(270), 3: day(270), 4: day(270), 5: day(270) };

describe('fair best and low days', () => {
  it('marks a clearly stronger and a clearly weaker day, and no ordinary day', () => {
    expect(fairDays(make({ ...usual, 8: day(400), 9: day(100) }), '2026-12')).toEqual({ best: [8], low: [9], enough: true });
  });
  it('does not force a best day in an ordinary month', () => {
    expect(fairDays(make(usual), '2026-12')).toEqual({ best: [], low: [], enough: true });
  });
  it('does not call a day full of meetings or breaks low', () => {
    const meetings = day(120, { seg: [seg(600, 720, 'work'), seg(720, 1020, 'meet')] });
    expect(fairDays(make({ ...usual, 9: meetings }), '2026-12').low).toEqual([]);
    expect(ticketShare(make({ 9: day(10, { seg: [seg(600, 1100, 'meet')] }) }), '2026-12-09')).toBeNull();
  });
  it('leaves out half days, leave, short hours, today, days off, and days with no punch-out', () => {
    const data = make({ ...usual, 8: day(10, { st: 'HALF_DAY' }), 9: day(10, { st: 'LEAVE' }), 10: day(10, { pout: 900 }), 29: day(10), 13: day(10), 11: day(10, { auto: 'AUTO_CLOSE' }), 12: day(10, { pout: undefined }) },
      { off: { '2026-12-13': { k: 'wo', t: 'Weekly off' } } });
    expect(fairDays(data, '2026-12').low).toEqual([]);
  });
  it('counts overlapping timers once and keeps at most three best days', () => {
    expect(ticketShare(make({ 1: day(0, { seg: [seg(600, 870, 'work'), seg(600, 870, 'review')] }) }), '2026-12-01')).toBe(0.5);
    expect(fairDays(make({ ...usual, 6: day(270), 7: day(270), 8: day(400), 9: day(410), 10: day(420), 14: day(430) }), '2026-12').best).toEqual([9, 10, 14]);
  });
  it('a person who is always strong still gets best days', () => {
    expect(fairDays(make({ 1: day(500), 2: day(500), 3: day(500), 4: day(500), 5: day(520) }), '2026-12').best).toEqual([1, 2, 5]);
  });
  it('needs five days to compare', () => {
    expect(fairDays(make({ 1: day(270), 2: day(500) }), '2026-12')).toEqual({ best: [], low: [], enough: false });
  });
});
