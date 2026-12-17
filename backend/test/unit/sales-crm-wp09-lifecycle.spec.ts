import { BadRequestException, ConflictException } from '@nestjs/common';
import { FollowupLifecycleService } from '../../src/modules/business/sales-crm/followups/followup-lifecycle.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { UserLifecycleService } from '../../src/modules/core/users/lifecycle/user-lifecycle.service';
import { HANDLERS } from '../../src/modules/core/users/lifecycle/dependency-matrix';

describe('WP-09 user lifecycle and archived leads', () => {
  it('does not treat owned leads as archive blockers because archive disconnects and reassigns them', async () => {
    const counts: Array<{ model: string; args: any }> = [];
    const db: any = new Proxy({}, {
      get: (_target, model: string) => new Proxy({}, {
        get: (_inner, method: string) => async (args: any) => {
          if (method === 'count') counts.push({ model, args });
          return method === 'count' ? 0 : [];
        },
      }),
    });
    const service = Object.create(UserLifecycleService.prototype) as UserLifecycleService;
    const blockers = await service.responsibilityBlockers(db, 'u1', null, new Date());
    expect(counts.some((call) => call.model === 'lead')).toBe(false);
    expect(blockers).toEqual({});
  });

  it('still reassigns every lead the user owns, archived or not, to the Deleted account on permanent deletion', () => {
    const handler = HANDLERS.find((h) => h.key === 'Lead.ownerId')!;
    expect(handler.action).toBe('REASSIGN');
    expect(handler.scope).toBeUndefined();
    expect(handler.where).toBeUndefined();
  });
});

