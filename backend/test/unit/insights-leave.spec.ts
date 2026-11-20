import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { LeaveInsightsService } from '../../src/modules/platform/insights/leave/leave-insights.service';
import { LeaveInsightsController } from '../../src/modules/platform/insights/leave/leave-insights.controller';
import {
  LEAVE_NUMBERS,
  dayCover,
  isApproved,
  isApprovedAtReviewStep,
  leaveKind,
  owesProof,
  waitingFor,
} from '../../src/modules/platform/insights/leave/leave.definitions';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

describe('leave rules', () => {
  const day = { start: ist('2026-11-19'), next: ist('2026-11-20') };

  it('approved means status APPROVED at any stage; "at a review step" is approved with a stage other than COMPLETE (FU5, FU6)', () => {
    expect(isApproved({ status: 'APPROVED', approvalStage: 'COMPLETE' })).toBe(true);
    expect(isApproved({ status: 'APPROVED', approvalStage: 'MANAGER_REVIEW' })).toBe(true);
    expect(isApproved({ status: 'PENDING', approvalStage: 'MANAGER_REVIEW' })).toBe(false);
    expect(isApprovedAtReviewStep({ status: 'APPROVED', approvalStage: 'COMPLETE' })).toBe(false);
    expect(isApprovedAtReviewStep({ status: 'APPROVED', approvalStage: 'MANAGER_REVIEW' })).toBe(true);
    expect(isApprovedAtReviewStep({ status: 'APPROVED', approvalStage: 'HR_REVIEW' })).toBe(true);
    expect(isApprovedAtReviewStep({ status: 'PENDING', approvalStage: 'HR_REVIEW' })).toBe(false);
    expect(isApprovedAtReviewStep({ status: 'REJECTED', approvalStage: 'MANAGER_REVIEW' })).toBe(false);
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

  it('six numbers, and no banned words or percent signs in their text', () => {
    expect(LEAVE_NUMBERS).toHaveLength(6);
    const text = JSON.stringify(LEAVE_NUMBERS);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW/i);
  });
});

function build(opts: { enabled?: boolean } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ leave: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-11-19T06:00:00.000Z'));
  const where: Record<string, any[]> = {};
  const model = (name: string) => ({
    findMany: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return [];
    }),
  });
  const prisma = {
    leaveRequest: model('leaveRequest'),
    leaveEvidence: model('leaveEvidence'),
    user: model('user'),
    dailyAttendance: model('dailyAttendance'),
    compOffCredit: model('compOffCredit'),
    employeeAttendanceProfile: model('employeeAttendanceProfile'),
  };
  const policies = { listVersions: jest.fn().mockResolvedValue([]) };
  const leaveBalance = { getLeaveBalance: jest.fn(), getDurationForRequest: jest.fn() };
  const service = new LeaveInsightsService(prisma as any, tva, scopes, availability, leaveBalance as any, policies as any);
  const controller = new LeaveInsightsController(service, availability);
  return { controller, prisma, where, leaveBalance };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

describe('leave overview: switch, roles and scope', () => {
  it('answers 404 while the leave switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, employee]) {
      await expect(controller.overview(user, {})).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.leaveRequest.findMany).not.toHaveBeenCalled();
  });

  it('an employee gets 403 when it is on; there is no employee leave page', async () => {
    const { controller, prisma } = build({ enabled: true });
    await expect(controller.overview(employee, {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.leaveRequest.findMany).not.toHaveBeenCalled();
  });

  it('team lead and manager: every read is limited to their people', async () => {
    for (const user of [lead, manager]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience.kind).toBe('TEAM');
      for (const w of [...where.leaveRequest, ...where.dailyAttendance]) expect(w.userId).toEqual({ in: ['e-1', 'e-2'] });
      for (const w of where.user) expect(w.id).toEqual({ in: ['e-1', 'e-2'] });
      for (const w of where.compOffCredit ?? []) expect(w.employeeId).toEqual({ in: expect.any(Array) });
    }
  });

  it('HR and admin: everyone who is not a system account; the viewer\'s own pending request is not "waiting"', async () => {
    for (const user of [hr, admin]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience.kind).toBe('COMPANY');
      for (const w of where.leaveRequest) expect(w.user).toEqual({ isSystemAccount: false });
      const pending = where.leaveRequest.find((w) => w.status === 'PENDING');
      expect(pending.NOT).toEqual({ userId: user.id });
      expect(where.user[0]).toEqual({ isSystemAccount: false, isActive: true });
    }
  });

  it('never calls getLeaveBalance (its policy lookup can record a health issue)', async () => {
    const { controller, leaveBalance } = build({ enabled: true });
    await controller.overview(admin, {});
    expect(leaveBalance.getLeaveBalance).not.toHaveBeenCalled();
  });

  it('refuses a future date', async () => {
    const { controller } = build({ enabled: true });
    await expect(controller.overview(admin, { date: '2026-11-20' })).rejects.toThrow('future');
  });

  it('with nothing stored: counts of requests are 0, day-record numbers are "—"', async () => {
    const { controller } = build({ enabled: true });
    const { data } = await controller.overview(admin, {});
    expect(data!.numbers).toEqual({
      onLeaveToday: 0,
      needAnswer: { count: 0, oldestWaitDays: null },
      leaveDaysThisMonth: null,
      unpaidDaysThisMonth: null,
      unsettledDaysThisMonth: null,
      offNextWeek: 0,
      owesProof: { count: 0, overdue: 0 },
    });
    expect(data!.week).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(data!.nextWeek).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(data!.fy).toBe('2026-2027');
  });
});
