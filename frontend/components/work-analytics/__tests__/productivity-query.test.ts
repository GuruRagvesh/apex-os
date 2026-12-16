import { gapDetail, hoursOf, pct, productivityParams, viewFromHash } from '../productivity/productivity-query';

describe('Productivity page rules', () => {
  it('opens the view named by the hash, else Work coverage', () => {
    expect(viewFromHash('#gaps')).toBe('gaps');
    expect(viewFromHash('#people')).toBe('people');
    expect(viewFromHash('#nope')).toBe('coverage');
    expect(viewFromHash('')).toBe('coverage');
  });

  it('sends only what is set; kind and page only for the gaps list, and not their defaults', () => {
    expect(productivityParams({ from: '2026-04', to: '', departmentId: ' d1 ', q: '' })).toEqual({ from: '2026-04', departmentId: 'd1' });
    expect(productivityParams({}, { kind: 'all', page: 1 })).toEqual({});
    expect(productivityParams({}, { kind: 'noWorkday', page: 3 })).toEqual({ kind: 'noWorkday', page: '3' });
  });

  it('rounds only for display; missing is "—", never 0', () => {
    expect(hoursOf(61_019.5)).toBe('1,017');
    expect(hoursOf(null)).toBe('—');
    expect(pct(69.18)).toBe('69%');
    expect(pct(0)).toBe('0%');
    expect(pct(null)).toBe('—');
  });

  it('writes the Detail column as the design does', () => {
    expect(gapDetail({ kind: 'noTicketWork', minutes: 480 })).toBe('Workday 8h 00m · no ticket timer');
    expect(gapDetail({ kind: 'overlappingTimers', minutes: 60 })).toBe('Two timers ran together for 1h 00m');
    expect(gapDetail({ kind: 'autoClosed', minutes: null })).toBe('Closed by the system · left out of coverage');
    expect(gapDetail({ kind: 'longTimer', minutes: 660 })).toBe('One timer ran 11h 00m · over 10 hours');
  });
});