describe('WP-09 follow-up lifecycle service (shared with WP-11)', () => {
  const future = () => new Date(Date.now() + 86_400_000);
  function kit() {
    const order: string[] = [];
    const tx: any = {
      followUp: {
        updateMany: jest.fn(async () => { order.push('complete'); return { count: 1 }; }),
        findUnique: jest.fn(async () => null),
        create: jest.fn(async ({ data }: any) => { order.push('create'); return { id: 'fu1', ...data }; }),
        findFirst: jest.fn(async () => { order.push('next'); return null; }),
      },
      leadActivity: { create: jest.fn(async ({ data }: any) => { order.push('activity'); return { id: 'act1', ...data }; }) },
      lead: { update: jest.fn(async () => { order.push('recalc'); return {}; }) },
    };
    const events: any = { record: jest.fn(async () => { order.push('event'); return [{ userId: 'n' }]; }) };
    return { tx, events, order, service: new FollowupLifecycleService(events) };
  }
  const base = { leadId: 'l1', actor: { id: 'u1' }, leadCompany: 'Acme', source: 'STAGE_CHANGE' as const, activityType: 'Status Changed', activityComment: 'moved' };

  it('completes, creates, writes the activity, records the event and recalculates, in that order', async () => {
    const k = kit();
    const result = await k.service.processLifecycle(k.tx, { ...base, completedFollowupId: 'f0', dueAt: future(), type: 'Callback', nextAction: ' Ring ', note: ' n ', activityNewStage: 'Cold', activityPreviousStage: 'Created' });
    expect(k.order).toEqual(['complete', 'create', 'activity', 'event', 'next', 'recalc']);
    expect(result).toMatchObject({ createdFollowupId: 'fu1', completedFollowupId: 'f0', envelopes: [{ userId: 'n' }] });
  });
  it('stores the due instant and the Asia/Kolkata strings together', async () => {
    const k = kit();
    const dueAt = new Date('2026-11-05T05:00:00Z');
    jest.useFakeTimers().setSystemTime(new Date('2026-11-04T00:00:00Z'));
    try {
      await k.service.processLifecycle(k.tx, { ...base, dueAt, type: 'Retry' });
    } finally {
      jest.useRealTimers();
    }
    expect(k.tx.followUp.create.mock.calls[0][0].data).toMatchObject({ dueAt, followupDate: '2026-11-05', followupTime: '10:30', type: 'Retry', nextAction: 'Follow up', status: 'Pending', createdById: 'u1' });
  });
  it('writes only the activity when there is nothing to complete or create (no follow-up event)', async () => {
    const k = kit();
    await k.service.processLifecycle(k.tx, base);
    expect(k.order).toEqual(['activity', 'next', 'recalc']);
    expect(k.events.record).not.toHaveBeenCalled();
  });
  it('rejects a past due date and a missing type before writing the follow-up', async () => {
    const k = kit();
    await expect(k.service.processLifecycle(k.tx, { ...base, dueAt: new Date(Date.now() - 60_000), type: 'Retry' })).rejects.toThrow('Follow-up date and time must be in the future');
    await expect(k.service.processLifecycle(k.tx, { ...base, dueAt: future() })).rejects.toThrow('Follow-up type is required when dueAt is provided');
    expect(k.tx.followUp.create).not.toHaveBeenCalled();
  });
  it('explains a failed completion: not on this lead, already completed, or lost the race', async () => {
    const run = async (found: any) => {
      const k = kit();
      k.tx.followUp.updateMany.mockResolvedValueOnce({ count: 0 });
      k.tx.followUp.findUnique.mockResolvedValueOnce(found);
      return k.service.processLifecycle(k.tx, { ...base, completedFollowupId: 'f0' });
    };
    await expect(run(null)).rejects.toThrow(new BadRequestException('Follow-up not found on this lead'));
    await expect(run({ leadId: 'other', status: 'Pending' })).rejects.toThrow('Follow-up not found on this lead');
    await expect(run({ leadId: 'l1', status: 'Completed' })).rejects.toThrow('Follow-up is already completed');
    await expect(run({ leadId: 'l1', status: 'Pending' })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('WP-09 ownership recorder', () => {
  const change = { leadId: 'l1', fromOwnerId: 'u1', toOwnerId: 'u2', actorId: 'admin', reason: ' Territory change ', stage: 'Cold' };
  const tx = () => ({
    salesCrmLeadOwnershipHistory: { create: jest.fn(async () => ({})) },
    salesCrmLeadAccessGrant: { upsert: jest.fn(async () => ({})) },
    leadActivity: { create: jest.fn(async () => ({})) },
    user: { findMany: jest.fn(async () => [{ id: 'u2', name: 'Ravi', salesCrmMember: { displayName: 'Ravi K' } }, { id: 'u1', name: 'Asha Rao' }]) },
  });

  it('writes the history row, the former owner\'s read-only grant and the Owner Changed activity', async () => {
    const t: any = tx();
    await new LeadOwnershipRecorder().record(t, change);
    expect(t.salesCrmLeadOwnershipHistory.create.mock.calls[0][0].data).toMatchObject({ leadId: 'l1', previousOwnerId: 'u1', newOwnerId: 'u2', changedById: 'admin', reason: 'Territory change' });
    expect(t.salesCrmLeadAccessGrant.upsert).toHaveBeenCalledWith({
      where: { leadId_userId_accessType: { leadId: 'l1', userId: 'u1', accessType: 'FORMER_OWNER' } },
      update: { revokedAt: null, grantedById: 'admin' },
      create: { leadId: 'l1', userId: 'u1', accessType: 'FORMER_OWNER', grantedById: 'admin' },
    });
    expect(t.leadActivity.create.mock.calls[0][0].data).toMatchObject({ activityType: 'Owner Changed', comment: 'Lead transferred from Asha Rao to Ravi K', message: 'Owner changed from u1 to u2', stage: 'Cold', createdById: 'admin' });
  });
  it('re-opens a revoked grant when the same person loses the lead again (revokedAt cleared)', async () => {
    const t: any = tx();
    await new LeadOwnershipRecorder().record(t, change);
    expect(t.salesCrmLeadAccessGrant.upsert.mock.calls[0][0].update.revokedAt).toBeNull();
  });
  it('gives no grant when the lead had no owner, and truncates an over-long reason', async () => {
    const t: any = tx();
    await new LeadOwnershipRecorder().record(t, { ...change, fromOwnerId: null, reason: 'x'.repeat(1500) });
    expect(t.salesCrmLeadAccessGrant.upsert).not.toHaveBeenCalled();
    expect(t.salesCrmLeadOwnershipHistory.create.mock.calls[0][0].data.reason).toHaveLength(1000);
    expect(t.salesCrmLeadOwnershipHistory.create.mock.calls[0][0].data.previousOwnerId).toBeUndefined();
    expect(t.leadActivity.create.mock.calls[0][0].data.comment).toBe('Lead transferred from no owner to Ravi K');
  });
});
