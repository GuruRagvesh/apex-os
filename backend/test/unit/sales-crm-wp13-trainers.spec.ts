import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { buildTrainers, T0, trainerRow } from '../helpers/sales-crm-wp13-trainer-fixtures';

const owner = crmUser('owner1', { actions: ['trainers.view', 'trainers.manage'] });
const manager = crmUser('mgr', { actions: ['trainers.view', 'trainers.manage'] });
const viewer = crmUser('viewer', { actions: ['trainers.view'] });
const EXPECTED = T0.toISOString();
const code = (error: any) => error.getResponse().code;
const body = (over: Record<string, any> = {}) => ({ fullName: 'Meera Nova Example', email: 'Meera@Trainers.test', phone: '+91 90000 00020', technologies: ['Python', ' Python ', 'Django'], ...over }) as any;

describe('WP-13 trainers: list, options, requirements', () => {
  it('lists active trainers with paging, every search word, filters and a stable order', async () => {
    const ctx = buildTrainers();
    const result: any = await ctx.service.list({ page: 2, pageSize: 10, search: ' ravi  kumar ', technology: ' Java ', availability: 'AVAILABLE', sortBy: 'name', sortDirection: 'asc' } as any, viewer);
    const args = ctx.trainerDelegate.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ archivedAt: null, availability: 'AVAILABLE', technologies: { has: 'Java' } });
    expect(args.where.AND).toHaveLength(2);
    expect(args.where.AND[0].OR).toHaveLength(4);
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(args.orderBy).toEqual([{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }]);
    expect(result.items[0]).toMatchObject({ id: 't1', averageRating: 4, reviewCount: 3, technologies: ['Java', 'Spring'] });
    expect(result.items[0]).not.toHaveProperty('normalizedPhone');
    expect(result).toMatchObject({ total: 1, page: 2, pageSize: 10, stats: { empanelledTrainers: 1, readyAvailable: 1, assignedOnRole: 1, averageRating: 4.5 } });
  });

  it('sorts by a date or number column with nulls last and a tie-break; never by the rate', async () => {
    const ctx = buildTrainers();
    await ctx.service.list({ page: 1, pageSize: 25, sortBy: 'experienceYears', sortDirection: 'desc' } as any, viewer);
    expect(ctx.trainerDelegate.findMany.mock.calls[0][0].orderBy).toEqual([{ experienceYears: { sort: 'desc', nulls: 'last' } }, { firstName: 'asc' }, { id: 'asc' }]);
  });

  it('a trainer with no reviews has no average and zero reviews', async () => {
    const ctx = buildTrainers({ ratings: [] });
    const result: any = await ctx.service.list({ page: 1, pageSize: 25, sortBy: 'name', sortDirection: 'asc' } as any, viewer);
    expect(result.items[0]).toMatchObject({ averageRating: null, reviewCount: 0 });
  });

  it('options are light and never carry a rate or an e-mail', async () => {
    const ctx = buildTrainers();
    ctx.trainerDelegate.findMany.mockResolvedValue([{ id: 't1', firstName: 'Ravi', lastName: 'Kestrel', technologies: ['Java'], availability: 'AVAILABLE', location: 'Pune' }]);
    const rows = await ctx.service.options({ search: 'rav', technology: 'Java', availability: 'AVAILABLE', limit: 10 } as any);
    expect(ctx.trainerDelegate.findMany.mock.calls[0][0]).toMatchObject({ take: 10, where: { archivedAt: null, availability: 'AVAILABLE', technologies: { has: 'Java' } } });
    expect(rows).toEqual([{ id: 't1', name: 'Ravi Kestrel', technologies: ['Java'], availability: 'AVAILABLE', location: 'Pune' }]);
  });

  it('requirements are 404 for a missing or archived trainer and otherwise go through the read port for this caller', async () => {
    const missing = buildTrainers({ trainer: null });
    await expect(missing.service.listRequirements('nope', { page: 1, pageSize: 5 } as any, viewer)).rejects.toBeInstanceOf(NotFoundException);
    const ctx = buildTrainers();
    await ctx.service.listRequirements('t1', { page: 3, pageSize: 5, search: 'java' } as any, viewer);
    expect(ctx.requirements.listForTrainer).toHaveBeenCalledWith('t1', viewer, { page: 3, pageSize: 5, search: 'java' });
  });
});

