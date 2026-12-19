import { FollowupLifecycleService } from '../../src/modules/business/sales-crm/followups/followup-lifecycle.service';
import { isFollowupOverdue } from '../../src/modules/business/sales-crm/followups/followup-logic';
import { recalculateNextFollowUpAt } from '../../src/modules/business/sales-crm/followups/followup-recalculate';
import { SALES_CRM_LIFECYCLE_EVENTS } from '../../src/modules/business/sales-crm/common/sales-crm-lifecycle-events';
import { HANDLERS } from '../../src/modules/core/users/lifecycle/dependency-matrix';

describe('WP-11 user lifecycle: ownership data survives account removal', () => {
  const reassigned = [
    'SalesCrmOwnershipTransferRequest.requestedById',
    'SalesCrmOwnershipTransferRequest.fromOwnerId',
    'SalesCrmOwnershipTransferRequest.toOwnerId',
    'SalesCrmOwnershipTransferApproval.approverId',
    'SalesCrmLeadOwnershipHistory.previousOwnerId',
    'SalesCrmLeadOwnershipHistory.newOwnerId',
    'SalesCrmLeadOwnershipHistory.changedById',
    'FollowUp.createdById',
  ];
  it.each(reassigned)('%s moves to the Deleted account principal, so requests, decisions and history stay readable', (key) => {
    expect(HANDLERS.find((handler) => handler.key === key)?.action).toBe('REASSIGN');
  });
  it('a former owner\'s access grant ends with their account', () => {
    expect(HANDLERS.find((handler) => handler.key === 'SalesCrmLeadAccessGrant.userId')?.action).toBe('DEL');
  });
});

describe('WP-11 events: direct owner changes and follow-up edits are audit-only', () => {
  const codes = ['followup.updated', 'followup.deleted'] as const;
  it.each(codes)('%s writes an audit record but notifies nobody', (code) => {
    expect(SALES_CRM_LIFECYCLE_EVENTS[code]).toMatchObject({ notifyAdmins: false, notifyStakeholders: false, includeActor: false });
  });
  it('lead.owner_changed tells only the named people and, since 18 Dec 2026 (owner), Sales CRM administrators', () => {
    expect(SALES_CRM_LIFECYCLE_EVENTS['lead.owner_changed']).toMatchObject({ explicitOnly: true, notifyAdmins: true, notifyStakeholders: false, includeActor: false });
  });
  it('follow-up creation and completion still notify, as in the source', () => {
    expect(SALES_CRM_LIFECYCLE_EVENTS['followup.created'].notifyStakeholders).toBe(true);
    expect(SALES_CRM_LIFECYCLE_EVENTS['followup.completed'].notifyStakeholders).toBe(true);
  });
});

describe('WP-11 follow-up logic', () => {
  it('overdue starts exactly five minutes after the due time', () => {
    const now = new Date('2026-11-05T10:00:00Z');
    expect(isFollowupOverdue({ status: 'Pending', dueAt: new Date('2026-11-05T09:55:00Z') }, now)).toBe(true);
    expect(isFollowupOverdue({ status: 'Pending', dueAt: new Date('2026-11-05T09:55:01Z') }, now)).toBe(false);
    expect(isFollowupOverdue({ status: 'Completed', dueAt: new Date('2026-11-01T00:00:00Z') }, now)).toBe(false);
  });

  describe('nextFollowUpAt recalculation', () => {
    const tx = (next: Date | null) => ({ followUp: { findFirst: jest.fn(async () => (next ? { dueAt: next } : null)) }, lead: { update: jest.fn(async () => ({})) } }) as any;
    it('is null when no Pending follow-up remains', async () => {
      const t = tx(null);
      expect(await recalculateNextFollowUpAt(t, 'l1')).toBeNull();
      expect(t.lead.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { nextFollowUpAt: null } });
    });
    it('is the earliest Pending dueAt, ignoring rows with no dueAt', async () => {
      const due = new Date('2026-11-06T04:30:00Z');
      const t = tx(due);
      expect(await recalculateNextFollowUpAt(t, 'l1')).toEqual(due);
      expect(t.followUp.findFirst).toHaveBeenCalledWith({ where: { leadId: 'l1', status: 'Pending', dueAt: { not: null } }, orderBy: { dueAt: 'asc' }, select: { dueAt: true } });
    });
  });

  describe('shared lifecycle service, WP-11 additions', () => {
    const build = () => {
      const tx: any = {
        followUp: { updateMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(async ({ data }: any) => ({ id: 'fu1', ...data })), findFirst: jest.fn(async () => null) },
        leadActivity: { create: jest.fn(async ({ data }: any) => ({ id: 'a1', ...data })) },
        lead: { update: jest.fn() },
      };
      const events: any = { record: jest.fn(async () => []) };
      return { tx, service: new FollowupLifecycleService(events) };
    };
    const base = { leadId: 'l1', actor: { id: 'u1' }, leadCompany: 'Acme', source: 'MANUAL' as const, activityType: 'Follow-up Added', activityComment: 'c', type: 'Call' };

    it('stores the idempotency token and leaves followupTime empty for a date-only legacy body', async () => {
      const { tx, service } = build();
      await service.processLifecycle(tx, { ...base, dueAt: new Date(Date.now() + 86_400_000), creationRequestId: 'req-1', omitLegacyTime: true });
      const data = tx.followUp.create.mock.calls[0][0].data;
      expect(data.creationRequestId).toBe('req-1');
      expect(data.followupTime).toBeUndefined();
      expect(data.followupDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
    it('still writes both legacy strings next to dueAt by default', async () => {
      const { tx, service } = build();
      await service.processLifecycle(tx, { ...base, dueAt: new Date('2099-01-01T05:00:00Z') });
      const data = tx.followUp.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ followupDate: '2099-01-01', followupTime: '10:30', status: 'Pending' });
    });
    it('refuses a past dueAt unless the caller already validated it', async () => {
      const { tx, service } = build();
      const past = new Date(Date.now() - 60_000);
      await expect(service.processLifecycle(tx, { ...base, dueAt: past })).rejects.toThrow('must be in the future');
      await expect(service.processLifecycle(tx, { ...base, dueAt: past, dueAtValidated: true })).resolves.toBeDefined();
    });
  });
});
