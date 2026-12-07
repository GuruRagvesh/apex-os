import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { LeadCallLogService } from '../../src/modules/business/sales-crm/leads/lead-call-log.service';
import { LeadColumnsService } from '../../src/modules/business/sales-crm/leads/lead-columns.service';
import { LeadNotesService } from '../../src/modules/business/sales-crm/leads/lead-notes.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { admin, crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

const owner = crmUser('u1');
const future = () => new Date(Date.now() + 86_400_000).toISOString();

function kit(leadOverrides: Record<string, any> = {}) {
  const lead = leadRow({ phones: [{ normalizedPhone: '+919000000002' }], ...leadOverrides });
  const tx: any = {
    lead: { updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})), findUnique: jest.fn(async () => ({ createdAt: new Date('2026-01-01') })) },
    leadActivity: {
      create: jest.fn(async ({ data }: any) => ({ id: 'act1', createdBy: { id: 'u1', name: 'U1' }, ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'act1', createdBy: { id: 'u1', name: 'U1' }, containsSensitiveData: false, ...data })),
      delete: jest.fn(async () => ({})),
      findFirst: jest.fn(async () => ({ occurredAt: new Date('2026-02-01') })),
    },
    followUp: {
      create: jest.fn(async ({ data }: any) => ({ id: 'fu1', ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => ({ dueAt: new Date(Date.now() + 1e6) })),
    },
    salesCrmLeadNote: { create: jest.fn(async ({ data }: any) => ({ id: 'n1', createdBy: { id: 'u1', name: 'U1' }, ...data })) },
    $queryRaw: jest.fn(async () => []),
  };
  const prisma: any = {
    $transaction: jest.fn(async (callback: any) => callback(tx)),
    leadActivity: {
      findMany: jest.fn(async () => [{ id: 'a1', comment: 'ring asha@acme.test', containsSensitiveData: true, createdBy: { id: 'u1' } }]),
      findUnique: jest.fn(async () => ({ id: 'act1', leadId: 'l1', activityType: 'Call', comment: 'old', message: null, stageDetails: null, occurredAt: new Date('2026-02-01') })),
      findFirst: jest.fn(async () => ({ id: 'act1', createdBy: { id: 'u1', name: 'U1' }, containsSensitiveData: true })),
    },
    salesCrmIdempotencyKey: { findUnique: jest.fn(async () => null) },
    salesCrmLeadColumnPreference: { findUnique: jest.fn(async () => ({ columns: [{ id: 'company' }] })), upsert: jest.fn(async ({ create }: any) => ({ id: 'pref1', ...create })) },
  };
  const access: any = {
    findAccessibleLead: jest.fn(async () => lead),
    findDirectoryLead: jest.fn(async () => lead),
  };
  const events: any = { record: jest.fn(async () => [{ userId: 'n' }]), deliverAfterCommit: jest.fn() };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  const real = new SalesCrmIdempotencyService({} as any);
  const idempotency: any = { fingerprint: (p: unknown) => real.fingerprint(p), claim: jest.fn(async () => ({ replay: false, fingerprint: 'f' })) };
  const audit: any = { record: jest.fn(async () => undefined) };
  return {
    lead, tx, prisma, access, events, eventLogger, idempotency, audit,
    activities: new LeadActivityService(prisma, access, leadPolicy(), events, eventLogger),
    callLogs: new LeadCallLogService(prisma, access, leadPolicy(), events, idempotency),
    notes: new LeadNotesService(prisma, access, leadPolicy(), events),
    columns: new LeadColumnsService(prisma, audit),
  };
}

