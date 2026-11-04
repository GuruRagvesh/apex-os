import { attendanceDayTrust, summarizeAttendanceTrust } from '../../src/modules/platform/attendance/evaluation/attendance-trust';

// P1-6. One set of trust labels for every attendance figure. Labels only: no
// outcome changes and no percentage (the official one awaits BD-01).

const rows = (...states: Array<string | null>) => states.map((evaluationState) => ({ evaluationState }));

describe('attendanceDayTrust', () => {
  it('maps the stored evaluation state, and no row to NOT_EVALUATED', () => {
    expect(attendanceDayTrust('FINALIZED')).toBe('FINALIZED');
    expect(attendanceDayTrust('CALCULATED')).toBe('PROVISIONAL');
    expect(attendanceDayTrust('NEEDS_REVIEW')).toBe('NEEDS_REVIEW');
    expect(attendanceDayTrust(null)).toBe('NOT_EVALUATED');
    expect(attendanceDayTrust(undefined)).toBe('NOT_EVALUATED');
  });
});

describe('summarizeAttendanceTrust', () => {
  it('FINAL only when every expected day is finalized', () => {
    expect(summarizeAttendanceTrust(rows('FINALIZED', 'FINALIZED'), 0)).toEqual({
      finalized: 2, provisional: 0, needsReview: 0, notEvaluated: 0, state: 'FINAL',
    });
  });

  it('PROVISIONAL while any day is still calculated', () => {
    expect(summarizeAttendanceTrust(rows('FINALIZED', 'CALCULATED'), 0).state).toBe('PROVISIONAL');
  });

  it('UNRESOLVED when any day needs review, or any expected day was not evaluated', () => {
    expect(summarizeAttendanceTrust(rows('FINALIZED', 'NEEDS_REVIEW'), 0).state).toBe('UNRESOLVED');
    expect(summarizeAttendanceTrust(rows('FINALIZED'), 2)).toMatchObject({ notEvaluated: 2, state: 'UNRESOLVED' });
  });

  it('keeps an unknown expectation unknown: notEvaluated stays null and the state cannot be FINAL', () => {
    expect(summarizeAttendanceTrust(rows('FINALIZED'), null)).toEqual({
      finalized: 1, provisional: 0, needsReview: 0, notEvaluated: null, state: 'PROVISIONAL',
    });
  });

  it('UNAVAILABLE when there is nothing to summarise', () => {
    expect(summarizeAttendanceTrust([], 0).state).toBe('UNAVAILABLE');
    expect(summarizeAttendanceTrust([], null)).toEqual({
      finalized: 0, provisional: 0, needsReview: 0, notEvaluated: null, state: 'UNAVAILABLE',
    });
  });

  it('nothing evaluated out of an expected population is UNRESOLVED, not zero attendance', () => {
    expect(summarizeAttendanceTrust([], 5)).toEqual({
      finalized: 0, provisional: 0, needsReview: 0, notEvaluated: 5, state: 'UNRESOLVED',
    });
  });
});
