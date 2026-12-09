import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { buildClients, clientRow, T0 } from '../helpers/sales-crm-wp13-fixtures';

const owner = crmUser('owner1', { actions: ['clients.view', 'clients.manage'] });
const manager = crmUser('mgr', { actions: ['clients.view', 'clients.manage'] });
const viewer = crmUser('viewer', { actions: ['clients.view'] });
const EXPECTED = T0.toISOString();
const code = (error: any) => error.getResponse().code;
const body = (over: Record<string, any> = {}) => ({ companyName: 'Beta Labs', industry: 'IT', classification: 'SMB', status: 'Active', pocFullName: 'Ravi Kestrel Sample', pocDesignation: 'CTO', pocEmail: 'Ravi@Beta.test', pocPhone: '+91 90000 00002', ...over }) as any;

describe('WP-13 clients: list, options, contacts, requirements', () => {
  it('lists active clients with paging, filters and a stable order, and no commercial fields', async () => {
    const ctx = buildClients();
    const result: any = await ctx.service.list({ page: 2, pageSize: 10, search: ' acme ', status: 'Active', classification: 'Enterprise', ownerId: 'owner1', sortBy: 'companyName', sortDirection: 'asc' } as any, viewer);
    const args = ctx.clientDelegate.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ archivedAt: null, status: 'Active', classification: 'Enterprise', ownerId: 'owner1' });
    expect(args.where.OR).toHaveLength(3);
    expect(args.where.OR[0]).toEqual({ companyName: { contains: 'acme', mode: 'insensitive' } });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(args.orderBy).toEqual([{ companyName: 'asc' }, { id: 'asc' }]);
    const item = result.items[0];
    expect(item).toMatchObject({ id: 'c1', companyName: 'Acme Corp', requirementCount: 2, primaryContact: expect.objectContaining({ email: 'asha@acme.test' }) });
    expect(item).not.toHaveProperty('paymentTerms');
    expect(item).not.toHaveProperty('logisticsValue');
    expect(item).not.toHaveProperty('normalizedCompanyName');
    expect(result).toMatchObject({ total: 1, page: 2, pageSize: 10 });
  });

  it('sorts by a date column with nulls last and a tie-break on name and id', async () => {
    const ctx = buildClients();
    await ctx.service.list({ page: 1, pageSize: 25, sortBy: 'empanelledAt', sortDirection: 'desc' } as any, viewer);
    expect(ctx.clientDelegate.findMany.mock.calls[0][0].orderBy).toEqual([{ empanelledAt: { sort: 'desc', nulls: 'last' } }, { companyName: 'asc' }, { id: 'asc' }]);
  });

  it('stat strip counts come from the database and the requirement figures from the read port for this caller', async () => {
    const ctx = buildClients();
    const result: any = await ctx.service.list({ page: 1, pageSize: 25, sortBy: 'companyName', sortDirection: 'asc' } as any, viewer);
    expect(result.stats).toEqual({ totalClients: 1, empanelledClients: 1, repeatClients: 1, totalRequirements: 7 });
    expect(ctx.requirements.summary).toHaveBeenCalledWith(viewer);
    expect(ctx.requirements.countsForClients).toHaveBeenCalledWith(viewer, ['c1']);
  });

  it('options are light: id, name, status and the primary contact only', async () => {
    const ctx = buildClients();
    ctx.clientDelegate.findMany.mockResolvedValue([{ id: 'c1', companyName: 'Acme Corp', status: 'Active', contacts: [{ id: 'k1', firstName: 'Asha', lastName: 'Rix' }] }, { id: 'c2', companyName: 'Zed', status: 'Active', contacts: [] }]);
    const rows = await ctx.service.options({ search: ' ac ', limit: 10 } as any);
    expect(ctx.clientDelegate.findMany.mock.calls[0][0]).toMatchObject({ where: { archivedAt: null, companyName: { contains: 'ac', mode: 'insensitive' } }, take: 10 });
    expect(rows).toEqual([{ id: 'c1', companyName: 'Acme Corp', status: 'Active', primaryContact: { id: 'k1', name: 'Asha Rix' } }, { id: 'c2', companyName: 'Zed', status: 'Active', primaryContact: null }]);
  });

  it('contacts and requirements are 404 for a missing or archived client, and requirements go through the read port', async () => {
    const missing = buildClients({ client: null });
    await expect(missing.service.contacts('nope')).rejects.toBeInstanceOf(NotFoundException);
    await expect(missing.service.listRequirements('nope', { page: 1, pageSize: 5 } as any, viewer)).rejects.toBeInstanceOf(NotFoundException);
    const ctx = buildClients();
    expect((await ctx.service.contacts('c1'))).toHaveLength(1);
    await ctx.service.listRequirements('c1', { page: 3, pageSize: 5, search: 'java' } as any, viewer);
    expect(ctx.requirements.listForClient).toHaveBeenCalledWith('c1', viewer, { page: 3, pageSize: 5, search: 'java' });
  });
});

