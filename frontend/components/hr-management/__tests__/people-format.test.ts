import { heatLevel, num, pct, signed, years } from '../people/people-format';

describe('People number formats', () => {
  it('missing values are a dash, never 0', () => {
    expect(num(null)).toBe('—');
    expect(pct(null)).toBe('—');
    expect(years(undefined)).toBe('—');
    expect(num(0)).toBe('0');
  });

  it('writes shares, years and changes', () => {
    expect(pct(0.1534, 1)).toBe('15.3%');
    expect(years(2.44)).toBe('2.4 yrs');
    expect(signed(3)).toBe('+3');
    expect(signed(-2)).toBe('−2');
    expect(signed(0)).toBe('0');
  });

  it('heatmap shade: none is blank, zero is the lightest, the busiest month the darkest', () => {
    expect(heatLevel(null, 4)).toBe(-1);
    expect(heatLevel(0, 4)).toBe(0);
    expect(heatLevel(1, 4)).toBe(1);
    expect(heatLevel(4, 4)).toBe(4);
  });
});
