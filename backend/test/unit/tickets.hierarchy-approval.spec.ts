/**
 * Unit tests — Self-assigned hierarchy approval (Phase 1, no schema change).
 *
 * Three layers:
 *  1) HierarchyApprovalService — reporting-chain resolution + self-worker guards.
 *  2) TicketAccessService.assertCanTransitionTicket — the universal status gate
 *     (covers approve/reject AND any direct PATCH /status API bypass).
 *  3) TicketsService.approve — ratings are suppressed (comment-only) for
 *     self-assigned tickets and never stored as self-ratings.
 */

import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { TicketStatus } from '@prisma/client';
import { HierarchyApprovalService } from '../../src/common/services/hierarchy-approval.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { hierarchyPrismaDouble } from '../helpers/hierarchy-prisma-double';

// In-memory user directory (owner rule, 9 Dec 2026): emp1 is in Lead One's team, Mgr One
// heads department d1. The free-text teamLeadName / reportingManager fields are not used.
function directory(): any[] {
  return [
    { id: 'emp1', name: 'Emp One', employeeId: 'E1', teamLeadName: 'TL1', reportingManager: 'M1', isActive: true, departmentId: 'd1', role: { name: 'EMPLOYEE' }, teamMemberships: [{ team: { teamLeadId: 'tl1' } }] },
    { id: 'tl1', name: 'Lead One', employeeId: 'TL1', reportingManager: 'M1', isActive: true, departmentId: 'd1', role: { name: 'TEAM_LEAD' }, teamMemberships: [{ team: { teamLeadId: 'tl1' } }] },
    { id: 'tlX', name: 'Lead Other', employeeId: 'TLX', isActive: true, departmentId: 'd1', role: { name: 'TEAM_LEAD' } }, // same dept, NOT emp1's TL
    { id: 'mgr1', name: 'Mgr One', employeeId: 'M1', isActive: true, departmentId: 'd1', role: { name: 'MANAGER' } },
    { id: 'admin1', name: 'Admin One', employeeId: 'A1', isActive: true, role: { name: 'ADMIN' } },
    { id: 'super1', name: 'Super One', employeeId: 'S1', isActive: true, role: { name: 'SUPER_ADMIN' } },
  ];
}

function hierPrisma(users: any[]) {
  return hierarchyPrismaDouble(users, { heads: [{ departmentId: 'd1', managerId: 'mgr1' }] });
}

