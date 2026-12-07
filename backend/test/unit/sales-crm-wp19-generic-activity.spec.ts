import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { admin, crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

/**
 * WP-19 D-19.7 / D-19.8 on the existing generic activity routes: they cannot forge, edit or delete a communication
 * record, even for an Admin holding `leads.sensitive.edit`. Ordinary activities keep working.
 */
function kit(existing: Record<string, any> = { id: 'act1', leadId: 'l1', activityType: 'Call', comment: 'old', message: null, stageDetails: null, occurredAt: new Date('2026-02-01') }) {
  const tx: any = {
    lead: { updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})), findUnique: jest.fn(async () => ({ createdAt: new Date('2026-01-01') })) },
    leadActivity: {
      create: jest.fn(async ({ data }: any) => ({ id: 'new', createdBy: null, ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'act1', createdBy: null, ...data })),
      delete: jest.fn(async () => ({})),
      findFirst: jest.fn(async () => null),
    },
    followUp: { create: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(async () => null) },
    $queryRaw: jest.fn(async () => []),
  };
  const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)), leadActivity: { findUnique: jest.fn(async () => existing) } };
  const access: any = {
    findAccessibleLead: jest.fn(async () => leadRow()),
    findDirectoryLead: jest.fn(async () => leadRow()),
  };
  const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  return { tx, prisma, service: new LeadActivityService(prisma, access, leadPolicy(), events, eventLogger) };
}

async function codeOf(p: Promise<unknown>) {
  try { await p; } catch (error: any) { return { status: error.getStatus(), code: error.getResponse()?.code }; }
  throw new Error('expected a refusal');
}

const owner = crmUser('u1');

describe('WP-19 generic activity route protection', () => {
  it.each(['Email Logged', 'WhatsApp Logged', 'Teams Logged', ' email   logged ', 'Email Sent', 'WhatsApp Opened', 'Teams Share', 'Email Failed'])('create refuses the reserved type %p (400)', async (activityType) => {
    const k = kit();
    expect(await codeOf(k.service.add('l1', { activityType, comment: 'forged' } as any, admin()))).toEqual({ status: 400, code: 'SALES_CRM_ACTIVITY_TYPE_RESERVED' });
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('create refuses an ordinary type that carries a forged communication marker', async () => {
    const k = kit();
    expect(await codeOf(k.service.add('l1', { activityType: 'Note', stageDetails: { kind: 'communication', status: 'sent' } } as any, owner))).toEqual({ status: 400, code: 'SALES_CRM_ACTIVITY_TYPE_RESERVED' });
  });

  it('ordinary activities are unchanged', async () => {
    const k = kit();
    await k.service.add('l1', { activityType: 'Call', comment: 'Discussed pricing' } as any, owner);
    expect(k.tx.leadActivity.create).toHaveBeenCalledTimes(1);
    await k.service.update('l1', 'act1', { comment: 'fixed' } as any, admin());
    expect(k.tx.leadActivity.update).toHaveBeenCalledTimes(1);
    await k.service.remove('l1', 'act1', admin());
    expect(k.tx.leadActivity.delete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a WP-19 record', { activityType: 'Email Logged', stageDetails: { kind: 'communication' } }],
    ['a record with the marker under another type', { activityType: 'Note', stageDetails: { kind: 'communication' } }],
    ['a migrated source communication record', { activityType: 'WhatsApp Sent', stageDetails: null }],
  ])('update and delete of %s are 409 SALES_CRM_COMMUNICATION_IMMUTABLE, even for an Admin', async (_label, shape) => {
    const k = kit({ id: 'act1', leadId: 'l1', comment: 'subject', message: 'body', occurredAt: new Date(), ...shape });
    expect(await codeOf(k.service.update('l1', 'act1', { comment: 'edited' } as any, admin()))).toEqual({ status: 409, code: 'SALES_CRM_COMMUNICATION_IMMUTABLE' });
    expect(await codeOf(k.service.remove('l1', 'act1', admin()))).toEqual({ status: 409, code: 'SALES_CRM_COMMUNICATION_IMMUTABLE' });
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('update cannot rename an ordinary activity into a communication type or add the marker', async () => {
    const k = kit();
    expect(await codeOf(k.service.update('l1', 'act1', { activityType: 'Email Sent' } as any, admin()))).toEqual({ status: 400, code: 'SALES_CRM_ACTIVITY_TYPE_RESERVED' });
    expect(await codeOf(k.service.update('l1', 'act1', { stageDetails: { kind: 'communication' } } as any, admin()))).toEqual({ status: 400, code: 'SALES_CRM_ACTIVITY_TYPE_RESERVED' });
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('an activity on another lead stays 404 (checked before immutability, so nothing leaks)', async () => {
    const k = kit({ id: 'act1', leadId: 'other', activityType: 'Email Logged', stageDetails: { kind: 'communication' } });
    expect((await codeOf(k.service.remove('l1', 'act1', admin()))).status).toBe(404);
  });
});