describe('WP-09 activities', () => {
  describe('list', () => {
    it('redacts flagged text for a viewer who is not the owner or an admin', async () => {
      const k = kit();
      const other: any = await k.activities.list('l1', crmUser('u9'));
      expect(other[0].comment).toBe('******');
      const mine: any = await k.activities.list('l1', owner);
      expect(mine[0].comment).toBe('ring asha@acme.test');
      expect(k.access.findAccessibleLead).toHaveBeenCalledWith('l1', expect.anything(), expect.anything(), 'read');
    });
  });

  describe('add (source and legacy body)', () => {
    it('adds a plain activity with the sensitive flag, event and operational log, delivering after commit', async () => {
      const k = kit();
      await k.activities.add('l1', { activityType: ' Call ', comment: 'asked about pricing, mail me at a@b.test' }, owner);
      expect(k.tx.leadActivity.create.mock.calls[0][0].data).toMatchObject({ leadId: 'l1', activityType: 'Call', stage: 'Created', createdById: 'u1', containsSensitiveData: true });
      expect(k.events.record).toHaveBeenCalledWith(k.tx, expect.objectContaining({ eventType: 'lead.activity_added' }));
      expect(k.events.deliverAfterCommit).toHaveBeenCalled();
      expect(k.eventLogger.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'LEAD_ACTIVITY_ADDED' }));
    });
    it('keeps the legacy stage change: owner/admin only, compare-and-set, previous and new stage recorded', async () => {
      const k = kit();
      await k.activities.add('l1', { activityType: 'Stage Change', comment: 'moved', stage: 'Cold' }, owner);
      expect(k.tx.lead.updateMany).toHaveBeenCalledWith({ where: { id: 'l1', leadStage: 'Created', deletedAt: null }, data: { leadStage: 'Cold' } });
      expect(k.tx.leadActivity.create.mock.calls[0][0].data).toMatchObject({ previousStage: 'Created', newStage: 'Cold' });
      expect(k.events.record).toHaveBeenCalledWith(k.tx, expect.objectContaining({ eventType: 'lead.stage_changed' }));
      await expect(kit().activities.add('l1', { activityType: 'x', stage: 'Cold' }, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
      await expect(kit().activities.add('l1', { activityType: 'x', stage: 'Prospect' }, owner)).rejects.toThrow('Unknown lead stage');
      const lost = kit();
      lost.tx.lead.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(lost.activities.add('l1', { activityType: 'x', stage: 'Cold' }, owner)).rejects.toBeInstanceOf(ConflictException);
    });
    it('keeps the legacy follow-up fields and stores dueAt in Asia/Kolkata alongside the strings', async () => {
      const k = kit();
      await k.activities.add('l1', { activityType: 'Call', comment: 'c', followupDate: '2026-11-05', followupTime: '10:30', followupNote: 'ring back' }, owner);
      const data = k.tx.followUp.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ leadId: 'l1', type: 'Call', note: 'ring back', followupDate: '2026-11-05', followupTime: '10:30', status: 'Pending' });
      expect(data.dueAt.toISOString()).toBe('2026-11-05T05:00:00.000Z');
      expect(k.events.record).toHaveBeenCalledWith(k.tx, expect.objectContaining({ eventType: 'followup.created' }));
      expect(k.tx.lead.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { nextFollowUpAt: expect.any(Date) } });
    });
    it('keeps an unreadable legacy follow-up date as text without a due instant', async () => {
      const k = kit();
      await k.activities.add('l1', { activityType: 'Call', followupDate: 'next week' }, owner);
      const data = k.tx.followUp.create.mock.calls[0][0].data;
      expect(data.dueAt).toBeUndefined();
      expect(data.followupDate).toBe('next week');
    });
    it('creates a follow-up from followupDueAt (source body) and rejects a past instant', async () => {
      const k = kit();
      await k.activities.add('l1', { activityType: 'Call', comment: 'c', followupDueAt: future(), followupType: 'Callback', followupAction: 'Ring' }, owner);
      expect(k.tx.followUp.create.mock.calls[0][0].data).toMatchObject({ type: 'Callback', nextAction: 'Ring' });
      await expect(kit().activities.add('l1', { activityType: 'Call', followupDueAt: new Date(Date.now() - 1000).toISOString() }, owner)).rejects.toThrow('Follow-up date must be in the future');
    });
    it('"Follow-up Done" requires the follow-up id and completes it with a guarded update; other types must not send one', async () => {
      await expect(kit().activities.add('l1', { activityType: 'Follow-up Done', comment: 'd' }, owner)).rejects.toThrow('completedFollowupId is required when activityType is "Follow-up Done"');
      await expect(kit().activities.add('l1', { activityType: 'Call', completedFollowupId: 'f1' }, owner)).rejects.toThrow('completedFollowupId must not be provided for activity type "Call"');
      const k = kit();
      await k.activities.add('l1', { activityType: 'Follow-up Done', comment: 'd', completedFollowupId: 'f1' }, owner);
      expect(k.tx.followUp.updateMany).toHaveBeenCalledWith({ where: { id: 'f1', leadId: 'l1', status: 'Pending' }, data: { status: 'Completed', completedAt: expect.any(Date) } });
      expect(k.tx.leadActivity.create.mock.calls[0][0].data.stageDetails).toEqual({ completedFollowupId: 'f1' });
    });
    it('explains why a completion failed: other lead, already done, or lost the race', async () => {
      const missing = kit();
      missing.tx.followUp.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(missing.activities.add('l1', { activityType: 'Follow-up Done', completedFollowupId: 'f1' }, owner)).rejects.toThrow('Follow-up not found on this lead');
      const done = kit();
      done.tx.followUp.updateMany.mockResolvedValueOnce({ count: 0 });
      done.tx.followUp.findUnique.mockResolvedValueOnce({ leadId: 'l1', status: 'Completed' });
      await expect(done.activities.add('l1', { activityType: 'Follow-up Done', completedFollowupId: 'f1' }, owner)).rejects.toThrow('Follow-up is already completed');
      const raced = kit();
      raced.tx.followUp.updateMany.mockResolvedValueOnce({ count: 0 });
      raced.tx.followUp.findUnique.mockResolvedValueOnce({ leadId: 'l1', status: 'Pending' });
      await expect(raced.activities.add('l1', { activityType: 'Follow-up Done', completedFollowupId: 'f1' }, owner)).rejects.toBeInstanceOf(ConflictException);
    });
    it('uses the shared directory lookup for the narrowly permitted add-activity operation', async () => {
      const k = kit();
      await k.activities.add('l1', { activityType: 'Note' }, owner);
      expect(k.access.findDirectoryLead).toHaveBeenCalledWith('l1', owner, expect.anything());
    });
  });

  describe('correct and remove (leads.sensitive.edit)', () => {
    it('updates an activity of the lead, recomputes the last-activity date and records an audit-only event', async () => {
      const k = kit();
      const view: any = await k.activities.update('l1', 'act1', { comment: ' fixed ' }, admin());
      expect(k.tx.leadActivity.update.mock.calls[0][0].data).toMatchObject({ comment: 'fixed', activityType: 'Call' });
      expect(k.tx.$queryRaw).toHaveBeenCalled(); // row lock before recalculation
      expect(k.tx.lead.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { lastActivityDate: new Date('2026-02-01') } });
      expect(k.events.record).toHaveBeenCalledWith(k.tx, expect.objectContaining({ eventType: 'lead.activity_updated' }));
      expect(view.comment).toBe('fixed');
    });
    it('answers 404 for an activity that belongs to another lead', async () => {
      const k = kit();
      k.prisma.leadActivity.findUnique.mockResolvedValueOnce({ id: 'act1', leadId: 'other' });
      await expect(k.activities.update('l1', 'act1', { comment: 'x' }, admin())).rejects.toBeInstanceOf(NotFoundException);
      k.prisma.leadActivity.findUnique.mockResolvedValueOnce(null);
      await expect(k.activities.remove('l1', 'nope', admin())).rejects.toBeInstanceOf(NotFoundException);
    });
    it('removes an activity and falls back to the creation time when none remain', async () => {
      const k = kit();
      k.tx.leadActivity.findFirst.mockResolvedValueOnce(null);
      await k.activities.remove('l1', 'act1', admin());
      expect(k.tx.leadActivity.delete).toHaveBeenCalledWith({ where: { id: 'act1' } });
      expect(k.tx.lead.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { lastActivityDate: new Date('2026-01-01') } });
      expect(k.events.record).toHaveBeenCalledWith(k.tx, expect.objectContaining({ eventType: 'lead.activity_deleted' }));
    });
  });
});

