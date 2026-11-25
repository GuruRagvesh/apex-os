import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { BadRequestException, ConflictException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { ClientChildrenService } from '../../src/modules/business/sales-crm/clients/client-children.service';
import { ClientsController } from '../../src/modules/business/sales-crm/clients/clients.controller';
import { CompleteClientFollowupDto } from '../../src/modules/business/sales-crm/clients/dto/complete-client-followup.dto';
import { CreateClientActivityDto } from '../../src/modules/business/sales-crm/clients/dto/create-client-activity.dto';
import { CreateClientFollowupDto } from '../../src/modules/business/sales-crm/clients/dto/create-client-followup.dto';
import { CreateClientNoteDto } from '../../src/modules/business/sales-crm/clients/dto/create-client-note.dto';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { crmUser } from '../helpers/sales-crm-wp09-fixtures';

const actor = crmUser('u1', { actions: ['clients.view', 'followups.manage', 'leads.activity.create'] });
const KEY = 'key-client-0001';
const future = () => new Date(Date.now() + 86_400_000).toISOString();
const code = (error: any) => error.getResponse?.().code;

function build(opts: { client?: boolean; followup?: Record<string, any> | null; updateCount?: number } = {}) {
  const order: string[] = [];
  const claims = new Map<string, any>();
  const activityRow = (data: any) => ({ id: 'a1', ...data, createdBy: { id: 'u1', name: 'User One' } });
  const prisma: any = {
    salesCrmClient: { findFirst: jest.fn(async (..._a: any[]) => (opts.client === false ? null : { id: 'c1' })) },
    salesCrmClientActivity: {
      create: jest.fn(async ({ data }: any) => { order.push('activity.create'); return activityRow(data); }),
      findFirst: jest.fn(async (..._a: any[]) => null),
    },
    salesCrmClientNote: { create: jest.fn(async ({ data }: any) => { order.push('note.create'); return { id: 'n1', isPinned: false, createdAt: new Date(), createdBy: { id: 'u1', name: 'User One' }, ...data }; }) },
    salesCrmClientFollowup: {
      create: jest.fn(async ({ data }: any) => { order.push('followup.create'); return { id: 'f1', status: 'Pending', completedAt: null, createdBy: { id: 'u1', name: 'User One' }, ...data }; }),
      findFirst: jest.fn(async (..._a: any[]) => (opts.followup === undefined ? { id: 'f1', status: 'Pending' } : opts.followup)),
      updateMany: jest.fn(async (..._a: any[]) => { order.push('followup.updateMany'); return { count: opts.updateCount ?? 1 }; }),
      findUniqueOrThrow: jest.fn(async (..._a: any[]) => ({ id: 'f1', type: 'Call', nextAction: 'Ring back', comment: null, dueAt: new Date(Date.now() + 1000), status: 'Completed', completedAt: new Date(), createdBy: { id: 'u1', name: 'U' } })),
    },
    salesCrmIdempotencyKey: {
      findUnique: jest.fn(async ({ where }: any) => claims.get(where.key) ?? null),
      create: jest.fn(async ({ data }: any) => { order.push('key.claim'); claims.set(data.key, { ...data, createdAt: new Date(Date.now() - 1000) }); return data; }),
    },
    $transaction: jest.fn(async (callback: any) => { order.push('tx:begin'); const result = await callback(prisma); order.push('tx:commit'); return result; }),
  };
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { order.push(`event:${input.eventType}`); return [{ envelope: input.eventType }]; }),
    deliverAfterCommit: jest.fn((e: any[]) => { order.push(`deliver:${e.length}`); }),
  };
  const idempotency = new SalesCrmIdempotencyService(prisma);
  return { service: new ClientChildrenService(prisma, events, idempotency), prisma, events, order, claims, idempotency };
}

