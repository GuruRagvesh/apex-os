import {
  DEFAULT_RULES,
  isInternPerson,
  isUnpaidPerson,
  parseRules,
  secondsOf,
  toUnits,
  unitsNumber,
  unitsText,
  workedDayCut,
  yearlyEntitlement,
} from '../../src/modules/platform/attendance/rules/attendance-rules';
import { projectLedger, type LedgerDay, type LedgerInput } from '../../src/modules/platform/attendance/rules/leave-ledger';

const cut = (arrival: string, minutes: number, seconds = 0) =>
  workedDayCut(DEFAULT_RULES, { arrivalSeconds: secondsOf(arrival) + seconds, presenceMinutes: minutes }).units;

describe('the day rules', () => {
  // The rulebook's own scenarios, as HR confirmed them on 26 Dec 2026.
  it.each([
    ['9:30, 9 hours', '09:30', 540, '0'],
    ['10:30, 9 hours', '10:30', 540, '0'],
    ['10:30, short of 9 hours', '10:30', 480, '1/3'],
    ['10:45, 9 hours', '10:45', 540, '1/2'],
    ['10:45, short of 9 hours', '10:45', 480, '5/6'],
    ['2:00 PM, 5 hours', '14:00', 300, '1/2'],
    ['2:00 PM, short of 5 hours', '14:00', 270, '5/6'],
    ['2:30 PM, 5 hours', '14:30', 300, '1'],
    ['2:30 PM, short of 5 hours', '14:30', 270, '1'],
  ])('%s', (_name, arrival, minutes, expected) => expect(cut(arrival, minutes)).toBe(toUnits(expected)));

  it.each([
    ['one minute short of 9 hours', 539, '1/3'],
    ['over 5 hours', 301, '1/3'],
    ['5 hours', 300, '1/2'],
    ['4 hours', 240, '1/2'],
    ['under 4 hours', 239, '1'],
  ])('on time, %s', (_name, minutes, expected) => expect(cut('09:30', minutes)).toBe(toUnits(expected)));

  it('counts a limit up to its last exact second', () => {
    expect(cut('10:30', 540, 1)).toBe(toUnits('1/2'));
    expect(cut('11:00', 540)).toBe(toUnits('1/2'));
    expect(cut('11:00', 540, 1)).toBe(toUnits('1/2'));
    expect(cut('14:00', 540, 1)).toBe(toUnits('1'));
  });

  it('never cuts more than a day, and still says every reason', () => {
    const day = workedDayCut(DEFAULT_RULES, { arrivalSeconds: secondsOf('14:30'), presenceMinutes: 100 });
    expect(day.lines.map((l) => l.rule)).toEqual(['HALF_DAY_ARRIVAL', 'LATE', 'UNDER_MINIMUM_HOURS']);
    expect(day.units).toBe(3600);
  });
});

describe('amounts', () => {
  it('keeps thirds and sixths exact', () => {
    expect(toUnits('1/3')! * 3).toBe(3600);
    expect(unitsText(toUnits('1/2')! + toUnits('1/3')!)).toBe('0.83');
  });
  it('writes days as decimals, never as "1 1/2"', () => {
    expect([5400, 7200, 23400, 1200, -1800, 0, -1].map(unitsText)).toEqual(['1.5', '2', '6.5', '0.33', '-0.5', '0', '0']);
    expect(['8.67', '-0.5', '0', '14'].map(unitsNumber)).toEqual([8.67, -0.5, 0, 14]);
  });
  it('refuses what it cannot hold exactly', () => {
    for (const bad of ['1/7', 'half', '', '1/0', '-1/2', '0.3333']) expect(toUnits(bad)).toBeNull();
  });
});

describe('parseRules', () => {
  it('accepts the rulebook', () => expect(parseRules(DEFAULT_RULES)).toEqual(DEFAULT_RULES));
  it('names every problem', () => {
    const bad = structuredClone(DEFAULT_RULES) as any;
    bad.arrival.lateUntil = '10:00';
    bad.cuts.late = '2';
    bad.fundingOrder = ['SALARY', 'CASUAL'];
    expect(() => parseRules(bad)).toThrow(/late cut.*order of cuts.*arrival limits/s);
    expect(() => parseRules({})).toThrow();
  });
});

describe('leave given', () => {
  const given = (joinedOn: string | null) => {
    const e = yearlyEntitlement(DEFAULT_RULES, { yearStart: '2026-04-01', yearEnd: '2027-03-31', joinedOn });
    return [e.casual / 3600, e.emergency / 3600];
  };
  it.each([
    [null, 12, 2],
    ['2020-01-01', 12, 2],
    ['2026-04-01', 12, 2],
    ['2026-07-01', 9, 2],
    ['2026-07-10', 9, 2],
    ['2026-07-15', 9, 2],
    ['2026-07-16', 8, 2],
    ['2026-07-20', 8, 2],
    ['2027-03-20', 0, 2],
    ['2027-04-01', 0, 0],
  ])('joined %s', (joined, casual, emergency) => expect(given(joined)).toEqual([casual, emergency]));
});

