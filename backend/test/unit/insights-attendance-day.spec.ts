import { classifyDay, type StoredDay } from '../../src/modules/platform/insights/attendance/attendance-day';

const base: StoredDay = {
  status: 'PRESENT',
  evaluationState: 'CALCULATED',
  punchInAt: new Date('2026-11-18T04:00:00Z'),
  punchOutAt: new Date('2026-11-18T13:00:00Z'),
  workedMinutes: 480,
  lateMinutes: 0,
  leaveDeducted: 0,
  lwpDeducted: 0,
  calculationReason: 'REFINED_FULL_DAY',
  exceptionFlags: [],
};
const day = (over: Partial<StoredDay>) => classifyDay({ ...base, ...over });

describe('classifyDay (words-and-rules table)', () => {
  it('a weekly off or holiday is never expected and counts nowhere', () => {
    for (const status of ['WEEKLY_OFF', 'HOLIDAY'] as const) {
      const d = day({ status, punchInAt: null, punchOutAt: null, calculationReason: status });
      expect(d).toMatchObject({ expected: false, in: false, late: false, leaveDays: 0, missed: false, toCheck: false, state: 'OFF' });
    }
  });

  it('a late day with a full punch pair counts as in AND late, although its status is PRESENT', () => {
    const d = day({ lateMinutes: 12 });
    expect(d).toMatchObject({ expected: true, in: true, late: true, state: 'IN_LATE', workedMinutes: 480 });
  });

  it('excused lateness (LATE_EXEMPTED) still counts as late', () => {
    expect(day({ status: 'LATE_EXEMPTED', lateMinutes: 5 }).late).toBe(true);
  });

  it('paid, unpaid and half-day leave', () => {
    expect(day({ status: 'LEAVE', punchInAt: null, punchOutAt: null, calculationReason: 'APPROVED_PAID_LEAVE', leaveDeducted: 1 }))
      .toMatchObject({ leaveDays: 1, paidLeave: 1, unpaidLeave: 0, in: false, missed: false, state: 'LEAVE' });
    expect(day({ status: 'LWP', punchInAt: null, punchOutAt: null, calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1 }))
      .toMatchObject({ leaveDays: 1, paidLeave: 0, unpaidLeave: 1, missed: false, state: 'LEAVE' });
    const half = day({ status: 'HALF_DAY', calculationReason: 'APPROVED_HALF_DAY_LEAVE', leaveDeducted: 0.5, workedMinutes: 240 });
    // Console rule: a half day is counted on its own, never as present.
    expect(half).toMatchObject({ leaveDays: 0.5, paidLeave: 0.5, in: false, halfDay: true, halfDayLeave: true, state: 'HALF_DAY' });
  });

  it('leave whose pay is not settled counts as leave, in neither paid nor unpaid; under review it is to check, not leave (console rule)', () => {
    const settled = day({ status: 'LEAVE', punchInAt: null, punchOutAt: null, calculationReason: 'APPROVED_PARTIALLY_FUNDED_LEAVE' });
    expect(settled).toMatchObject({ leaveDays: 1, paidLeave: 0, unpaidLeave: 0, unsettledLeave: 1, toCheck: false, state: 'LEAVE' });
    const review = day({ status: 'LEAVE', punchInAt: null, punchOutAt: null, calculationReason: 'APPROVED_PARTIALLY_FUNDED_LEAVE', evaluationState: 'NEEDS_REVIEW' });
    expect(review).toMatchObject({ leaveDays: 0, toCheck: true, state: 'TO_CHECK' });
  });

  it('emergency leave waiting for approval is not leave and not missed; it is still to check', () => {
    const d = day({ status: 'LEAVE', punchInAt: null, punchOutAt: null, calculationReason: 'PROVISIONAL_EMERGENCY_LEAVE', evaluationState: 'NEEDS_REVIEW' });
    expect(d).toMatchObject({ leaveDays: 0, missed: false, toCheck: true, state: 'TO_CHECK' });
  });

  it('a settled absence is missed; the same absence still under review is not', () => {
    const absent = { status: 'ABSENT' as const, punchInAt: null, punchOutAt: null, calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY', workedMinutes: 0 };
    expect(day(absent)).toMatchObject({ missed: true, noWord: true, toCheck: false, state: 'NOT_IN' });
    expect(day({ ...absent, evaluationState: 'NEEDS_REVIEW' })).toMatchObject({ missed: false, noWord: true, toCheck: true });
  });

  it('an absence stored on a day the calendar does not schedule is to review, never missed (the report holds it); leave is still leave', () => {
    const onDayOff = (over: Partial<StoredDay>) => classifyDay({ ...base, punchInAt: null, punchOutAt: null, ...over }, { calendarDayOff: true });
    expect(onDayOff({ status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' })).toMatchObject({ missed: false, toCheck: true, state: 'TO_CHECK' });
    expect(onDayOff({ status: 'LWP', calculationReason: 'UNREPORTED_ABSENCE_LWP' })).toMatchObject({ missed: false, toCheck: true });
    expect(onDayOff({ status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE' })).toMatchObject({ leaveDays: 1, toCheck: false, state: 'LEAVE' });
    expect(onDayOff({ status: 'PRESENT', punchInAt: base.punchInAt })).toMatchObject({ in: true, toCheck: false });
    // On a working day the same absence is missed.
    expect(day({ status: 'ABSENT', punchInAt: null, punchOutAt: null })).toMatchObject({ missed: true, toCheck: false });
  });

  it('unpaid because of an unreported absence is a missed day, not leave', () => {
    const d = day({ status: 'LWP', punchInAt: null, punchOutAt: null, calculationReason: 'UNREPORTED_ABSENCE_LWP', lwpDeducted: 1 });
    expect(d).toMatchObject({ leaveDays: 0, missed: true, state: 'NOT_IN' });
  });

  it('a missing punch-out is to check, not present (console rule), and has no worked time', () => {
    const d = day({ status: 'MISSING_PUNCH', punchOutAt: null, evaluationState: 'NEEDS_REVIEW', exceptionFlags: ['MISSING_PUNCH_OUT'], workedMinutes: 0 });
    expect(d).toMatchObject({ in: false, late: false, toCheck: true, state: 'TO_CHECK', forgotPunchOut: true, workedMinutes: null });
  });

  it('console rules: present needs no punch-in time; a day under review is never present or late', () => {
    expect(day({ status: 'PRESENT', punchInAt: null, punchOutAt: null })).toMatchObject({ in: true, late: false, state: 'IN', workedMinutes: null });
    expect(day({ status: 'PRESENT', lateMinutes: 20, evaluationState: 'NEEDS_REVIEW' })).toMatchObject({ in: false, late: false, toCheck: true, state: 'TO_CHECK' });
    // Late needs a punch-in time, as in the report ("Late by N min" only with a recorded punch-in).
    expect(day({ status: 'LATE', lateMinutes: 15, punchInAt: null, punchOutAt: null })).toMatchObject({ in: true, late: false });
    // A worked half day is its own count.
    expect(day({ status: 'HALF_DAY', calculationReason: 'REFINED_SHORT_DAY' })).toMatchObject({ in: false, halfDay: true, leaveDays: 0, state: 'HALF_DAY' });
  });

  it('worked time counts only on closed days', () => {
    expect(day({ punchOutAt: null, calculationReason: 'WORKDAY_IN_PROGRESS', workedMinutes: 200 }).workedMinutes).toBeNull();
    expect(day({}).workedMinutes).toBe(480);
  });

  it('flags a punch from outside the office', () => {
    expect(day({ exceptionFlags: ['LOCATION_OUTSIDE_GEOFENCE'] }).outsideOffice).toBe(true);
  });
});
