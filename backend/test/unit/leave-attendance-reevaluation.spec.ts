import { LeaveAttendanceReevaluationListener } from '../../src/modules/platform/attendance/processing/leave-attendance-reevaluation.listener';
import { LeaveSettlementService, LEAVE_ATTENDANCE_AFFECTED } from '../../src/modules/operations/leave/leave-settlement.service';

const TODAY = '2026-11-03';
const tva = {
  companyToday: () => TODAY,
  companyBusinessDate: (d: Date) => d.toISOString().slice(0, 10),
  now: () => new Date(`${TODAY}T06:00:00.000Z`),
} as any;
const event = (from: string, to: string) => ({
  leaveId: 'leave1', userId: 'u1', startDate: new Date(`${from}T00:00:00.000Z`), endDate: new Date(`${to}T00:00:00.000Z`),
});

describe('LeaveAttendanceReevaluationListener', () => {
  const build = (opts: { mode?: string; days?: Record<string, any>; months?: Record<string, string>; leaves?: any[] } = {}) => {
    const prisma = {
      leaveRequest: { findMany: jest.fn(async () => opts.leaves ?? []) },
      dailyAttendance: { findUnique: jest.fn(async ({ where }: any) => opts.days?.[where.userId_date.date.toISOString().slice(0, 10)] ?? null) },
      attendanceMonthClose: { findUnique: jest.fn(async ({ where }: any) => (opts.months?.[where.month] ? { status: opts.months[where.month] } : null)) },
    };
    const evaluator = { evaluateAndPersist: jest.fn(async () => ({ persisted: true, reason: 'WRITTEN' })) };
    const processing = { mode: jest.fn(async () => ({ mode: opts.mode ?? 'OFFICIAL' })) };
    const eventLogger = { log: jest.fn().mockResolvedValue(undefined) };
    const listener = new LeaveAttendanceReevaluationListener(prisma as any, tva, eventLogger as any, evaluator as any, processing as any);
    return { listener, evaluator, eventLogger };
  };

  it.each(['DISABLED', 'SHADOW', 'CONFIGURATION_ERROR'])('writes nothing in %s mode', async (mode) => {
    const { listener, evaluator } = build({ mode });
    await expect(listener.reevaluate(event('2026-10-27', '2026-10-28'))).resolves.toBeNull();
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
  });

  it('re-evaluates every past day of the leave and records it', async () => {
    const { listener, evaluator, eventLogger } = build();
    const out = await listener.reevaluate(event('2026-10-27', '2026-10-29'));
    expect(out!.written).toEqual(['2026-10-27', '2026-10-28', '2026-10-29']);
    expect(evaluator.evaluateAndPersist).toHaveBeenCalledWith('u1', '2026-10-28');
    expect(eventLogger.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'ATTENDANCE_LEAVE_REEVALUATED', entityId: 'leave1' }));
  });

  it('stops at today and ignores a leave that is entirely in the future', async () => {
    const { listener, evaluator } = build();
    const out = await listener.reevaluate(event('2026-11-02', '2026-11-10'));
    expect(out!.written).toEqual(['2026-11-02', TODAY]);
    evaluator.evaluateAndPersist.mockClear();
    await listener.reevaluate(event('2026-11-05', '2026-11-06'));
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
  });

  it('never touches finalized, locked, corrected or payroll-closed days (TP11)', async () => {
    const { listener, evaluator } = build({
      days: {
        '2026-09-29': { evaluationState: 'FINALIZED', locked: false, revision: 0 },
        '2026-09-30': { evaluationState: 'CALCULATED', locked: false, revision: 1 },
      },
      months: { '2026-10': 'FINALIZED' },
    });
    const out = await listener.reevaluate(event('2026-09-29', '2026-10-01'));
    expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
    expect(out!.settled).toEqual([
      { businessDate: '2026-09-29', reasons: ['FINALIZED_DAY'] },
      { businessDate: '2026-09-30', reasons: ['CORRECTED_DAY'] },
      { businessDate: '2026-10-01', reasons: ['FINALIZED_MONTH'] },
    ]);
  });

  it('records an evaluator LOCKED refusal as settled and keeps going after a failing day', async () => {
    const { listener, evaluator } = build();
    evaluator.evaluateAndPersist
      .mockResolvedValueOnce({ persisted: false, reason: 'LOCKED' } as any)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ persisted: false, reason: 'UNCHANGED' } as any);
    const out = await listener.reevaluate(event('2026-10-20', '2026-10-22'));
    expect(out).toEqual({
      written: [], unchanged: ['2026-10-22'], failed: ['2026-10-21'],
      settled: [{ businessDate: '2026-10-20', reasons: ['LOCKED_DAY'] }],
    });
  });

  it('a repeated event writes nothing new and the sweep logs nothing when nothing changed', async () => {
    const { listener, evaluator, eventLogger } = build();
    await listener.reevaluate(event('2026-10-27', '2026-10-28'));
    evaluator.evaluateAndPersist.mockResolvedValue({ persisted: false, reason: 'UNCHANGED' } as any);
    eventLogger.log.mockClear();
    const again = await listener.reevaluate(event('2026-10-27', '2026-10-28'));
    expect(again!.written).toEqual([]);
    expect(again!.unchanged).toEqual(['2026-10-27', '2026-10-28']);
    expect(eventLogger.log).not.toHaveBeenCalled();
  });

  it('the sweep reports settled days only on the event run, not every night', async () => {
    const { listener, eventLogger } = build({ days: { '2026-10-27': { evaluationState: 'FINALIZED', locked: true, revision: 0 } } });
    await listener.reevaluate(event('2026-10-27', '2026-10-27'), 'sweep');
    expect(eventLogger.log).not.toHaveBeenCalled();
    await listener.reevaluate(event('2026-10-27', '2026-10-27'), 'event');
    expect(eventLogger.log).toHaveBeenCalledTimes(1);
  });

  describe('daily sweep for lost events', () => {
    const leaves = [
      { id: 'l1', userId: 'u1', startDate: new Date('2026-10-27T00:00:00.000Z'), endDate: new Date('2026-10-27T00:00:00.000Z') },
      { id: 'l2', userId: 'u2', startDate: new Date('2026-10-28T00:00:00.000Z'), endDate: new Date('2026-10-29T00:00:00.000Z') },
    ];

    it('does nothing outside OFFICIAL mode', async () => {
      const { listener, evaluator } = build({ mode: 'SHADOW', leaves });
      await expect(listener.sweepRecentApprovals()).resolves.toEqual({ leaves: 0, written: 0 });
      expect(evaluator.evaluateAndPersist).not.toHaveBeenCalled();
    });

    it('re-runs final-approved leave updated in the last 7 days, isolating failures', async () => {
      const { listener, evaluator } = build({ leaves });
      const prismaFind = (listener as any).prisma.leaveRequest.findMany;
      const spy = jest.spyOn(listener, 'reevaluate');
      spy.mockRejectedValueOnce(new Error('boom'));
      const out = await listener.sweepRecentApprovals();
      const where = prismaFind.mock.calls[0][0].where;
      expect(where).toMatchObject({ status: 'APPROVED', approvalStage: 'COMPLETE' });
      expect(where.updatedAt.gte.toISOString()).toBe('2026-10-27T06:00:00.000Z');
      expect(spy).toHaveBeenCalledTimes(2);
      expect(out).toEqual({ leaves: 2, written: 2 });
      expect(evaluator.evaluateAndPersist).toHaveBeenCalledTimes(2);
    });
  });

  it('a listener error never escapes to the leave approval', async () => {
    const { listener } = build();
    jest.spyOn(listener, 'reevaluate').mockRejectedValue(new Error('db down'));
    await expect(listener.onLeaveAffected(event('2026-10-20', '2026-10-20'))).resolves.toBeUndefined();
  });
});