describe('HierarchyApprovalService — chain resolution', () => {
  const ids = (chain: any[]) => chain.map((c) => c.id);

  it('resolves EMPLOYEE → [TeamLead, Manager, Admin, SuperAdmin]', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    expect(ids(await svc.resolveApproverChainFor('emp1'))).toEqual(['tl1', 'mgr1', 'admin1', 'super1']);
  });

  it('resolves TEAM_LEAD → [Manager, Admin, SuperAdmin]', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    expect(ids(await svc.resolveApproverChainFor('tl1'))).toEqual(['mgr1', 'admin1', 'super1']);
  });

  it('resolves MANAGER → [Admin, SuperAdmin]', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    expect(ids(await svc.resolveApproverChainFor('mgr1'))).toEqual(['admin1', 'super1']);
  });

  it('resolves ADMIN → other admins/superadmins (never self)', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    const chain = ids(await svc.resolveApproverChainFor('admin1'));
    expect(chain).toContain('super1');
    expect(chain).not.toContain('admin1');
  });

  it('returns an empty chain when the only admin self-assigns (no escape hatch)', async () => {
    const onlyAdmin = [{ id: 'admin1', name: 'Solo', employeeId: 'A1', isActive: true, role: { name: 'ADMIN' } }];
    const svc = new HierarchyApprovalService(hierPrisma(onlyAdmin));
    expect(await svc.resolveApproverChainFor('admin1')).toEqual([]);
  });

  it('detects self-assignment by primary OR secondary assignee', () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    expect(svc.isSelfAssigned({ createdById: 'emp1', assignedToId: 'emp1' })).toBe(true);
    expect(svc.isSelfAssigned({ createdById: 'emp1', assignedToId: 'x', assignees: [{ userId: 'emp1' }] })).toBe(true);
    expect(svc.isSelfAssigned({ createdById: 'emp1', assignedToId: 'x', assignees: [{ userId: 'y' }] })).toBe(false);
  });

  it('the Team Lead is the lead of their team in Teams, whatever the lead role', async () => {
    const users = directory();
    users.find((u) => u.id === 'emp1')!.teamMemberships = [{ team: { teamLeadId: 'super1' } }];
    users.push({ id: 'super1b', name: 'Super Two', employeeId: 'S2', isActive: true, role: { name: 'SUPER_ADMIN' } } as any);
    const chain = await new HierarchyApprovalService(hierPrisma(users)).resolveApproverChainFor('emp1');
    expect(chain[0]).toEqual({ id: 'super1', name: 'Super One', tier: 'TEAM_LEAD' });
    expect(ids(chain)[1]).toBe('mgr1');
  });

  it('someone who leads a team counts as a Team Lead for their own requests (Super Admin → Department Head)', async () => {
    const users = directory();
    const guru = { id: 'guru', name: 'Guru', employeeId: 'GU', isActive: true, departmentId: 'd1', role: { name: 'SUPER_ADMIN' }, teamMemberships: [{ team: { teamLeadId: 'guru' } }] };
    users.push(guru as any);
    users.find((u) => u.id === 'emp1')!.teamMemberships = [{ team: { teamLeadId: 'guru' } }];
    const svc = new HierarchyApprovalService(hierPrisma(users));
    expect(ids(await svc.resolveApproverChainFor('emp1'))[0]).toBe('guru');
    const own = ids(await svc.resolveApproverChainFor('guru'));
    expect(own[0]).toBe('mgr1');
    expect(own).not.toContain('guru');
  });

  it('ignores the free-text teamLeadName field (it holds names, not IDs)', async () => {
    const users = directory();
    users.find((u) => u.id === 'emp1')!.teamMemberships = [];
    const chain = ids(await new HierarchyApprovalService(hierPrisma(users)).resolveApproverChainFor('emp1'));
    expect(chain).not.toContain('tl1');
    expect(chain[0]).toBe('mgr1');
  });

  it('the primary approver skips someone on leave today', async () => {
    const svc = new HierarchyApprovalService(hierarchyPrismaDouble(directory(), { heads: [{ departmentId: 'd1', managerId: 'mgr1' }], leaveToday: ['tl1'] }));
    expect((await svc.resolvePrimaryApproverFor('emp1'))?.id).toBe('mgr1');
  });
});

describe('HierarchyApprovalService.assertIsHierarchyApprover', () => {
  const ticket = { createdById: 'emp1', assignedToId: 'emp1' };

  it('blocks the self-worker from approving their own ticket', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    await expect(svc.assertIsHierarchyApprover({ id: 'emp1' }, ticket)).rejects.toThrow(ForbiddenException);
  });

  it('allows the resolved Team Lead', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    await expect(svc.assertIsHierarchyApprover({ id: 'tl1' }, ticket)).resolves.toBeUndefined();
  });

  it('blocks a same-department reviewer who is NOT in this worker’s chain', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    await expect(svc.assertIsHierarchyApprover({ id: 'tlX' }, ticket)).rejects.toThrow(ForbiddenException);
  });

  it('allows approval if the actor matches ticket.approverId even if not in standard chain', async () => {
    const svc = new HierarchyApprovalService(hierPrisma(directory()));
    // tlX is not normally allowed to approve emp1's ticket. But here we set approverId to tlX.
    const ticketWithApprover = { createdById: 'emp1', assignedToId: 'emp1', approverId: 'tlX' };
    await expect(svc.assertIsHierarchyApprover({ id: 'tlX' }, ticketWithApprover)).resolves.toBeUndefined();
  });

  it('fails clearly (BadRequest) when a non-worker tries but no approver can be resolved', async () => {
    // emp1 has no TL/manager and there are no admins → empty chain. A different user (emp2)
    // attempting the approval must hit the clear "no valid approver" failure.
    const noApprovers = [
      { id: 'emp1', name: 'Worker', employeeId: 'E1', isActive: true, role: { name: 'EMPLOYEE' } },
      { id: 'emp2', name: 'Peer', employeeId: 'E2', isActive: true, role: { name: 'EMPLOYEE' } },
    ];
    const svc = new HierarchyApprovalService(hierPrisma(noApprovers));
    await expect(svc.assertIsHierarchyApprover({ id: 'emp2' }, { createdById: 'emp1', assignedToId: 'emp1' }))
      .rejects.toThrow(/No valid hierarchy approver/);
  });
});

