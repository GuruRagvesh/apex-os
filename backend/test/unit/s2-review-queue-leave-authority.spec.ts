import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ReviewQueueService } from '../../src/modules/platform/review-queue/review-queue.service';
import { LeaveService } from '../../src/modules/operations/leave/leave.service';

// S2 regression: a review-queue reviewer who can SEE a leave request but is not
// its current routed approver must not be able to decide it, take it over, or
// forward it.
//
// Drives the REAL ReviewQueueService (decide, forward, authorizedItem,
// routeLeave) and the REAL LeaveService.approve / reject against an in-memory
// store whose transactions roll back on error. Settlement is a stand-in that
// mirrors leave-settlement.service.ts: row lock, PENDING, stage and (S2/F3)
// routed approver re-checked.

type Leave = { id: string; userId: string; status: string; approvalStage: string; routingSnapshotId: string | null; approvedBy?: string; rejectedBy?: string };

const PEOPLE: Record<string, any> = {
  emp: { id: 'emp', name: 'Employee', employeeId: 'AP-1', isHR: false, isActive: true, role: { name: 'EMPLOYEE', level: 5 }, department: { id: 'd1', name: 'D1' } },
  tl: { id: 'tl', name: 'Routed TL', employeeId: 'AP-2', isHR: false, isActive: true, role: { name: 'TEAM_LEAD', level: 4 }, department: { id: 'd1', name: 'D1' } },
  tl2: { id: 'tl2', name: 'Other TL', employeeId: 'AP-3', isHR: false, isActive: true, role: { name: 'TEAM_LEAD', level: 4 }, department: { id: 'd1', name: 'D1' } },
  mgr: { id: 'mgr', name: 'Manager', employeeId: 'AP-4', isHR: false, isActive: true, role: { name: 'MANAGER', level: 3 }, department: { id: 'd1', name: 'D1' } },
  hr: { id: 'hr', name: 'HR', employeeId: 'AP-5', isHR: true, isActive: true, role: { name: 'EMPLOYEE', level: 5 }, department: { id: 'd9', name: 'HR' } },
  admin: { id: 'admin', name: 'Admin', employeeId: 'AP-6', isHR: false, isActive: true, role: { name: 'ADMIN', level: 1 }, department: null },
};

/** Who the correction authority says may review `emp` (today's union of paths). */
const ELIGIBLE: Record<string, 'team' | 'company'> = { tl: 'team', tl2: 'team', mgr: 'team', hr: 'company', admin: 'company' };

