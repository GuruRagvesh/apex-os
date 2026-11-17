import { concernNeedsTime, suggestedConcern } from '../../../frontend/components/attendance/correction-suggestion';

/** The correction form opens on the type that matches the day, and asks for the time when it matters. */
describe('correction form: starting type', () => {
  const day = (over: Partial<{ exceptions: string[]; punchInAt: string | null; punchOutAt: string | null }>) => ({
    exceptions: [], punchInAt: '2026-11-06T04:53:00.000Z', punchOutAt: '2026-11-06T13:30:00.000Z', ...over,
  });

  it('opens on Missing Punch Out when the punch-out was not confirmed (the 6 Nov case)', () => {
    expect(suggestedConcern(day({ exceptions: ['MISSING_OUT'], punchOutAt: null }))).toBe('MISSING_PUNCH_OUT');
    expect(suggestedConcern(day({ punchOutAt: null }))).toBe('MISSING_PUNCH_OUT');
  });

  it('opens on Missing Punch In when there was no start punch', () => {
    expect(suggestedConcern(day({ exceptions: ['MISSING_IN'] }))).toBe('MISSING_PUNCH_IN');
    expect(suggestedConcern(day({ punchInAt: null, punchOutAt: null }))).toBe('MISSING_PUNCH_IN');
  });

  it('opens on the status when both punches exist, and keeps the old default with no day', () => {
    expect(suggestedConcern(day({}))).toBe('INCORRECT_ATTENDANCE_STATUS');
    expect(suggestedConcern(undefined)).toBe('MISSING_PUNCH_IN');
  });
});

describe('correction form: when the time is required', () => {
  it('requires the punch-in time for missing or wrong punch-in, punch-out for punch-out, nothing for status', () => {
    expect(concernNeedsTime('MISSING_PUNCH_IN')).toBe('in');
    expect(concernNeedsTime('WRONG_PUNCH_IN')).toBe('in');
    expect(concernNeedsTime('MISSING_PUNCH_OUT')).toBe('out');
    expect(concernNeedsTime('WRONG_PUNCH_OUT')).toBe('out');
    expect(concernNeedsTime('INCORRECT_ATTENDANCE_STATUS')).toBeNull();
  });
});
