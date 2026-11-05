import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ownershipRequestScopeWhere } from '../../src/common/services/sales-access.service';
import { admin, crmUser, leadRow } from '../helpers/sales-crm-wp09-fixtures';
import { buildOwnership, requestRow } from '../helpers/sales-crm-wp11-fixtures';

const owner = crmUser('u1');
const mgr1 = crmUser('mgr1', { role: 'MANAGER' });
const mgr2 = crmUser('mgr2', { role: 'MANAGER' });
const code = (error: any) => error.getResponse().code;
const twoApprovals = [
  { id: 'ap1', requestId: 'r1', approverId: 'mgr1', departmentId: 'd1', decision: 'PENDING', comment: null },
  { id: 'ap2', requestId: 'r1', approverId: 'mgr2', departmentId: 'd2', decision: 'PENDING', comment: null },
];

describe('WP-11 ownership: request creation (route 7)', () => {
  const dto = { newOwnerId: 'u2', reason: '  Moving accounts  ' };

  it('creates a PENDING request with one approval per affected department, an activity and an audit-only event', async () => {
    const ctx = buildOwnership();
    const result: any = await ctx.service.create('l1', dto, owner);
    expect(ctx.resolver.resolve).toHaveBeenCalledWith(['d1'], ['u1', 'u2']); // requester/owner and proposed owner are excluded
    const data = ctx.tx.salesCrmOwnershipTransferRequest.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ leadId: 'l1', requestedById: 'u1', fromOwnerId: 'u1', toOwnerId: 'u2', reason: 'Moving accounts', crossDepartment: false });
    expect(data.approvals.create).toEqual([{ departmentId: 'd1', approverId: 'mgr1' }]);
    expect(ctx.tx.leadActivity.create.mock.calls[0][0].data).toMatchObject({ activityType: 'Ownership Transfer Requested', comment: 'Moving accounts', createdById: 'u1' });
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'lead.owner_transfer_requested', aggregateId: 'l1', actorId: 'u1' });
    expect(ctx.order).toEqual(['tx:begin', 'lock:lead', 'request.create', 'lead.updateMany', 'activity', 'event:lead.owner_transfer_requested', 'tx:commit']);
    expect(result.status).toBe('PENDING');
    expect(result).not.toHaveProperty('legacyId');
  });

  it('adds a second approval and sets crossDepartment when the proposed owner is in another department', async () => {
    const ctx = buildOwnership({ target: { id: 'u2', isActive: true, departmentId: 'd2' } });
    await ctx.service.create('l1', dto, owner);
    expect(ctx.resolver.resolve).toHaveBeenCalledWith(['d1', 'd2'], ['u1', 'u2']);
    const data = ctx.tx.salesCrmOwnershipTransferRequest.create.mock.calls[0][0].data;
    expect(data.crossDepartment).toBe(true);
    expect(data.approvals.create).toHaveLength(2);
  });

  it('only the current owner may ask: Admin who is not the owner, a colleague and a former owner all get 403', async () => {
    await expect(buildOwnership().service.create('l1', dto, admin())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(buildOwnership().service.create('l1', dto, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
    const ctx = buildOwnership();
    await expect(ctx.service.create('l1', dto, crmUser('u9'))).rejects.toThrow('Only the current owner');
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('reads the lead with the read intent: hidden or archived is 404, never a 403', async () => {
    const ctx = buildOwnership();
    ctx.access.findAccessibleLead.mockRejectedValueOnce(new NotFoundException('Lead not found'));
    await expect(ctx.service.create('l1', dto, owner)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.access.findAccessibleLead).toHaveBeenCalledWith('l1', owner, expect.anything(), 'read');
  });

  it('rejects the same owner, an inactive or missing proposed owner, and owners without a department', async () => {
    await expect(buildOwnership().service.create('l1', { ...dto, newOwnerId: 'u1' }, owner)).rejects.toThrow('already owns');
    await expect(buildOwnership({ target: { id: 'u2', isActive: false, departmentId: 'd1' } }).service.create('l1', dto, owner)).rejects.toThrow('not active');
    await expect(buildOwnership({ target: null }).service.create('l1', dto, owner)).rejects.toThrow('not active');
    await expect(buildOwnership({ target: { id: 'u2', isActive: true, departmentId: null } }).service.create('l1', dto, owner)).rejects.toThrow('belong to a department');
    await expect(buildOwnership({ lead: leadRow({ owner: { id: 'u1', departmentId: null } }) }).service.create('l1', dto, owner)).rejects.toThrow('belong to a department');
  });

  it('400 SALES_CRM_NO_ELIGIBLE_APPROVER and no transaction at all when a department has nobody eligible', async () => {
    const resolveError = new BadRequestException({ code: 'SALES_CRM_NO_ELIGIBLE_APPROVER', message: 'no approver' });
    const ctx = buildOwnership({ resolveError });
    const error: any = await ctx.service.create('l1', dto, owner).catch((e) => e);
    expect(error.getStatus()).toBe(400);
    expect(code(error)).toBe('SALES_CRM_NO_ELIGIBLE_APPROVER');
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.tx.salesCrmOwnershipTransferRequest.create).not.toHaveBeenCalled();
    expect(ctx.events.record).not.toHaveBeenCalled();
  });

  it('409 SALES_CRM_OWNERSHIP_REQUEST_PENDING when the lead already has a pending request, and nothing is written', async () => {
    const ctx = buildOwnership({ pending: { id: 'r0' } });
    const error: any = await ctx.service.create('l1', dto, owner).catch((e) => e);
    expect(error.getStatus()).toBe(409);
    expect(code(error)).toBe('SALES_CRM_OWNERSHIP_REQUEST_PENDING');
    expect(ctx.tx.salesCrmOwnershipTransferRequest.create).not.toHaveBeenCalled();
    expect(ctx.tx.leadActivity.create).not.toHaveBeenCalled();
    expect(ctx.events.record).not.toHaveBeenCalled();
  });

  it('under the lock: an archived lead is 404 and a lead that changed owner meanwhile is 409 SALES_CRM_OWNERSHIP_STALE', async () => {
    const archived = buildOwnership({ locks: { lead: { id: 'l1', ownerId: 'u1', deletedAt: new Date() } } });
    await expect(archived.service.create('l1', dto, owner)).rejects.toBeInstanceOf(NotFoundException);
    const moved = buildOwnership({ locks: { lead: { id: 'l1', ownerId: 'u7', deletedAt: null } } });
    const error: any = await moved.service.create('l1', dto, owner).catch((e) => e);
    expect(code(error)).toBe('SALES_CRM_OWNERSHIP_STALE');
    expect(moved.tx.salesCrmOwnershipTransferRequest.create).not.toHaveBeenCalled();
  });

  it('re-checks the proposed owner inside the transaction', async () => {
    const ctx = buildOwnership();
    ctx.tx.user.findUnique.mockResolvedValueOnce({ isActive: false });
    await expect(ctx.service.create('l1', dto, owner)).rejects.toThrow('not active');
    expect(ctx.tx.salesCrmOwnershipTransferRequest.create).not.toHaveBeenCalled();
  });
});

describe('WP-11 ownership: request list (route 8)', () => {
  it('scopes a normal user to their own requests and an Admin to all, and applies the filters', async () => {
    const ctx = buildOwnership();
    await ctx.service.list({ status: 'PENDING', leadId: 'l1' }, mgr1);
    const where = ctx.prisma.salesCrmOwnershipTransferRequest.findMany.mock.calls[0][0].where;
    expect(where).toEqual({ AND: [ownershipRequestScopeWhere('mgr1', false), { status: 'PENDING' }, { leadId: 'l1' }] });
    const all = buildOwnership();
    await all.service.list({}, admin());
    expect(all.prisma.salesCrmOwnershipTransferRequest.findMany.mock.calls[0][0].where).toEqual({ AND: [{}] });
  });
  it('covers requester, current owner, proposed owner and assigned approver and nobody else', () => {
    expect(ownershipRequestScopeWhere('x', false)).toEqual({ OR: [{ requestedById: 'x' }, { fromOwnerId: 'x' }, { toOwnerId: 'x' }, { approvals: { some: { approverId: 'x' } } }] });
    expect(ownershipRequestScopeWhere('x', true)).toEqual({});
  });
  it('flags a request whose lead was archived and strips migration columns', async () => {
    const seen = requestRow({ legacyId: 'L1', migrationBatchId: 'b', lead: { id: 'l1', company: 'Acme', leadStage: 'Cold', deletedAt: new Date() } });
    const ctx = buildOwnership({ seen });
    const [view]: any[] = await ctx.service.list({}, owner);
    expect(view.leadArchived).toBe(true);
    expect(view).not.toHaveProperty('legacyId');
    expect(view).not.toHaveProperty('migrationBatchId');
    expect(view.lead).toEqual({ id: 'l1', company: 'Acme', leadStage: 'Cold' });
  });
});

describe('WP-11 ownership: decisions (routes 9 and 10)', () => {
  it('404 when the request is not visible to the caller', async () => {
    await expect(buildOwnership({ seen: null }).service.approve('r1', {}, mgr1)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('403 for someone who can see the request but is not an assigned approver (requester, owners)', async () => {
    const ctx = buildOwnership();
    await expect(ctx.service.approve('r1', {}, owner)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(ctx.service.reject('r1', {}, crmUser('u2'))).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('400 SALES_CRM_OWNERSHIP_INVALID_TRANSITION for a closed request or an approval already decided', async () => {
    const closed: any = await buildOwnership({ seen: requestRow({ status: 'APPROVED' }) }).service.approve('r1', {}, mgr1).catch((e) => e);
    expect(closed.getStatus()).toBe(400);
    expect(code(closed)).toBe('SALES_CRM_OWNERSHIP_INVALID_TRANSITION');
    const decided = requestRow({ approvals: [{ id: 'ap1', approverId: 'mgr1', departmentId: 'd1', decision: 'APPROVED' }] });
    const again: any = await buildOwnership({ seen: decided }).service.approve('r1', {}, mgr1).catch((e) => e);
    expect(again.getStatus()).toBe(400);
    expect(again.message).toContain('already been decided');
  });

  describe('approve', () => {
    it('final approval: locks the request, then the lead, changes the owner once, records history/grant/activity and closes the request', async () => {
      const ctx = buildOwnership();
      const result: any = await ctx.service.approve('r1', { comment: ' ok ' }, mgr1);
      expect(ctx.order).toEqual(['tx:begin', 'lock:request', 'approval.updateMany', 'lock:lead', 'lead.updateMany', 'recorder', 'lead.updateMany', 'request.close', 'event:lead.owner_changed', 'tx:commit']);
      expect(ctx.tx.salesCrmOwnershipTransferApproval.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: { in: ['ap1'] }, decision: 'PENDING' }, data: { decision: 'APPROVED', comment: 'ok' } });
      expect(ctx.tx.lead.updateMany.mock.calls[0][0]).toEqual({ where: { id: 'l1', ownerId: 'u1', deletedAt: null }, data: { ownerId: 'u2', departmentId: 'd1' } });
      expect(ctx.recorder.record.mock.calls[0][1]).toMatchObject({ leadId: 'l1', fromOwnerId: 'u1', toOwnerId: 'u2', actorId: 'mgr1', reason: 'Moving accounts', transferRequestId: 'r1' });
      expect(ctx.tx.salesCrmOwnershipTransferRequest.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'r1', status: 'PENDING' }, data: { status: 'APPROVED' } });
      expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'lead.owner_changed', metadata: { transferRequestId: 'r1', fromOwnerId: 'u1', toOwnerId: 'u2', override: false } });
      expect(ctx.events.record).toHaveBeenCalledTimes(1);
      expect(ctx.eventLogger.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'LEAD_OWNER_CHANGED', fromState: 'u1', toState: 'u2' }));
      expect(result.approvals).toBeDefined();
    });

    it('first of two approvals only records the partial approval: no owner change, no history', async () => {
      const seen = requestRow({ approvals: twoApprovals, crossDepartment: true });
      const ctx = buildOwnership({ seen, remaining: 1 });
      await ctx.service.approve('r1', {}, mgr1);
      expect(ctx.order).toEqual(['tx:begin', 'lock:request', 'approval.updateMany', 'event:lead.owner_transfer_partially_approved', 'tx:commit']);
      expect(ctx.recorder.record).not.toHaveBeenCalled();
      expect(ctx.tx.lead.updateMany).not.toHaveBeenCalled();
      expect(ctx.tx.salesCrmOwnershipTransferRequest.updateMany).not.toHaveBeenCalled();
    });

    it('the second approver, seeing the first approval under the lock, completes the request', async () => {
      const seen = requestRow({ approvals: twoApprovals });
      const ctx = buildOwnership({ seen, remaining: 0 });
      await ctx.service.approve('r1', {}, mgr2);
      expect(ctx.tx.salesCrmOwnershipTransferApproval.updateMany.mock.calls[0][0].where.id.in).toEqual(['ap2']);
      expect(ctx.recorder.record).toHaveBeenCalledTimes(1);
    });
  });

  describe('reject', () => {
    it('closes the request as REJECTED without touching the lead, history or grant', async () => {
      const ctx = buildOwnership();
      await ctx.service.reject('r1', { comment: 'no' }, mgr1);
      expect(ctx.order).toEqual(['tx:begin', 'lock:request', 'approval.updateMany', 'request.close', 'event:lead.owner_transfer_rejected', 'tx:commit']);
      expect(ctx.tx.salesCrmOwnershipTransferRequest.updateMany.mock.calls[0][0].data.status).toBe('REJECTED');
      expect(ctx.recorder.record).not.toHaveBeenCalled();
      expect(ctx.tx.lead.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('stale decisions (409, nothing changes)', () => {
    const staleCases: Array<[string, any]> = [
      ['the lead owner changed since the request', { locks: { lead: { id: 'l1', ownerId: 'u7', deletedAt: null } } }],
      ['the lead was archived', { locks: { lead: { id: 'l1', ownerId: 'u1', deletedAt: new Date() } } }],
      ['the lead no longer exists', { locks: { lead: null } }],
      ['the proposed owner is inactive', { toOwner: { id: 'u2', isActive: false, departmentId: 'd1' } }],
      ['the proposed owner no longer exists', { toOwner: null }],
      ['the guarded owner update misses', { moveCount: 0 }],
      ['the request has no proposed owner (migrated)', { seen: requestRow({ toOwnerId: null }) }],
    ];
    it.each(staleCases)('%s', async (_name, opts) => {
      const ctx = buildOwnership(opts);
      const error: any = await ctx.service.approve('r1', {}, mgr1).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(code(error)).toBe('SALES_CRM_OWNERSHIP_STALE');
      expect(ctx.recorder.record).not.toHaveBeenCalled();
      expect(ctx.tx.salesCrmOwnershipTransferRequest.updateMany).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
      expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
      expect(ctx.order).not.toContain('tx:commit'); // the transaction threw, so Postgres rolls the approval row back too
    });
  });

  describe('lost races (409 SALES_CRM_OWNERSHIP_REQUEST_CONFLICT)', () => {
    it('the request was decided between the first read and the lock', async () => {
      const ctx = buildOwnership({ locks: { request: { id: 'r1', leadId: 'l1', status: 'REJECTED' } } });
      const error: any = await ctx.service.approve('r1', {}, mgr1).catch((e) => e);
      expect(error.getStatus()).toBe(409);
      expect(code(error)).toBe('SALES_CRM_OWNERSHIP_REQUEST_CONFLICT');
      expect(ctx.tx.salesCrmOwnershipTransferApproval.updateMany).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
    });
    it('the approval row was decided by someone else (guarded update touched fewer rows)', async () => {
      const ctx = buildOwnership();
      ctx.tx.salesCrmOwnershipTransferApproval.updateMany.mockResolvedValueOnce({ count: 0 });
      const error: any = await ctx.service.reject('r1', {}, mgr1).catch((e) => e);
      expect(code(error)).toBe('SALES_CRM_OWNERSHIP_REQUEST_CONFLICT');
      expect(ctx.tx.salesCrmOwnershipTransferRequest.updateMany).not.toHaveBeenCalled();
    });
    it('the guarded status update finds the request no longer PENDING', async () => {
      const ctx = buildOwnership();
      ctx.tx.salesCrmOwnershipTransferRequest.updateMany.mockResolvedValueOnce({ count: 0 });
      const error: any = await ctx.service.reject('r1', {}, mgr1).catch((e) => e);
      expect(code(error)).toBe('SALES_CRM_OWNERSHIP_REQUEST_CONFLICT');
    });
  });

  describe('separation of duties: nobody decides their own transfer', () => {
    const selfCode = 'SALES_CRM_OWNERSHIP_SELF_APPROVAL';
    const expectRefused = async (ctx: any, action: 'approve' | 'reject', actor: any) => {
      const error: any = await ctx.service[action]('r1', {}, actor).catch((e: any) => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(code(error)).toBe(selfCode);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled(); // no approval, request, lead, history, grant, activity, event or audit write
      expect(ctx.recorder.record).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
    };
    it('a Manager who owns the lead cannot approve or reject their own request, even if an approval row names them', async () => {
      const seen = requestRow({ requestedById: 'mgr1', fromOwnerId: 'mgr1', approvals: [{ id: 'ap1', approverId: 'mgr1', departmentId: 'd1', decision: 'PENDING' }] });
      await expectRefused(buildOwnership({ seen }), 'approve', mgr1);
      await expectRefused(buildOwnership({ seen }), 'reject', mgr1);
    });
    it('the proposed owner cannot approve or reject the request that assigns the lead to them', async () => {
      const seen = requestRow({ toOwnerId: 'mgr1', approvals: [{ id: 'ap1', approverId: 'mgr1', departmentId: 'd1', decision: 'PENDING' }] });
      await expectRefused(buildOwnership({ seen }), 'approve', mgr1);
      await expectRefused(buildOwnership({ seen }), 'reject', mgr1);
    });
    it('the requester is refused even when they are no longer the current owner', async () => {
      await expectRefused(buildOwnership({ seen: requestRow({ requestedById: 'mgr1', fromOwnerId: 'u1' }) }), 'approve', mgr1);
    });
    it('an Admin or Super Admin who is the requester or the proposed owner cannot self-override', async () => {
      for (const actor of [admin('admin'), crmUser('sa', { role: 'SUPER_ADMIN' })]) {
        await expectRefused(buildOwnership({ seen: requestRow({ requestedById: actor.id, fromOwnerId: actor.id, approvals: twoApprovals }) }), 'approve', actor);
        await expectRefused(buildOwnership({ seen: requestRow({ toOwnerId: actor.id, approvals: twoApprovals }) }), 'reject', actor);
      }
    });
    it('an unrelated Admin or Super Admin can still override, and it is audited as an override', async () => {
      for (const actor of [admin('admin'), crmUser('sa', { role: 'SUPER_ADMIN' })]) {
        const ctx = buildOwnership({ seen: requestRow({ approvals: twoApprovals }), remaining: 0 });
        await ctx.service.approve('r1', {}, actor);
        expect(ctx.events.record.mock.calls[0][1].metadata).toMatchObject({ override: true });
        expect(ctx.recorder.record).toHaveBeenCalledTimes(1);
      }
    });
    it('request creation excludes the owner and the proposed owner from approver resolution, and writes nothing when none remains', async () => {
      const resolveError = new BadRequestException({ code: 'SALES_CRM_NO_ELIGIBLE_APPROVER', message: 'none' });
      const ctx = buildOwnership({ resolveError });
      await expect(ctx.service.create('l1', { newOwnerId: 'u2', reason: 'x' }, owner)).rejects.toBeInstanceOf(BadRequestException);
      expect(ctx.resolver.resolve).toHaveBeenCalledWith(['d1'], ['u1', 'u2']);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.salesCrmOwnershipTransferRequest.create).not.toHaveBeenCalled();
      expect(ctx.tx.leadActivity.create).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
    });
  });

  describe('Admin / Super Admin override (D11-4)', () => {
    it('Admin who is not an assigned approver decides every pending approval and the audit marks it as an override', async () => {
      const seen = requestRow({ approvals: twoApprovals, crossDepartment: true });
      const ctx = buildOwnership({ seen, remaining: 0 });
      await ctx.service.approve('r1', { comment: 'urgent' }, admin());
      expect(ctx.tx.salesCrmOwnershipTransferApproval.updateMany.mock.calls[0][0].where.id.in).toEqual(['ap1', 'ap2']);
      expect(ctx.recorder.record.mock.calls[0][1]).toMatchObject({ actorId: 'admin', transferRequestId: 'r1' });
      expect(ctx.events.record.mock.calls[0][1].metadata).toMatchObject({ override: true, originalApproverIds: ['mgr1', 'mgr2'] });
    });
    it('Admin rejecting an unassigned request rejects all pending approvals and records the override', async () => {
      const seen = requestRow({ approvals: twoApprovals });
      const ctx = buildOwnership({ seen });
      await ctx.service.reject('r1', {}, admin());
      expect(ctx.tx.salesCrmOwnershipTransferApproval.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: { in: ['ap1', 'ap2'] } }, data: { decision: 'REJECTED' } });
      expect(ctx.events.record.mock.calls[0][1].metadata).toMatchObject({ override: true });
    });
    it('Admin who is the assigned approver decides only their own approval, not as an override', async () => {
      const seen = requestRow({ approvals: [{ id: 'ap1', approverId: 'admin', departmentId: 'd1', decision: 'PENDING' }, twoApprovals[1]] });
      const ctx = buildOwnership({ seen, remaining: 1 });
      await ctx.service.approve('r1', {}, admin());
      expect(ctx.tx.salesCrmOwnershipTransferApproval.updateMany.mock.calls[0][0].where.id.in).toEqual(['ap1']);
      expect(ctx.events.record.mock.calls[0][1].metadata).toMatchObject({ override: false });
    });
    it('a closed request cannot be overridden either', async () => {
      await expect(buildOwnership({ seen: requestRow({ status: 'REJECTED' }) }).service.approve('r1', {}, admin())).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
