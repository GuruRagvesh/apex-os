import { addMonths, dayMonth, fyStartOf, pickOf, quickRange, rangeLabel } from '../people/people-range';
import { peopleParams } from '../people/people-api';

describe('People date picker ranges (financial year from April)', () => {
  it('quick picks from Dec 2026', () => {
    expect(quickRange('thisMonth', '2026-12', 4)).toEqual({ from: '2026-12', to: '2026-12' });
    expect(quickRange('last3', '2026-12', 4)).toEqual({ from: '2026-10', to: '2026-12' });
    expect(quickRange('last6', '2026-12', 4)).toEqual({ from: '2026-07', to: '2026-12' });
    expect(quickRange('thisFy', '2026-12', 4)).toEqual({ from: '2026-04', to: '2026-12' });
    expect(quickRange('lastFy', '2026-12', 4)).toEqual({ from: '2025-04', to: '2026-03' });
  });

  it('January to March belong to the year that started the April before', () => {
    expect(fyStartOf('2027-02', 4)).toBe('2026-04');
    expect(quickRange('thisFy', '2027-02', 4)).toEqual({ from: '2026-04', to: '2027-02' });
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });

  it('names a range and recognises quick picks', () => {
    expect(rangeLabel('2026-04', '2026-11')).toBe('Apr – Nov 2026');
    expect(rangeLabel('2025-11', '2026-02')).toBe('Nov 2025 – Feb 2026');
    expect(rangeLabel('2026-11', '2026-11')).toBe('Nov 2026');
    expect(pickOf('2026-04', '2026-12', '2026-12', 4)).toBe('thisFy');
    expect(pickOf('2026-05', '2026-12', '2026-12', 4)).toBe('custom');
  });

  it('dates in the list and parameters sent', () => {
    expect(dayMonth('2026-11-03')).toBe('03 Nov 2026');
    expect(dayMonth(null)).toBe('—');
    expect(peopleParams({ from: '2026-04', to: '', departmentId: 'd1', type: '', search: '  asha ' })).toEqual({ from: '2026-04', departmentId: 'd1', search: 'asha' });
  });
});
