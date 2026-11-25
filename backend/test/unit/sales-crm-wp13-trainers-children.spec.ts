import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { SalesCrmRequirementReadDefaultProvider } from '../../src/modules/business/sales-crm/common/sales-crm-requirement-read.default-provider';
import { CreateTrainerActivityDto } from '../../src/modules/business/sales-crm/trainers/dto/create-trainer-activity.dto';
import { CreateTrainerFeedbackDto } from '../../src/modules/business/sales-crm/trainers/dto/create-trainer-feedback.dto';
import { RegisterTrainerDocumentDto } from '../../src/modules/business/sales-crm/trainers/dto/register-trainer-document.dto';
import { TrainerAccessPolicy } from '../../src/modules/business/sales-crm/trainers/trainer-access.policy';
import { TrainerChildrenService } from '../../src/modules/business/sales-crm/trainers/trainer-children.service';
import { crmUser } from '../helpers/sales-crm-wp09-fixtures';

const actor = crmUser('u1', { actions: ['trainers.view', 'trainers.manage', 'leads.activity.create', 'requirements.manage'] });
const KEY = 'key-trainer-0001';
const code = (error: any) => error.getResponse?.().code;

function build(opts: { trainer?: boolean; inScope?: boolean; canView?: boolean; lastVersion?: number | null; lockedArchivedAt?: Date | null } = {}) {
  const order: string[] = [];
  const claims = new Map<string, any>();
  const prisma: any = {
    salesCrmTrainer: { findFirst: jest.fn(async (..._a: any[]) => (opts.trainer === false ? null : { id: 't1', ownerId: 'owner1' })) },
    salesCrmTrainerActivity: {
      create: jest.fn(async ({ data }: any) => { order.push('activity.create'); return { id: 'a1', ...data, createdBy: { id: 'u1', name: 'User One' } }; }),
      findFirst: jest.fn(async (..._a: any[]) => null),
    },
    salesCrmTrainerFeedback: { create: jest.fn(async ({ data }: any) => { order.push('feedback.create'); return { id: 'f1', createdAt: new Date(), comment: null, requirementId: null, ...data, createdBy: { id: 'u1', name: 'User One' } }; }) },
    salesCrmTrainerDocument: {
      aggregate: jest.fn(async (..._a: any[]) => { order.push('version.read'); return { _max: { version: opts.lastVersion ?? null } }; }),
      create: jest.fn(async ({ data }: any) => { order.push('document.create'); return { id: 'd1', createdAt: new Date(), status: data.status, version: data.version, category: data.category, file: { fileName: 'cv.pdf', mimeType: 'text/uri-list', sizeBytes: BigInt(0), url: 'https://files.test/cv' } }; }),
    },
    salesCrmFile: { create: jest.fn(async ({ data }: any) => { order.push('file.create'); return { id: 'file1', ...data }; }) },
    salesCrmIdempotencyKey: {
      findUnique: jest.fn(async ({ where }: any) => claims.get(where.key) ?? null),
      create: jest.fn(async ({ data }: any) => { order.push('key.claim'); claims.set(data.key, { ...data, createdAt: new Date(Date.now() - 1000) }); return data; }),
    },
    $queryRaw: jest.fn(async (..._a: any[]) => { order.push('lock'); return [{ id: 't1', archivedAt: opts.lockedArchivedAt ?? null }]; }),
    $transaction: jest.fn(async (callback: any) => { order.push('tx:begin'); const result = await callback(prisma); order.push('tx:commit'); return result; }),
  };
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { order.push(`event:${input.eventType}`); return [{ envelope: input.eventType }]; }),
    deliverAfterCommit: jest.fn((e: any[]) => { order.push(`deliver:${e.length}`); }),
  };
  const access: any = { buildMasterMutationCheck: jest.fn(async (..._a: any[]) => { if (opts.inScope === false) throw new ForbiddenException('outside scope'); }) };
  const policy = new TrainerAccessPolicy(access, new AccessPolicyService(prisma));
  const requirements: any = { canView: jest.fn(async (..._a: any[]) => opts.canView ?? true) };
  const idempotency = new SalesCrmIdempotencyService(prisma);
  return { service: new TrainerChildrenService(prisma, policy, events, idempotency, requirements), prisma, events, order, claims, requirements, access };
}

