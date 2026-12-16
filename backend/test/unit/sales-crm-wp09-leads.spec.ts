import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { admin, crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

function build(options: { lead?: any; phoneRow?: any; legacyPhoneLead?: any; others?: any[]; candidate?: any; ownerUser?: any; clientExists?: boolean; updateCount?: number; eligible?: boolean } = {}) {
  const lead = options.lead ?? leadRow();
  const calls: string[] = [];
  const tx: any = {
    lead: {
      create: jest.fn(async ({ data }: any) => ({ id: 'new1', company: data.company, poc: data.poc, email: data.email, ownerId: data.ownerId })),
      update: jest.fn(async () => ({})),
      updateMany: jest.fn(async () => ({ count: options.updateCount ?? 1 })),
      findMany: jest.fn(async () => options.others ?? []),
      findUniqueOrThrow: jest.fn(async () => ({ id: 'l1', company: 'Acme', poc: 'Asha', email: 'asha@acme.test' })),
    },
    salesCrmLeadPhone: { createMany: jest.fn(async () => ({})), deleteMany: jest.fn(async () => ({})) },
    salesCrmLeadNote: { create: jest.fn(async () => ({})) },
    salesCrmDuplicateCandidate: {
      findFirst: jest.fn(async () => options.candidate ?? null),
      create: jest.fn(async () => ({})),
      update: jest.fn(async () => ({})),
    },
    $executeRaw: jest.fn(async () => 0),
  };
  const prisma: any = {
    $queryRaw: jest.fn(async () => options.phoneRow || options.legacyPhoneLead ? [{ id: 'match' }] : []),
    lead: {
      findMany: jest.fn(async () => [leadRow({ owner: { id: 'u1', name: 'U1' } })]),
      count: jest.fn(async () => 7),
      findFirst: jest.fn(async () => options.legacyPhoneLead ?? null),
      findUniqueOrThrow: jest.fn(async () => leadRow({ owner: { id: 'u1', name: 'U1' } })),
    },
    salesCrmLeadPhone: { findFirst: jest.fn(async () => options.phoneRow ?? null) },
    salesCrmClient: { findFirst: jest.fn(async () => (options.clientExists === false ? null : { id: 'c1' })) },
    user: { findUnique: jest.fn(async ({ where }: any) => options.ownerUser ?? { id: where.id, isActive: true, departmentId: 'd9' }) },
    $transaction: jest.fn(async (callback: any) => { calls.push('begin'); const r = await callback(tx); calls.push('commit'); return r; }),
  };
  const access: any = {
    buildLeadWhereForUser: jest.fn(async () => ({ deletedAt: null })),
    findAccessibleLead: jest.fn(async () => lead),
    buildLeadReadWhereForUser: jest.fn(async () => ({ deletedAt: null })),
    findDirectoryLead: jest.fn(async () => lead),
    leadScopeFlags: jest.fn(async (ids: string[]) => ({ record: new Set(ids), write: new Set(ids) })),
    assertCanDeleteLead: jest.fn(async (user: any) => { if (!['ADMIN', 'SUPER_ADMIN'].includes(user.role.name)) throw new ForbiddenException('Only admins can delete leads'); }),
    assertCanChangeLeadOwner: jest.fn(async () => undefined),
    assertCanBulkManageLeads: jest.fn(async () => undefined),
  };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  const events: any = { record: jest.fn(async () => [{ userId: 'n1' }]), deliverAfterCommit: jest.fn(() => calls.push('deliver')) };
  const eligibility = { assertEligible: jest.fn(async () => { if (options.eligible === false) throw new BadRequestException({ code: 'SALES_CRM_OWNER_NOT_ELIGIBLE', message: 'New owner cannot own leads' }); }) };
  const recorder = new LeadOwnershipRecorder();
  const recorderSpy = jest.spyOn(recorder, 'record').mockResolvedValue(undefined);
  const service = new LeadsService(prisma, access, new AccessPolicyService(prisma), eventLogger, leadPolicy(), events, recorder, eligibility as any, new SalesCrmIdempotencyService(prisma as any));
  return { service, prisma, tx, access, events, eventLogger, recorderSpy, calls, lead, eligibility };
}

const standard = { company: 'Acme', poc: 'Asha', email: 'Asha@Acme.test', phone: '+91 90000 00001' };
const owner = crmUser('u1');

describe('WP-09 leads service', () => {
  describe('list', () => {
    it('returns the legacy array when no pagination parameter is sent (D09-1)', async () => {
      const ctx = build();
      const result = await ctx.service.findAll({}, owner);
      expect(Array.isArray(result)).toBe(true);
      expect(ctx.prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: { createdAt: 'desc' } }));
      expect(ctx.prisma.lead.findMany.mock.calls[0][0]).not.toHaveProperty('skip');
    });
    it('returns the envelope when page or pageSize is sent, with skip/take and a total', async () => {
      const ctx = build();
      const result: any = await ctx.service.findAll({ page: 3, pageSize: 10 }, owner);
      expect(result).toMatchObject({ total: 7, page: 3, pageSize: 10 });
      expect(result.items).toHaveLength(1);
      expect(ctx.prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 20, take: 10 }));
      const paged: any = await ctx.service.findAll({ pageSize: 5 }, owner);
      expect(paged).toMatchObject({ page: 1, pageSize: 5 });
    });
    it('sorts by last activity by default (nulls last) with a stable tie-break, and by created date or score on request', async () => {
      const ctx = build();
      await ctx.service.findAll({ page: 1 }, owner);
      expect(ctx.prisma.lead.findMany.mock.calls[0][0].orderBy).toEqual([{ lastActivityDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' }]);
      await ctx.service.findAll({ page: 1, sortBy: 'createdDate', sortDirection: 'asc' }, owner);
      expect(ctx.prisma.lead.findMany.mock.calls[1][0].orderBy).toEqual([{ createdAt: 'asc' }, { id: 'desc' }]);
      await ctx.service.findAll({ page: 1, sortBy: 'leadScore' }, owner);
      expect(ctx.prisma.lead.findMany.mock.calls[2][0].orderBy[0]).toEqual({ score: { sort: 'desc', nulls: 'last' } });
    });
    it('asks the shared-directory builder for the where clause with the caller and the filters, and redacts the rows', async () => {
      const ctx = build();
      const result: any = await ctx.service.findAll({ leadStage: 'Cold' } as any, crmUser('u9'));
      expect(ctx.access.buildLeadReadWhereForUser).toHaveBeenCalledWith({ leadStage: 'Cold' }, expect.objectContaining({ id: 'u9' }));
      expect(result[0].email).toBeNull();
    });
  });

  describe('detail', () => {
    it('reads through the shared directory (404 when hidden) and shapes the detail view', async () => {
      const ctx = build();
      const view: any = await ctx.service.findOne('l1', owner);
      expect(ctx.access.findDirectoryLead).toHaveBeenCalledWith('l1', owner, expect.anything());
      expect(view.id).toBe('l1');
    });
  });

  describe('create', () => {
    it('creates a STANDARD lead with phone rows, the opening activity, the owner as creator and a lower-cased email', async () => {
      const ctx = build();
      await ctx.service.create({ ...standard, alternatePhone: '+91 90000 00002', tags: ['hot'], leadSource: 'Referral' } as any, owner);
      const data = ctx.tx.lead.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ company: 'Acme', email: 'asha@acme.test', phone: '+91 90000 00001', ownerId: 'u1', createdById: 'u1', departmentId: 'd9', leadStage: 'Created', priority: 'Medium', entryType: 'STANDARD', leadSource: 'Referral', tagsNext: ['hot'], tags: ['hot'] });
      expect(data.activities.create).toMatchObject({ activityType: 'Created', newStage: 'Created', createdById: 'u1' });
      expect(ctx.tx.salesCrmLeadPhone.createMany).toHaveBeenCalledWith({ data: [{ type: 'PRIMARY', normalizedPhone: '+919000000001', leadId: 'new1' }, { type: 'ALTERNATE', normalizedPhone: '+919000000002', leadId: 'new1' }] });
      expect(ctx.events.record).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ eventType: 'lead.created', actorId: 'u1' }));
      expect(ctx.events.deliverAfterCommit).toHaveBeenCalled();
    });
    it('creates a LinkedIn lead with no phone and defaults the source', async () => {
      const ctx = build();
      await ctx.service.create({ entryType: 'LINKEDIN', linkedin: 'in/asha' }, owner);
      const data = ctx.tx.lead.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ entryType: 'LINKEDIN', phone: null, company: '', leadSource: 'LinkedIn Lead' });
      expect(ctx.tx.salesCrmLeadPhone.createMany).not.toHaveBeenCalled();
    });
    it('turns an initial note into a lead note', async () => {
      const ctx = build();
      await ctx.service.create({ ...standard, initialNotes: ' Met at expo ' }, owner);
      expect(ctx.tx.salesCrmLeadNote.create).toHaveBeenCalledWith({ data: { leadId: 'new1', body: 'Met at expo', createdById: 'u1' } });
    });
    it('rejects missing identity fields without touching the database', async () => {
      const ctx = build();
      await expect(ctx.service.create({ company: 'Acme' }, owner)).rejects.toThrow('Standard leads require: poc, email, phone');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
    it('lets only admins assign another owner at creation (existing rule) and requires an active user', async () => {
      await expect(build().service.create({ ...standard, ownerId: 'u2' }, owner)).rejects.toThrow('Only admins can assign a lead to another owner at creation');
      const ctx = build();
      await ctx.service.create({ ...standard, ownerId: 'u2' }, admin());
      expect(ctx.tx.lead.create.mock.calls[0][0].data.ownerId).toBe('u2');
      await expect(build({ ownerUser: { id: 'u2', isActive: false, departmentId: null } }).service.create({ ...standard, ownerId: 'u2' }, admin())).rejects.toThrow('Owner must be a real, active user');
    });
    it('rejects an unknown or archived company', async () => {
      await expect(build({ clientExists: false }).service.create({ ...standard, companyId: 'c9' }, owner)).rejects.toThrow('Active client not found');
    });

    describe('duplicates (D09-3)', () => {
      it('rejects a normalised phone that already belongs to a lead, and audits the attempt', async () => {
        const ctx = build({ phoneRow: { id: 'p1' } });
        await expect(ctx.service.create(standard, owner)).rejects.toThrow(new ConflictException('This lead already exists. Please add a distinct lead.'));
        expect(ctx.events.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ eventType: 'lead.creation_rejected_duplicate' }));
        expect(ctx.tx.lead.create).not.toHaveBeenCalled();
      });
      it('also rejects a phone that only exists in the legacy lead columns (leads from before WP-05 have no phone rows)', async () => {
        const ctx = build({ legacyPhoneLead: { id: 'old' } });
        await expect(ctx.service.create(standard, owner)).rejects.toBeInstanceOf(ConflictException);
        const where = ctx.prisma.lead.findFirst.mock.calls[0][0].where;
        expect(where.OR).toEqual([{ phone: { in: expect.arrayContaining(['+919000000001', '+91 90000 00001']) } }, { alternatePhone: { in: expect.any(Array) } }]);
      });
      it('maps a database unique violation on the normalised phone to the same 409 (race between two creates)', async () => {
        const ctx = build();
        ctx.tx.lead.create.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['normalizedPhone'] } }));
        await expect(ctx.service.create(standard, owner)).rejects.toBeInstanceOf(ConflictException);
        ctx.tx.lead.create.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['legacyId'] } }));
        await expect(ctx.service.create(standard, owner)).rejects.toThrow('unique');
      });
      it('does NOT block an email or company+contact match: it records an OPEN candidate and returns a warning', async () => {
        const ctx = build({ others: [{ id: 'x1' }, { id: 'x2' }] });
        const result: any = await ctx.service.create(standard, owner);
        expect(ctx.tx.lead.create).toHaveBeenCalled();
        expect(result.duplicateWarnings).toEqual([{ type: 'EMAIL', count: 2 }, { type: 'COMPANY_CONTACT', count: 2 }]);
        expect(ctx.tx.salesCrmDuplicateCandidate.create).toHaveBeenCalledWith({ data: { entityType: 'LEAD', matchKey: 'lead:email:asha@acme.test', recordIds: ['new1', 'x1', 'x2'], status: 'OPEN' } });
        expect(ctx.tx.salesCrmDuplicateCandidate.create).toHaveBeenCalledWith({ data: { entityType: 'LEAD', matchKey: 'lead:company-contact:acme|asha', recordIds: ['new1', 'x1', 'x2'], status: 'OPEN' } });
      });
      it('records candidates idempotently: an existing OPEN candidate gains ids once and never duplicates', async () => {
        const first = build({ others: [{ id: 'x1' }], candidate: { id: 'cand1', recordIds: ['x1', 'new1'] } });
        await first.service.create(standard, owner);
        expect(first.tx.salesCrmDuplicateCandidate.create).not.toHaveBeenCalled();
        expect(first.tx.salesCrmDuplicateCandidate.update).not.toHaveBeenCalled(); // same ids: nothing to add
        const second = build({ others: [{ id: 'x1' }, { id: 'x3' }], candidate: { id: 'cand1', recordIds: ['x1', 'new1'] } });
        await second.service.create(standard, owner);
        expect(second.tx.salesCrmDuplicateCandidate.create).not.toHaveBeenCalled();
        expect(second.tx.salesCrmDuplicateCandidate.update).toHaveBeenCalledWith({ where: { id: 'cand1' }, data: { recordIds: ['x1', 'new1', 'x3'] } });
      });
      it('serialises candidate writes with an advisory lock per match key', async () => {
        const ctx = build({ others: [{ id: 'x1' }] });
        await ctx.service.create(standard, owner);
        expect(ctx.tx.$executeRaw).toHaveBeenCalled();
      });
      it('records nothing and warns of nothing when there is no match', async () => {
        const ctx = build({ others: [] });
        const result: any = await ctx.service.create(standard, owner);
        expect(result).not.toHaveProperty('duplicateWarnings');
        expect(ctx.tx.salesCrmDuplicateCandidate.create).not.toHaveBeenCalled();
      });
    });
  });

  describe('update', () => {
    it('is refused for anyone but the owner or an admin', async () => {
      const ctx = build();
      await expect(ctx.service.update('l1', { company: 'New' }, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
    it('updates listed fields only, trims text, turns blank optional text into null and stores no contact value in the audit event', async () => {
      const ctx = build();
      await ctx.service.update('l1', { company: ' New Co ', linkedin: '', score: 80, email: 'NEW@Acme.test' }, owner);
      expect(ctx.tx.lead.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { company: 'New Co', linkedin: null, score: 80, email: 'new@acme.test' } });
      const meta = ctx.events.record.mock.calls[0][1].metadata;
      expect(meta).toEqual({ fields: ['linkedin', 'score', 'company', 'email'] });
      expect(JSON.stringify(ctx.events.record.mock.calls[0][1])).not.toContain('new@acme.test');
    });
    it('refuses to blank a required field and an update with nothing to change', async () => {
      await expect(build().service.update('l1', { company: '  ' }, owner)).rejects.toThrow('company cannot be empty');
      await expect(build().service.update('l1', {}, owner)).rejects.toThrow('No updatable fields provided');
    });
    it('dual-writes tags to both columns', async () => {
      const ctx = build();
      await ctx.service.update('l1', { tags: ['a', 'b'] }, owner);
      expect(ctx.tx.lead.update.mock.calls[0][0].data).toMatchObject({ tags: ['a', 'b'], tagsNext: ['a', 'b'] });
    });
    it('replaces the phone rows when a phone changes, and refuses a number that belongs to another lead', async () => {
      const ctx = build();
      await ctx.service.update('l1', { phone: '+91 90000 00005' }, owner);
      expect(ctx.tx.salesCrmLeadPhone.deleteMany).toHaveBeenCalledWith({ where: { leadId: 'l1' } });
      expect(ctx.tx.salesCrmLeadPhone.createMany).toHaveBeenCalledWith({ data: [{ type: 'PRIMARY', normalizedPhone: '+919000000005', leadId: 'l1' }] });
      const dup = build({ phoneRow: { id: 'p9' } });
      await expect(dup.service.update('l1', { phone: '+91 90000 00005' }, owner)).rejects.toBeInstanceOf(ConflictException);
      expect(dup.prisma.salesCrmLeadPhone.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ leadId: { not: 'l1' } }) }));
    });
    it('does not let a STANDARD lead lose its phone', async () => {
      await expect(build().service.update('l1', { phone: '' }, owner)).rejects.toThrow('Standard leads require: phone');
      await expect(build({ lead: leadRow({ entryType: 'LINKEDIN', phone: null }) }).service.update('l1', { phone: '' }, owner)).resolves.toBeDefined();
    });
  });

  describe('archive (D09-8)', () => {
    it('is admin only, stamps deletedAt instead of deleting, keeps the children and records an event', async () => {
      const ctx = build();
      await expect(ctx.service.remove('l1', owner)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(ctx.service.remove('l1', admin())).resolves.toEqual({ success: true });
      expect(ctx.tx.lead.updateMany).toHaveBeenCalledWith({ where: { id: 'l1', deletedAt: null }, data: { deletedAt: expect.any(Date), nextFollowUpAt: null } });
      expect(ctx.events.record).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ eventType: 'lead.archived' }));
      expect(ctx.prisma.lead).not.toHaveProperty('delete');
    });
    it('answers 404 when the lead was archived by someone else in the meantime', async () => {
      await expect(build({ updateCount: 0 }).service.remove('l1', admin())).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('identity check', () => {
    it('reports a duplicate for a stored or legacy phone and a new phone as free', async () => {
      await expect(build({ phoneRow: { id: 'p' } }).service.checkIdentity({ phone: '+91 90000 00001' })).resolves.toEqual({ duplicate: true, matches: [] });
      await expect(build({ legacyPhoneLead: { id: 'old' } }).service.checkIdentity({ phone: '9000000001' })).resolves.toEqual({ duplicate: true, matches: [] });
      await expect(build().service.checkIdentity({ phone: '+91 90000 00099' })).resolves.toEqual({ duplicate: false, matches: [] });
      await expect(build().service.checkIdentity({ phone: '123' })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('owner change writes history and the former-owner grant (D09-9)', () => {
    it('moves the owner with compare-and-set, records history/grant and an audit-only event', async () => {
      const ctx = build();
      await ctx.service.reassignOwner('l1', { ownerId: 'u2', reason: 'Territory change' }, admin());
      expect(ctx.tx.lead.updateMany).toHaveBeenCalledWith({ where: { id: 'l1', ownerId: 'u1', deletedAt: null }, data: { ownerId: 'u2', departmentId: 'd9' } });
      expect(ctx.recorderSpy).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ leadId: 'l1', fromOwnerId: 'u1', toOwnerId: 'u2', actorId: 'admin', reason: 'Territory change', stage: 'Created' }));
      expect(ctx.events.record).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ eventType: 'lead.owner_changed' }));
      expect(ctx.events.deliverAfterCommit).toHaveBeenCalled();
    });
    it('defaults the reason, and returns 409 when the owner changed underneath', async () => {
      const ctx = build();
      await ctx.service.reassignOwner('l1', { ownerId: 'u2' }, admin());
      expect(ctx.recorderSpy.mock.calls[0][1].reason).toBe('Owner reassigned');
      await expect(build({ updateCount: 0 }).service.reassignOwner('l1', { ownerId: 'u2' }, admin())).rejects.toBeInstanceOf(ConflictException);
    });
    it('writes nothing when the lead already belongs to that owner, and requires an active new owner', async () => {
      const ctx = build();
      await ctx.service.reassignOwner('l1', { ownerId: 'u1' }, admin());
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.recorderSpy).not.toHaveBeenCalled();
      await expect(build().service.reassignOwner('l1', {}, admin())).rejects.toThrow('ownerId is required');
      await expect(build({ ownerUser: { id: 'u2', isActive: false, departmentId: null } }).service.reassignOwner('l1', { ownerId: 'u2' }, admin())).rejects.toThrow('New owner must be a real, active user');
    });
    it('keeps the existing authority check (admin, in-scope manager or owner)', async () => {
      const ctx = build();
      ctx.access.assertCanChangeLeadOwner.mockRejectedValueOnce(new ForbiddenException('You do not have permission to reassign this lead'));
      await expect(ctx.service.reassignOwner('l1', { ownerId: 'u2' }, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('mutation answers the client reconciles in place (mutation cache sync)', () => {
    it('the transfer answers with the list row GET /leads would return, built for the caller after the move', async () => {
      const ctx = build();
      // After the move the lead belongs to u2 and is outside u1's own scope (shared directory only).
      ctx.prisma.lead.findUniqueOrThrow.mockResolvedValueOnce(leadRow({ ownerId: 'u2', owner: { id: 'u2', name: 'U2' }, accessGrants: [] }));
      ctx.access.leadScopeFlags.mockResolvedValueOnce({ record: new Set(), write: new Set() });
      const view: any = await ctx.service.reassignOwner('l1', { ownerId: 'u2' }, crmUser('u1', { actions: ['leads.view', 'leads.reassign'] }));
      expect(ctx.prisma.lead.findUniqueOrThrow).toHaveBeenLastCalledWith({ where: { id: 'l1' }, include: expect.objectContaining({ owner: expect.anything(), accessGrants: expect.objectContaining({ where: { userId: 'u1', revokedAt: null } }) }) });
      expect(ctx.access.leadScopeFlags).toHaveBeenCalledWith(['l1'], expect.objectContaining({ id: 'u1' }));
      expect(view).toMatchObject({ id: 'l1', ownerId: 'u2', email: null, phone: null, designation: null, customFields: null });
      expect(view.access).toMatchObject({ canViewContact: false, canEdit: false, isSharedOnly: true, isReadOnly: true });
      for (const internal of ['accessGrants', 'tagsNext', 'legacyId', 'legacyOwnerId', 'migrationBatchId', 'phones']) expect(view).not.toHaveProperty(internal);
    });
    it('a former owner keeps contact visibility through the live grant, exactly as on the list', async () => {
      const ctx = build();
      ctx.prisma.lead.findUniqueOrThrow.mockResolvedValueOnce(leadRow({ ownerId: 'u2', accessGrants: [{ userId: 'u1', revokedAt: null }] }));
      ctx.access.leadScopeFlags.mockResolvedValueOnce({ record: new Set(['l1']), write: new Set() });
      const view: any = await ctx.service.reassignOwner('l1', { ownerId: 'u2' }, crmUser('u1', { actions: ['leads.view', 'leads.reassign'] }));
      expect(view.email).toBe('asha@acme.test');
      expect(view.access).toMatchObject({ canViewContact: true, canEdit: false, isFormerOwner: true });
      expect(view.access.isSharedOnly).toBeUndefined();
    });
    it('bulk answers with the changed rows through the same list mapper (no contact for a row the caller may not see)', async () => {
      const ctx = build();
      ctx.prisma.lead.findMany
        .mockResolvedValueOnce([{ id: 'a', ownerId: 'u1', leadStage: 'Cold' }])
        .mockResolvedValueOnce([leadRow({ id: 'a', ownerId: 'u2', leadStage: 'Cold' })]);
      ctx.access.leadScopeFlags.mockResolvedValueOnce({ record: new Set(), write: new Set() });
      const result: any = await ctx.service.bulkUpdate({ leadIds: ['a'], ownerId: 'u2' }, crmUser('u1', { actions: ['leads.view', 'leads.bulk'] }));
      expect(ctx.prisma.lead.findMany).toHaveBeenLastCalledWith({ where: { id: { in: ['a'] }, deletedAt: null }, include: expect.objectContaining({ accessGrants: expect.anything() }) });
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ id: 'a', ownerId: 'u2', email: null, access: { isSharedOnly: true, canEdit: false } });
      expect(result.items[0]).not.toHaveProperty('accessGrants');
    });
  });

  describe('direct ownership transfer (the approval flow was removed on purpose)', () => {
    it('checks authority on the lead first, so an unauthorised caller changes nothing and is never asked about eligibility', async () => {
      const ctx = build();
      ctx.access.assertCanChangeLeadOwner.mockRejectedValueOnce(new ForbiddenException('nope'));
      await expect(ctx.service.reassignOwner('l1', { ownerId: 'u2' }, crmUser('u9'))).rejects.toBeInstanceOf(ForbiddenException);
      expect(ctx.eligibility.assertEligible).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.eventLogger.log).not.toHaveBeenCalled();
    });
    it('asks the eligibility service about the new owner and refuses an ineligible one with nothing written', async () => {
      const ctx = build({ eligible: false });
      const error: any = await ctx.service.reassignOwner('l1', { ownerId: 'u2' }, admin()).catch((e) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.getResponse().code).toBe('SALES_CRM_OWNER_NOT_ELIGIBLE');
      expect(ctx.eligibility.assertEligible).toHaveBeenCalledWith('u2', 'New owner');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.recorderSpy).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
      expect(ctx.eventLogger.log).not.toHaveBeenCalled();
    });
    it('takes effect at once: no pending request, one transaction, history in it, delivery only after commit', async () => {
      const ctx = build();
      await ctx.service.reassignOwner('l1', { ownerId: 'u2', reason: 'Territory change' }, admin());
      expect(ctx.calls).toEqual(['begin', 'commit', 'deliver']);
      expect(ctx.tx.lead.updateMany).toHaveBeenCalledTimes(1);
      expect(ctx.recorderSpy).toHaveBeenCalledTimes(1);
    });
    it('notifies only the new owner and writes the operational audit entry with both ends of the move', async () => {
      const ctx = build();
      await ctx.service.reassignOwner('l1', { ownerId: 'u2' }, admin());
      expect(ctx.events.record).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({
        eventType: 'lead.owner_changed', explicitTargetUserIds: ['u2'], metadata: { fromOwnerId: 'u1', toOwnerId: 'u2' },
      }));
      expect(ctx.eventLogger.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'admin', entityType: 'Lead', entityId: 'l1', fromState: 'u1', toState: 'u2' }));
    });
    it('creates no ownership-approval request, approval row or approval event (single and bulk)', async () => {
      const single = build();
      await single.service.reassignOwner('l1', { ownerId: 'u2', reason: 'Territory change' }, admin());
      const bulk = build();
      await bulk.service.bulkUpdate({ leadIds: ['a', 'b'], ownerId: 'u2' }, admin());
      for (const ctx of [single, bulk]) {
        const types = ctx.events.record.mock.calls.map((call: any[]) => call[1].eventType);
        expect(types.length).toBeGreaterThan(0);
        expect(new Set(types)).toEqual(new Set(['lead.owner_changed']));
        expect(types.some((t: string) => t.includes('owner_transfer'))).toBe(false);
        expect(Object.keys(ctx.tx).filter((key) => /ownership|approval|transferRequest/i.test(key))).toEqual([]);
        expect(Object.keys(ctx.prisma).filter((key) => /ownership|approval|transferRequest/i.test(key))).toEqual([]);
      }
    });
    it('bulk reassignment writes history and a new-owner-only event for every lead it moves', async () => {
      const ctx = build();
      ctx.prisma.lead.findMany.mockResolvedValueOnce([{ id: 'a', ownerId: 'u1', leadStage: 'Created' }, { id: 'b', ownerId: 'u1', leadStage: 'Created' }]);
      await ctx.service.bulkUpdate({ leadIds: ['a', 'b'], ownerId: 'u2', reason: 'Bulk move' }, admin());
      expect(ctx.recorderSpy).toHaveBeenCalledTimes(2);
      expect(ctx.events.record).toHaveBeenCalledTimes(2);
      for (const call of ctx.events.record.mock.calls) expect(call[1]).toMatchObject({ eventType: 'lead.owner_changed', explicitTargetUserIds: ['u2'] });
      expect(ctx.eventLogger.log).toHaveBeenCalledTimes(2);
    });
    it('the bulk route applies the same eligibility gate before writing', async () => {
      const ctx = build({ eligible: false });
      await expect(ctx.service.bulkUpdate({ leadIds: ['l1'], ownerId: 'u2' }, admin())).rejects.toBeInstanceOf(BadRequestException);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('bulk reassignment (D09-9)', () => {
    const rows = [{ id: 'a', ownerId: 'u1', leadStage: 'Cold' }, { id: 'b', ownerId: 'u2', leadStage: 'Cold' }, { id: 'c', ownerId: 'u1', leadStage: 'Cold' }];
    it('ignores former-owner grants when choosing leads, and writes history for each lead that really changed owner', async () => {
      const ctx = build();
      ctx.prisma.lead.findMany.mockResolvedValueOnce(rows);
      const result = await ctx.service.bulkUpdate({ leadIds: ['a', 'b', 'c', 'z'], ownerId: 'u2' }, admin());
      expect(ctx.access.buildLeadWhereForUser).toHaveBeenCalledWith({}, expect.anything(), { includeGrants: false });
      expect(ctx.recorderSpy).toHaveBeenCalledTimes(2); // 'b' already belongs to u2
      expect(ctx.recorderSpy.mock.calls.map((c) => c[1].leadId)).toEqual(['a', 'c']);
      expect(ctx.recorderSpy.mock.calls[0][1].reason).toBe('Bulk reassignment');
      expect(result).toMatchObject({ updated: 3, skipped: 1 });
      expect(Array.isArray((result as any).items)).toBe(true);
    });
    it('skips a lead whose owner changed meanwhile instead of overwriting it', async () => {
      const ctx = build({ updateCount: 0 });
      ctx.prisma.lead.findMany.mockResolvedValueOnce(rows);
      await ctx.service.bulkUpdate({ leadIds: ['a'], ownerId: 'u2' }, admin());
      expect(ctx.recorderSpy).not.toHaveBeenCalled();
    });
    it('changes stage for the in-scope, non-archived leads and keeps its validation messages', async () => {
      const ctx = build();
      ctx.prisma.lead.findMany.mockResolvedValueOnce(rows);
      await ctx.service.bulkUpdate({ leadIds: ['a', 'b'], leadStage: 'Cold' }, admin());
      expect(ctx.tx.lead.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['a', 'b', 'c'] }, deletedAt: null }, data: { leadStage: 'Cold' } });
      await expect(build().service.bulkUpdate({}, admin())).rejects.toThrow('leadIds is required');
      const empty = build();
      empty.prisma.lead.findMany.mockResolvedValueOnce([]);
      await expect(empty.service.bulkUpdate({ leadIds: ['a'] }, admin())).rejects.toThrow('None of the selected leads are in your scope');
      const nothing = build();
      nothing.prisma.lead.findMany.mockResolvedValueOnce(rows);
      await expect(nothing.service.bulkUpdate({ leadIds: ['a'] }, admin())).rejects.toThrow('Nothing to update');
    });
  });

  // The follow-up create route moved to FollowupsService in WP-11 (sales-crm-wp11-followups.spec.ts).
});