describe('WP-13 clients: detail and redaction (D13-3)', () => {
  it('is 404 for a missing or archived client (archived rows are filtered in the query)', async () => {
    const ctx = buildClients({ client: null });
    await expect(ctx.service.detail('nope', viewer)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.clientDelegate.findFirst.mock.calls[0][0].where).toEqual({ id: 'nope', archivedAt: null });
  });

  it.each([
    ['a clients.manage holder', crmUser('someone', { actions: ['clients.view', 'clients.manage'] }), true],
    ['the record owner without clients.manage', crmUser('owner1', { actions: ['clients.view'] }), true],
    ['an Admin', admin(), true],
    ['a plain clients.view holder', viewer, false],
    ['a viewer whose id differs from the owner', crmUser('owner2', { actions: ['clients.view'] }), false],
  ])('%s: commercial values visible = %s', async (_who, user, visible) => {
    const ctx = buildClients();
    const detail: any = await ctx.service.detail('c1', user);
    if (visible) {
      expect(detail.paymentTerms).toBe('Net 30');
      expect(detail.logisticsValue).toBe('12500.00');
    } else {
      expect(detail.paymentTerms).toBeNull();
      expect(detail.logisticsValue).toBeNull();
    }
    expect(detail.companyName).toBe('Acme Corp'); // everything else is unchanged
  });

  it('an ownerless client gives the owner exception to nobody', async () => {
    const ctx = buildClients({ client: clientRow({ ownerId: null, owner: null }) });
    const detail: any = await ctx.service.detail('c1', crmUser('anyone', { actions: ['clients.view'] }));
    expect(detail.paymentTerms).toBeNull();
  });

  it('carries the server-computed access flag: clients.manage plus scope, never a role', async () => {
    expect(((await buildClients().service.detail('c1', manager)) as any).access).toEqual({ canEdit: true });
    expect(((await buildClients().service.detail('c1', viewer)) as any).access).toEqual({ canEdit: false });
    expect(((await buildClients({ inScope: false }).service.detail('c1', manager)) as any).access).toEqual({ canEdit: false });
  });

  it("shows a trainer's rate by the trainer rule even inside a client: clients.manage does not reveal it", async () => {
    const trainers = [{ id: 'm1', status: 'ACTIVE', empanelledAt: T0, trainer: { id: 't1', firstName: 'Tara', lastName: 'T', technologies: ['Java'], availability: 'AVAILABLE', dailyRate: { toString: () => '9000.00' }, ownerId: 'someone' } }];
    const withRate = crmUser('budget', { actions: ['clients.view', 'sourcing.trainer_budget.view'] });
    expect(((await buildClients({ client: clientRow({ trainers }) }).service.detail('c1', manager)) as any).trainers[0].trainer.dailyRate).toBeNull();
    expect(((await buildClients({ client: clientRow({ trainers }) }).service.detail('c1', withRate)) as any).trainers[0].trainer.dailyRate).toBe('9000.00');
    expect(((await buildClients({ client: clientRow({ trainers }) }).service.detail('c1', admin())) as any).trainers[0].trainer.dailyRate).toBe('9000.00');
  });

  it('filters notes: owner-visibility notes only for their author and Admin; shared notes for everyone', async () => {
    const notes = [
      { id: 'n1', body: 'shared', visibility: 'ALL_AUTHORIZED_USERS', createdById: 'u9', category: null, isPinned: false, createdAt: T0, createdBy: null },
      { id: 'n2', body: 'private', visibility: 'OWNER', createdById: 'u9', category: null, isPinned: false, createdAt: T0, createdBy: null },
      { id: 'n3', body: 'mine', visibility: 'OWNER', createdById: 'viewer', category: null, isPinned: false, createdAt: T0, createdBy: null },
    ];
    const ctx = buildClients({ client: clientRow({ notes }) });
    expect(((await ctx.service.detail('c1', viewer)) as any).notes.map((n: any) => n.id)).toEqual(['n1', 'n3']);
    expect(((await ctx.service.detail('c1', admin())) as any).notes.map((n: any) => n.id)).toEqual(['n1', 'n2', 'n3']);
    // the query itself narrows non-administrators (defence in depth for large histories)
    expect(ctx.clientDelegate.findFirst.mock.calls[0][0].include.notes.where).toEqual({ OR: [{ visibility: 'ALL_AUTHORIZED_USERS' }, { createdById: 'viewer' }] });
    expect(ctx.clientDelegate.findFirst.mock.calls[1][0].include.notes.where).toBeUndefined();
  });

  it('derives overdue for follow-ups and leaves requirements out of the payload (they have their own route)', async () => {
    const followups = [
      { id: 'f1', type: 'Call', nextAction: 'x', comment: null, dueAt: new Date(Date.now() - 3_600_000), status: 'Pending', completedAt: null, createdBy: null },
      { id: 'f2', type: 'Call', nextAction: 'y', comment: null, dueAt: new Date(Date.now() - 3_600_000), status: 'Completed', completedAt: T0, createdBy: null },
      { id: 'f3', type: 'Call', nextAction: 'z', comment: null, dueAt: new Date(Date.now() + 86_400_000), status: 'Pending', completedAt: null, createdBy: null },
    ];
    const detail: any = await buildClients({ client: clientRow({ followups }) }).service.detail('c1', viewer);
    expect(detail.followups.map((f: any) => f.isOverdue)).toEqual([true, false, false]);
    expect(detail).not.toHaveProperty('requirements');
    expect(detail).not.toHaveProperty('normalizedCompanyName');
  });
});