describe('WP-09 call logs', () => {
  const dto = { phoneUsed: '+91 90000 00001', callOutcome: 'Connected' as const, durationMinutes: 5, notes: ' Good call ' };

  it('logs a call: activity flagged sensitive, optional follow-up, events, delivery after commit', async () => {
    const k = kit();
    const view: any = await k.callLogs.add('l1', { ...dto, followupDueAt: future(), nextAction: 'Send proposal' }, owner, 'key-1');
    const data = k.tx.leadActivity.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ activityType: 'Call', comment: 'Call outcome: Connected', message: 'Good call', containsSensitiveData: true });
    expect(data.stageDetails).toMatchObject({ phoneUsed: '+919000000001', callOutcome: 'Connected', durationMinutes: '5', idempotencyKey: 'key-1', nextAction: 'Send proposal' });
    expect(k.tx.followUp.create.mock.calls[0][0].data).toMatchObject({ type: 'Call', nextAction: 'Send proposal', status: 'Pending' });
    expect(k.events.record.mock.calls.map((c: any[]) => c[1].eventType)).toEqual(['followup.created', 'lead.call_logged']);
    expect(k.idempotency.claim).toHaveBeenCalledWith('call-log', 'call-log:u1:key-1', expect.anything(), k.tx);
    expect(k.events.deliverAfterCommit).toHaveBeenCalled();
    expect(view).toMatchObject({ id: 'act1', activityType: 'Call' });
  });
  it('accepts the lead\'s alternate number from the phone rows and refuses a number that is not the lead\'s', async () => {
    await expect(kit().callLogs.add('l1', { ...dto, phoneUsed: '+91 90000 00002' }, owner)).resolves.toBeDefined();
    await expect(kit().callLogs.add('l1', { ...dto, phoneUsed: '+91 90000 00077' }, owner)).rejects.toThrow('The selected phone number does not belong to this lead');
  });
  it('is limited to the owner or an admin, and rejects an over-long idempotency key', async () => {
    await expect(kit().callLogs.add('l1', dto, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(kit().callLogs.add('l1', dto, owner, 'k'.repeat(201))).rejects.toThrow('X-Idempotency-Key must not exceed 200 characters');
  });
  it('validates location: both coordinates together, and only for the caller', async () => {
    await expect(kit().callLogs.add('l1', { ...dto, latitude: '12.9' }, owner)).rejects.toThrow('Call location requires both latitude and longitude');
    await expect(kit().callLogs.add('l1', { ...dto, latitude: '12.9', longitude: '77.5', locationUserId: 'u9' }, owner)).rejects.toThrow('Call location user must match the authenticated user');
    const k = kit();
    await k.callLogs.add('l1', { ...dto, latitude: '12.9', longitude: '77.5' }, owner);
    expect(k.tx.leadActivity.create.mock.calls[0][0].data.stageDetails).toMatchObject({ latitude: '12.9', longitude: '77.5', locationUserId: 'u1' });
  });
  describe('idempotency', () => {
    const fingerprint = () => new SalesCrmIdempotencyService({} as any).fingerprint({ leadId: 'l1', actorId: 'u1', dto });
    it('returns the first result for the same key and payload and writes nothing', async () => {
      const k = kit();
      k.prisma.salesCrmIdempotencyKey.findUnique.mockResolvedValue({ scope: 'call-log', responseHash: fingerprint() });
      const view = await k.callLogs.add('l1', dto, owner, 'key-1');
      expect(view).toBeDefined();
      expect(k.prisma.$transaction).not.toHaveBeenCalled();
      expect(k.prisma.leadActivity.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ stageDetails: { path: ['idempotencyKey'], equals: 'key-1' } }) }));
    });
    it('returns 409 for the same key with a different payload', async () => {
      const k = kit();
      k.prisma.salesCrmIdempotencyKey.findUnique.mockResolvedValue({ scope: 'call-log', responseHash: 'other' });
      await expect(k.callLogs.add('l1', dto, owner, 'key-1')).rejects.toMatchObject({ response: { code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' } });
    });
    it('a request that loses the claim race inside the transaction returns the winner\'s result', async () => {
      const k = kit();
      k.idempotency.claim.mockResolvedValueOnce({ replay: true, fingerprint: 'f' });
      k.prisma.salesCrmIdempotencyKey.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ scope: 'call-log', responseHash: fingerprint() });
      const view = await k.callLogs.add('l1', dto, owner, 'key-1');
      expect(view).toBeDefined();
      expect(k.tx.leadActivity.create).not.toHaveBeenCalled();
    });
    it('scopes the key to the caller, so another user cannot replay or block it', async () => {
      const k = kit();
      await k.callLogs.add('l1', dto, owner, 'shared-key');
      expect(k.idempotency.claim.mock.calls[0][1]).toBe('call-log:u1:shared-key');
    });
  });
});

