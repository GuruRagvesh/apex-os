import {
  dayCover,
  isApproved,
  leaveKind,
  owesProof,
  waitingFor,
} from '../../src/modules/platform/insights/leave/leave.definitions';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

describe('leave rules', () => {
  const day = { start: ist('2026-11-19'), next: ist('2026-11-20') };

  it('approved means status APPROVED at any stage (FU5)', () => {
    expect(isApproved({ status: 'APPROVED', approvalStage: 'COMPLETE' })).toBe(true);
    expect(isApproved({ status: 'APPROVED', approvalStage: 'MANAGER_REVIEW' })).toBe(true);
    expect(isApproved({ status: 'PENDING', approvalStage: 'MANAGER_REVIEW' })).toBe(false);
  });

  it('a request covers a company day when its instants overlap that day; a half day counts half', () => {
    expect(dayCover({ startDate: ist('2026-11-19'), endDate: ist('2026-11-19'), isHalfDay: false }, day.start, day.next)).toBe(1);
    expect(dayCover({ startDate: ist('2026-11-19'), endDate: ist('2026-11-19'), isHalfDay: true }, day.start, day.next)).toBe(0.5);
    // Stored as UTC midnight (05:30 IST) of the 19th: still the 19th in company time.
    expect(dayCover({ startDate: new Date('2026-11-19T00:00:00Z'), endDate: new Date('2026-11-19T00:00:00Z'), isHalfDay: false }, day.start, day.next)).toBe(1);
    // Ends 23:59 IST on the 18th: not the 19th.
    expect(dayCover({ startDate: ist('2026-11-17'), endDate: ist('2026-11-18', '23:59'), isHalfDay: false }, day.start, day.next)).toBe(0);
    // Starts on the 20th: not the 19th.
    expect(dayCover({ startDate: ist('2026-11-20'), endDate: ist('2026-11-21'), isHalfDay: false }, day.start, day.next)).toBe(0);
  });

  it('kinds: unpaid, comp off, half day, emergency, then planned; first match wins', () => {
    expect(leaveKind({ type: 'UNPAID', isHalfDay: true, submissionMode: 'EMERGENCY' })).toBe('UNPAID');
    expect(leaveKind({ type: 'COMP_OFF', isHalfDay: true, submissionMode: null })).toBe('COMP_OFF');
    expect(leaveKind({ type: 'ANNUAL', isHalfDay: true, submissionMode: 'EMERGENCY' })).toBe('HALF_DAY');
    expect(leaveKind({ type: 'ANNUAL', isHalfDay: false, submissionMode: 'EMERGENCY' })).toBe('EMERGENCY');
    expect(leaveKind({ type: 'EMERGENCY', isHalfDay: false, submissionMode: null })).toBe('EMERGENCY');
    expect(leaveKind({ type: 'SICK', isHalfDay: false, submissionMode: null })).toBe('PLANNED');
  });

  it('proof: owed while due and not sent; a file or the stamp settles it; rejected and cancelled owe nothing', () => {
    const due = { status: 'PENDING', evidenceDueOn: new Date('2026-11-20T00:00:00Z'), evidenceSubmittedAt: null };
    expect(owesProof(due, 0)).toBe(true);
    expect(owesProof(due, 1)).toBe(false);
    expect(owesProof({ ...due, evidenceSubmittedAt: new Date() }, 0)).toBe(false);
    expect(owesProof({ ...due, status: 'APPROVED' }, 0)).toBe(true);
    expect(owesProof({ ...due, status: 'REJECTED' }, 0)).toBe(false);
    expect(owesProof({ ...due, status: 'CANCELLED' }, 0)).toBe(false);
    expect(owesProof({ ...due, evidenceDueOn: null }, 0)).toBe(false);
  });

  it('waiting for: proof first, then HR stage, else the manager', () => {
    const base = { status: 'PENDING', evidenceDueOn: null, evidenceSubmittedAt: null };
    expect(waitingFor({ ...base, approvalStage: 'MANAGER_REVIEW' }, 0)).toBe('MANAGER');
    expect(waitingFor({ ...base, approvalStage: 'HR_REVIEW' }, 0)).toBe('HR');
    expect(waitingFor({ ...base, approvalStage: 'HR_REVIEW', evidenceDueOn: new Date() }, 0)).toBe('PROOF');
    expect(waitingFor({ ...base, approvalStage: 'MANAGER_REVIEW', evidenceDueOn: new Date() }, 2)).toBe('MANAGER');
  });
});