describe('WP-13 trainers: rate redaction in every payload (D13-3)', () => {
  it.each([
    ['sourcing.trainer_budget.view', crmUser('someone', { actions: ['trainers.view', 'sourcing.trainer_budget.view'] }), true],
    ['the trainer’s owner without the budget action', crmUser('owner1', { actions: ['trainers.view'] }), true],
    ['an Admin', admin(), true],
    ['a plain trainers.view holder', viewer, false],
    ['trainers.manage without the budget action (not the owner)', manager, false],
  ])('%s: the rate is visible = %s in the list and the detail', async (_who, user, visible) => {
    const expected = visible ? '15000.00' : null;
    const ctx = buildTrainers();
    expect(((await ctx.service.list({ page: 1, pageSize: 25, sortBy: 'name', sortDirection: 'asc' } as any, user)) as any).items[0].dailyRate).toBe(expected);
    expect(((await ctx.service.detail('t1', user)) as any).dailyRate).toBe(expected);
  });

  it('the rate is the only commercial field and is the same key everywhere', async () => {
    const ctx = buildTrainers();
    const detail: any = await ctx.service.detail('t1', viewer);
    expect(Object.keys(detail)).toEqual(expect.arrayContaining(['dailyRate', 'email', 'phone', 'access']));
    expect(detail.dailyRate).toBeNull();
    expect(detail.email).toBe('ravi@trainers.test');
  });
});

describe('WP-13 trainers: detail', () => {
  it('is 404 for a missing or archived trainer (archived rows are filtered in the query)', async () => {
    const ctx = buildTrainers({ trainer: null });
    await expect(ctx.service.detail('nope', viewer)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.trainerDelegate.findFirst.mock.calls[0][0].where).toEqual({ id: 'nope', archivedAt: null });
  });

  const documents = [
    { id: 'd1', category: 'RESUME', status: 'UPLOADED', version: 1, createdAt: T0, file: { fileName: 'cv.pdf', mimeType: 'application/pdf', sizeBytes: BigInt(0), url: 'https://x.test/cv', storageKind: 'EXTERNAL_LINK' } },
    { id: 'd2', category: 'IDENTITY', status: 'UPLOADED', version: 1, createdAt: T0, file: { fileName: 'pan.pdf', mimeType: 'application/pdf', sizeBytes: BigInt(0), url: 'https://x.test/pan', storageKind: 'EXTERNAL_LINK' } },
    { id: 'd3', category: 'CONTRACT', status: 'UPLOADED', version: 2, createdAt: T0, file: { fileName: 'c.pdf', mimeType: 'application/pdf', sizeBytes: BigInt(0), url: 'https://x.test/contract', storageKind: 'EXTERNAL_LINK' } },
  ];

  it.each([
    ['a trainers.view holder sees only the open categories and their links', viewer, ['d1']],
    ['a trainers.manage holder sees every category', manager, ['d1', 'd2', 'd3']],
    ['the owner sees every category', crmUser('owner1', { actions: ['trainers.view'] }), ['d1', 'd2', 'd3']],
    ['an Admin sees every category', admin(), ['d1', 'd2', 'd3']],
  ])('%s', async (_who, user, ids) => {
    const ctx = buildTrainers({ trainer: trainerRow({ documents }) });
    const detail: any = await ctx.service.detail('t1', user);
    expect(detail.documents.map((d: any) => d.id)).toEqual(ids);
    expect(JSON.stringify(detail)).toEqual(ids.includes('d2') ? expect.stringContaining('x.test/pan') : expect.not.stringContaining('x.test/pan'));
    expect(detail.stats.documentCount).toBe(ids.length);
  });

  it('computes the average rating, names a requirement by id only and reports the server-side edit right', async () => {
    const ctx = buildTrainers({ trainer: trainerRow({ feedback: [{ id: 'f1', rating: 5, comment: 'Great', requirementId: 'r1', createdAt: T0, createdBy: { id: 'u', name: 'U' } }, { id: 'f2', rating: 3, comment: null, requirementId: null, createdAt: T0, createdBy: null }] }) });
    const asOwner: any = await ctx.service.detail('t1', owner);
    expect(asOwner.averageRating).toBe(4);
    expect(asOwner.feedback[0]).toEqual({ id: 'f1', rating: 5, comment: 'Great', requirementId: 'r1', createdAt: T0, createdBy: { id: 'u', name: 'U' } });
    expect(asOwner.access).toEqual({ canEdit: true });
    expect(((await ctx.service.detail('t1', viewer)) as any).access).toEqual({ canEdit: false });
    expect(asOwner).not.toHaveProperty('normalizedPhone');
  });
});

