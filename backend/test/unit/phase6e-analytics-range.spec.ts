/**
 * The company-date helpers Home uses (moved from the removed Analytics page, 2026-12-05).
 */
import { TVAService } from '../../src/common/services/tva.service';
import { resolveRange, periodStart, secondsByDay } from '../../src/modules/platform/dashboard/analytics-period';

describe('backend company-date ranges', () => {
  const tva = new TVAService({ get: () => undefined } as any);
  beforeAll(() => jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-10-07T06:00:00Z')));

  it('a range runs from company midnight to the next company midnight', () => {
    const r = resolveRange(tva, '2026-10-05', '2026-10-05');
    expect(r.start.toISOString()).toBe('2026-10-04T18:30:00.000Z');
    expect(r.end.toISOString()).toBe('2026-10-05T18:30:00.000Z');
    expect(r.days).toEqual(['2026-10-05']);
  });

  it('defaults to the last 30 company days including today', () => {
    const r = resolveRange(tva);
    expect(r.from).toBe('2026-09-08');
    expect(r.to).toBe('2026-10-07');
    expect(r.days).toHaveLength(30);
  });

  it('rolling periods start at company midnight', () => {
    expect(periodStart(tva, 'today').toISOString()).toBe('2026-10-06T18:30:00.000Z');
    expect(periodStart(tva, 'week').toISOString()).toBe('2026-09-30T18:30:00.000Z');
    expect(periodStart(tva, 'month').toISOString()).toBe('2026-09-07T18:30:00.000Z');
  });

  it('splits a segment across company midnight', () => {
    const r = resolveRange(tva, '2026-10-04', '2026-10-05');
    const m = secondsByDay(tva, r, new Date('2026-10-04T18:00:00Z'), new Date('2026-10-04T19:00:00Z'));
    expect(Object.fromEntries(m)).toEqual({ '2026-10-04': 1800, '2026-10-05': 1800 });
  });
});
