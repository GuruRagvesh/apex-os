import { compactCurrency, moneyValue, timelineDates } from '../lib/analytics-view';

describe('WP-17 analytics view helpers', () => {
  it('shows a hidden amount as Hidden and formats the rest in rupees', () => {
    expect(compactCurrency(null)).toBe('Hidden');
    expect(compactCurrency(0)).toBe('₹0');
    expect(compactCurrency(1250000)).toBe('₹12.5 L');
    expect(compactCurrency(30000000)).toBe('₹3.0 Cr');
    expect(compactCurrency(-250000)).toBe('-₹2.5 L');
    expect(moneyValue(null)).toBe(0);
    expect(moneyValue(5)).toBe(5);
  });

  it('builds local calendar-day presets with Monday weeks', () => {
    const wednesday = new Date(2026, 10, 18); // 18 November 2026
    expect(timelineDates('today', wednesday)).toEqual({ from: '2026-11-18', to: '2026-11-18' });
    expect(timelineDates('week', wednesday)).toEqual({ from: '2026-11-16', to: '2026-11-18' });
    expect(timelineDates('month', wednesday)).toEqual({ from: '2026-11-01', to: '2026-11-18' });
    expect(timelineDates('quarter', wednesday)).toEqual({ from: '2026-10-01', to: '2026-11-18' });
    expect(timelineDates('week', new Date(2026, 10, 15))).toEqual({ from: '2026-11-09', to: '2026-11-15' }); // a Sunday belongs to the week that began on Monday
  });
});