describe('WP-09 notes and columns', () => {
  it('adds a note and its "Note" activity together, flags sensitive text, audit-only event', async () => {
    const k = kit();
    await k.notes.add('l1', { body: ' call 9000000001 ' }, owner);
    expect(k.tx.salesCrmLeadNote.create.mock.calls[0][0].data).toEqual({ leadId: 'l1', body: 'call 9000000001', createdById: 'u1' });
    expect(k.tx.leadActivity.create.mock.calls[0][0].data).toMatchObject({ activityType: 'Note', comment: 'call 9000000001', containsSensitiveData: true });
    expect(k.events.record).toHaveBeenCalledWith(k.tx, expect.objectContaining({ eventType: 'lead.note_added' }));
  });
  it('refuses a note from anyone but the owner or an admin', async () => {
    await expect(kit().notes.add('l1', { body: 'x' }, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('reads and writes only the caller\'s own column preference', async () => {
    const k = kit();
    expect(await k.columns.get(owner)).toEqual({ columns: [{ id: 'company' }] });
    await k.columns.update({ columns: [{ id: 'poc' }] }, owner);
    expect(k.prisma.salesCrmLeadColumnPreference.findUnique).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(k.prisma.salesCrmLeadColumnPreference.upsert).toHaveBeenCalledWith({ where: { userId: 'u1' }, update: { columns: [{ id: 'poc' }] }, create: { userId: 'u1', columns: [{ id: 'poc' }] } });
    expect(k.audit.record).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'u1', action: 'crm.lead.columns_updated' }));
    k.prisma.salesCrmLeadColumnPreference.findUnique.mockResolvedValueOnce(null);
    expect(await k.columns.get(owner)).toEqual({ columns: [] });
  });
});
