import { TVAService } from '../../src/common/services/tva.service';
import {
  addDays,
  assertBusinessDate,
  financialYearPeriod,
  monthPeriod,
  reportingWeek,
  weeksOfMonth,
} from '../../src/modules/platform/insights/insights-period';

/**
 * Company time is Asia/Kolkata (UTC+5:30), financial year starts in April.
 * Every edge below is stated in company time and checked against the instant
 * the server would see, so a UTC host cannot move a day across a boundary.
 */
function tvaAt(iso: string, env: Record<string, string> = {}) {
  const tva = new TVAService({ get: (key: string) => env[key] } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date(iso));
  return tva;
}

describe('insights period helper', () => {
  describe('reportingWeek (matches the approved Analytics reporting week)', () => {
    it('Sunday 23:59 IST still belongs to the week that started the Monday before', () => {
      // 2026-11-22 is a Sunday. 23:59 IST = 18:29 UTC the same day.
      const tva = tvaAt('2026-11-22T18:29:00.000Z');
      const week = reportingWeek(tva);
      expect(week.from).toBe('2026-11-16');
      expect(week.to).toBe('2026-11-22');
      expect(week.start.toISOString()).toBe('2026-11-15T18:30:00.000Z');
      expect(week.end.toISOString()).toBe('2026-11-22T18:30:00.000Z');
    });

    it('one minute later (Monday 00:00 IST) is the next week, even though UTC is still Sunday', () => {
      const tva = tvaAt('2026-11-22T18:30:00.000Z');
      expect(reportingWeek(tva).from).toBe('2026-11-23');
    });

    it('a Monday maps to itself and a Wednesday to the Monday before', () => {
      const tva = tvaAt('2026-11-19T06:00:00.000Z');
      expect(reportingWeek(tva, '2026-11-23').from).toBe('2026-11-23');
      expect(reportingWeek(tva, '2026-11-25').from).toBe('2026-11-23');
    });
  });

  describe('monthPeriod', () => {
    it('month end: 30 Nov 23:59 IST is still November; 1 Dec 00:00 IST is December', () => {
      expect(monthPeriod(tvaAt('2026-11-30T18:29:00.000Z')).month).toBe('2026-11');
      expect(monthPeriod(tvaAt('2026-11-30T18:30:00.000Z')).month).toBe('2026-12');
    });

    it('lists every day and stops "so far" at company today', () => {
      const p = monthPeriod(tvaAt('2026-11-19T06:00:00.000Z'), '2026-11');
      expect(p.from).toBe('2026-11-01');
      expect(p.to).toBe('2026-11-30');
      expect(p.days).toHaveLength(30);
      expect(p.today).toBe('2026-11-19');
      expect(p.isCurrent).toBe(true);
    });

    it('handles February in a leap year', () => {
      expect(monthPeriod(tvaAt('2026-11-19T06:00:00.000Z'), '2028-02').to).toBe('2028-02-29');
    });

    it('rejects malformed months', () => {
      const tva = tvaAt('2026-11-19T06:00:00.000Z');
      expect(() => monthPeriod(tva, '2026-13')).toThrow();
      expect(() => monthPeriod(tva, '2026-1')).toThrow();
      expect(() => monthPeriod(tva, 'november')).toThrow();
    });
  });

  describe('financialYearPeriod', () => {
    it('31 March 23:59 IST belongs to the year that started the April before', () => {
      const p = financialYearPeriod(tvaAt('2027-03-31T18:29:00.000Z'));
      expect(p.label).toBe('2026-2027');
      expect(p.from).toBe('2026-04-01');
      expect(p.to).toBe('2027-03-31');
    });

    it('1 April 00:00 IST starts the next year (UTC is still 31 March)', () => {
      expect(financialYearPeriod(tvaAt('2027-03-31T18:30:00.000Z')).label).toBe('2027-2028');
    });

    it('lists the twelve months in order, April first', () => {
      const p = financialYearPeriod(tvaAt('2026-11-19T06:00:00.000Z'), '2026-2027');
      expect(p.months).toEqual([
        '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09',
        '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03',
      ]);
    });

    it('takes the start month from the existing setting, not a hard-coded April', () => {
      const tva = tvaAt('2026-11-19T06:00:00.000Z', { FINANCIAL_YEAR_START_MONTH: '7' });
      const p = financialYearPeriod(tva);
      expect(p.from).toBe('2026-07-01');
      expect(p.to).toBe('2027-06-30');
      expect(p.months[0]).toBe('2026-07');
    });

    it('accepts "2026" as shorthand and rejects junk', () => {
      const tva = tvaAt('2026-11-19T06:00:00.000Z');
      expect(financialYearPeriod(tva, '2026').label).toBe('2026-2027');
      expect(() => financialYearPeriod(tva, '2026-2028')).toThrow();
      expect(() => financialYearPeriod(tva, 'abc')).toThrow();
    });

    it('gives the same span of last year for like-for-like comparison', () => {
      const p = financialYearPeriod(tvaAt('2026-11-19T06:00:00.000Z'), '2026-2027');
      expect(p.previous.from).toBe('2025-04-01');
      expect(p.previous.sameSpanTo).toBe('2025-11-19');
    });
  });

  describe('weeksOfMonth', () => {
    it('splits a month into Monday-to-Sunday weeks, clipped to the month', () => {
      // November 2026 starts on a Sunday.
      const weeks = weeksOfMonth('2026-11');
      expect(weeks[0]).toEqual({ index: 1, from: '2026-11-01', to: '2026-11-01' });
      expect(weeks[1]).toEqual({ index: 2, from: '2026-11-02', to: '2026-11-08' });
      expect(weeks[weeks.length - 1]).toEqual({ index: 6, from: '2026-11-30', to: '2026-11-30' });
    });
  });

  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('assertBusinessDate refuses impossible dates', () => {
    expect(() => assertBusinessDate('2026-02-30')).toThrow();
    expect(() => assertBusinessDate('2026-2-3')).toThrow();
    expect(assertBusinessDate('2026-02-28')).toBe('2026-02-28');
  });
});