describe('WP-13 clients: create', () => {
  it('makes the creator the owner, creates the primary contact in the same transaction and records the event', async () => {
    const ctx = buildClients();
    const created: any = await ctx.service.create(body(), manager);
    const data = ctx.clientDelegate.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ companyName: 'Beta Labs', normalizedCompanyName: 'beta labs', ownerId: 'mgr', operatingLocations: [] });
    expect(data.contacts.create).toMatchObject({ firstName: 'Ravi', lastName: 'Kestrel Sample', email: 'ravi@beta.test', normalizedPhone: '919000000002', isPrimary: true, isDecisionMaker: true });
    expect(ctx.access.buildMasterMutationCheck).toHaveBeenCalledWith(manager, { ownerId: 'mgr' });
    expect(ctx.calls).toEqual(['client.create', 'event:client.created']);
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'client.created', aggregateId: 'new1', actorId: 'mgr' });
    expect(ctx.events.deliverAfterCommit).toHaveBeenCalled();
    expect(created.access).toEqual({ canEdit: true });
  });

  it('returns the creator their own commercial values (they hold clients.manage)', async () => {
    const ctx = buildClients();
    const created: any = await ctx.service.create(body({ paymentTerms: 'Net 45', logisticsValue: 500 }), manager);
    expect(created.paymentTerms).toBe('Net 45');
    expect(created.logisticsValue).toBe('500');
  });

  it('cleans locations and sets the city from the first', async () => {
    const ctx = buildClients();
    await ctx.service.create(body({ operatingLocations: [' Pune ', '', 'Pune', 'Delhi'] }), manager);
    expect(ctx.clientDelegate.create.mock.calls[0][0].data).toMatchObject({ operatingLocations: ['Pune', 'Delhi'], city: 'Pune' });
  });

  it('rejects a company name with no letters or digits (empty key) before anything is read or written', async () => {
    const ctx = buildClients();
    await expect(ctx.service.create(body({ companyName: ' --- ' }), manager)).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.clientDelegate.create).not.toHaveBeenCalled();
  });

  it('is 403 outside the creator’s mutation scope and writes nothing', async () => {
    const ctx = buildClients({ inScope: false });
    await expect(ctx.service.create(body(), manager)).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['company', { company: true }, 'companyName'],
    ['e-mail', { email: true }, 'pocEmail'],
    ['phone', { phone: true }, 'pocPhone'],
  ])('a duplicate %s is 409 SALES_CRM_DUPLICATE_RECORD naming only the field, and nothing is written', async (_name, duplicates, field) => {
    const ctx = buildClients({ duplicates });
    const error: any = await ctx.service.create(body(), manager).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_DUPLICATE_RECORD', field });
    expect(JSON.stringify(error.getResponse())).not.toMatch(/other|c1|Acme/); // no record id or name leaks
    expect(ctx.clientDelegate.create).not.toHaveBeenCalled();
    expect(ctx.events.record).not.toHaveBeenCalled();
  });

  it.each([
    [['clients_normalizedCompanyName_key'], 'companyName'],
    [['sales_crm_contacts_email_lower_key'], 'pocEmail'],
    [['sales_crm_contacts_normalizedPhone_key'], 'pocPhone'],
    [['sales_crm_clients_gst_lower_key'], 'gst'],
    [['something_else'], null],
  ])('a lost race (database P2002 on %j) becomes the same named-field 409', async (target, field) => {
    const ctx = buildClients();
    ctx.clientDelegate.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test', meta: { target } }));
    const error: any = await ctx.service.create(body(), manager).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_DUPLICATE_RECORD', field });
  });

  it('does not turn other database errors into duplicates', async () => {
    const ctx = buildClients();
    ctx.clientDelegate.create.mockRejectedValueOnce(new Error('connection lost'));
    await expect(ctx.service.create(body(), manager)).rejects.toThrow('connection lost');
  });
});