describe('TicketAccessService.assertCanTransitionTicket — self-assigned gate (API-bypass proof)', () => {
  function makeAccess(users = directory()) {
    const prisma: any = {
      ...hierPrisma(users),
      ticket: { findFirst: jest.fn(async () => ({ id: 't1' })), count: jest.fn(async () => 1) },
    };
    const policy = new AccessPolicyService(prisma);
    const hierarchy = new HierarchyApprovalService(prisma);
    return new TicketAccessService(prisma, policy, hierarchy);
  }
  const selfTicket = (over: any = {}) => ({ id: 't1', status: TicketStatus.REVIEW, type: 'TASK', createdById: 'emp1', assignedToId: 'emp1', departmentId: 'd1', assignees: [], ...over });
  const emp = { id: 'emp1', role: { name: 'EMPLOYEE' }, departmentId: 'd1' };
  const tl = { id: 'tl1', role: { name: 'TEAM_LEAD' }, departmentId: 'd1' };
  const tlX = { id: 'tlX', role: { name: 'TEAM_LEAD' }, departmentId: 'd1' };

  it('blocks self-worker REVIEW→DONE (covers PATCH /status bypass)', async () => {
    await expect(makeAccess().assertCanTransitionTicket(emp, selfTicket(), TicketStatus.DONE)).rejects.toThrow(ForbiddenException);
  });

  it('blocks self-worker REVIEW→IN_PROGRESS (worker cannot send back own)', async () => {
    await expect(makeAccess().assertCanTransitionTicket(emp, selfTicket(), TicketStatus.IN_PROGRESS)).rejects.toThrow(ForbiddenException);
  });

  it('allows self-worker OPEN→IN_PROGRESS (work progress)', async () => {
    await expect(makeAccess().assertCanTransitionTicket(emp, selfTicket({ status: TicketStatus.OPEN }), TicketStatus.IN_PROGRESS)).resolves.toBeUndefined();
  });

  it('allows self-worker IN_PROGRESS→REVIEW (submit)', async () => {
    await expect(makeAccess().assertCanTransitionTicket(emp, selfTicket({ status: TicketStatus.IN_PROGRESS }), TicketStatus.REVIEW)).resolves.toBeUndefined();
  });

  it('allows the resolved Team Lead to approve REVIEW→DONE', async () => {
    await expect(makeAccess().assertCanTransitionTicket(tl, selfTicket(), TicketStatus.DONE)).resolves.toBeUndefined();
  });

  it('blocks an in-scope-but-not-in-chain reviewer (random reviewer cannot approve)', async () => {
    await expect(makeAccess().assertCanTransitionTicket(tlX, selfTicket(), TicketStatus.DONE)).rejects.toThrow(ForbiddenException);
  });

  it('allows TEAM_LEAD to self-complete their OWN self-assigned TASK (higher role bypass)', async () => {
    const tlTicket = selfTicket({ createdById: 'tl1', assignedToId: 'tl1', type: 'TASK' });
    const localTl = { id: 'tl1', role: { name: 'TEAM_LEAD' }, departmentId: 'd1' };
    await expect(makeAccess().assertCanTransitionTicket(localTl, tlTicket, TicketStatus.DONE)).resolves.toBeUndefined();
  });

  it('allows MANAGER to self-complete their OWN self-assigned TASK (higher role bypass)', async () => {
    const mgrTicket = selfTicket({ createdById: 'mgr1', assignedToId: 'mgr1', type: 'TASK' });
    const mgr = { id: 'mgr1', role: { name: 'MANAGER' }, departmentId: 'd1' };
    await expect(makeAccess().assertCanTransitionTicket(mgr, mgrTicket, TicketStatus.DONE)).resolves.toBeUndefined();
  });

  it('allows ADMIN to self-complete their OWN self-assigned TASK (higher role bypass)', async () => {
    const adminTicket = selfTicket({ createdById: 'admin1', assignedToId: 'admin1', type: 'TASK' });
    const admin = { id: 'admin1', role: { name: 'ADMIN' } };
    await expect(makeAccess().assertCanTransitionTicket(admin, adminTicket, TicketStatus.DONE)).resolves.toBeUndefined();
  });

  it('allows SUPER_ADMIN to self-complete their OWN self-assigned TASK (higher role bypass)', async () => {
    const superTicket = selfTicket({ createdById: 'super1', assignedToId: 'super1', type: 'TASK' });
    const superAdmin = { id: 'super1', role: { name: 'SUPER_ADMIN' } };
    await expect(makeAccess().assertCanTransitionTicket(superAdmin, superTicket, TicketStatus.DONE)).resolves.toBeUndefined();
  });

  it('blocks EMPLOYEE from self-completing their OWN self-assigned TASK', async () => {
    const empTicket = selfTicket({ createdById: 'emp1', assignedToId: 'emp1', type: 'TASK' });
    await expect(makeAccess().assertCanTransitionTicket(emp, empTicket, TicketStatus.DONE)).rejects.toThrow(ForbiddenException);
  });

  it('blocks INTERN from self-completing their OWN self-assigned TASK', async () => {
    const internTicket = selfTicket({ createdById: 'intern1', assignedToId: 'intern1', type: 'TASK' });
    const intern = { id: 'intern1', role: { name: 'INTERN' }, departmentId: 'd1' };
    await expect(makeAccess().assertCanTransitionTicket(intern, internTicket, TicketStatus.DONE)).rejects.toThrow(ForbiddenException);
  });

  it('allows the resolved Team Lead to approve REVIEW→DONE for an Intern self-assigned TASK', async () => {
    const internUsers = [
      ...directory(),
      { id: 'intern1', name: 'Intern One', employeeId: 'I1', teamLeadName: 'TL1', reportingManager: 'M1', isActive: true, departmentId: 'd1', role: { name: 'INTERN' }, teamMemberships: [{ team: { teamLeadId: 'tl1' } }] },
    ];
    const internTicket = selfTicket({ createdById: 'intern1', assignedToId: 'intern1' });
    await expect(makeAccess(internUsers).assertCanTransitionTicket(tl, internTicket, TicketStatus.DONE)).resolves.toBeUndefined();
  });

  it('blocks MANAGER from self-completing if the ticket is NOT a TASK (e.g. QUERY)', async () => {
    const mgrQueryTicket = selfTicket({ createdById: 'mgr1', assignedToId: 'mgr1', type: 'QUERY' });
    const mgr = { id: 'mgr1', role: { name: 'MANAGER' }, departmentId: 'd1' };
    await expect(makeAccess().assertCanTransitionTicket(mgr, mgrQueryTicket, TicketStatus.DONE)).rejects.toThrow(ForbiddenException);
  });

  it('leaves NON-self tickets on the existing scoped-reviewer path (unchanged)', async () => {
    const nonSelf = selfTicket({ createdById: 'mgr1', assignedToId: 'emp1' }); // creator !== assignee
    await expect(makeAccess().assertCanTransitionTicket(tl, nonSelf, TicketStatus.DONE)).resolves.toBeUndefined();
  });

  // ── Senior-assigned (non-self) worker-cannot-close gate ─────────────────────

  it('blocks TL from REVIEW→DONE when Manager assigned the task to TL (worker cannot self-close)', async () => {
    // mgr1 created + assigned to tl1 → not self-assigned, but tl1 is the worker
    const mgrAssignedToTl = selfTicket({ createdById: 'mgr1', assignedToId: 'tl1' });
    const mgr = { id: 'mgr1', role: { name: 'MANAGER' }, departmentId: 'd1' };
    await expect(makeAccess().assertCanTransitionTicket(tl, mgrAssignedToTl, TicketStatus.DONE)).rejects.toThrow(ForbiddenException);
  });

  it('blocks TL from REVIEW→IN_PROGRESS (send-back) when Manager assigned the task to TL', async () => {
    const mgrAssignedToTl = selfTicket({ createdById: 'mgr1', assignedToId: 'tl1' });
    await expect(makeAccess().assertCanTransitionTicket(tl, mgrAssignedToTl, TicketStatus.IN_PROGRESS)).rejects.toThrow(ForbiddenException);
  });

  it('allows Manager to REVIEW→DONE on a task they assigned to TL (assigner can close)', async () => {
    const mgrAssignedToTl = selfTicket({ createdById: 'mgr1', assignedToId: 'tl1' });
    const mgr = { id: 'mgr1', role: { name: 'MANAGER' }, departmentId: 'd1' };
    await expect(makeAccess().assertCanTransitionTicket(mgr, mgrAssignedToTl, TicketStatus.DONE)).resolves.toBeUndefined();
  });
});