describe('LeaveSettlementService announces final approval only after commit', () => {
  const leave = { id: 'leave1', userId: 'u1', startDate: new Date('2026-10-27T00:00:00.000Z'), endDate: new Date('2026-10-28T00:00:00.000Z') };

  it('emits once the approval transaction has committed', async () => {
    const events = { emit: jest.fn() };
    const prisma = { $transaction: jest.fn(async () => ({ leave, settlement: null })) };
    const service = new LeaveSettlementService(prisma as any, tva, {} as any, undefined, events as any);
    await service.settleAndApprove({ leaveId: 'leave1', approverId: 'mgr1', routed: true });
    expect(events.emit).toHaveBeenCalledWith(LEAVE_ATTENDANCE_AFFECTED, { leaveId: 'leave1', userId: 'u1', startDate: leave.startDate, endDate: leave.endDate });
  });

  it('emits nothing when the approval fails', async () => {
    const events = { emit: jest.fn() };
    const prisma = { $transaction: jest.fn(async () => { throw new Error('Only pending leave requests can be approved'); }) };
    const service = new LeaveSettlementService(prisma as any, tva, {} as any, undefined, events as any);
    await expect(service.settleAndApprove({ leaveId: 'leave1', approverId: 'mgr1', routed: true })).rejects.toThrow();
    expect(events.emit).not.toHaveBeenCalled();
  });
});
