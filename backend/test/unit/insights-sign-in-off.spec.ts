import { employmentSpans, isSignInOffNoEndDate, type SignInOffPerson } from '../../src/modules/platform/insights/shared/sign-in-off';

const d = (date: string) => new Date(`${date}T00:00:00.000Z`);
const TODAY = '2026-11-19';

function person(over: Partial<SignInOffPerson> = {}): SignInOffPerson {
  return {
    isActive: false,
    isSystemAccount: false,
    joiningDate: d('2025-04-01'),
    lastWorkingDate: null,
    employmentPeriods: [{ startDate: d('2025-04-01'), endDate: null }],
    ...over,
  };
}

describe('sign-in off, no end date (shared rule, same as People)', () => {
  it('sign-in off with an open employment period: true', () => {
    expect(isSignInOffNoEndDate(person(), TODAY)).toBe(true);
  });

  it('sign-in off with a period end: false, before and after that end', () => {
    const p = person({ employmentPeriods: [{ startDate: d('2025-04-01'), endDate: d('2026-10-31') }] });
    expect(isSignInOffNoEndDate(p, TODAY)).toBe(false);
    expect(isSignInOffNoEndDate(p, '2026-10-15')).toBe(false);
  });

  it('sign-in off with a profile last working day: false (in the past or still ahead)', () => {
    expect(isSignInOffNoEndDate(person({ lastWorkingDate: d('2026-11-10') }), TODAY)).toBe(false);
    // People ends an open period on any last working day on or after its start, even one still ahead.
    expect(isSignInOffNoEndDate(person({ lastWorkingDate: d('2026-12-31') }), TODAY)).toBe(false);
  });

  it('a last working day before the period start does not close the period: true', () => {
    expect(isSignInOffNoEndDate(person({ lastWorkingDate: d('2024-01-31') }), TODAY)).toBe(true);
  });

  it('active: false', () => {
    expect(isSignInOffNoEndDate(person({ isActive: true }), TODAY)).toBe(false);
  });

  it('system account: false', () => {
    expect(isSignInOffNoEndDate(person({ isSystemAccount: true }), TODAY)).toBe(false);
  });

  it('no period: falls back to joining date and last working date, as People does', () => {
    expect(isSignInOffNoEndDate(person({ employmentPeriods: [] }), TODAY)).toBe(true);
    expect(isSignInOffNoEndDate(person({ employmentPeriods: [], lastWorkingDate: d('2026-11-16') }), TODAY)).toBe(false);
    // Neither a period nor a joining date: no dates at all, not this case.
    expect(isSignInOffNoEndDate(person({ employmentPeriods: [], joiningDate: null }), TODAY)).toBe(false);
    expect(employmentSpans({ employmentPeriods: [], joiningDate: null, lastWorkingDate: null })).toBeNull();
  });

  it('scheduled joiner (period starts after the date): false', () => {
    const p = person({ joiningDate: d('2026-12-01'), employmentPeriods: [{ startDate: d('2026-12-01'), endDate: null }] });
    expect(isSignInOffNoEndDate(p, TODAY)).toBe(false);
  });

  it('a gap between two periods: false in the gap, true in the open one', () => {
    const p = person({
      employmentPeriods: [
        { startDate: d('2026-11-25'), endDate: null },
        { startDate: d('2024-01-01'), endDate: d('2025-12-31') },
      ],
    });
    expect(isSignInOffNoEndDate(p, '2026-06-01')).toBe(false);
    expect(isSignInOffNoEndDate(p, '2026-11-30')).toBe(true);
  });

  it('touching or overlapping periods are joined, as People does', () => {
    expect(
      employmentSpans({
        joiningDate: null,
        lastWorkingDate: null,
        employmentPeriods: [
          { startDate: d('2024-01-01'), endDate: d('2026-06-30') },
          { startDate: d('2025-01-01'), endDate: null },
        ],
      }),
    ).toEqual([{ start: '2024-01-01', end: null }]);
    // The closed period alone covers 2025-03-01, but after joining the span has no end.
    const p = person({
      employmentPeriods: [
        { startDate: d('2024-01-01'), endDate: d('2026-06-30') },
        { startDate: d('2025-01-01'), endDate: null },
      ],
    });
    expect(isSignInOffNoEndDate(p, '2025-03-01')).toBe(true);
  });
});