describe('TicketAccessService.viewerCanApprove — non-self assignee gate', () => {
  function makeAccess(users = directory()) {
    const prisma: any = {
      ...hierPrisma(users),
      ticket: { findFirst: jest.fn(async () => ({ id: 't1' })), count: jest.fn(async () => 1) },
    };
    const policy = new AccessPolicyService(prisma);
    const hierarchy = new HierarchyApprovalService(prisma);
    return new TicketAccessService(prisma, policy, hierarchy);
  }
  const reviewTicket = (over: any = {}) => ({
    id: 't1', status: TicketStatus.REVIEW, type: 'TASK',
    createdById: 'mgr1', assignedToId: 'tl1', departmentId: 'd1', assignees: [], ...over,
  });

  it('returns false for TL who is the assignee (worker) on a Manager-assigned REVIEW ticket', async () => {
    const tl = { id: 'tl1', role: { name: 'TEAM_LEAD' }, departmentId: 'd1' };
    const result = await makeAccess().viewerCanApprove(tl, reviewTicket());
    expect(result).toBe(false);
  });

  it('returns true for Manager (scoped, non-assignee) on a ticket they assigned to TL', async () => {
    const mgr = { id: 'mgr1', role: { name: 'MANAGER' }, departmentId: 'd1' };
    const result = await makeAccess().viewerCanApprove(mgr, reviewTicket());
    expect(result).toBe(true);
  });

  it('returns false for TL who is a secondary assignee on a Manager-assigned REVIEW ticket', async () => {
    const tl = { id: 'tl1', role: { name: 'TEAM_LEAD' }, departmentId: 'd1' };
    // tl1 appears in assignees array but not as assignedToId
    const ticket = reviewTicket({ assignedToId: 'emp1', assignees: [{ userId: 'tl1' }] });
    const result = await makeAccess().viewerCanApprove(tl, ticket);
    expect(result).toBe(false);
  });
});

