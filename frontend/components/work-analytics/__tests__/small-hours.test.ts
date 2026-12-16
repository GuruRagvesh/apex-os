import { HRS, hr } from '../tickets/tickets-query';

// Owner, 15 Dec: under 10 h show one decimal, never "0" next to "13m a workday".
describe('hours under 10 keep one decimal', () => {
  it('HRS: "<0.1" above 0, one decimal under 10 h, whole hours (en-IN) from 10 h', () => {
    expect(HRS(0)).toBe('0');
    expect(HRS(0.02)).toBe('<0.1');
    expect(HRS(0.22)).toBe('0.2');
    expect(HRS(3)).toBe('3');
    expect(HRS(9.94)).toBe('9.9');
    expect(HRS(10.4)).toBe('10');
    expect(HRS(123456.7)).toBe('1,23,457');
  });
  it('hr: bar values keep the decimal under 10 h', () => {
    expect(hr(0.22)).toBe(0.2);
    expect(hr(13.6)).toBe(14);
  });
});
