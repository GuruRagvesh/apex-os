import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OCCURRED_AT_CLOCK_SKEW_MS, OCCURRED_AT_PAST_MESSAGE, optionalOccurredAt, resolveOccurredAt } from '../../src/modules/business/sales-crm/common/occurred-at';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { ClientChildrenService } from '../../src/modules/business/sales-crm/clients/client-children.service';
import { CompleteFollowupDto } from '../../src/modules/business/sales-crm/followups/dto/complete-followup.dto';
import { CreateCallLogDto } from '../../src/modules/business/sales-crm/leads/dto/create-call-log.dto';
import { StageChangeDto } from '../../src/modules/business/sales-crm/leads/dto/stage-change.dto';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { LeadCallLogService } from '../../src/modules/business/sales-crm/leads/lead-call-log.service';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { lastActivityAt } from '../../src/modules/business/sales-crm/leads/lead-activity-clock';
import { TrainerChildrenService } from '../../src/modules/business/sales-crm/trainers/trainer-children.service';
import { crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';
import { buildFollowups } from '../helpers/sales-crm-wp11-fixtures';

/**
 * The shared Date & time picker (today and later only): every route that records an activity accepts now or a later time,
 * refuses an earlier one with 400 before anything is written, and Lead.lastActivityDate never moves back and never past now.
 */

const owner = crmUser('u1');
const LATER = '2099-01-20T10:30:00+05:30';
const LATER_UTC = '2099-01-20T05:00:00.000Z';
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString();

/** The monotonic Last Activity write: `updateMany` guarded by `lastActivityDate < at`. */
function lastActivityWrite(updateMany: jest.Mock) {
  return updateMany.mock.calls.map((call) => call[0]).find((args: any) => args?.data?.lastActivityDate !== undefined);
}

/** A later-dated entry moves Last Activity forward only, and only up to now, never to its own future date. */
function expectLastActivityCappedAtNow(updateMany: jest.Mock, before: number) {
  const write = lastActivityWrite(updateMany);
  const at: Date = write.data.lastActivityDate;
  expect(at.getTime()).toBeGreaterThanOrEqual(before);
  expect(at.getTime()).toBeLessThanOrEqual(Date.now());
  expect(write.where).toEqual({ id: 'l1', OR: [{ lastActivityDate: null }, { lastActivityDate: { lt: at } }] });
}

describe('resolveOccurredAt', () => {
  const now = new Date('2026-12-10T05:00:00.000Z');
  it('uses the server clock when nothing is sent', () => {
    expect(resolveOccurredAt(undefined, now)).toBe(now);
    expect(resolveOccurredAt('', now)).toBe(now);
    expect(optionalOccurredAt(undefined, now)).toBeUndefined();
  });
  it('keeps now or any later time', () => {
    expect(resolveOccurredAt(LATER, now).toISOString()).toBe(LATER_UTC);
    expect(resolveOccurredAt('2026-12-10T10:45:00+05:30', now).toISOString()).toBe('2026-12-10T05:15:00.000Z');
    expect(optionalOccurredAt(LATER, now)?.toISOString()).toBe(LATER_UTC);
  });
  it('refuses an earlier time with 400', () => {
    const earlier = new Date(now.getTime() - OCCURRED_AT_CLOCK_SKEW_MS - 1000).toISOString();
    expect(() => resolveOccurredAt(earlier, now)).toThrow(BadRequestException);
    expect(() => resolveOccurredAt(earlier, now)).toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(() => optionalOccurredAt('2026-11-20T10:30:00+05:30', now)).toThrow(OCCURRED_AT_PAST_MESSAGE);
  });
  it('moves a time a few seconds behind (the picker works in whole minutes) up to now, so nothing is stored in the past', () => {
    expect(resolveOccurredAt(new Date(now.getTime() - 30_000).toISOString(), now)).toBe(now);
  });
  it('refuses an unreadable time', () => {
    expect(() => resolveOccurredAt('not a date', now)).toThrow(BadRequestException);
  });
});

describe('lastActivityAt', () => {
  it('never returns a time later than now', () => {
    const now = new Date('2026-12-10T05:00:00.000Z');
    expect(lastActivityAt(new Date(LATER_UTC), now)).toBe(now);
    const earlier = new Date('2026-12-01T05:00:00.000Z');
    expect(lastActivityAt(earlier, now)).toBe(earlier);
  });
});

describe('occurredAt in the request bodies', () => {
  const errorsFor = async (cls: any, body: Record<string, unknown>) => (await validate(plainToInstance(cls, body))).filter((e) => e.property === 'occurredAt');
  it('stage change, call log and follow-up completion accept a zoned time and refuse one without a zone', async () => {
    const cases: Array<[any, Record<string, unknown>]> = [
      [StageChangeDto, { stage: 'Cold', comment: 'c' }],
      [CreateCallLogDto, { phoneUsed: '+919000000002', callOutcome: 'Connected', durationMinutes: 1, notes: 'n' }],
      [CompleteFollowupDto, { completionNote: 'done' }],
    ];
    for (const [cls, body] of cases) {
      expect(await errorsFor(cls, body)).toHaveLength(0);
      expect(await errorsFor(cls, { ...body, occurredAt: LATER })).toHaveLength(0);
      expect(await errorsFor(cls, { ...body, occurredAt: '2026-11-20T10:30:00' })).toHaveLength(1);
    }
  });
});

function leadKit(leadOverrides: Record<string, any> = {}) {
  const lead = leadRow({ phones: [{ normalizedPhone: '+919000000002' }], ...leadOverrides });
  const tx: any = {
    lead: { updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})) },
    leadActivity: { create: jest.fn(async ({ data }: any) => ({ id: 'act1', createdBy: { id: 'u1', name: 'U1' }, ...data })) },
    followUp: {
      create: jest.fn(async ({ data }: any) => ({ id: 'fu1', ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => null),
    },
    $queryRaw: jest.fn(async () => []),
  };
  const prisma: any = {
    $transaction: jest.fn(async (callback: any) => callback(tx)),
    salesCrmIdempotencyKey: { findUnique: jest.fn(async () => null) },
  };
  const access: any = { findAccessibleLead: jest.fn(async () => lead), findDirectoryLead: jest.fn(async () => lead) };
  const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
  const real = new SalesCrmIdempotencyService({} as any);
  const idempotency: any = { fingerprint: (p: unknown) => real.fingerprint(p), claim: jest.fn(async () => ({ replay: false, fingerprint: 'f' })) };
  return {
    tx, prisma,
    activities: new LeadActivityService(prisma, access, leadPolicy(), events, { log: jest.fn(async () => undefined) } as any),
    callLogs: new LeadCallLogService(prisma, access, leadPolicy(), events, idempotency),
  };
}

