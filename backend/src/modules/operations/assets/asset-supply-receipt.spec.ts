import { receiptOverdue } from './asset-supply-receipt';

/** Sat and Sun off, and Thu 31 Dec 2026 a holiday. */
const working = async (day: string) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) && day !== '2026-12-31';
const at10 = (day: string) => new Date(`${day}T10:00:00+05:30`);

describe('receiptOverdue: two full working days after the handover', () => {
  it('handed over on Monday: finishes on Thursday morning, not before', async () => {
    const monday = new Date('2026-12-21T17:00:00+05:30');
    expect(await receiptOverdue(monday, at10('2026-12-22'), working)).toBe(false);
    expect(await receiptOverdue(monday, at10('2026-12-23'), working)).toBe(false);
    expect(await receiptOverdue(monday, at10('2026-12-24'), working)).toBe(true);
  });
  it('weekends and holidays do not count', async () => {
    const wednesday = new Date('2026-12-30T12:00:00+05:30');
    expect(await receiptOverdue(wednesday, at10('2027-01-04'), working)).toBe(false);
    expect(await receiptOverdue(wednesday, at10('2027-01-05'), working)).toBe(true);
  });
  it('the day is the day in India', async () => {
    expect(await receiptOverdue(new Date('2026-12-21T19:00:00Z'), at10('2026-12-24'), working)).toBe(false);
  });
});