function world(leave: Partial<Leave> = {}) {
  let leaves = new Map<string, Leave>();
  let snapshots = new Map<string, any>();
  let assignments: any[] = [];
  snapshots.set('snap-0', { id: 'snap-0', resolvedApproverId: 'tl', fallbackReason: null });
  leaves.set('L1', {
    id: 'L1', userId: 'emp', status: 'PENDING', approvalStage: 'MANAGER_REVIEW', routingSnapshotId: 'snap-0',
    type: 'ANNUAL', startDate: new Date('2026-11-10T00:00:00.000Z'), endDate: new Date('2026-11-10T00:00:00.000Z'),
    ...leave,
  } as Leave);

  const matches = (row: any, where: any) => Object.entries(where).every(([k, v]) => row[k] === v);
  const prisma: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    $executeRaw: jest.fn().mockResolvedValue(0),
    // A failed transaction leaves no writes behind, as in PostgreSQL.
    $transaction: jest.fn(async (fn: any) => {
      const saved = {
        leaves: new Map([...leaves].map(([k, v]) => [k, { ...v }])),
        snapshots: new Map(snapshots),
        assignments: assignments.map((a) => ({ ...a })),
      };
      try { return await fn(prisma); } catch (e) { leaves = saved.leaves; snapshots = saved.snapshots; assignments = saved.assignments; throw e; }
    }),
    user: {
      findUnique: jest.fn(async ({ where }: any) => PEOPLE[where.id] ?? null),
      findMany: jest.fn(async ({ where }: any) => (where.id?.in ?? []).map((id: string) => PEOPLE[id]).filter(Boolean)),
    },
    reviewQueueAssignment: {
      findFirst: jest.fn(async ({ where }: any) => assignments.find((a) => a.requestType === where.requestType && a.requestId === where.requestId && a.endedAt === null) ?? null),
      updateMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        for (const a of assignments) if (a.requestType === where.requestType && (a.requestId === where.requestId || where.requestId?.in?.includes(a.requestId)) && a.endedAt === null) { a.endedAt = new Date(); count++; }
        return { count };
      }),
      create: jest.fn(async ({ data }: any) => { assignments.push({ ...data, endedAt: null }); return data; }),
    },
    routingSnapshot: {
      findUnique: jest.fn(async ({ where }: any) => snapshots.get(where.id) ?? null),
      create: jest.fn(async ({ data }: any) => { snapshots.set(data.id, { ...data }); return data; }),
    },
    leaveRequest: {
      findUnique: jest.fn(async ({ where, select, include }: any) => {
        const row = leaves.get(where.id);
        if (!row) return null;
        const wantsSnapshot = select?.routingSnapshot || include?.routingSnapshot;
        return { ...row, user: PEOPLE[row.userId], ...(wantsSnapshot ? { routingSnapshot: row.routingSnapshotId ? snapshots.get(row.routingSnapshotId) : null } : {}) };
      }),
      update: jest.fn(async ({ where, data }: any) => { Object.assign(leaves.get(where.id)!, data); return leaves.get(where.id); }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = leaves.get(where.id);
        if (!row || !matches(row, where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
  };

  const authority: any = {
    loadActor: jest.fn(async (id: string) => PEOPLE[id] ?? null),
    eligibility: jest.fn(async (actor: any, subjectId: string) => (actor && actor.id !== subjectId && ELIGIBLE[actor.id] ? { scope: ELIGIBLE[actor.id] } : null)),
    eligibleReviewerIds: jest.fn(async () => ({ team: ['tl', 'tl2', 'mgr'], company: ['hr', 'admin'] })),
  };

  // Hook so a test can interleave another write between the approver check and settlement.
  const hooks: { beforeSettle?: () => Promise<void> } = {};
  const legacyApprovals: string[] = [];

  // The real LeaveService, with only the collaborators these paths touch.
  const leaveService: any = Object.create(LeaveService.prototype);
  Object.assign(leaveService, {
    prisma,
    tva: { now: () => new Date('2026-11-02T06:00:00.000Z') },
    eventLogger: { log: jest.fn().mockResolvedValue(undefined) },
    gateway: { emitLeaveStatusChanged: jest.fn() },
    notificationEventService: { sendNotification: jest.fn().mockResolvedValue(undefined) },
    routing: { rerouteIfUnavailable: jest.fn().mockResolvedValue(false) },
    settings: { get: jest.fn().mockResolvedValue({}) }, // leaveApprovalEnabled off
    leaveAccess: {
      findAccessibleLeave: jest.fn(async (id: string) => ({ ...leaves.get(id), user: PEOPLE[leaves.get(id)!.userId] })),
      assertCanApproveReject: jest.fn(async (actor: any) => { legacyApprovals.push(actor.id); }),
    },
    leaveSettlement: {
      settleAndApprove: jest.fn(async ({ leaveId, approverId }: any) => {
        await hooks.beforeSettle?.();
        return prisma.$transaction(async () => {
          const row = leaves.get(leaveId)!;
          if (row.status !== 'PENDING') throw new ForbiddenException('Only pending leave requests can be approved');
          if (row.approvalStage !== 'MANAGER_REVIEW') throw new ForbiddenException('This request is not awaiting its approver');
          if (snapshots.get(row.routingSnapshotId!)?.resolvedApproverId !== approverId) throw new ForbiddenException('This request is no longer routed to you');
          Object.assign(row, { status: 'APPROVED', approvedBy: approverId });
          return { leave: row, settlement: null };
        });
      }),
    },
  });

  const service = new ReviewQueueService(prisma, authority, {} as any, leaveService, {} as any, {} as any, {} as any, {} as any, {} as any, { log: jest.fn().mockResolvedValue(undefined) } as any);
  // The queue's pending list is not under test here; it returns the live row.
  jest.spyOn(service as any, 'pendingItems').mockImplementation(async () => {
    const row = leaves.get('L1')!;
    return [{ id: row.id, requestType: 'LEAVE_REQUEST', status: row.status === 'PENDING' ? 'PENDING' : 'DECIDED', subjectUserId: row.userId, details: {} }];
  });

  return {
    service,
    leaveService,
    hooks,
    legacyApprovals,
    leave: () => leaves.get('L1')!,
    snapshotCount: () => snapshots.size,
    assignments: () => assignments,
    currentApprover: () => snapshots.get(leaves.get('L1')!.routingSnapshotId!)?.resolvedApproverId ?? null,
  };
}

const decide = (w: ReturnType<typeof world>, actor: string, decision: 'APPROVE' | 'REJECT') =>
  w.service.decide({ id: actor }, 'LEAVE_REQUEST' as any, 'L1', { decision });
const forward = (w: ReturnType<typeof world>, actor: string, reviewerId: string, reason?: string) =>
  w.service.forward({ id: actor }, 'LEAVE_REQUEST' as any, 'L1', { reviewerId, reason });

describe('S2 — review-queue leave decisions are the routed approver\'s alone', () => {
  it('1. the current routed approver may approve; no new routing snapshot is written', async () => {
    const w = world();
    await decide(w, 'tl', 'APPROVE');
    expect(w.leave()).toMatchObject({ status: 'APPROVED', approvedBy: 'tl', routingSnapshotId: 'snap-0' });
    expect(w.snapshotCount()).toBe(1);
  });

  it('1. the current routed approver may reject', async () => {
    const w = world();
    await decide(w, 'tl', 'REJECT');
    expect(w.leave()).toMatchObject({ status: 'REJECTED', rejectedBy: 'tl' });
  });

  it.each([
    ['2. another Team Lead', 'tl2'],
    ['2. a Manager', 'mgr'],
    ['3. an HR observer', 'hr'],
    ['4. an Admin observer', 'admin'],
  ])('%s cannot approve or reject, and the route is untouched', async (_label, actor) => {
    const w = world();
    await expect(decide(w, actor, 'APPROVE')).rejects.toThrow('Only the current approver (Routed TL) can decide this request');
    await expect(decide(w, actor, 'REJECT')).rejects.toThrow('Only the current approver (Routed TL) can decide this request');
    expect(w.leave()).toMatchObject({ status: 'PENDING', routingSnapshotId: 'snap-0' });
    expect(w.currentApprover()).toBe('tl');
    expect(w.snapshotCount()).toBe(1);
  });

  it('5/6. after an explicit forward the forwarded reviewer decides and the original approver is refused', async () => {
    const w = world();
    await forward(w, 'tl', 'mgr', 'On leave this week');
    expect(w.currentApprover()).toBe('mgr');
    expect(w.assignments()[0]).toMatchObject({ forwardedById: 'tl', assignedReviewerId: 'mgr', forwardReason: 'On leave this week' });
    await expect(decide(w, 'tl', 'APPROVE')).rejects.toThrow('This request was forwarded to another reviewer');
    await expect(decide(w, 'hr', 'APPROVE')).rejects.toThrow('This request was forwarded to another reviewer');
    await decide(w, 'mgr', 'APPROVE');
    expect(w.leave()).toMatchObject({ status: 'APPROVED', approvedBy: 'mgr' });
  });

  it.each([['another Team Lead', 'tl2'], ['HR', 'hr'], ['Admin', 'admin']])(
    'only the routed approver may forward: %s is refused and nothing is written',
    async (_label, actor) => {
      const w = world();
      await expect(forward(w, actor, 'mgr', 'Taking this over')).rejects.toThrow('Only the current approver can forward this leave request');
      expect(w.currentApprover()).toBe('tl');
      expect(w.assignments()).toHaveLength(0);
      expect(w.snapshotCount()).toBe(1);
    },
  );

  it('a leave forward needs a reason', async () => {
    const w = world();
    await expect(forward(w, 'tl', 'mgr')).rejects.toBeInstanceOf(BadRequestException);
    await expect(forward(w, 'tl', 'mgr', '   ')).rejects.toThrow('A reason is required to forward a leave request');
    expect(w.currentApprover()).toBe('tl');
  });

  it('7. an employee cannot decide their own leave', async () => {
    const w = world();
    await expect(decide(w, 'emp', 'APPROVE')).rejects.toBeInstanceOf(ForbiddenException);
    expect(w.leave().status).toBe('PENDING');
    expect(w.currentApprover()).toBe('tl');
  });

  it('a failed decision changes nothing, including the route', async () => {
    const w = world({ approvalStage: 'HR_REVIEW' });
    await expect(decide(w, 'tl', 'APPROVE')).rejects.toThrow('This request is not awaiting its approver');
    expect(w.leave()).toMatchObject({ status: 'PENDING', routingSnapshotId: 'snap-0' });
    expect(w.snapshotCount()).toBe(1);
  });

  it('8. a legacy request keeps its LH-2 path: no routing snapshot is created and legacy authority decides', async () => {
    const w = world({ routingSnapshotId: null, approvalStage: 'MANAGER_REVIEW' });
    await decide(w, 'hr', 'APPROVE');
    expect(w.leave()).toMatchObject({ status: 'APPROVED', approvedBy: 'hr', routingSnapshotId: null });
    expect(w.legacyApprovals).toEqual(['hr']); // assertCanApproveReject ran, not the routed check
    expect(w.snapshotCount()).toBe(1);
  });

  it('8. a legacy request cannot be forwarded into the routed path', async () => {
    const w = world({ routingSnapshotId: null });
    await expect(forward(w, 'hr', 'mgr', 'Please take this')).rejects.toThrow('Only the current approver can forward this leave request');
    expect(w.leave().routingSnapshotId).toBeNull();
    expect(w.assignments()).toHaveLength(0);
  });

  it('9. a reroute between the approver check and settlement refuses the stale approval (no partial transition)', async () => {
    const w = world();
    w.hooks.beforeSettle = async () => {
      w.hooks.beforeSettle = undefined;
      await forward(w, 'tl', 'mgr', 'Handing over'); // commits while tl's approval is in flight
    };
    await expect(decide(w, 'tl', 'APPROVE')).rejects.toThrow('This request is no longer routed to you');
    expect(w.leave()).toMatchObject({ status: 'PENDING' });
    expect(w.currentApprover()).toBe('mgr');
    await decide(w, 'mgr', 'APPROVE');
    expect(w.leave()).toMatchObject({ status: 'APPROVED', approvedBy: 'mgr' });
  });

  it('9. a reroute between the approver check and a reject refuses the stale reject', async () => {
    const w = world();
    const realAssert = (LeaveService.prototype as any).assertRoutedApprover;
    jest.spyOn(w.leaveService, 'assertRoutedApprover').mockImplementation(async function (this: any, ...args: any[]) {
      const checked = await realAssert.apply(this, args);
      await forward(w, 'tl', 'mgr', 'Handing over'); // route changes after the check
      return checked;
    });
    await expect(decide(w, 'tl', 'REJECT')).rejects.toThrow('Only pending leave requests can be processed');
    expect(w.leave()).toMatchObject({ status: 'PENDING' });
    expect(w.currentApprover()).toBe('mgr');
  });

  it('9. concurrent decisions by two non-routed reviewers write nothing', async () => {
    const w = world();
    const results = await Promise.allSettled([decide(w, 'mgr', 'APPROVE'), decide(w, 'hr', 'APPROVE')]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(w.leave()).toMatchObject({ status: 'PENDING', routingSnapshotId: 'snap-0' });
    expect(w.snapshotCount()).toBe(1);
  });
});