describe('WP-13 trainer activities', () => {
  const dto = { activityType: 'Screening call', comment: '  Strong on Spring  ' } as any;

  it('adds an activity under the trainer with an audit-only event, delivered after commit', async () => {
    const ctx = build();
    const result: any = await ctx.service.addActivity('t1', dto, actor);
    expect(ctx.prisma.salesCrmTrainerActivity.create.mock.calls[0][0].data).toMatchObject({ trainerId: 't1', activityType: 'Screening call', createdById: 'u1', metadata: {} });
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'trainer.activity.created', aggregateId: 't1', actorId: 'u1' });
    expect(ctx.order).toEqual(['tx:begin', 'activity.create', 'event:trainer.activity.created', 'tx:commit', 'deliver:1']);
    expect(result).toMatchObject({ id: 'a1', activityType: 'Screening call', createdBy: { id: 'u1' } });
  });

  it('is 404 for a missing or archived trainer and writes nothing', async () => {
    const ctx = build({ trainer: false });
    await expect(ctx.service.addActivity('nope', dto, actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('claims the key inside the transaction, stores it in metadata and replays an identical request', async () => {
    const ctx = build();
    await ctx.service.addActivity('t1', dto, actor, KEY);
    expect(ctx.order.slice(0, 3)).toEqual(['tx:begin', 'key.claim', 'activity.create']);
    expect(ctx.prisma.salesCrmTrainerActivity.create.mock.calls[0][0].data.metadata).toEqual({ idempotencyKey: KEY });
    ctx.prisma.salesCrmTrainerActivity.findFirst.mockResolvedValue({ id: 'a1', activityType: 'Screening call', comment: 'Strong on Spring', occurredAt: new Date(), createdBy: null });
    const replay: any = await ctx.service.addActivity('t1', dto, actor, KEY);
    expect(replay.id).toBe('a1');
    expect(ctx.prisma.salesCrmTrainerActivity.create).toHaveBeenCalledTimes(1);
  });

  it('the same key with another body is 409 SALES_CRM_IDEMPOTENCY_CONFLICT and writes nothing', async () => {
    const ctx = build();
    await ctx.service.addActivity('t1', dto, actor, KEY);
    const error: any = await ctx.service.addActivity('t1', { ...dto, comment: 'changed' }, actor, KEY).catch((e) => e);
    expect([error.getStatus(), code(error)]).toEqual([409, 'SALES_CRM_IDEMPOTENCY_CONFLICT']);
    expect(ctx.prisma.salesCrmTrainerActivity.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a malformed key with 400 before any database work', async () => {
    const ctx = build();
    await expect(ctx.service.addActivity('t1', dto, actor, 'short')).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.prisma.salesCrmTrainer.findFirst).not.toHaveBeenCalled();
  });
});

describe('WP-13 trainer feedback', () => {
  it('adds feedback with the creator and an audit-only event, with no requirement check when none is named', async () => {
    const ctx = build();
    const result: any = await ctx.service.addFeedback('t1', { rating: 4, comment: 'Good' } as any, actor);
    expect(ctx.requirements.canView).not.toHaveBeenCalled();
    expect(ctx.prisma.salesCrmTrainerFeedback.create.mock.calls[0][0].data).toMatchObject({ trainerId: 't1', rating: 4, comment: 'Good', createdById: 'u1' });
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'trainer.feedback.created', metadata: { trainerId: 't1', rating: 4, requirementId: null } });
    expect(ctx.order).toEqual(['tx:begin', 'feedback.create', 'event:trainer.feedback.created', 'tx:commit', 'deliver:1']);
    expect(result).toMatchObject({ id: 'f1', rating: 4 });
  });

  it('a requirement the caller may view is accepted; one they may not (or that does not exist) is 404 and nothing is written', async () => {
    const ok = build({ canView: true });
    await ok.service.addFeedback('t1', { rating: 5, requirementId: 'r1' } as any, actor);
    expect(ok.requirements.canView).toHaveBeenCalledWith('r1', actor);
    expect(ok.prisma.salesCrmTrainerFeedback.create.mock.calls[0][0].data.requirementId).toBe('r1');

    const hidden = build({ canView: false });
    const error: any = await hidden.service.addFeedback('t1', { rating: 5, requirementId: 'r2' } as any, actor).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect(hidden.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('is 404 for a missing trainer before the requirement is looked at', async () => {
    const ctx = build({ trainer: false });
    await expect(ctx.service.addFeedback('nope', { rating: 3, requirementId: 'r1' } as any, actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.requirements.canView).not.toHaveBeenCalled();
  });
});

describe('WP-13 trainer document links', () => {
  const dto = (over: Record<string, any> = {}) => ({ category: 'RESUME', fileName: 'cv.pdf', url: 'https://files.test/cv', ...over }) as any;

  it('locks the trainer, takes the next version for the category, stores an external link and records an audit-only event', async () => {
    const ctx = build({ lastVersion: 2 });
    const result: any = await ctx.service.registerDocumentLink('t1', dto({ sizeBytes: 1200, mimeType: 'application/pdf' }), actor);
    expect(ctx.order).toEqual(['tx:begin', 'lock', 'version.read', 'file.create', 'document.create', 'event:trainer.document.registered', 'tx:commit', 'deliver:1']);
    expect(ctx.prisma.salesCrmTrainerDocument.aggregate.mock.calls[0][0].where).toEqual({ trainerId: 't1', category: 'RESUME' });
    const file = ctx.prisma.salesCrmFile.create.mock.calls[0][0].data;
    expect(file).toMatchObject({ storageKind: 'EXTERNAL_LINK', fileName: 'cv.pdf', mimeType: 'application/pdf', url: 'https://files.test/cv', uploadedById: 'u1' });
    expect(file.sizeBytes).toBe(BigInt(1200));
    expect(file.storageKey).toMatch(/^external:trainer:t1:[0-9a-f]{64}$/);
    expect(ctx.prisma.salesCrmTrainerDocument.create.mock.calls[0][0].data).toMatchObject({ trainerId: 't1', category: 'RESUME', status: 'UPLOADED', version: 3 });
    expect(result).toMatchObject({ id: 'd1', category: 'RESUME', version: 3, url: 'https://files.test/cv' });
  });

  it('the first document of a category is version 1, and the audit trail never carries the link', async () => {
    const ctx = build({ lastVersion: null });
    await ctx.service.registerDocumentLink('t1', dto(), actor);
    expect(ctx.prisma.salesCrmTrainerDocument.create.mock.calls[0][0].data.version).toBe(1);
    const metadata = ctx.events.record.mock.calls[0][1].metadata;
    expect(metadata).toMatchObject({ trainerId: 't1', documentId: 'd1', category: 'RESUME', version: 1 });
    expect(JSON.stringify(metadata)).not.toContain('files.test');
  });

  it.each(['ftp://files.test/cv', 'javascript:alert(1)', 'https://user:secret@files.test/cv', 'https://admin@files.test/cv', 'not a url', '//files.test/cv'])('refuses the link %s with 400 SALES_CRM_EXTERNAL_LINK_INVALID before anything is read', async (url) => {
    const ctx = build();
    const error: any = await ctx.service.registerDocumentLink('t1', dto({ url }), actor).catch((e) => e);
    expect([error.getStatus(), code(error)]).toEqual([400, 'SALES_CRM_EXTERNAL_LINK_INVALID']);
    expect(ctx.prisma.salesCrmTrainer.findFirst).not.toHaveBeenCalled();
  });

  it('is 404 for a missing trainer, 403 outside the caller’s scope, and 404 if the trainer was archived after the pre-check', async () => {
    expect(await build({ trainer: false }).service.registerDocumentLink('x', dto(), actor).catch((e) => e)).toBeInstanceOf(NotFoundException);
    const outside = build({ inScope: false });
    expect(await outside.service.registerDocumentLink('t1', dto(), actor).catch((e) => e)).toBeInstanceOf(ForbiddenException);
    expect(outside.prisma.$transaction).not.toHaveBeenCalled();
    const archived = build({ lockedArchivedAt: new Date() });
    expect(await archived.service.registerDocumentLink('t1', dto(), actor).catch((e) => e)).toBeInstanceOf(NotFoundException);
    expect(archived.prisma.salesCrmFile.create).not.toHaveBeenCalled();
  });

  it('registering the same link twice for a trainer is 409 naming the url (the unique file key is the backstop)', async () => {
    const ctx = build();
    ctx.prisma.salesCrmFile.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: 'x', meta: { target: ['storageKey'] } }));
    const error: any = await ctx.service.registerDocumentLink('t1', dto(), actor).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect([code(error), error.getResponse().field]).toEqual(['SALES_CRM_DUPLICATE_RECORD', 'url']);
  });
});

describe('WP-13 trainer children: DTO validation', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const check = (type: any, value: any) => pipe.transform(value, { type: 'body', metatype: type });

  it('activity: trims, requires type and comment, rejects extras', async () => {
    expect(await check(CreateTrainerActivityDto, { activityType: ' Call ', comment: ' x ' })).toMatchObject({ activityType: 'Call', comment: 'x' });
    for (const bad of [{ activityType: '', comment: 'x' }, { activityType: 'Call' }, { activityType: 'Call', comment: 'x', createdById: 'u9' }, { activityType: 'x'.repeat(101), comment: 'x' }]) {
      await expect(check(CreateTrainerActivityDto, bad)).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('feedback: rating 1 to 5 as a whole number, optional comment and requirement id', async () => {
    expect(await check(CreateTrainerFeedbackDto, { rating: '4', comment: ' ', requirementId: 'req_1' })).toMatchObject({ rating: 4, comment: undefined, requirementId: 'req_1' });
    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 2.5 }, {}, { rating: 3, requirementId: 'has space' }, { rating: 3, trainerId: 't9' }]) {
      await expect(check(CreateTrainerFeedbackDto, bad)).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('document link: known categories, http(s) url up to 1,000 characters, optional type and size', async () => {
    expect(await check(RegisterTrainerDocumentDto, { category: 'CERTIFICATE', fileName: ' c.pdf ', url: ' https://x.test/c ', sizeBytes: '10' })).toMatchObject({ category: 'CERTIFICATE', fileName: 'c.pdf', url: 'https://x.test/c', sizeBytes: 10 });
    for (const bad of [{ category: 'PASSPORT', fileName: 'a', url: 'https://x.test' }, { category: 'RESUME', fileName: 'a', url: 'ftp://x.test' }, { category: 'RESUME', fileName: 'a', url: `https://x.test/${'a'.repeat(1000)}` }, { category: 'RESUME', fileName: '', url: 'https://x.test' }, { category: 'RESUME', fileName: 'a', url: 'https://x.test', sizeBytes: -1 }, { category: 'RESUME', fileName: 'a', url: 'https://x.test', fileId: 'f1' }]) {
      await expect(check(RegisterTrainerDocumentDto, bad)).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});

describe('WP-13 default requirement provider: canView', () => {
  const provider = (found: any) => {
    const prisma: any = { requirement: { findFirst: jest.fn(async (..._a: any[]) => found) } };
    return { provider: new SalesCrmRequirementReadDefaultProvider(prisma, new AccessPolicyService(prisma)), prisma };
  };

  it('an administrator is not restricted; anyone else is limited to requirements they own; unknown ids are false', async () => {
    const asAdmin = provider({ id: 'r1' });
    expect(await asAdmin.provider.canView('r1', crmUser('a', { role: 'ADMIN' }))).toBe(true);
    expect(asAdmin.prisma.requirement.findFirst.mock.calls[0][0].where).toEqual({ id: 'r1' });
    const asUser = provider(null);
    expect(await asUser.provider.canView('r1', crmUser('u1'))).toBe(false);
    expect(asUser.prisma.requirement.findFirst.mock.calls[0][0].where).toEqual({ id: 'r1', ownerId: 'u1' });
  });
});

describe('WP-13 trainer children: source rules', () => {
  const source = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/trainers/trainer-children.service.ts'), 'utf8');
  it('reads no role name, has no upload, delete or notification path and never copies a link into events', () => {
    expect(source).not.toMatch(/\.role\b|Role\./);
    expect(source).not.toMatch(/\.delete\(|deleteMany|salesCrmNotification|persistNewBatch|prisma\.lead\b|uploads|storeCrmFile|CLOUDINARY/);
    expect(source).not.toMatch(/metadata: \{[^}]*url/);
  });
});
