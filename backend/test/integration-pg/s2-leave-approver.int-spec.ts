/**
 * S2 against a real PostgreSQL server: only a leave request's current routed
 * approver may decide or forward it, and races cannot record a decision under
 * an approver the request is no longer routed to.
 *
 * Real: Prisma, every transaction boundary and rollback, the leave-row
 * FOR UPDATE locks, ReviewQueueService (decide, forward, pending list),
 * CorrectionAuthorityService eligibility, LeaveService approve/reject and the
 * routed-approver check, LeaveSettlementService.settleAndApprove and
 * LeaveAccessService for legacy requests.
 *
 * Substituted: notifications, the websocket gateway, audit logging, automatic
 * rerouting (off), settings (approval lifecycle off), and the leave balance
 * numbers (a fixed one-day request) -- none of them take part in the locking.
 *
 * Contention uses TWO independent connections: two transactions on one pooled
 * client cannot contend, so a race written against one client proves nothing.
 */

import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';
import { rawClient } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { LeaveAccessService } from '../../src/common/services/leave-access.service';
import { CorrectionAuthorityService } from '../../src/modules/platform/attendance/regularization/correction-authority.service';
import { ReviewQueueService } from '../../src/modules/platform/review-queue/review-queue.service';
import { LeaveService } from '../../src/modules/operations/leave/leave.service';
import { LeaveSettlementService } from '../../src/modules/operations/leave/leave-settlement.service';

const T = 'LEAVE_REQUEST' as any;
const tva = new TVAService({ get: () => undefined } as unknown as ConfigService);

/** One complete service stack on its own connection. */
function stack(prisma: PrismaClient) {
  const access = new AccessPolicyService(prisma as any);
  const settlement = new LeaveSettlementService(
    prisma as any,
    tva,
    { getYearlyAllocation: async () => 14, getDurationForRequest: async () => 1 } as any,
  );
  const leave: any = Object.create(LeaveService.prototype);
  Object.assign(leave, {
    prisma,
    tva,
    leaveSettlement: settlement,
    leaveAccess: new LeaveAccessService(prisma as any, access),
    eventLogger: { log: async () => undefined },
    gateway: { emitLeaveStatusChanged: () => undefined },
    notificationEventService: { sendNotification: async () => undefined },
    routing: { rerouteIfUnavailable: async () => false },
    settings: { get: async () => ({}) },
  });
  const queue = new ReviewQueueService(
    prisma as any, new CorrectionAuthorityService(prisma as any, access), {} as any, leave,
    {} as any, {} as any, {} as any, {} as any, {} as any, { log: async () => undefined } as any,
  );
  return { queue, leave, settlement };
}