describe('the ledger', () => {
  const day = (date: string, units: number, extra: Partial<LedgerDay> = {}): LedgerDay => ({
    id: date, date, cutUnits: units, leaveEligible: true, emergencyFirst: false, storedLeaveUnits: 0, storedUnpaidUnits: 0, ...extra,
  });
  const run = (over: Partial<LedgerInput>) =>
    projectLedger({
      rules: DEFAULT_RULES, ruleVersionId: 'v1', yearStart: '2026-04-01', yearEnd: '2027-03-31', today: '2026-12-26',
      joinedOn: null, leftOn: null, intern: false, days: [], adjustments: [], ...over,
    });

  describe('HR’s balance sheet', () => {
    const sheet = (units: number, date = '2026-11-30') => ({ date, units, reason: 'sheet' });
    it('starts from HR’s figure: earlier days, credits and adjustments no longer count', () => {
      const r = run({
        hrBalance: sheet(2.5 * 3600),
        days: [day('2026-06-01', 3600), day('2026-11-30', 3600), day('2026-12-01', 1800), day('2026-12-02', 1200)],
        adjustments: [{ key: 'a', date: '2026-05-01', pool: 'CASUAL', units: 3600, reason: null }],
      });
      expect(unitsText(r.left)).toBe('1.67');
      expect([unitsText(r.given), unitsText(r.used), unitsText(r.unpaid), r.adjusted]).toEqual(['2.5', '0.83', '0', 0]);
      expect(r.pools.EMERGENCY.left / 3600 + r.pools.CASUAL.left / 3600).toBeCloseTo(1 + 2 / 3);
      expect(r.lines.every((l) => l.date >= '2026-11-30')).toBe(true);
      // How the earlier days were paid for stays known, for the register and payroll.
      expect(r.days.get('2026-06-01')).toMatchObject({ leaveUnits: 3600, unpaidUnits: 0 });
    });
    it('keeps a figure below 0 as HR wrote it, and later cuts are salary', () => {
      const r = run({ hrBalance: sheet(-26 * 3600), days: [day('2026-12-01', 3600)] });
      expect([unitsText(r.left), unitsText(r.used), unitsText(r.unpaid)]).toEqual(['-26', '0', '1']);
    });
    it('an intern keeps HR’s figure on the day the month ends, then the monthly rule goes on', () => {
      const r = run({ intern: true, joinedOn: '2026-09-08', hrBalance: sheet(3 * 3600), today: '2026-12-26' });
      expect(unitsText(r.left)).toBe('4');
      expect(r.lapsed).toBe(0);
    });
  });

  it('an unpaid intern: leave is counted, but salary is never cut', () => {
    const r = run({
      intern: true, noSalary: true, joinedOn: '2026-12-01', today: '2026-12-26',
      days: [day('2026-12-02', 3600), day('2026-12-03', 5400), day('2026-12-04', 3600, { leaveEligible: false }), day('2026-11-05', null as any, { cutUnits: null, storedUnpaidUnits: 1800 })],
    });
    // The closed month keeps the half day it was reported with.
    expect([r.used, r.unpaid, r.overLeave, r.left].map((u) => u / 3600)).toEqual([1, 0.5, 2.5, 0]);
    expect(r.days.get('2026-12-03')).toEqual({ leaveUnits: 0, unpaidUnits: 0, overUnits: 5400, writable: true });
    expect(r.lines.filter((l) => l.kind === 'LWP' && l.date >= '2026-12-01')).toEqual([]);
    expect([isUnpaidPerson({ employmentType: 'Unpaid intern' }), isUnpaidPerson({ employmentType: 'Intern' }), isInternPerson({ employmentType: 'Unpaid intern' })]).toEqual([true, false, true]);
  });

  it('uses casual leave, then emergency leave, then salary, and stops at 0', () => {
    const days = Array.from({ length: 16 }, (_, i) => day(`2026-05-${String(i + 1).padStart(2, '0')}`, 3600));
    const r = run({ days });
    expect([r.pools.CASUAL.used, r.pools.EMERGENCY.used, r.unpaid, r.left].map((u) => u / 3600)).toEqual([12, 2, 2, 0]);
    expect(r.days.get('2026-05-13')).toEqual({ leaveUnits: 3600, unpaidUnits: 0, overUnits: 0, writable: true });
    expect(r.days.get('2026-05-15')).toEqual({ leaveUnits: 0, unpaidUnits: 3600, overUnits: 0, writable: true });
  });

  it('splits one day between leave and salary and never charges a part twice', () => {
    const r = run({ joinedOn: '2027-03-20', today: '2027-03-31', days: [day('2027-03-22', 3600), day('2027-03-23', 1800), day('2027-03-24', 3000)] });
    // 2 emergency days: 1 + 1/2, then 1/2 of the 5/6.
    expect(r.days.get('2027-03-24')).toEqual({ leaveUnits: 1800, unpaidUnits: 1200, overUnits: 0, writable: true });
    for (const d of r.days.values()) expect(d.leaveUnits + d.unpaidUnits).toBeLessThanOrEqual(3600);
    expect(r.left).toBe(0);
  });

  it('takes three thirds as exactly one day', () => {
    const r = run({ days: ['01', '02', '03'].map((d) => day(`2026-06-${d}`, 1200)) });
    expect(r.left).toBe(13 * 3600);
  });

  it('sends unpaid leave and unreported absence to salary while leave is left', () => {
    const r = run({ days: [day('2026-06-01', 3600, { leaveEligible: false })] });
    expect([r.unpaid / 3600, r.left / 3600]).toEqual([1, 14]);
  });

  it('starts an emergency leave from emergency leave', () => {
    const r = run({ days: [day('2026-06-01', 3600, { emergencyFirst: true })] });
    expect([r.pools.CASUAL.left / 3600, r.pools.EMERGENCY.left / 3600]).toEqual([12, 1]);
  });

  it('gives an intern one day a month that ends with the month', () => {
    const r = run({ intern: true, joinedOn: '2026-09-10', today: '2026-11-20', days: [day('2026-10-05', 3600), day('2026-10-06', 1800)] });
    // Sept lapses, Oct used, the extra half day is unpaid, Nov is still there.
    expect([r.given, r.lapsed, r.used, r.unpaid, r.left].map((u) => u / 3600)).toEqual([3, 1, 1, 0.5, 1]);
  });

  describe('an intern who became an employee in the year', () => {
    const became = { joinedOn: '2026-11-01', internFrom: '2026-04-13', today: '2026-12-29' };
    const inDays = (...units: number[]) => units.map((u) => u / 3600);
    it('has interns’ leave before that day and an employee’s from it', () => {
      const r = run({ ...became, days: [day('2026-05-04', 3600), day('2026-05-05', 1800), day('2026-11-10', 5400), day('2026-12-02', 3600)] });
      expect(r.days.get('2026-05-04')).toMatchObject({ leaveUnits: 3600, unpaidUnits: 0 });
      expect(r.days.get('2026-05-05')).toMatchObject({ leaveUnits: 0, unpaidUnits: 1800 });
      // April to October a day each, six of them not used; then 5 casual and 2 emergency.
      expect(inDays(r.pools.MONTHLY.given, r.lapsed, r.pools.CASUAL.given, r.pools.EMERGENCY.given)).toEqual([7, 6, 5, 2]);
      expect(inDays(r.left, r.pools.MONTHLY.left, r.unpaid)).toEqual([4.5, 0, 0.5]);
    });
    it('does not give an intern’s day in a month that already gives casual leave', () => {
      const month = (joinedOn: string) => {
        const r = run({ ...became, joinedOn });
        return inDays(r.pools.MONTHLY.given, r.pools.CASUAL.given, r.pools.MONTHLY.left);
      };
      expect(month('2026-11-15')).toEqual([7, 5, 0]);
      expect(month('2026-11-16')).toEqual([8, 4, 0]);
    });
    it('starts from HR’s figure when there is one', () => {
      const r = run({ ...became, hrBalance: { date: '2026-11-30', units: 5.5 * 3600, reason: 'sheet' }, days: [day('2026-05-04', 3600), day('2026-12-02', 3600)] });
      expect(inDays(r.left, r.used)).toEqual([4.5, 1]);
      expect(r.days.get('2026-05-04')).toMatchObject({ leaveUnits: 3600, unpaidUnits: 0 });
    });
    it('had only interns’ leave in a year that ended before it', () => {
      const r = run({ ...became, joinedOn: '2027-05-01' });
      expect(inDays(r.pools.MONTHLY.given, r.pools.CASUAL.given, r.pools.EMERGENCY.given)).toEqual([9, 0, 0]);
    });
    it('has only an employee’s leave in a later year', () => {
      const r = run({ ...became, internFrom: '2025-06-01', joinedOn: '2026-04-01' });
      expect(inDays(r.pools.MONTHLY.given, r.left)).toEqual([0, 14]);
    });
  });

  it('leaves a closed month as it was reported', () => {
    const r = run({ days: [day('2026-05-04', 0, { cutUnits: null, storedLeaveUnits: 1800, storedUnpaidUnits: 1800 })] });
    expect(r.days.get('2026-05-04')).toEqual({ leaveUnits: 1800, unpaidUnits: 1800, overUnits: 0, writable: false });
    expect(r.left).toBe(13.5 * 3600);
  });

  it('adds HR adjustments from their day', () => {
    const r = run({ adjustments: [{ key: 'a', date: '2026-04-01', pool: 'CASUAL', units: -3600, reason: 'x' }] });
    expect(r.left).toBe(13 * 3600);
  });
});