// Regression coverage for fix/query-approval-scope: QUERY approval must be
// gated strictly on the creator, matching TicketsService.approve()/reject()
// exactly — never the generic scoped-reviewer/hierarchy path TASK uses.
describe('TicketAccessService.viewerCanApprove — QUERY creator-only gate', () => {
  function makeAccess(users = directory()) {
    const prisma: any = {
      ...hierPrisma(users),
      ticket: { findFirst: jest.fn(async () => ({ id: 't1' })), count: jest.fn(async () => 1) },
    };
    const policy = new AccessPolicyService(prisma);
    const hierarchy = new HierarchyApprovalService(prisma);
    return new TicketAccessService(prisma, policy, hierarchy);
  }
  // Cross-department QUERY: created by emp1 (d1), routed to and answered by
  // someone outside emp1's own management chain — assignedToId deliberately
  // set to a user not otherwise related to d1's hierarchy.
  const queryTicket = (over: any = {}) => ({
    id: 't1', status: TicketStatus.REVIEW, type: 'QUERY',
    createdById: 'emp1', assignedToId: 'tlX', departmentId: 'd1', assignees: [], ...over,
  });

  it('returns true for the actual creator, even a plain EMPLOYEE', async () => {
    const creator = { id: 'emp1', role: { name: 'EMPLOYEE' }, departmentId: 'd1' };
    const result = await makeAccess().viewerCanApprove(creator, queryTicket());
    expect(result).toBe(true);
  });

  it('returns false for a Manager who manages the creator\'s department but did not create it', async () => {
    // mgr1 manages d1 (emp1's department) — under the old generic scoped-reviewer
    // rule this would incorrectly return true via buildScopeWhere's createdBy match.
    const mgr = { id: 'mgr1', role: { name: 'MANAGER' }, departmentId: 'd1' };
    const result = await makeAccess().viewerCanApprove(mgr, queryTicket());
    expect(result).toBe(false);
  });

  it('returns false for the assignee who answered the query', async () => {
    const assignee = { id: 'tlX', role: { name: 'TEAM_LEAD' }, departmentId: 'd1' };
    const result = await makeAccess().viewerCanApprove(assignee, queryTicket());
    expect(result).toBe(false);
  });

  it('returns false for Admin — QUERY has no admin-override path, unlike TASK', async () => {
    const admin = { id: 'admin1', role: { name: 'ADMIN' } };
    const result = await makeAccess().viewerCanApprove(admin, queryTicket());
    expect(result).toBe(false);
  });
});