describe('WP-13 clients: update and the stale-edit guard (D13-16)', () => {
  const patch = (over: Record<string, any> = {}) => ({ expectedUpdatedAt: EXPECTED, ...over }) as any;

  it('requires expectedUpdatedAt: missing or malformed is 400 and nothing is read', async () => {
    const ctx = buildClients();
    await expect(ctx.service.update('c1', { industry: 'IT' } as any, manager)).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctx.service.update('c1', { industry: 'IT', expectedUpdatedAt: 'yesterday' } as any, manager)).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.clientDelegate.findFirst).not.toHaveBeenCalled();
  });

  it('is 404 for a missing client and 403 outside scope, before any lock or write', async () => {
    await expect(buildClients({ client: null }).service.update('x', patch({ industry: 'Y' }), manager)).rejects.toBeInstanceOf(NotFoundException);
    const ctx = buildClients({ inScope: false });
    await expect(ctx.service.update('c1', patch({ industry: 'Y' }), manager)).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.calls).toEqual([]);
  });

  it('a stale value is 409 SALES_CRM_STALE_RECORD and writes nothing: no client, contact, audit or event', async () => {
    const ctx = buildClients();
    const error: any = await ctx.service.update('c1', patch({ expectedUpdatedAt: new Date(T0.getTime() - 5000).toISOString(), industry: 'Y', pocEmail: 'new@acme.test' }), manager).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(code(error)).toBe('SALES_CRM_STALE_RECORD');
    expect(ctx.calls).toEqual(['lock']); // the lock was the only thing that ran
    expect(ctx.clientDelegate.update).not.toHaveBeenCalled();
    expect(ctx.contactDelegate.update).not.toHaveBeenCalled();
    expect(ctx.contactDelegate.create).not.toHaveBeenCalled();
    expect(ctx.events.record).not.toHaveBeenCalled();
    expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
  });

  it('the staleness check uses the locked row, not the earlier read (another editor committed in between)', async () => {
    const ctx = buildClients({ lockedUpdatedAt: new Date(T0.getTime() + 60_000) });
    const error: any = await ctx.service.update('c1', patch({ industry: 'Y' }), manager).catch((e) => e);
    expect(code(error)).toBe('SALES_CRM_STALE_RECORD');
    expect(ctx.clientDelegate.update).not.toHaveBeenCalled();
  });

  it('a current value updates, locks first, and returns the new updatedAt', async () => {
    const ctx = buildClients();
    const result: any = await ctx.service.update('c1', patch({ industry: 'Finance', status: 'Inactive' }), manager);
    expect(ctx.calls).toEqual(['lock', 'client.update', 'event:client.updated']);
    const data = ctx.clientDelegate.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ industry: 'Finance', status: 'Inactive' });
    expect(data.updatedAt).toBeInstanceOf(Date);
    expect(ctx.events.record.mock.calls[0][1].metadata).toEqual({ clientId: 'c1', changedFields: ['industry', 'status'] });
    expect(result.updatedAt).toEqual(new Date(T0.getTime() + 1000));
    expect(result.access).toEqual({ canEdit: true });
  });

  it('a primary-contact-only change still bumps the client row so other editors become stale', async () => {
    const ctx = buildClients();
    await ctx.service.update('c1', patch({ pocEmail: 'New@Acme.test', pocPhone: '+91 91111 11111', pocDesignation: 'CEO' }), manager);
    expect(ctx.calls).toEqual(['lock', 'client.update', 'contact.update', 'event:client.updated']);
    expect(ctx.clientDelegate.update.mock.calls[0][0].data).toEqual({ updatedAt: expect.any(Date) }); // nothing but the bump
    expect(ctx.contactDelegate.update.mock.calls[0][0]).toMatchObject({ where: { id: 'k1' }, data: { email: 'new@acme.test', normalizedPhone: '919111111111', designation: 'CEO', firstName: 'Asha', lastName: 'Rix' } });
  });

  it('renaming the POC splits the name; the company key is recomputed with the name', async () => {
    const ctx = buildClients();
    await ctx.service.update('c1', patch({ pocFullName: 'Meera Kumari Sample', companyName: 'Acme   Holdings' }), manager);
    expect(ctx.contactDelegate.update.mock.calls[0][0].data).toMatchObject({ firstName: 'Meera', lastName: 'Kumari Sample' });
    expect(ctx.clientDelegate.update.mock.calls[0][0].data).toMatchObject({ companyName: 'Acme   Holdings', normalizedCompanyName: 'acme holdings' });
  });

  it('locations update the city; an empty list clears it', async () => {
    const ctx = buildClients();
    await ctx.service.update('c1', patch({ operatingLocations: [] }), manager);
    expect(ctx.clientDelegate.update.mock.calls[0][0].data).toMatchObject({ operatingLocations: [], city: null });
  });

  it('duplicate checks exclude the client and its own contact, and a clash is 409 naming the field with no write', async () => {
    const ctx = buildClients({ duplicates: { company: true } });
    const error: any = await ctx.service.update('c1', patch({ companyName: 'Other Name' }), manager).catch((e) => e);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_DUPLICATE_RECORD', field: 'companyName' });
    expect(ctx.clientDelegate.update).not.toHaveBeenCalled();
    const ok = buildClients();
    await ok.service.update('c1', patch({ companyName: 'Acme Corp Ltd', pocEmail: 'x@acme.test', pocPhone: '99999' }), manager);
    expect(ok.clientDelegate.findFirst.mock.calls.find((c: any[]) => c[0].where?.normalizedCompanyName)![0].where.NOT).toEqual({ id: 'c1' });
    expect(ok.contactDelegate.findFirst.mock.calls.find((c: any[]) => c[0].where?.email)![0].where.NOT).toEqual({ id: 'k1' });
  });

  it('an empty change is 400', async () => {
    await expect(buildClients().service.update('c1', patch(), manager)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a client with no primary contact needs a name and e-mail to get one, and then creates it', async () => {
    const without = buildClients({ primary: null });
    await expect(without.service.update('c1', patch({ pocPhone: '12345' }), manager)).rejects.toBeInstanceOf(BadRequestException);
    expect(without.calls).toEqual(['lock']);
    const ok = buildClients({ primary: null });
    await ok.service.update('c1', patch({ pocFullName: 'Nina Rox', pocEmail: 'nina@acme.test' }), manager);
    expect(ok.contactDelegate.create.mock.calls[0][0].data).toMatchObject({ clientId: 'c1', isPrimary: true, firstName: 'Nina', lastName: 'Rox', email: 'nina@acme.test' });
  });

  it('is 404 when the client was archived between the read and the lock', async () => {
    const ctx = buildClients({ lockedArchivedAt: new Date() });
    await expect(ctx.service.update('c1', patch({ industry: 'Y' }), manager)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.clientDelegate.update).not.toHaveBeenCalled();
  });
});
