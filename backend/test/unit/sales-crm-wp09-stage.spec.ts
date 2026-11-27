import { BadRequestException, ConflictException, ForbiddenException, NotImplementedException } from '@nestjs/common';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { admin, crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

const future = () => new Date(Date.now() + 86_400_000).toISOString();

function build(overrides: { lead?: any; claimed?: any; claimReplay?: boolean; updateCount?: number } = {}) {
  const order: string[] = [];
  const lead = overrides.lead ?? leadRow();
  const tx: any = {
    $executeRaw: jest.fn(async () => 0),
    lead: { updateMany: jest.fn(async () => { order.push('lead.updateMany'); return { count: overrides.updateCount ?? 1 }; }) },
  };
  const prisma: any = {
    salesCrmIdempotencyKey: { findUnique: jest.fn(async () => overrides.claimed ?? null) },
    $transaction: jest.fn(async (callback: any) => {
      order.push('tx:begin');
      const result = await callback(tx);
      order.push('tx:commit');
      return result;
    }),
  };
  const access: any = { findAccessibleLead: jest.fn(async () => lead) };
  const lifecycle: any = {
    processLifecycle: jest.fn(async (_tx: any, params: any) => { order.push(`lifecycle:${params.type ?? 'none'}`); return { activity: { id: 'a1' }, envelopes: [{ userId: 'n1' }] }; }),
  };
  const events: any = {
    record: jest.fn(async () => { order.push('event'); return [{ userId: 'n2' }]; }),
    deliverAfterCommit: jest.fn(() => { order.push('deliver'); }),
  };
  const real = new SalesCrmIdempotencyService({} as any);
  const idempotency: any = {
    fingerprint: (payload: unknown) => real.fingerprint(payload),
    claim: jest.fn(async () => { order.push('claim'); return { replay: overrides.claimReplay ?? false, fingerprint: 'f' }; }),
  };
  const service = new LeadStageService(prisma, access, leadPolicy(), lifecycle, events, idempotency);
  return { service, prisma, access, tx, lifecycle, events, idempotency, order, lead };
}

const owner = crmUser('u1');
const base = { stage: 'Cold', comment: 'Spoke to them', followupDueAt: future() };

describe('WP-09 stage change', () => {
  describe('authorisation', () => {
    it('lets the owner and Admin change the stage; a colleague in scope gets 403', async () => {
      const ctx = build();
      await expect(ctx.service.changeStage('l1', base, owner)).resolves.toBeDefined();
      await expect(build().service.changeStage('l1', base, admin())).resolves.toBeDefined();
      await expect(build().service.changeStage('l1', base, crmUser('u9', { role: 'MANAGER' }))).rejects.toBeInstanceOf(ForbiddenException);
    });
    it('uses the write intent, so a hidden lead is 404/403 and a former owner is refused before any change', async () => {
      const ctx = build();
      await ctx.service.changeStage('l1', base, owner);
      expect(ctx.access.findAccessibleLead).toHaveBeenCalledWith('l1', owner, expect.anything(), 'write');
    });
  });

  describe('requirement-capture gate (D09-5)', () => {
    it.each(['Level 3(A)', 'Level 4(A)'])('returns 501 SALES_CRM_REQUIREMENT_CAPTURE_PENDING for %s with a requirement title, before anything is written', async (stage) => {
      const ctx = build();
      let error: any;
      try { await ctx.service.changeStage('l1', { stage, comment: 'c', stageDetails: { requirementTitle: 'AWS training' }, stageChangeRequestId: '123e4567-e89b-42d3-a456-426614174000' }, owner); } catch (e) { error = e; }
      expect(error).toBeInstanceOf(NotImplementedException);
      expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_REQUIREMENT_CAPTURE_PENDING' });
      // Nothing was touched: no idempotency read or claim, no transaction, no lead write, no follow-up, no event.
      expect(ctx.prisma.salesCrmIdempotencyKey.findUnique).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.lead.updateMany).not.toHaveBeenCalled();
      expect(ctx.lifecycle.processLifecycle).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
      expect(ctx.order).toEqual([]);
    });
    it('is checked after authorisation, so a forbidden caller learns nothing about the gate', async () => {
      await expect(build().service.changeStage('l1', { stage: 'Level 3(A)', comment: 'c', stageDetails: { requirementTitle: 'x' } }, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
    });
    it('does not gate Level 3(A)/4(A) without a requirement title, or a blank one', async () => {
      await expect(build().service.changeStage('l1', { stage: 'Level 3(A)', comment: 'c' }, owner)).resolves.toBeDefined();
      await expect(build().service.changeStage('l1', { stage: 'Level 4(A)', comment: 'c', stageDetails: { requirementTitle: '   ' } }, owner)).resolves.toBeDefined();
    });
    it('does not gate other stages even when a requirement title is sent', async () => {
      await expect(build().service.changeStage('l1', { stage: 'Level 3', comment: 'c', followupDueAt: future(), stageDetails: { requirementTitle: 'x' } }, owner)).resolves.toBeDefined();
    });
  });

  describe('validation', () => {
    it('refuses the stage the lead is already in', async () => {
      await expect(build({ lead: leadRow({ leadStage: 'Cold' }) }).service.changeStage('l1', base, owner)).rejects.toThrow('Lead is already in the selected stage');
    });
    it.each(['Cold', 'Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)', 'Level 2', 'Level 3', 'Hold'])('requires a follow-up date for %s', async (stage) => {
      await expect(build().service.changeStage('l1', { stage, comment: 'c' }, owner)).rejects.toThrow(`Follow-up date and time are required when changing to ${stage}`);
    });
    it('rejects a past follow-up date and a wrong follow-up type for a mapped stage', async () => {
      await expect(build().service.changeStage('l1', { ...base, followupDueAt: new Date(Date.now() - 1000).toISOString() }, owner)).rejects.toThrow('Follow-up date must be in the future');
      await expect(build().service.changeStage('l1', { ...base, followupType: 'Retry' }, owner)).rejects.toThrow('Invalid follow-up type "Retry" for stage Cold; expected "First Call"');
    });
    it('changes to a non-follow-up stage with no date', async () => {
      const ctx = build();
      await ctx.service.changeStage('l1', { stage: 'Closed', comment: 'won' }, owner);
      expect(ctx.lifecycle.processLifecycle).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ dueAt: undefined, activityNewStage: 'Closed', activityPreviousStage: 'Created' }));
    });
  });

  describe('transaction', () => {
    it('does the work in order: claim, compare-and-set, lifecycle, event, commit, then delivery', async () => {
      const ctx = build();
      await ctx.service.changeStage('l1', { ...base, stageChangeRequestId: '123e4567-e89b-42d3-a456-426614174000' }, owner);
      // The two lead.updateMany calls are the stage compare-and-set and the monotonic last-activity update.
      expect(ctx.order).toEqual(['tx:begin', 'claim', 'lead.updateMany', 'lead.updateMany', 'lifecycle:First Call', 'event', 'tx:commit', 'deliver']);
      expect(ctx.events.deliverAfterCommit).toHaveBeenCalledWith([{ userId: 'n1' }, { userId: 'n2' }]);
    });
    it('compare-and-sets on the stage the caller saw and on the lead not being archived', async () => {
      const ctx = build({ lead: leadRow({ leadStage: 'Level 2' }) });
      await ctx.service.changeStage('l1', { stage: 'Closed', comment: 'c' }, owner);
      expect(ctx.tx.lead.updateMany).toHaveBeenCalledWith({ where: { id: 'l1', leadStage: 'Level 2', deletedAt: null }, data: { leadStage: 'Closed' } });
    });
    it('passes the derived follow-up type, action and the zoned due date to the lifecycle', async () => {
      const ctx = build();
      await ctx.service.changeStage('l1', { ...base, followupAction: 'Ring at 10' }, owner);
      const params = ctx.lifecycle.processLifecycle.mock.calls[0][1];
      expect(params).toMatchObject({ leadId: 'l1', type: 'First Call', nextAction: 'Ring at 10', activityType: 'Status Changed', source: 'STAGE_CHANGE' });
      expect(params.dueAt).toBeInstanceOf(Date);
    });
    it('flags a comment containing contact details as sensitive', async () => {
      const ctx = build();
      await ctx.service.changeStage('l1', { stage: 'Closed', comment: 'mail asha@acme.test' }, owner);
      expect(ctx.lifecycle.processLifecycle.mock.calls[0][1].containsSensitiveData).toBe(true);
    });
    it('a failure inside the transaction never delivers anything', async () => {
      const ctx = build();
      ctx.lifecycle.processLifecycle.mockRejectedValueOnce(new Error('database down'));
      await expect(ctx.service.changeStage('l1', base, owner)).rejects.toThrow('database down');
      expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
    });
  });

  describe('compare-and-set (D09-11)', () => {
    it('returns 409 before a transaction when the caller was looking at an older stage', async () => {
      const ctx = build({ lead: leadRow({ leadStage: 'Level 2' }) });
      const error: any = await ctx.service.changeStage('l1', { stage: 'Closed', expectedStage: 'Created', comment: 'stale tab' }, owner).catch((value) => value);
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_CONFLICT' });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.lifecycle.processLifecycle).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
    });
    it('returns 409 SALES_CRM_STAGE_CONFLICT when the stage changed underneath, and writes nothing else', async () => {
      const ctx = build({ updateCount: 0 });
      let error: any;
      try { await ctx.service.changeStage('l1', base, owner); } catch (e) { error = e; }
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_CONFLICT' });
      expect(ctx.lifecycle.processLifecycle).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
      expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
    });
  });

  describe('idempotency', () => {
    const requestId = '123e4567-e89b-42d3-a456-426614174000';
    const request = { ...base, expectedStage: 'Created' };
    const fingerprint = (change: Record<string, unknown> = request) =>
      new SalesCrmIdempotencyService({} as any).fingerprint({ leadId: 'l1', actorId: 'u1', requestedChange: change });

    it('returns the current lead for a retry before checking the now-stale expected stage', async () => {
      const ctx = build({ claimed: { scope: 'stage-change', responseHash: fingerprint() }, lead: leadRow({ leadStage: 'Cold' }) });
      const result: any = await ctx.service.changeStage('l1', { ...request, stageChangeRequestId: requestId }, owner);
      expect(result.id).toBe('l1');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.lifecycle.processLifecycle).not.toHaveBeenCalled();
    });
    it('returns 409 when the request id is reused for different stage-change content or another scope', async () => {
      const changedComment = { ...request, comment: 'different work' };
      const ctx = build({ claimed: { scope: 'stage-change', responseHash: fingerprint() } });
      await expect(ctx.service.changeStage('l1', { ...changedComment, stageChangeRequestId: requestId }, owner)).rejects.toMatchObject({ response: { code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' } });
      await expect(build({ claimed: { scope: 'call-log', responseHash: fingerprint() } }).service.changeStage('l1', { ...request, stageChangeRequestId: requestId }, owner)).rejects.toBeInstanceOf(ConflictException);
    });
    it('treats a lost claim race inside the transaction as a replay and writes nothing', async () => {
      const ctx = build({ claimReplay: true });
      await ctx.service.changeStage('l1', { ...base, stageChangeRequestId: requestId }, owner);
      expect(ctx.tx.lead.updateMany).not.toHaveBeenCalled();
      expect(ctx.lifecycle.processLifecycle).not.toHaveBeenCalled();
    });
    it('does not claim a key when no request id is sent', async () => {
      const ctx = build();
      await ctx.service.changeStage('l1', base, owner);
      expect(ctx.idempotency.claim).not.toHaveBeenCalled();
      expect(ctx.prisma.salesCrmIdempotencyKey.findUnique).not.toHaveBeenCalled();
    });
  });

  it('rejects an unknown follow-up ordering mistake loudly: a past date is a BadRequest, not a silent change', async () => {
    await expect(build().service.changeStage('l1', { ...base, followupDueAt: 'not-a-date' }, owner)).rejects.toBeInstanceOf(BadRequestException);
  });
});