describe('TicketsService.approve — rating suppression for self-assigned', () => {
  function makeService(selfAssigned: boolean) {
    let captured: any = null;
    const prisma: any = {
      comment: { create: jest.fn().mockResolvedValue({}) },
      user: { findUnique: jest.fn().mockResolvedValue({ currentStatus: 'ACTIVE' }) },
      // A decision locks the cycle's evidence.
      attachment: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    prisma.$transaction = jest.fn((fn: any) => fn(prisma));
    // The ticket row lock in a ticket change re-reads status and owner (Phase 3).
    prisma.$queryRaw = jest.fn(async () => [ticket]);
    const ticket = { id: 't1', ticketId: 'TKT-001', status: TicketStatus.REVIEW, createdById: 'emp1', assignedToId: 'emp1', assignees: [] };
    // Phase 4: review authority is re-checked against the locked ticket.
    prisma.ticket = { findUnique: jest.fn(async () => ticket) };
    const ticketAccess = {
      findAccessibleTicket: jest.fn().mockResolvedValue(ticket),
      viewerCanApprove: jest.fn().mockResolvedValue(true),
      assertCanTransitionTicket: jest.fn().mockResolvedValue(undefined),
      isSelfAssigned: jest.fn().mockReturnValue(selfAssigned),
    };
    const ticketLedger = {
      endReviewCycle: jest.fn(async (args: any) => { captured = args; return { id: 'cycle-1', decision: args.decision }; }),
      startReviewCycle: jest.fn().mockResolvedValue({ id: 'cycle-1' }),
      // Phase 4: a decision stops any running reviewer clock first.
      endActiveLogsForTicket: jest.fn().mockResolvedValue({ count: 0, logIds: [], userIds: [] }),
      findOpenReviewCycle: jest.fn().mockResolvedValue(null),
      resumeAfterReview: jest.fn().mockResolvedValue({ outcome: 'NOTHING_TO_DO' }),
      // A review decision needs the decider's running review (they started it).
      findActiveReviewerLog: jest.fn().mockResolvedValue({ id: 'review-log-1', ownerType: 'REVIEWER' }),
    };
    const service = new TicketsService(
      prisma,
      { emitTicketStatusChanged: jest.fn(), emitTicketCreated: jest.fn() } as any,
      { sendNotification: jest.fn().mockResolvedValue(null) } as any,
      { get: jest.fn() } as any,
      { emit: jest.fn() } as any,
      { log: jest.fn().mockReturnValue({ catch: jest.fn() }) } as any,
      ticketAccess as any,
      { resolveTaskCreationApprover: jest.fn() } as any, // hierarchyApprovalService
      { decorateTicket: jest.fn((t: any) => Promise.resolve(t)) } as any,
      ticketLedger as any,
      {} as any,
      { assertActiveWorkdayLocked: jest.fn().mockResolvedValue({ sessionId: 'ws-1', status: 'WORKING' }) } as any, // activeWorkdayPolicy
      { now: () => new Date() } as any, // tva
    );
    // Don't run the real status-update machinery — approve() only needs it to resolve.
    // approve() now prepares and commits the DONE transition inside its own
    // transaction (Phase 2D2), so those two halves are what gets stubbed.
    jest.spyOn(service as any, 'prepareUpdate').mockResolvedValue({});
    jest.spyOn(service as any, 'commitUpdate').mockResolvedValue({ id: 't1', status: TicketStatus.DONE });
    jest.spyOn(service as any, 'addSla').mockImplementation(async (t: any) => t);
    return { service, getCaptured: () => captured };
  }

  const ratings = { taskEfficiencyRating: 5, employeePerformanceRating: 4, employeeAttitudeRating: 3, ratingComment: 'good' };

  it('stores NO star ratings for a self-assigned ticket (comment kept)', async () => {
    const { service, getCaptured } = makeService(true);
    await service.approve('t1', 'tl1', { id: 'tl1', role: { name: 'TEAM_LEAD' } }, ratings);
    const c = getCaptured();
    expect(c.decision).toBe('APPROVED');
    expect(c.taskEfficiencyRating).toBeNull();
    expect(c.employeePerformanceRating).toBeNull();
    expect(c.employeeAttitudeRating).toBeNull();
    expect(c.ratingComment).toBe('good'); // comment-only approval is preserved
  });

  it('stores full ratings for a NON-self ticket reviewed by hierarchy', async () => {
    const { service, getCaptured } = makeService(false);
    await service.approve('t1', 'tl1', { id: 'tl1', role: { name: 'TEAM_LEAD' } }, ratings);
    const c = getCaptured();
    expect(c.taskEfficiencyRating).toBe(5);
    expect(c.employeePerformanceRating).toBe(4);
    expect(c.employeeAttitudeRating).toBe(3);
  });
});
