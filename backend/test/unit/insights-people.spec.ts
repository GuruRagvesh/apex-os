import {
  isServingNotice,
  joinedBetween,
  leftBetween,
  spansOf,
  countsOn,
  isSignInOffNoEnd,
  worksOn,
} from '../../src/modules/platform/insights/people/people.definitions';

const d = (date: string) => new Date(`${date}T00:00:00.000Z`);
const person = (over: Record<string, unknown> = {}) => ({ joiningDate: null, lastWorkingDate: null, employmentPeriods: [], ...over }) as any;

describe('people rules: who works here', () => {
  it('uses employment periods first; an open period ends on a later-set last working day', () => {
    expect(spansOf(person({ employmentPeriods: [{ startDate: d('2025-01-10'), endDate: null }] }))).toEqual([{ start: '2025-01-10', end: null }]);
    expect(spansOf(person({ lastWorkingDate: d('2026-11-05'), employmentPeriods: [{ startDate: d('2025-01-10'), endDate: null }] }))).toEqual([{ start: '2025-01-10', end: '2026-11-05' }]);
    // An old last working day from before this period does not end it.
    expect(spansOf(person({ lastWorkingDate: d('2024-03-31'), employmentPeriods: [{ startDate: d('2025-01-10'), endDate: null }] }))).toEqual([{ start: '2025-01-10', end: null }]);
    // Profile dates are ignored when periods exist.
    expect(spansOf(person({ joiningDate: d('2020-01-01'), employmentPeriods: [{ startDate: d('2025-01-10'), endDate: d('2025-06-30') }] }))).toEqual([{ start: '2025-01-10', end: '2025-06-30' }]);
  });

  it('no period: joining date to last working date; neither: left out (null)', () => {
    expect(spansOf(person({ joiningDate: d('2024-04-01') }))).toEqual([{ start: '2024-04-01', end: null }]);
    expect(spansOf(person({ joiningDate: d('2024-04-01'), lastWorkingDate: d('2026-10-31') }))).toEqual([{ start: '2024-04-01', end: '2026-10-31' }]);
    expect(spansOf(person({}))).toBeNull();
    expect(spansOf(person({ lastWorkingDate: d('2026-10-31') }))).toBeNull();
  });

  it('a rehire the day after the old period ended is one span; a real gap is two', () => {
    const touching = spansOf(person({ employmentPeriods: [{ startDate: d('2026-07-01'), endDate: null }, { startDate: d('2024-01-01'), endDate: d('2026-06-30') }] }))!;
    expect(touching).toEqual([{ start: '2024-01-01', end: null }]);
    expect(joinedBetween(touching, '2026-07-01', '2026-07-31')).toBe(0);
    expect(leftBetween(touching, '2026-06-01', '2026-06-30')).toBe(0);
    const gap = spansOf(person({ employmentPeriods: [{ startDate: d('2024-01-01'), endDate: d('2026-03-31') }, { startDate: d('2026-08-01'), endDate: null }] }))!;
    expect(gap).toHaveLength(2);
    expect(worksOn(gap, '2026-05-01')).toBe(false);
    expect(worksOn(gap, '2026-03-31')).toBe(true);
    expect(worksOn(gap, '2026-08-01')).toBe(true);
    expect(joinedBetween(gap, '2026-08-01', '2026-08-31')).toBe(1);
    expect(leftBetween(gap, '2026-03-01', '2026-03-31')).toBe(1);
  });
});

describe('people rules: sign-in off with no end date', () => {
  it('not active with an open span: left out and counted aside; active or with a real end: counted', () => {
    const open = spansOf(person({ employmentPeriods: [{ startDate: d('2024-02-01'), endDate: null }] }))!;
    expect(isSignInOffNoEnd(false, open, '2026-11-19')).toBe(true);
    expect(countsOn(false, open, '2026-11-19')).toBe(false);
    // Also left out of past month ends: when they stopped cannot be told.
    expect(countsOn(false, open, '2026-04-30')).toBe(false);
    expect(countsOn(true, open, '2026-11-19')).toBe(true);
    // A future start is neither working nor counted aside.
    const ahead = spansOf(person({ employmentPeriods: [{ startDate: d('2026-12-01'), endDate: null }] }))!;
    expect(isSignInOffNoEnd(false, ahead, '2026-11-19')).toBe(false);
    // Not active with a profile last working day: counted up to that day, gone after it.
    const ended = spansOf(person({ lastWorkingDate: d('2026-08-20'), employmentPeriods: [{ startDate: d('2024-06-01'), endDate: null }] }))!;
    expect(countsOn(false, ended, '2026-07-31')).toBe(true);
    expect(countsOn(false, ended, '2026-08-20')).toBe(true);
    expect(countsOn(false, ended, '2026-08-31')).toBe(false);
    expect(isSignInOffNoEnd(false, ended, '2026-08-31')).toBe(false);
  });
});

describe('people rules: serving notice', () => {
  const exit = (over: Record<string, unknown> = {}) => ({ state: 'NOTICE_RUNNING', lastWorkingDay: d('2026-11-30'), ...over }) as any;

  it('serving notice: open case, last working day today or later', () => {
    expect(isServingNotice(exit(), '2026-11-19')).toBe(true);
    expect(isServingNotice(exit({ lastWorkingDay: d('2026-11-19') }), '2026-11-19')).toBe(true);
    expect(isServingNotice(exit({ lastWorkingDay: d('2026-11-18') }), '2026-11-19')).toBe(false);
    expect(isServingNotice(exit({ state: 'WITHDRAWN' }), '2026-11-19')).toBe(false);
  });
});
