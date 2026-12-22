import { asDate, dateDoubt, money, moneyDoubt } from './asset-sheet-values';

const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe('reading dates and amounts from asset sheets', () => {
  it('a 0 in a date column is no date, not 30 Dec 1899 (L-52 repair date, 19 Dec 2026)', () => {
    for (const zero of [0, '0', '"0', '00', new Date(1899, 11, 30), new Date(Date.UTC(1899, 11, 30))]) {
      expect(asDate(zero)).toBeNull();
      expect(dateDoubt(zero)).toBeNull();
    }
  });
  it('a date before 2000 is a slip: left empty and explained, never saved', () => {
    expect(asDate('1999-12-31')).toBeNull();
    expect(dateDoubt('1999-12-31')).toBe('31 Dec 1999 is before 2000, so it is not a real date');
    expect(asDate(10)).toBeNull();
    expect(day(asDate('2000-01-01'))).toBe('2000-01-01');
    expect(day(asDate(46000))).toBe('2025-12-09');
  });
  it('reads dates day-first, in UTC, without shifting a day', () => {
    expect(day(asDate('15/01/2026'))).toBe('2026-01-15');
    expect(day(asDate('12 October 2026'))).toBe('2026-10-12');
    expect(day(asDate('12-Oct-2026'))).toBe('2026-10-12');
    expect(day(asDate('Oct 12, 2026'))).toBe('2026-10-12');
    expect(day(asDate('2026-03-10'))).toBe('2026-03-10');
    expect(day(asDate('2026-08-06T00:00:00.000Z'))).toBe('2026-08-06');
    expect(day(asDate('Oct-26'))).toBe('2026-10-01');
    expect(day(asDate('05/05/2026'))).toBe('2026-05-05');
    expect(day(asDate('01/25/2026'))).toBe('2026-01-25');
  });

  it('never guesses: a date that reads two ways, a misspelt month or NA stays empty, with the reason', () => {
    expect(asDate('04/05/2026')).toBeNull();
    expect(dateDoubt('04/05/2026')).toBe('"04/05/2026" could be 4 May 2026 or 5 Apr 2026');
    expect(asDate('12 Oactober 2026')).toBeNull();
    expect(dateDoubt('12 Oactober 2026')).toBe('"12 Oactober 2026": "Oactober" is not a month');
    expect(asDate('NA')).toBeNull();
    expect(dateDoubt('NA')).toBe('says "NA"');
    expect(dateDoubt('31/02/2026')).toBe('"31/02/2026" is not a date Apex can read');
    expect(dateDoubt('')).toBeNull();
    expect(dateDoubt(new Date('2026-01-01'))).toBeNull();
  });

  it('reads ₹ amounts and keeps 0; NA and words are left empty, never made up', () => {
    expect(money('₹45,000')).toBe(45000);
    expect(money('₹1,200')).toBe(1200);
    expect(money('Rs. 299/-')).toBe(299);
    expect(money(0)).toBe(0);
    expect(money('0')).toBe(0);
    expect(money('NA')).toBeNull();
    expect(moneyDoubt('NA')).toBe('says "NA"');
    expect(moneyDoubt('₹1,200')).toBeNull();
    expect(moneyDoubt('')).toBeNull();
  });
});