describe('Add Activity (POST leads/:id/activities)', () => {
  it('saves a later-dated activity with its own date, while Last Activity moves forward only up to now', async () => {
    const k = leadKit();
    const before = Date.now();
    await k.activities.add('l1', { activityType: 'Meeting', comment: 'booked', occurredAt: LATER }, owner);
    expect(k.tx.leadActivity.create.mock.calls[0][0].data.occurredAt.toISOString()).toBe(LATER_UTC);
    expectLastActivityCappedAtNow(k.tx.lead.updateMany, before);
  });
  it('refuses a past time with 400 before anything is written', async () => {
    const k = leadKit();
    await expect(k.activities.add('l1', { activityType: 'Call', comment: 'c', occurredAt: yesterday() }, owner)).rejects.toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('keeps the server clock when no time is sent', async () => {
    const k = leadKit();
    const before = Date.now();
    await k.activities.add('l1', { activityType: 'Call', comment: 'c' }, owner);
    expect(k.tx.leadActivity.create.mock.calls[0][0].data.occurredAt.getTime()).toBeGreaterThanOrEqual(before);
  });
  it('refuses a past time when an activity is corrected too', async () => {
    const k = leadKit();
    k.prisma.leadActivity = { findUnique: jest.fn(async () => ({ id: 'act1', leadId: 'l1', activityType: 'Call', comment: 'old', message: null, stageDetails: null, occurredAt: new Date('2026-02-01') })) };
    await expect(k.activities.update('l1', 'act1', { occurredAt: yesterday() }, owner)).rejects.toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('Log Call (POST leads/:id/call-logs)', () => {
  const call = { phoneUsed: '+919000000002', callOutcome: 'Connected' as const, durationMinutes: 3, notes: 'Spoke to Asha' };
  it('saves the call at the chosen later time, while Last Activity moves forward only up to now', async () => {
    const k = leadKit();
    const before = Date.now();
    await k.callLogs.add('l1', { ...call, occurredAt: LATER }, owner, 'key-1');
    expect(k.tx.leadActivity.create.mock.calls[0][0].data.occurredAt.toISOString()).toBe(LATER_UTC);
    expectLastActivityCappedAtNow(k.tx.lead.updateMany, before);
  });
  it('refuses a past time with 400 before anything is written', async () => {
    const k = leadKit();
    await expect(k.callLogs.add('l1', { ...call, occurredAt: yesterday() }, owner, 'key-2')).rejects.toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('Stage change (POST leads/:id/stage-change)', () => {
  function stageKit() {
    const tx: any = { $executeRaw: jest.fn(async () => 0), lead: { updateMany: jest.fn(async () => ({ count: 1 })) } };
    const prisma: any = { salesCrmIdempotencyKey: { findUnique: jest.fn(async () => null) }, $transaction: jest.fn(async (callback: any) => callback(tx)) };
    const access: any = { findAccessibleLead: jest.fn(async () => leadRow()) };
    const lifecycle: any = { processLifecycle: jest.fn(async () => ({ activity: { id: 'a1' }, envelopes: [] })) };
    const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
    const real = new SalesCrmIdempotencyService({} as any);
    const idempotency: any = { fingerprint: (p: unknown) => real.fingerprint(p), claim: jest.fn(async () => ({ replay: false, fingerprint: 'f' })) };
    return { tx, prisma, lifecycle, service: new LeadStageService(prisma, access, leadPolicy(), lifecycle, events, idempotency) };
  }
  const base = { stage: 'Cold', comment: 'Spoke to them', followupDueAt: tomorrow() };

  it('dates the stage change with the chosen time instead of the server clock (the Stage Change report reads it)', async () => {
    const ctx = stageKit();
    const before = Date.now();
    await ctx.service.changeStage('l1', { ...base, occurredAt: LATER }, owner);
    expect(ctx.lifecycle.processLifecycle.mock.calls[0][1].activityOccurredAt.toISOString()).toBe(LATER_UTC);
    expectLastActivityCappedAtNow(ctx.tx.lead.updateMany, before);
  });
  it('refuses a past time with 400 before the stage moves', async () => {
    const ctx = stageKit();
    await expect(ctx.service.changeStage('l1', { ...base, occurredAt: yesterday() }, owner)).rejects.toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.tx.lead.updateMany).not.toHaveBeenCalled();
  });
  it('still uses the server clock when no time is sent', async () => {
    const ctx = stageKit();
    const before = Date.now();
    await ctx.service.changeStage('l1', base, owner);
    expect(ctx.lifecycle.processLifecycle.mock.calls[0][1].activityOccurredAt.getTime()).toBeGreaterThanOrEqual(before);
  });
});

describe('Mark follow-up done (POST leads/:id/followups/:followupId/complete)', () => {
  it('dates the "Follow-up Done" activity with the chosen time, while Last Activity moves forward only up to now', async () => {
    const ctx = buildFollowups();
    const before = Date.now();
    await ctx.service.complete('l1', 'f1', { completionNote: 'Spoke to Asha', occurredAt: LATER }, owner);
    expect(ctx.lifecycle.processLifecycle.mock.calls[0][1].activityOccurredAt.toISOString()).toBe(LATER_UTC);
    expectLastActivityCappedAtNow(ctx.tx.lead.updateMany, before);
  });
  it('refuses a past time with 400 before anything is written', async () => {
    const ctx = buildFollowups();
    await expect(ctx.service.complete('l1', 'f1', { completionNote: 'x', occurredAt: yesterday() }, owner)).rejects.toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('Client and Trainer activities', () => {
  function childKit(model: 'salesCrmClientActivity' | 'salesCrmTrainerActivity') {
    const prisma: any = {
      salesCrmClient: { findFirst: jest.fn(async () => ({ id: 'c1' })) },
      salesCrmTrainer: { findFirst: jest.fn(async () => ({ id: 't1', ownerId: 'owner1' })) },
      [model]: { create: jest.fn(async ({ data }: any) => ({ id: 'a1', ...data, createdBy: { id: 'u1', name: 'U' } })), findFirst: jest.fn(async () => null) },
      salesCrmIdempotencyKey: { findUnique: jest.fn(async () => null), create: jest.fn(async ({ data }: any) => data) },
      $transaction: jest.fn(async (callback: any) => callback(prisma)),
    };
    const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
    return { prisma, events, idempotency: new SalesCrmIdempotencyService(prisma) };
  }
  const actor = crmUser('u1', { actions: ['clients.view', 'trainers.view', 'leads.activity.create'] });

  it('a client activity keeps the chosen later time and refuses a past one', async () => {
    const k = childKit('salesCrmClientActivity');
    const service = new ClientChildrenService(k.prisma, k.events, k.idempotency);
    await service.addActivity('c1', { activityType: 'CALL', comment: 'c', occurredAt: LATER } as any, actor);
    expect(k.prisma.salesCrmClientActivity.create.mock.calls[0][0].data.occurredAt.toISOString()).toBe(LATER_UTC);
    await expect(service.addActivity('c1', { activityType: 'CALL', comment: 'c', occurredAt: yesterday() } as any, actor)).rejects.toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(k.prisma.$transaction).toHaveBeenCalledTimes(1);
  });
  it('a trainer activity keeps the chosen later time and refuses a past one', async () => {
    const k = childKit('salesCrmTrainerActivity');
    const service = new TrainerChildrenService(k.prisma, {} as any, k.events, k.idempotency, {} as any);
    await service.addActivity('t1', { activityType: 'Screening call', comment: 'c', occurredAt: LATER } as any, actor);
    expect(k.prisma.salesCrmTrainerActivity.create.mock.calls[0][0].data.occurredAt.toISOString()).toBe(LATER_UTC);
    await expect(service.addActivity('t1', { activityType: 'x', comment: 'c', occurredAt: yesterday() } as any, actor)).rejects.toThrow(OCCURRED_AT_PAST_MESSAGE);
    expect(k.prisma.$transaction).toHaveBeenCalledTimes(1);
  });
  it('without a time the column default (now) applies, as before', async () => {
    const k = childKit('salesCrmClientActivity');
    await new ClientChildrenService(k.prisma, k.events, k.idempotency).addActivity('c1', { activityType: 'CALL', comment: 'c' } as any, actor);
    expect(k.prisma.salesCrmClientActivity.create.mock.calls[0][0].data.occurredAt).toBeUndefined();
  });
});