describe('WP-13 trainers: create', () => {
  it('creates in one transaction with the creator as owner, normalised identity and a de-duplicated skill list', async () => {
    const ctx = buildTrainers();
    const created: any = await ctx.service.create(body({ dailyRate: 12000, availability: 'ON_LEAVE' }), owner);
    expect(ctx.access.buildMasterMutationCheck).toHaveBeenCalledWith(owner, { ownerId: 'owner1' });
    const data = ctx.trainerDelegate.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ firstName: 'Meera', lastName: 'Nova Example', email: 'meera@trainers.test', normalizedPhone: '919000000020', technologies: ['Python', 'Django'], availability: 'ON_LEAVE', ownerId: 'owner1', dailyRate: 12000 });
    expect(ctx.calls).toEqual(['trainer.create', 'event:trainer.created']);
    expect(ctx.events.deliverAfterCommit).toHaveBeenCalledTimes(1);
    expect(created).toMatchObject({ id: 'new1', dailyRate: '12000', access: { canEdit: true } });
  });

  it('defaults availability to AVAILABLE and never accepts an owner from the body', async () => {
    const ctx = buildTrainers();
    await ctx.service.create(body({ ownerId: 'someone-else' }), owner);
    const data = ctx.trainerDelegate.create.mock.calls[0][0].data;
    expect(data.availability).toBe('AVAILABLE');
    expect(data.ownerId).toBe('owner1');
  });

  it('an out-of-scope creator is 403 with nothing written', async () => {
    const ctx = buildTrainers({ inScope: false });
    await expect(ctx.service.create(body(), manager)).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['email', { email: true }, 'email'],
    ['phone', { phone: true }, 'phone'],
  ])('an exact %s duplicate is 409 SALES_CRM_DUPLICATE_RECORD naming the field, with nothing written', async (_name, duplicates, field) => {
    const ctx = buildTrainers({ duplicates });
    const error: any = await ctx.service.create(body(), owner).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect([code(error), error.getResponse().field]).toEqual(['SALES_CRM_DUPLICATE_RECORD', field]);
    expect(ctx.calls).toEqual([]);
  });

  it('a lost unique race (P2002) maps to the same named 409', async () => {
    const ctx = buildTrainers();
    ctx.trainerDelegate.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: 'x', meta: { target: 'sales_crm_trainers_email_lower_key' } }));
    const error: any = await ctx.service.create(body(), owner).catch((e) => e);
    expect(error.getResponse().field).toBe('email');
    ctx.trainerDelegate.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: 'x', meta: { target: ['normalizedPhone'] } }));
    expect(((await ctx.service.create(body(), owner).catch((e) => e)) as any).getResponse().field).toBe('phone');
  });
});

