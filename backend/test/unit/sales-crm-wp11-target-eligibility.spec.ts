import { BadRequestException, ConflictException } from '@nestjs/common';
import { crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { buildOwnership, requestRow } from '../helpers/sales-crm-wp11-fixtures';

const owner = crmUser('u1');
const mgr1 = crmUser('mgr1', { role: 'MANAGER' });
const dto = { newOwnerId: 'u2', reason: 'Moving accounts' };
const code = (error: any) => error.getResponse().code;

describe('WP-11 ownership transfer: the proposed owner must be eligible to own leads', () => {
  describe('request creation', () => {
    it('asks the eligibility service about the proposed owner and writes the request when eligible', async () => {
      const ctx = buildOwnership();
      await ctx.service.create('l1', dto, owner);
      expect(ctx.eligibility.assertEligible).toHaveBeenCalledWith('u2', 'New owner');
      expect(ctx.tx.salesCrmOwnershipTransferRequest.create).toHaveBeenCalledTimes(1);
    });

    it('an ineligible target is 400 SALES_CRM_OWNER_NOT_ELIGIBLE and nothing is written (no request, activity, audit)', async () => {
      const ctx = buildOwnership({ eligible: false });
      const error: any = await ctx.service.create('l1', dto, owner).catch((e) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect(code(error)).toBe('SALES_CRM_OWNER_NOT_ELIGIBLE');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.salesCrmOwnershipTransferRequest.create).not.toHaveBeenCalled();
      expect(ctx.tx.leadActivity.create).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
    });

    it('an ineligible target is refused before the approver resolver is consulted', async () => {
      const ctx = buildOwnership({ eligible: false });
      await ctx.service.create('l1', dto, owner).catch(() => undefined);
      expect(ctx.resolver.resolve).not.toHaveBeenCalled();
    });

    it('access revoked between the first check and the lock is refused inside the transaction, with no write', async () => {
      let calls = 0;
      const ctx = buildOwnership({ eligible: () => ++calls < 2 });
      const error: any = await ctx.service.create('l1', dto, owner).catch((e) => e);
      expect(code(error)).toBe('SALES_CRM_OWNER_NOT_ELIGIBLE');
      expect(ctx.tx.salesCrmOwnershipTransferRequest.create).not.toHaveBeenCalled();
      expect(ctx.order).not.toContain('tx:commit');
    });

    it('the choice in a picker is not trusted: a hand-written newOwnerId is checked the same way', async () => {
      const ctx = buildOwnership({ eligible: false });
      await expect(ctx.service.create('l1', { newOwnerId: 'someone-not-in-the-picker', reason: 'x' }, owner)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('final approval', () => {
    it('re-checks eligibility under the locks on the final approval', async () => {
      const ctx = buildOwnership();
      await ctx.service.approve('r1', {}, mgr1);
      expect(ctx.eligibility.isEligible).toHaveBeenCalledWith('u2');
      expect(ctx.recorder.record).toHaveBeenCalledTimes(1);
    });

    it('access revoked after the request was made is 409 SALES_CRM_OWNERSHIP_STALE: no owner change, no history, no approval mark, no event', async () => {
      const ctx = buildOwnership({ eligible: false });
      const error: any = await ctx.service.approve('r1', {}, mgr1).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(code(error)).toBe('SALES_CRM_OWNERSHIP_STALE');
      expect(ctx.tx.lead.updateMany).not.toHaveBeenCalled();
      expect(ctx.recorder.record).not.toHaveBeenCalled();
      expect(ctx.tx.salesCrmOwnershipTransferRequest.updateMany).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
      expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
      expect(ctx.order).not.toContain('tx:commit'); // thrown inside the transaction: the approval mark rolls back
    });

    it('a partial approval (other departments still pending) does not need the target yet, and a rejection never does', async () => {
      const two = [
        { id: 'ap1', requestId: 'r1', approverId: 'mgr1', departmentId: 'd1', decision: 'PENDING', comment: null },
        { id: 'ap2', requestId: 'r1', approverId: 'mgr2', departmentId: 'd2', decision: 'PENDING', comment: null },
      ];
      const partial = buildOwnership({ seen: requestRow({ approvals: two }), remaining: 1, eligible: false });
      await partial.service.approve('r1', {}, mgr1);
      expect(partial.recorder.record).not.toHaveBeenCalled();
      const rejected = buildOwnership({ eligible: false });
      await rejected.service.reject('r1', {}, mgr1);
      expect(rejected.eligibility.isEligible).not.toHaveBeenCalled();
    });

    it('separation of duties still comes first: the proposed owner cannot decide, eligible or not', async () => {
      const ctx = buildOwnership({ eligible: false });
      const error: any = await ctx.service.approve('r1', {}, crmUser('u2', { role: 'MANAGER' })).catch((e) => e);
      expect(code(error)).toBe('SALES_CRM_OWNERSHIP_SELF_APPROVAL');
    });
  });
});
