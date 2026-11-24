import { historyCutoff, historyReason } from './asset-history';

describe('asset history rule', () => {
  const now = new Date('2026-11-16T10:00:00.000Z');
  const row = (over: Partial<{ returned: boolean; fromDate: Date; toDate: Date | null; employeeId: string | null }>) => ({
    returned: true, fromDate: new Date('2026-05-01'), toDate: new Date('2026-10-01'), employeeId: 'user-1', ...over,
  });

  it('keeps returns for 3 months', () => {
    expect(historyCutoff(now).toISOString()).toBe('2026-08-16T00:00:00.000Z');
    expect(historyReason(row({ toDate: new Date('2026-08-16') }), now)).toBeNull();
    expect(historyReason(row({ toDate: new Date('2026-08-15') }), now)).toBe('Returned over 3 months ago');
  });

  it('keeps every asset still held in the main list, however old', () => {
    expect(historyReason(row({ returned: false, fromDate: new Date('2024-01-01'), toDate: null, employeeId: null }), now)).toBeNull();
  });

  it('moves finished pre-April, undated and not-in-Apex records to History', () => {
    expect(historyReason(row({ fromDate: new Date('2026-03-31') }), now)).toBe('Before 1 April 2026');
    expect(historyReason(row({ toDate: null }), now)).toBe('No return date');
    expect(historyReason(row({ employeeId: null }), now)).toBe('Holder not in Apex');
    expect(historyReason(row({ employeeId: '[deleted-user]' }), now)).toBe('Holder not in Apex');
  });
});