describe('WP-13 trainers: update and the stale-edit guard (D13-16)', () => {
  it('requires expectedUpdatedAt: missing or invalid is 400 before anything is read', async () => {
    const ctx = buildTrainers();
    await expect(ctx.service.update('t1', { location: 'Delhi' } as any, owner)).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctx.service.update('t1', { location: 'Delhi', expectedUpdatedAt: 'not-a-date' } as any, owner)).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.trainerDelegate.findFirst).not.toHaveBeenCalled();
  });

  it('locks, compares, then writes: the order is lock, update, event', async () => {
    const ctx = buildTrainers();
    const result: any = await ctx.service.update('t1', { location: 'Delhi', availability: 'ASSIGNED_BUSY', expectedUpdatedAt: EXPECTED } as any, owner);
    expect(ctx.calls).toEqual(['lock', 'trainer.update', 'event:trainer.updated']);
    const data = ctx.trainerDelegate.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ location: 'Delhi', availability: 'ASSIGNED_BUSY' });
    expect(data.updatedAt).toBeInstanceOf(Date);
    expect(result.updatedAt).toEqual(new Date(T0.getTime() + 1000));
    expect(ctx.events.record.mock.calls[0][1].metadata).toMatchObject({ trainerId: 't1', changedFields: ['location', 'availability'] });
  });

  it('a stale version is 409 SALES_CRM_STALE_RECORD and writes no row, no audit and no event', async () => {
    const ctx = buildTrainers({ lockedUpdatedAt: new Date(T0.getTime() + 5000) });
    const error: any = await ctx.service.update('t1', { location: 'Delhi', expectedUpdatedAt: EXPECTED } as any, owner).catch((e) => e);
    expect([error.getStatus(), code(error)]).toEqual([409, 'SALES_CRM_STALE_RECORD']);
    expect(ctx.calls).toEqual(['lock']);
    expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
  });

  it('an unchanged version at the same millisecond is accepted', async () => {
    const ctx = buildTrainers({ lockedUpdatedAt: new Date(T0.getTime()) });
    await expect(ctx.service.update('t1', { location: 'Delhi', expectedUpdatedAt: new Date(T0.getTime()).toISOString() } as any, owner)).resolves.toBeDefined();
  });

  it('is 404 for a missing trainer and for one archived after the pre-check, 403 out of scope, 400 with nothing to change', async () => {
    expect(await buildTrainers({ trainer: null }).service.update('x', { location: 'a', expectedUpdatedAt: EXPECTED } as any, owner).catch((e) => e)).toBeInstanceOf(NotFoundException);
    const archived = buildTrainers({ lockedArchivedAt: T0 });
    expect(await archived.service.update('t1', { location: 'a', expectedUpdatedAt: EXPECTED } as any, owner).catch((e) => e)).toBeInstanceOf(NotFoundException);
    const outside = buildTrainers({ inScope: false });
    expect(await outside.service.update('t1', { location: 'a', expectedUpdatedAt: EXPECTED } as any, manager).catch((e) => e)).toBeInstanceOf(ForbiddenException);
    expect(outside.calls).toEqual([]);
    const empty = buildTrainers();
    expect(await empty.service.update('t1', { expectedUpdatedAt: EXPECTED } as any, owner).catch((e) => e)).toBeInstanceOf(BadRequestException);
    expect(empty.calls).toEqual([]);
  });

  it('duplicate checks exclude the trainer itself and name the field', async () => {
    const ctx = buildTrainers({ duplicates: { email: true } });
    const error: any = await ctx.service.update('t1', { email: 'taken@trainers.test', expectedUpdatedAt: EXPECTED } as any, owner).catch((e) => e);
    expect(error.getResponse().field).toBe('email');
    expect(ctx.trainerDelegate.findFirst.mock.calls.find((c: any[]) => c[0].where.email)![0].where).toMatchObject({ email: { equals: 'taken@trainers.test', mode: 'insensitive' }, NOT: { id: 't1' } });
    expect(ctx.calls).toEqual(['lock']);
  });

  it('clearing the phone clears the normalised phone too, and skills are cleaned', async () => {
    const ctx = buildTrainers();
    await ctx.service.update('t1', { phone: '', technologies: ['Go', 'Go ', 'Rust'], expectedUpdatedAt: EXPECTED } as any, owner);
    expect(ctx.trainerDelegate.update.mock.calls[0][0].data).toMatchObject({ phone: '', normalizedPhone: null, technologies: ['Go', 'Rust'] });
  });
});

describe('WP-13 trainers: source rules', () => {
  const read = (file: string) => require('fs').readFileSync(require('path').join(__dirname, '../../src/modules/business/sales-crm/trainers', file), 'utf8');
  it('no trainer file reads a role name, deletes a record or touches notifications or leads', () => {
    for (const file of ['trainers.service.ts', 'trainers.controller.ts', 'trainer-access.policy.ts']) {
      const source = read(file);
      expect(source).not.toMatch(/\.role\b|Role\./);
      expect(source).not.toMatch(/\.delete\(|deleteMany|archivedAt:\s*new Date|salesCrmNotification|prisma\.lead\b/);
    }
  });
});