describe('WP-13 client activities', () => {
  const dto = { activityType: 'CALL', comment: '  Discussed renewal  ' } as any;

  it('adds an activity under the client, with the creator and an audit-only event, delivered after commit', async () => {
    const ctx = build();
    const result: any = await ctx.service.addActivity('c1', dto, actor);
    expect(ctx.prisma.salesCrmClientActivity.create.mock.calls[0][0].data).toMatchObject({ clientId: 'c1', activityType: 'CALL', comment: 'Discussed renewal', createdById: 'u1', metadata: {} });
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'client.activity.created', aggregateId: 'c1', actorId: 'u1' });
    expect(ctx.order).toEqual(['tx:begin', 'activity.create', 'event:client.activity.created', 'tx:commit', 'deliver:1']);
    expect(result).toMatchObject({ id: 'a1', activityType: 'CALL', comment: 'Discussed renewal', createdBy: { id: 'u1' } });
  });

  it('is 404 for a missing or archived client and writes nothing', async () => {
    const ctx = build({ client: false });
    await expect(ctx.service.addActivity('c1', dto, actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('without a key it never touches the idempotency table', async () => {
    const ctx = build();
    await ctx.service.addActivity('c1', dto, actor);
    expect(ctx.prisma.salesCrmIdempotencyKey.findUnique).not.toHaveBeenCalled();
    expect(ctx.prisma.salesCrmIdempotencyKey.create).not.toHaveBeenCalled();
  });

  it('a malformed key is 400 before any database work', async () => {
    for (const bad of ['short', 'has spaces here', 'x'.repeat(201)]) {
      const ctx = build();
      await expect(ctx.service.addActivity('c1', dto, actor, bad)).rejects.toBeInstanceOf(BadRequestException);
      expect(ctx.prisma.salesCrmClient.findFirst).not.toHaveBeenCalled();
    }
  });

  it('claims the key inside the write transaction and stores it with the activity', async () => {
    const ctx = build();
    await ctx.service.addActivity('c1', dto, actor, KEY);
    expect(ctx.order.slice(0, 4)).toEqual(['tx:begin', 'key.claim', 'activity.create', 'event:client.activity.created']);
    expect(ctx.prisma.salesCrmClientActivity.create.mock.calls[0][0].data.metadata).toEqual({ idempotencyKey: KEY });
    expect([...ctx.claims.keys()]).toEqual([`client-activity:u1:${KEY}`]);
  });

  it('an identical replay returns the first result and writes nothing more', async () => {
    const ctx = build();
    await ctx.service.addActivity('c1', dto, actor, KEY);
    const first = ctx.prisma.salesCrmClientActivity.create.mock.results[0].value;
    ctx.prisma.salesCrmClientActivity.findFirst.mockImplementation(async () => first);
    ctx.order.length = 0;
    const replay: any = await ctx.service.addActivity('c1', dto, actor, KEY);
    expect(replay).toMatchObject({ id: 'a1', activityType: 'CALL' });
    expect(ctx.prisma.salesCrmClientActivity.create).toHaveBeenCalledTimes(1);
    expect(ctx.events.record).toHaveBeenCalledTimes(1);
    expect(ctx.order).toEqual([]);
    expect(ctx.prisma.salesCrmClientActivity.findFirst.mock.calls[0][0].where).toEqual({ clientId: 'c1', createdById: 'u1', metadata: { path: ['idempotencyKey'], equals: KEY } });
  });

  it('the same key with different content is 409 SALES_CRM_IDEMPOTENCY_CONFLICT', async () => {
    const ctx = build();
    await ctx.service.addActivity('c1', dto, actor, KEY);
    const error: any = await ctx.service.addActivity('c1', { ...dto, comment: 'something else' }, actor, KEY).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(code(error)).toBe('SALES_CRM_IDEMPOTENCY_CONFLICT');
    expect(ctx.prisma.salesCrmClientActivity.create).toHaveBeenCalledTimes(1);
  });

  it('a key from another person is a different key (keys are per actor)', async () => {
    const ctx = build();
    await ctx.service.addActivity('c1', dto, actor, KEY);
    await ctx.service.addActivity('c1', dto, crmUser('u2', { actions: ['clients.view'] }), KEY);
    expect(ctx.prisma.salesCrmClientActivity.create).toHaveBeenCalledTimes(2);
  });

  it('a lost race (the key was claimed between the lookup and the claim) returns the winner’s result', async () => {
    const ctx = build();
    const winner = { id: 'a-win', activityType: 'CALL', comment: 'Discussed renewal', occurredAt: new Date(), createdBy: null };
    ctx.prisma.salesCrmIdempotencyKey.create.mockImplementationOnce(async ({ data }: any) => {
      ctx.claims.set(data.key, { ...data, createdAt: new Date() });
      throw new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' });
    });
    ctx.prisma.salesCrmClientActivity.findFirst.mockResolvedValue(winner);
    const result: any = await ctx.service.addActivity('c1', dto, actor, KEY);
    expect(result.id).toBe('a-win');
    expect(ctx.prisma.salesCrmClientActivity.create).not.toHaveBeenCalled();
  });

  it('a failed write does not leave a replayable claim behind (the claim is inside the transaction that failed)', async () => {
    const ctx = build();
    ctx.prisma.salesCrmClientActivity.create.mockRejectedValueOnce(new Error('disk full'));
    ctx.prisma.$transaction.mockImplementationOnce(async (callback: any) => { const snapshot = new Map(ctx.claims); try { return await callback(ctx.prisma); } catch (error) { ctx.claims.clear(); snapshot.forEach((v, k) => ctx.claims.set(k, v)); throw error; } });
    await expect(ctx.service.addActivity('c1', dto, actor, KEY)).rejects.toThrow('disk full');
    expect(ctx.claims.size).toBe(0);
    await expect(ctx.service.addActivity('c1', dto, actor, KEY)).resolves.toMatchObject({ id: 'a1' }); // the retry can use the same key
  });
});

describe('WP-13 client notes', () => {
  it('defaults to OWNER visibility, accepts the shared one, trims, and delivers after commit', async () => {
    const ctx = build();
    const first: any = await ctx.service.addNote('c1', { body: '  Prefers email  ' } as any, actor);
    expect(ctx.prisma.salesCrmClientNote.create.mock.calls[0][0].data).toMatchObject({ clientId: 'c1', body: 'Prefers email', visibility: 'OWNER', createdById: 'u1' });
    expect(first.visibility).toBe('OWNER');
    await ctx.service.addNote('c1', { body: 'x', visibility: 'ALL_AUTHORIZED_USERS', category: 'Billing' } as any, actor);
    expect(ctx.prisma.salesCrmClientNote.create.mock.calls[1][0].data).toMatchObject({ visibility: 'ALL_AUTHORIZED_USERS', category: 'Billing' });
    expect(ctx.order.slice(0, 4)).toEqual(['tx:begin', 'note.create', 'event:client.note.created', 'tx:commit']);
    expect(ctx.order[4]).toBe('deliver:1');
  });

  it('is 404 for an archived client', async () => {
    await expect(build({ client: false }).service.addNote('c1', { body: 'x' } as any, actor)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('WP-13 client follow-ups', () => {
  const dto = () => ({ type: 'Email', nextAction: 'Send proposal', comment: 'after the demo', dueAt: future() }) as any;

  it('adds a Pending follow-up with the creator, an audit-only event, and no lead involvement', async () => {
    const ctx = build();
    const body = dto();
    const result: any = await ctx.service.addFollowup('c1', body, actor);
    expect(ctx.prisma.salesCrmClientFollowup.create.mock.calls[0][0].data).toMatchObject({ clientId: 'c1', type: 'Email', nextAction: 'Send proposal', comment: 'after the demo', createdById: 'u1' });
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'client.followup.created', aggregateId: 'c1' });
    expect(result).toMatchObject({ status: 'Pending', isOverdue: false });
    expect(ctx.prisma.lead).toBeUndefined(); // no lead delegate: nextFollowUpAt cannot be touched
  });

  it('rejects a due time that is not in the future (400) before any database work', async () => {
    const ctx = build();
    await expect(ctx.service.addFollowup('c1', { ...dto(), dueAt: '2020-01-01T00:00:00.000Z' }, actor)).rejects.toThrow('Follow-up date must be in the future');
    await expect(ctx.service.addFollowup('c1', { ...dto(), dueAt: new Date(Date.now() - 1000).toISOString() }, actor)).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctx.service.addFollowup('c1', { ...dto(), dueAt: 'garbage' }, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('is 404 for an archived client', async () => {
    await expect(build({ client: false }).service.addFollowup('c1', dto(), actor)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('an identical replay finds the first row (same client, person, type, action and due time, after the claim) and writes nothing', async () => {
    const ctx = build();
    const body = dto();
    await ctx.service.addFollowup('c1', body, actor, KEY);
    const first = await ctx.prisma.salesCrmClientFollowup.create.mock.results[0].value;
    ctx.prisma.salesCrmClientFollowup.findFirst.mockImplementation(async () => first);
    const replay: any = await ctx.service.addFollowup('c1', body, actor, KEY);
    expect(replay.id).toBe('f1');
    expect(ctx.prisma.salesCrmClientFollowup.create).toHaveBeenCalledTimes(1);
    expect(ctx.events.record).toHaveBeenCalledTimes(1);
    const where = ctx.prisma.salesCrmClientFollowup.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ clientId: 'c1', createdById: 'u1', type: 'Email', nextAction: 'Send proposal' });
    expect(where.createdAt.gte).toBeInstanceOf(Date);
  });

  it('a different follow-up under the same key is 409 SALES_CRM_IDEMPOTENCY_CONFLICT', async () => {
    const ctx = build();
    const body = dto();
    await ctx.service.addFollowup('c1', body, actor, KEY);
    const error: any = await ctx.service.addFollowup('c1', { ...body, nextAction: 'Another thing' }, actor, KEY).catch((e) => e);
    expect(code(error)).toBe('SALES_CRM_IDEMPOTENCY_CONFLICT');
    expect(ctx.prisma.salesCrmClientFollowup.create).toHaveBeenCalledTimes(1);
  });

  it('a replay whose row cannot be found is a controlled 409, never a second row', async () => {
    const ctx = build();
    const body = dto();
    await ctx.service.addFollowup('c1', body, actor, KEY);
    ctx.prisma.salesCrmClientFollowup.findFirst.mockResolvedValue(null);
    const error: any = await ctx.service.addFollowup('c1', body, actor, KEY).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(ctx.prisma.salesCrmClientFollowup.create).toHaveBeenCalledTimes(1);
  });
});

describe('WP-13 completing a client follow-up', () => {
  const note = { completionNote: '  Spoke to procurement  ' } as any;

  it('guards the state change on Pending, records the note as a client activity and an audit-only event', async () => {
    const ctx = build();
    const result: any = await ctx.service.completeFollowup('c1', 'f1', note, actor);
    expect(ctx.prisma.salesCrmClientFollowup.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'f1', clientId: 'c1', status: 'Pending' }, data: { status: 'Completed', completedAt: expect.any(Date) } });
    const activity = ctx.prisma.salesCrmClientActivity.create.mock.calls[0][0].data;
    expect(activity).toMatchObject({ clientId: 'c1', activityType: 'NOTE', createdById: 'u1', metadata: { followupId: 'f1' } });
    expect(activity.comment).toContain('Spoke to procurement');
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'client.followup.completed', aggregateId: 'c1' });
    expect(ctx.order).toEqual(['tx:begin', 'followup.updateMany', 'activity.create', 'event:client.followup.completed', 'tx:commit', 'deliver:1']);
    expect(result.status).toBe('Completed');
  });

  it.each([
    ['a follow-up that is not on this client', null, NotFoundException],
    ['a follow-up that is already completed (400)', { id: 'f1', status: 'Completed' }, BadRequestException],
  ])('%s', async (_name, followup, expected) => {
    const ctx = build({ followup });
    await expect(ctx.service.completeFollowup('c1', 'f1', note, actor)).rejects.toBeInstanceOf(expected as any);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('an archived client is 404', async () => {
    await expect(build({ client: false }).service.completeFollowup('c1', 'f1', note, actor)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('losing the race (the guarded update matches nothing) is 409 SALES_CRM_FOLLOWUP_CONFLICT and writes nothing else', async () => {
    const ctx = build({ updateCount: 0 });
    const error: any = await ctx.service.completeFollowup('c1', 'f1', note, actor).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(code(error)).toBe('SALES_CRM_FOLLOWUP_CONFLICT');
    expect(ctx.prisma.salesCrmClientActivity.create).not.toHaveBeenCalled();
    expect(ctx.events.record).not.toHaveBeenCalled();
    expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
  });
});

describe('WP-13 client children: validation, guards and boundaries', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const check = (metatype: any, value: any) => pipe.transform(value, { type: 'body', metatype });

  it.each([
    [CreateClientActivityDto, { activityType: 'CALL', comment: 'x' }, true],
    [CreateClientActivityDto, { activityType: 'FAX', comment: 'x' }, false],
    [CreateClientActivityDto, { activityType: 'CALL', comment: '   ' }, false],
    [CreateClientActivityDto, { activityType: 'CALL', comment: 'x', createdById: 'u9' }, false],
    [CreateClientActivityDto, { activityType: 'CALL', comment: 'x', occurredAt: 'soon' }, false],
    [CreateClientNoteDto, { body: 'x' }, true],
    [CreateClientNoteDto, { body: 'x', visibility: 'ALL_AUTHORIZED_USERS', category: 'Billing' }, true],
    [CreateClientNoteDto, { body: 'x', visibility: 'PUBLIC' }, false],
    [CreateClientNoteDto, { body: '' }, false],
    [CreateClientNoteDto, { body: 'x', isPinned: true }, false],
    [CreateClientFollowupDto, { type: 'Call', nextAction: 'x', dueAt: '2099-01-01T10:00:00+05:30' }, true],
    [CreateClientFollowupDto, { type: 'Call', nextAction: 'x', dueAt: '2099-01-01T10:00:00' }, false], // no zone
    [CreateClientFollowupDto, { type: 'Call', nextAction: 'x' }, false],
    [CreateClientFollowupDto, { type: 'Call', nextAction: 'x', dueAt: '2099-01-01T10:00:00Z', status: 'Completed' }, false],
    [CreateClientFollowupDto, { type: 'Call', nextAction: 'x'.repeat(501), dueAt: '2099-01-01T10:00:00Z' }, false],
    [CompleteClientFollowupDto, { completionNote: 'done' }, true],
    [CompleteClientFollowupDto, { completionNote: '  ' }, false],
    [CompleteClientFollowupDto, {}, false],
  ])('%p %j validates: %s', async (metatype, value, ok) => {
    if (ok) await expect(check(metatype, value)).resolves.toBeDefined();
    else await expect(check(metatype, value)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['addActivity', ['leads.activity.create', 'clients.view']],
    ['addNote', ['leads.activity.create', 'clients.view']],
    ['addFollowup', ['followups.manage', 'clients.view']],
    ['completeFollowup', ['followups.manage', 'clients.view']],
  ])('%s requires both %j', (method, actions) => {
    const entries = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (ClientsController.prototype as any)[method]) ?? [];
    expect(entries.flatMap((entry: any) => entry.actions ?? []).sort()).toEqual([...actions].sort());
  });

  it('there is no edit, delete or cancel route for client follow-ups, and no notification or lead code in the service', () => {
    const controller = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/clients/clients.controller.ts'), 'utf8');
    expect(controller).not.toMatch(/@(Put|Delete)\(/);
    expect(controller).not.toMatch(/@Patch\(':id\/followups/);
    const service = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/clients/client-children.service.ts'), 'utf8');
    expect(service).not.toMatch(/Cancelled|CANCELLED|recalculateNextFollowUpAt|salesCrmNotification|persistNewBatch|prisma\.lead\b/);
  });
});
