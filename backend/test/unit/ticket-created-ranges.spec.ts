import { createdFilterBound, createdFilterRanges, MAX_CREATED_RANGES } from '../../src/common/services/ticket-access.service';

describe('createdFilterRanges (multi-range created-date filter)', () => {
  it('reads two ranges and leaves the days between them out', () => {
    const ranges = createdFilterRanges('2026-11-01..2026-11-10;2026-11-15..2026-11-20');
    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toEqual({ gte: createdFilterBound('2026-11-01', 'start'), lte: createdFilterBound('2026-11-10', 'end') });
    expect(ranges[1]).toEqual({ gte: createdFilterBound('2026-11-15', 'start'), lte: createdFilterBound('2026-11-20', 'end') });
    const nov12 = createdFilterBound('2026-11-12', 'start')!;
    expect(ranges.some((r) => nov12 >= r.gte && nov12 <= r.lte)).toBe(false);
  });

  it('treats a single date as that whole day', () => {
    expect(createdFilterRanges('2026-11-05')).toEqual([
      { gte: createdFilterBound('2026-11-05', 'start'), lte: createdFilterBound('2026-11-05', 'end') },
    ]);
  });

  it('ignores empty, malformed, impossible and backwards pieces', () => {
    expect(createdFilterRanges(undefined)).toEqual([]);
    expect(createdFilterRanges('')).toEqual([]);
    expect(createdFilterRanges(['2026-11-01..2026-11-02'])).toEqual([]);
    expect(createdFilterRanges('nonsense;2026-02-30..2026-03-01;2026-11-10..2026-11-01')).toEqual([]);
    expect(createdFilterRanges('2026-11-01T00:00..2026-11-02')).toEqual([]);
    expect(createdFilterRanges('bad;2026-11-03..2026-11-04')).toHaveLength(1);
  });

  it('caps the number of ranges', () => {
    const many = Array.from({ length: 30 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`).join(';');
    expect(createdFilterRanges(many)).toHaveLength(MAX_CREATED_RANGES);
  });
});
