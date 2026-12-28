import { ForbiddenException } from '@nestjs/common';
import { LeaveService } from '../../src/modules/operations/leave/leave.service';
import { LeaveRoutingService } from '../../src/modules/operations/leave/leave-routing.service';

/**
 * Leave approval order (owner, 14 Dec 2026): Team Lead, then Manager, then HR; whoever is missing is
 * skipped; a rejection at any step ends it; comp off too. Requests made before the change keep their route.
 * Synthetic data only.
 */
describe('leave approval: Team Lead → Manager → HR', () => {
  const SINCE = '2026-12-14T00:00:00.000Z';
  const people: Record<string, { id: string; name: string; isHR: boolean }> = {
    tl: { id: 'tl', name: 'Tia', isHR: false },
    mgr: { id: 'mgr', name: 'Mo', isHR: false },
    hr: { id: 'hr', name: 'Hana', isHR: true },
    emp: { id: 'emp', name: 'Eli', isHR: false },
  };

  function setup(opts: { stage?: 'MANAGER_REVIEW' | 'HR_REVIEW'; tier?: string; approverId?: string; createdAt?: string; chainOn?: boolean; moved?: boolean; type?: string } = {}) {
    const leave = {
      id: 'lv1', userId: 'emp', type: opts.type ?? 'ANNUAL', status: 'PENDING', startDate: new Date('2026-12-20'), endDate: new Date('2026-12-20'),
      createdAt: new Date(opts.createdAt ?? '2026-12-15T09:00:00Z'), routingSnapshotId: 'snap1', approvalStage: opts.stage ?? 'MANAGER_REVIEW',
      user: { id: 'emp', name: 'Eli' },
    };
    const prisma: any = {
      leaveRequest: {
        findUnique: jest.fn(async () => leave),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      routingSnapshot: { findUnique: jest.fn(async () => ({ resolvedApproverId: opts.approverId ?? 'mgr', tier: opts.tier ?? 'DEPT_MANAGER' })) },
      user: {
        findUnique: jest.fn(async ({ where }: any) => people[where.id] ?? null),
        findMany: jest.fn(async () => [{ id: 'hr' }]),
      },
    };
    const notify = { sendNotification: jest.fn(async () => undefined) };
    const settlement = { settleAndApprove: jest.fn(async () => ({ leave: { ...leave, status: 'APPROVED' }, settlement: { paidDays: 1 } })) };
    const accessPolicy = { hydrateUser: jest.fn(async (u: any) => people[u.id] ?? u), isHrOrAdmin: (u: any) => !!u?.isHR };
    const settings = { get: jest.fn(async () => (opts.chainOn === false ? {} : { since: SINCE })), set: jest.fn() };
    const routing = {
      rerouteIfUnavailable: jest.fn(async () => false),
      isTeamLeadStep: (type: string, snap: any) => new LeaveRoutingService({} as any).isTeamLeadStep(type, snap),
      advanceToManager: jest.fn(async () => (opts.moved === false ? null : { route: { approverId: 'mgr' }, employeeName: 'Eli', teamLeadName: 'Tia' })),
    };
    const dayUpdate = { afterApproval: jest.fn(async () => undefined) };
    const svc = new LeaveService(
      prisma, { emitLeaveStatusChanged: jest.fn() } as any, notify as any, { get: () => undefined } as any,
      { log: jest.fn(async () => undefined) } as any, {} as any, {} as any, settlement as any, accessPolicy as any,
      { now: () => new Date('2026-12-15T10:00:00Z') } as any, settings as any, {} as any, routing as any,
      undefined, undefined, undefined, dayUpdate as any,
    );
    jest.spyOn(svc as any, 'notifyDecision').mockResolvedValue(undefined);
    return { svc, prisma, settlement, routing, notify, dayUpdate };
  }

  it('Team Lead approves: the request moves on to the Manager, nothing is settled', async () => {
    const t = setup({ tier: 'DEPT_TL', approverId: 'tl' });
    await t.svc.approve('lv1', 'tl');
    expect(t.routing.advanceToManager).toHaveBeenCalledWith('lv1', 'tl');
    expect(t.settlement.settleAndApprove).not.toHaveBeenCalled();
    expect(t.notify.sendNotification).toHaveBeenCalledWith('mgr', 'teamLeaveApply', expect.objectContaining({ title: 'Leave to approve: Eli' }));
  });

  it('Manager approves: the request waits for HR, and HR is told', async () => {
    const t = setup();
    await t.svc.approve('lv1', 'mgr');
    expect(t.prisma.leaveRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ approvalStage: 'HR_REVIEW', managerApprovedById: 'mgr' }) }));
    expect(t.settlement.settleAndApprove).not.toHaveBeenCalled();
    expect(t.notify.sendNotification).toHaveBeenCalledWith('hr', 'teamLeaveApply', expect.anything());
    expect(t.dayUpdate.afterApproval).not.toHaveBeenCalled();
  });

  it('no Manager after the Team Lead: on to HR', async () => {
    const t = setup({ tier: 'DEPT_TL', approverId: 'tl', moved: false });
    await t.svc.approve('lv1', 'tl');
    expect(t.prisma.leaveRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ approvalStage: 'HR_REVIEW' }) }));
  });

  it('HR approves at the HR step: the leave is added', async () => {
    const t = setup({ stage: 'HR_REVIEW' });
    await t.svc.approve('lv1', 'hr');
    expect(t.settlement.settleAndApprove).toHaveBeenCalledWith({ leaveId: 'lv1', hrApproverId: 'hr' });
    expect(t.dayUpdate.afterApproval).toHaveBeenCalledWith('lv1', 'hr');
  });

  it('only HR, Admin or Super Admin decide at the HR step', async () => {
    const t = setup({ stage: 'HR_REVIEW' });
    await expect(t.svc.approve('lv1', 'mgr')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.svc.reject('lv1', 'mgr')).rejects.toBeInstanceOf(ForbiddenException);
    expect(t.settlement.settleAndApprove).not.toHaveBeenCalled();
  });

  it('HR can reject at the HR step', async () => {
    const t = setup({ stage: 'HR_REVIEW' });
    await t.svc.reject('lv1', 'hr');
    expect(t.prisma.leaveRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'REJECTED', rejectedBy: 'hr' }) }));
  });

  it('when the approver is HR already, their approval is final', async () => {
    const t = setup({ tier: 'HR', approverId: 'hr' });
    await t.svc.approve('lv1', 'hr');
    expect(t.settlement.settleAndApprove).toHaveBeenCalledWith(expect.objectContaining({ approverId: 'hr', routed: true }));
  });

  it('requests made before the change keep one approver', async () => {
    const t = setup({ createdAt: '2026-12-10T09:00:00Z' });
    await t.svc.approve('lv1', 'mgr');
    expect(t.settlement.settleAndApprove).toHaveBeenCalledWith(expect.objectContaining({ approverId: 'mgr', routed: true }));
    expect(t.dayUpdate.afterApproval).toHaveBeenCalledWith('lv1', 'mgr');
    expect(t.prisma.leaveRequest.updateMany).not.toHaveBeenCalled();
  });

  it('a reroute at the Manager step never sends the request back to a Team Lead', () => {
    const svc = new LeaveRoutingService({} as any);
    expect(svc.atManagerStep('ANNUAL', { tier: 'DEPT_MANAGER', fallbackReason: 'Approved by Team Lead Tia; now with the Manager.' })).toBe(true);
    expect(svc.atManagerStep('ANNUAL', { tier: 'DEPT_MANAGER', fallbackReason: null })).toBe(false);
  });
});