describe('S2 — leave decisions belong to the routed approver (PostgreSQL)', () => {
  let a: PrismaClient;
  let b: PrismaClient;
  let A: ReturnType<typeof stack>;
  let B: ReturnType<typeof stack>;

  beforeAll(async () => {
    assertIsolatedDatabase();
    a = rawClient();
    b = rawClient();
    await assertServerIdentity(a as any);
    await assertServerIdentity(b as any);
    A = stack(a);
    B = stack(b);
  });
  afterAll(async () => {
    await a?.$disconnect();
    await b?.$disconnect();
  });

  /**
   * Synthetic company: employee E in department D. Eligible reviewers by
   * today's union of paths -- TL (E.teamLeadName), TL2 (a second primary
   * EMPLOYEE assignment), MGR (E.reportingManager), HR, ADMIN.
   */
  beforeEach(async () => {
    await assertServerIdentity(a as any);
    await a.$executeRawUnsafe(`
      TRUNCATE TABLE review_queue_assignments, routing_snapshots, leave_requests,
        hierarchy_assignments, operational_events, users, departments, roles
      RESTART IDENTITY CASCADE`);
    await a.role.createMany({ data: [
      { id: 'r-admin', name: 'ADMIN', level: 1 }, { id: 'r-manager', name: 'MANAGER', level: 2 },
      { id: 'r-lead', name: 'TEAM_LEAD', level: 3 }, { id: 'r-employee', name: 'EMPLOYEE', level: 4 },
    ] });
    await a.department.create({ data: { id: 'dept-d', name: 'S2 Test Department' } });
    const mk = (id: string, employeeId: string, roleId: string, extra: any = {}) => a.user.create({ data: {
      id, employeeId, roleId, name: `S2 ${id}`, email: `${id}@s2.integration.invalid`, password: 'not-a-real-hash',
      departmentId: 'dept-d', joiningDate: new Date('2026-04-01T00:00:00.000Z'), ...extra,
    } as any });
    await mk('tl', 'S2-TL', 'r-lead');
    await mk('tl2', 'S2-TL2', 'r-lead');
    await mk('mgr', 'S2-MGR', 'r-manager');
    await mk('hr', 'S2-HR', 'r-manager', { isHR: true, departmentId: null });
    await mk('admin', 'S2-ADM', 'r-admin', { departmentId: null });
    await mk('emp', 'S2-EMP', 'r-employee', { teamLeadName: 'S2-TL', reportingManager: 'S2-MGR' });
    await a.hierarchyAssignment.create({ data: { id: 'ha-tl2', scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: 'emp', assigneeUserId: 'tl2', isPrimary: true, effectiveFrom: new Date('2026-04-01T00:00:00.000Z') } });
  });

  async function givenLeave(opts: { routed?: boolean; stage?: string } = {}) {
    const routed = opts.routed ?? true;
    if (routed) {
      await a.routingSnapshot.create({ data: { id: 'snap-0', workflow: 'LEAVE', entityType: 'LeaveRequest', entityId: 'lv-1', subjectUserId: 'emp', resolvedApproverId: 'tl', tier: 'EMPLOYEE_TL' } as any });
    }
    await a.leaveRequest.create({ data: {
      id: 'lv-1', userId: 'emp', type: 'UNPAID', reason: 'S2 integration', status: 'PENDING',
      approvalStage: (opts.stage ?? 'MANAGER_REVIEW') as any,
      startDate: new Date('2026-11-16T00:00:00.000Z'), endDate: new Date('2026-11-16T00:00:00.000Z'),
      ...(routed ? { routingSnapshotId: 'snap-0' } : {}),
    } as any });
  }

  const state = async () => {
    const leave = await a.leaveRequest.findUnique({ where: { id: 'lv-1' } });
    const snap = leave?.routingSnapshotId ? await a.routingSnapshot.findUnique({ where: { id: leave.routingSnapshotId } }) : null;
    return {
      status: leave!.status,
      approvedBy: leave!.approvedBy,
      rejectedBy: (leave as any).rejectedBy,
      routingSnapshotId: leave!.routingSnapshotId,
      currentApprover: snap?.resolvedApproverId ?? null,
      snapshots: await a.routingSnapshot.count(),
      assignments: await a.reviewQueueAssignment.count(),
    };
  };
  // The signed-in user as the JWT strategy provides it (role and isHR loaded).
  const signedIn = (id: string) => a.user.findUnique({ where: { id }, include: { role: true, department: true } });
  const decide = async (s: ReturnType<typeof stack>, actor: string, decision: 'APPROVE' | 'REJECT') =>
    s.queue.decide(await signedIn(actor), T, 'lv-1', { decision });
  /** Staggers the decision 0-24 ms behind the forward so both orders occur. */
  const later = <R>(i: number, fn: () => Promise<R>) => new Promise<R>((ok, ko) => setTimeout(() => fn().then(ok, ko), i));
  const forward = (s: ReturnType<typeof stack>, actor: string, to: string, reason = 'S2 hand-over') =>
    s.queue.forward({ id: actor }, T, 'lv-1', { reviewerId: to, reason });

  it('P1. the routed approver approves; settlement commits and the route is unchanged', async () => {
    await givenLeave();
    await decide(A, 'tl', 'APPROVE');
    expect(await state()).toMatchObject({ status: 'APPROVED', approvedBy: 'tl', currentApprover: 'tl', snapshots: 1, assignments: 0 });
  });

  it('P2. the routed approver rejects', async () => {
    await givenLeave();
    await decide(A, 'tl', 'REJECT');
    expect(await state()).toMatchObject({ status: 'REJECTED', rejectedBy: 'tl', currentApprover: 'tl', snapshots: 1 });
  });

  it.each(['tl2', 'mgr', 'hr', 'admin'])('P3. eligible non-approver %s is refused for approve and reject; nothing is written', async (actor) => {
    await givenLeave();
    await expect(decide(A, actor, 'APPROVE')).rejects.toThrow('Only the current approver');
    await expect(decide(A, actor, 'REJECT')).rejects.toThrow('Only the current approver');
    expect(await state()).toMatchObject({ status: 'PENDING', approvedBy: null, routingSnapshotId: 'snap-0', currentApprover: 'tl', snapshots: 1, assignments: 0 });
  });

  it('P4. a forward by the routed approver commits; the forwardee decides; the original approver is refused', async () => {
    await givenLeave();
    await forward(A, 'tl', 'mgr');
    expect(await state()).toMatchObject({ currentApprover: 'mgr', snapshots: 2, assignments: 1 });
    await expect(decide(B, 'tl', 'APPROVE')).rejects.toThrow('This request was forwarded to another reviewer');
    await decide(B, 'mgr', 'APPROVE');
    expect(await state()).toMatchObject({ status: 'APPROVED', approvedBy: 'mgr', currentApprover: 'mgr' });
  });

  it('P5. a forward by a non-approver rolls back completely (no assignment row, no snapshot)', async () => {
    await givenLeave();
    await expect(forward(A, 'hr', 'mgr')).rejects.toThrow('Only the current approver can forward this leave request');
    expect(await state()).toMatchObject({ currentApprover: 'tl', snapshots: 1, assignments: 0 });
  });

  it('P6. a failed decision by the routed approver leaves no approval and no route change', async () => {
    await givenLeave({ stage: 'HR_REVIEW' });
    await expect(decide(A, 'tl', 'APPROVE')).rejects.toThrow('This request is not awaiting its approver');
    expect(await state()).toMatchObject({ status: 'PENDING', approvedBy: null, routingSnapshotId: 'snap-0', currentApprover: 'tl', snapshots: 1 });
  });

  it('P7. stale approval: a forward that commits after the approver check is caught under the row lock', async () => {
    await givenLeave();
    const real = A.settlement.settleAndApprove.bind(A.settlement);
    jest.spyOn(A.settlement, 'settleAndApprove').mockImplementationOnce(async (input: any) => {
      await forward(B, 'tl', 'mgr'); // other connection, commits first
      return real(input);
    });
    await expect(decide(A, 'tl', 'APPROVE')).rejects.toThrow('This request is no longer routed to you');
    expect(await state()).toMatchObject({ status: 'PENDING', approvedBy: null, currentApprover: 'mgr' });
  });

  it('P8. stale reject: a forward that commits after the approver check refuses the reject', async () => {
    await givenLeave();
    const realAssert = (LeaveService.prototype as any).assertRoutedApprover;
    jest.spyOn(A.leave, 'assertRoutedApprover').mockImplementationOnce(async function (this: any, ...args: any[]) {
      const checked = await realAssert.apply(this, args);
      await forward(B, 'tl', 'mgr');
      return checked;
    });
    await expect(decide(A, 'tl', 'REJECT')).rejects.toThrow('Only pending leave requests can be processed');
    expect(await state()).toMatchObject({ status: 'PENDING', rejectedBy: null, currentApprover: 'mgr' });
  });

  it('P9. true races, 25 rounds: approve vs forward on two connections never records a decision under a non-current approver', async () => {
    const outcomes: Record<string, number> = {};
    for (let i = 0; i < 25; i++) {
      await a.$executeRawUnsafe('TRUNCATE TABLE review_queue_assignments, routing_snapshots, leave_requests RESTART IDENTITY CASCADE');
      await givenLeave();
      const [approve, fwd] = await Promise.allSettled([later(i, () => decide(A, 'tl', 'APPROVE')), forward(B, 'tl', 'mgr')]);
      const s = await state();
      if (s.status === 'APPROVED') expect(s.approvedBy).toBe(s.currentApprover);
      else expect(s).toMatchObject({ status: 'PENDING', approvedBy: null });
      // Exactly one of the two may win.
      expect([approve.status, fwd.status].filter((x) => x === 'fulfilled')).toHaveLength(1);
      const key = `${approve.status}/${fwd.status}`;
      outcomes[key] = (outcomes[key] ?? 0) + 1;
    }
    // eslint-disable-next-line no-console
    console.log('S2 P9 approve-vs-forward outcomes:', JSON.stringify(outcomes));
  });

  it('P10. true races, 25 rounds: reject vs forward never records a reject under a non-current approver', async () => {
    const outcomes: Record<string, number> = {};
    for (let i = 0; i < 25; i++) {
      await a.$executeRawUnsafe('TRUNCATE TABLE review_queue_assignments, routing_snapshots, leave_requests RESTART IDENTITY CASCADE');
      await givenLeave();
      const [reject, fwd] = await Promise.allSettled([later(i, () => decide(A, 'tl', 'REJECT')), forward(B, 'tl', 'mgr')]);
      const s = await state();
      if (s.status === 'REJECTED') expect(s.rejectedBy).toBe(s.currentApprover);
      else expect(s).toMatchObject({ status: 'PENDING', rejectedBy: null });
      expect([reject.status, fwd.status].filter((x) => x === 'fulfilled')).toHaveLength(1);
      const key = `${reject.status}/${fwd.status}`;
      outcomes[key] = (outcomes[key] ?? 0) + 1;
    }
    // eslint-disable-next-line no-console
    console.log('S2 P10 reject-vs-forward outcomes:', JSON.stringify(outcomes));
  });

  it('P11. true race: routed approver vs HR and Admin deciding at once — one approval by the approver, no takeover rows', async () => {
    await givenLeave();
    const results = await Promise.allSettled([decide(A, 'tl', 'APPROVE'), decide(B, 'hr', 'APPROVE'), decide(B, 'admin', 'REJECT')]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'rejected']);
    expect(await state()).toMatchObject({ status: 'APPROVED', approvedBy: 'tl', currentApprover: 'tl', snapshots: 1, assignments: 0 });
  });

  it('P12. legacy request (no route): decided on the LH-2 path, never converted, never forwarded', async () => {
    await givenLeave({ routed: false });
    await expect(forward(A, 'hr', 'mgr')).rejects.toThrow('Only the current approver can forward this leave request');
    expect(await state()).toMatchObject({ routingSnapshotId: null, snapshots: 0, assignments: 0 });
    await decide(A, 'hr', 'APPROVE');
    expect(await state()).toMatchObject({ status: 'APPROVED', approvedBy: 'hr', routingSnapshotId: null, snapshots: 0 });
  });

  it('P13. the employee cannot decide their own leave', async () => {
    await givenLeave();
    await expect(decide(A, 'emp', 'APPROVE')).rejects.toThrow();
    expect(await state()).toMatchObject({ status: 'PENDING', currentApprover: 'tl', snapshots: 1 });
  });
});
