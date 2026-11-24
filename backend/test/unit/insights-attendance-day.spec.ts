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
    expect(half).toMatchObject({ leaveDays: 0.5, paidLeave: 0.5, in: true, halfDayLeave: true, state: 'IN' });
  });

  it('leave whose pay is not settled counts as leave, in neither paid nor unpaid', () => {
    const d = day({ status: 'LEAVE', punchInAt: null, punchOutAt: null, calculationReason: 'APPROVED_PARTIALLY_FUNDED_LEAVE', evaluationState: 'NEEDS_REVIEW' });
    expect(d).toMatchObject({ leaveDays: 1, paidLeave: 0, unpaidLeave: 0, unsettledLeave: 1, toCheck: true });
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

  it('unpaid because of an unreported absence is a missed day, not leave', () => {
    const d = day({ status: 'LWP', punchInAt: null, punchOutAt: null, calculationReason: 'UNREPORTED_ABSENCE_LWP', lwpDeducted: 1 });
    expect(d).toMatchObject({ leaveDays: 0, missed: true, state: 'NOT_IN' });
  });

  it('a missing punch-out counts as in, is still to check, and has no worked time', () => {
    const d = day({ status: 'MISSING_PUNCH', punchOutAt: null, evaluationState: 'NEEDS_REVIEW', exceptionFlags: ['MISSING_PUNCH_OUT'], workedMinutes: 0 });
    expect(d).toMatchObject({ in: true, toCheck: true, forgotPunchOut: true, workedMinutes: null });
  });

  it('worked time counts only on closed days', () => {
    expect(day({ punchOutAt: null, calculationReason: 'WORKDAY_IN_PROGRESS', workedMinutes: 200 }).workedMinutes).toBeNull();
    expect(day({}).workedMinutes).toBe(480);
  });

  it('flags a punch from outside the office', () => {
    expect(day({ exceptionFlags: ['LOCATION_OUTSIDE_GEOFENCE'] }).outsideOffice).toBe(true);
  });
});
