import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { admin, crmUser, leadPolicy } from '../helpers/sales-crm-wp09-fixtures';

/**
 * Shared lead directory: every ACTIVE CRM member holding leads.view lists and opens every active lead, but contact data, sensitive
 * text, voice notes and money stay redacted and nothing becomes editable. The mock database evaluates the generated `where`, so
 * these tests prove what the queries return.
 */

const SECRET_EMAIL = 'buyer.secret@acme-private.test';
const SECRET_PHONE = '+919800011122';
const SECRET_ALT = '+919800033344';
const SECRET_LINKEDIN = 'https://linkedin.com/in/secret-buyer';

const D = new Date('2026-11-01T00:00:00Z');
function lead(over: Record<string, any> = {}) {
  return {
    id: 'abcd', ownerId: 'subrat', departmentId: 'd1', company: 'ABCD Ltd', poc: 'Ravi', email: SECRET_EMAIL, phone: SECRET_PHONE, alternatePhone: SECRET_ALT,
    linkedin: SECRET_LINKEDIN, location: 'Pune', leadStage: 'Level 2', leadSource: 'Referral', priority: 'High', score: 42, tags: null, tagsNext: ['vip-secret'],
    initialNotes: `call ${SECRET_PHONE}`, customFields: { mobile: SECRET_PHONE }, deletedAt: null, createdAt: D, lastActivityDate: D,
    legacyId: 'L-9', legacyOwnerId: 'x', legacyCreatedById: 'y', migrationBatchId: 'mb1', accessGrants: [] as any[],
    owner: { id: 'subrat', name: 'Subrat' },
    phones: [{ type: 'PRIMARY', normalizedPhone: '919800011122' }],
    activities: [
      { id: 'a1', activityType: 'Call', comment: `Reached him on ${SECRET_PHONE}`, containsSensitiveData: true, stageDetails: { phone: SECRET_PHONE }, message: null },
      { id: 'a2', activityType: 'Note', comment: 'Plain follow up', containsSensitiveData: false },
    ],
    followups: [
      { id: 'f1', note: `Mail ${SECRET_EMAIL}`, nextAction: `Call ${SECRET_PHONE}`, status: 'Pending', dueAt: null, createdById: 'subrat', voiceNoteDurationSec: 9, voiceNoteFile: { id: 'v1', fileName: 'v.webm', mimeType: 'audio/webm', sizeBytes: 5 } },
    ],
    notes: [{ id: 'n1', body: `Private ${SECRET_EMAIL}` }],
    requirements: [{ id: 'r1', title: 'Java batch', budget: 987654, trainerBudget: 123456 }],
    deals: [{ id: 'dl1', amount: 555000, amountNext: 555000, currency: 'INR', stage: 'Won', ownerId: 'subrat' }],
    ...over,
  };
}

const ROWS = () => [
  lead(),
  lead({ id: 'snehal-own', ownerId: 'snehal', owner: { id: 'snehal', name: 'Snehal' }, company: 'Own Co', email: 'own@own.test', phone: '+919700000001', alternatePhone: null, linkedin: null, customFields: null, initialNotes: null, leadStage: 'Created', leadSource: 'Web', createdAt: new Date('2026-10-01T00:00:00Z') }),
  lead({ id: 'archived', deletedAt: new Date(), company: 'Gone Co' }),
];

function matches(row: any, where: any): boolean {
  if (!where || Object.keys(where).length === 0) return true;
  return Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === 'AND') return value.every((c: any) => matches(row, c));
    if (key === 'OR') return value.some((c: any) => matches(row, c));
    const actual = row[key];
    if (value === null) return actual === null || actual === undefined;
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return value.in.includes(actual);
      if ('not' in value) return actual !== value.not;
      if ('contains' in value) return String(actual ?? '').toLowerCase().includes(String(value.contains).toLowerCase());
      if ('gte' in value || 'lte' in value) return (!value.gte || actual >= value.gte) && (!value.lte || actual <= value.lte);
    }
    return actual === value;
  });
}

/** The list include loads no children; the detail include loads them all. */
function stripChildren(row: any) {
  const { activities, followups, notes, requirements, deals, phones, ...rest } = row;
  return rest;
}

function build() {
  const rows = ROWS();
  const prisma: any = {
    lead: {
      findUnique: jest.fn(async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null),
      count: jest.fn(async ({ where }: any) => rows.filter((r) => matches(r, where)).length),
      findMany: jest.fn(async ({ where, include }: any) => rows.filter((r) => matches(r, where)).map((r) => (include?.activities ? r : stripChildren(r)))),
    },
    salesCrmLeadAccessGrant: { findMany: jest.fn(async () => []) },
    teamMember: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    user: { findMany: jest.fn(async () => []) },
  };
  const accessPolicy = new AccessPolicyService(prisma);
  const access = new SalesAccessService(prisma, accessPolicy);
  const creation: any = { createForLead: jest.fn(async () => ({ id: 'req' })) };
  const deals: any = { create: jest.fn(async () => ({})) };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
  const service = new LeadsService(
    prisma, access, accessPolicy, eventLogger, leadPolicy(), events, new LeadOwnershipRecorder(), { assertEligible: jest.fn() } as any,
    new SalesCrmIdempotencyService(prisma), creation, undefined, deals,
  );
  return { service, access, prisma, creation, deals };
}

const snehal = () => crmUser('snehal', { actions: ['leads.view'], scope: { level: 'OWN', departmentIds: [], teamIds: [] } });
const subrat = () => ({ ...crmUser('subrat', { role: 'SUPER_ADMIN', actions: ['leads.view', 'leads.update'], scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } }) });
const noContactLeak = (value: unknown) => {
  const text = JSON.stringify(value);
  for (const secret of [SECRET_EMAIL, SECRET_PHONE, SECRET_ALT, SECRET_LINKEDIN, '919800011122', 'vip-secret']) expect(text).not.toContain(secret);
};

describe('shared lead directory', () => {
  describe('list', () => {
    it('shows an OWN-scope leads.view holder every active lead, with safe directory fields', async () => {
      const { service } = build();
      const items: any[] = (await service.findAll({}, snehal())) as any;
      expect(items.map((i) => i.id).sort()).toEqual(['abcd', 'snehal-own']);
      const shared = items.find((i) => i.id === 'abcd');
      expect(shared).toMatchObject({ company: 'ABCD Ltd', poc: 'Ravi', leadStage: 'Level 2', score: 42, lastActivityDate: D, owner: { id: 'subrat', name: 'Subrat' } });
    });

    it('returns no email, phones, LinkedIn, protected tags, phone rows or migration ids for a shared lead', async () => {
      const { service } = build();
      const items: any[] = (await service.findAll({}, snehal())) as any;
      const shared = items.find((i) => i.id === 'abcd');
      expect(shared).toMatchObject({ email: null, phone: null, alternatePhone: null, linkedin: null, tags: [], customFields: null, initialNotes: '******', poc: 'Ravi', designation: null });
      expect(shared.phones).toBeUndefined();
      expect(shared.legacyId).toBeUndefined();
      expect(shared.migrationBatchId).toBeUndefined();
      noContactLeak(shared);
    });

    it('is read-only: access flags deny edit and contact', async () => {
      const { service } = build();
      const shared: any = ((await service.findAll({}, snehal())) as any[]).find((i) => i.id === 'abcd');
      expect(shared.access).toMatchObject({ canViewContact: false, canEdit: false, isReadOnly: true, isSharedOnly: true });
    });

    it('keeps the owner\'s full contact details and edit rights on her own lead', async () => {
      const { service } = build();
      const own: any = ((await service.findAll({}, snehal())) as any[]).find((i) => i.id === 'snehal-own');
      expect(own).toMatchObject({ email: 'own@own.test', phone: '+919700000001' });
      expect(own.access).toMatchObject({ canViewContact: true });
      expect(own.access.isSharedOnly).toBeUndefined();
    });

    it('keeps Super Admin\'s company-wide contact visibility and edit rights', async () => {
      const { service } = build();
      const items: any[] = (await service.findAll({}, subrat())) as any[];
      const shared = items.find((i) => i.id === 'abcd');
      expect(shared).toMatchObject({ email: SECRET_EMAIL, phone: SECRET_PHONE });
      expect(shared.access).toMatchObject({ canViewContact: true, canEdit: true });
      expect(items.find((i) => i.id === 'snehal-own').access.canViewContact).toBe(true);
    });

    it('keeps Admin company-wide contact visibility', async () => {
      const { service } = build();
      const adminUser: any = { ...admin('adm1'), salesCrmEntitlement: { userId: 'adm1', hasWorkspaceAccess: true, actions: ['leads.view'], scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } } };
      const shared: any = ((await service.findAll({}, adminUser)) as any[]).find((i) => i.id === 'abcd');
      expect(shared.email).toBe(SECRET_EMAIL);
    });

    it('excludes archived leads from the shared directory', async () => {
      const { service } = build();
      const ids = ((await service.findAll({}, snehal())) as any[]).map((i) => i.id);
      expect(ids).not.toContain('archived');
    });

    it('refuses the directory without an ACTIVE workspace entitlement or without leads.view', async () => {
      const { service, access } = build();
      const noMembership: any = crmUser('snehal', { actions: ['leads.view'] });
      noMembership.salesCrmEntitlement.hasWorkspaceAccess = false;
      expect(await service.findAll({}, noMembership)).toEqual([]);
      expect(await service.findAll({}, crmUser('snehal', { actions: ['leads.create'] }))).toEqual([]);
      expect(await service.findAll({}, { id: 'snehal', role: { name: 'EMPLOYEE' } })).toEqual([]);
      await expect(access.findDirectoryLead('abcd', noMembership)).rejects.toBeInstanceOf(NotFoundException);
      await expect(access.findDirectoryLead('abcd', crmUser('snehal', { actions: ['leads.create'] }))).rejects.toBeInstanceOf(NotFoundException);
    });

    it('does not let a non-owner infer a hidden email or phone through search', async () => {
      const { service } = build();
      expect(await service.findAll({ search: SECRET_EMAIL } as any, snehal())).toEqual([]);
      expect(await service.findAll({ search: '9800011122' } as any, snehal())).toEqual([]);
      expect(await service.findAll({ search: SECRET_ALT } as any, snehal())).toEqual([]);
      // Safe fields still match, and an owner / admin may search their contact fields.
      expect(((await service.findAll({ search: 'abcd' } as any, snehal())) as any[]).map((i) => i.id)).toEqual(['abcd']);
      expect(((await service.findAll({ search: 'own@own.test' } as any, snehal())) as any[]).map((i) => i.id)).toEqual(['snehal-own']);
      expect(((await service.findAll({ search: SECRET_EMAIL } as any, subrat())) as any[]).map((i) => i.id)).toEqual(['abcd']);
    });

    it('composes owner, stage, source and date filters without resetting one another', async () => {
      const { service } = build();
      const ids = async (q: any) => ((await service.findAll(q, snehal())) as any[]).map((i) => i.id).sort();
      expect(await ids({ ownerId: 'subrat' })).toEqual(['abcd']);
      expect(await ids({ ownerId: 'snehal' })).toEqual(['snehal-own']);
      expect(await ids({ ownerId: 'subrat', leadStage: 'Level 2' })).toEqual(['abcd']);
      expect(await ids({ ownerId: 'subrat', leadStage: 'Created' })).toEqual([]);
      expect(await ids({ leadSource: 'Web' })).toEqual(['snehal-own']);
      expect(await ids({ ownerId: 'subrat', leadSource: 'Referral', leadStage: 'Level 2', dateFrom: '2026-10-15' })).toEqual(['abcd']);
      expect(await ids({ leadSource: 'Referral', dateTo: '2026-10-15' })).toEqual([]);
      expect(await ids({ scope: 'personal' })).toEqual(['snehal-own']);
    });
  });

  describe('detail', () => {
    it('opens a shared lead read-only with contact, money and sensitive text redacted', async () => {
      const { service } = build();
      const view: any = await service.findOne('abcd', snehal());
      expect(view.access).toMatchObject({ canViewContact: false, canEdit: false, isReadOnly: true });
      expect(view.phones).toBeUndefined();
      expect(view.requirements).toBeUndefined();
      expect(view.deals).toBeUndefined();
      expect(view.activities.find((a: any) => a.id === 'a1')).toMatchObject({ comment: '******', stageDetails: null });
      expect(view.activities.find((a: any) => a.id === 'a2').comment).toBe('Plain follow up');
      expect(view.followups[0]).toMatchObject({ note: '******', nextAction: '******', voiceNote: null });
      expect(view.followups[0].voiceNoteFile).toBeUndefined();
      expect(view.followups[0].voiceNoteFileId).toBeUndefined();
      expect(view.notes[0].body).toBe('******');
      noContactLeak(view);
      const text = JSON.stringify(view);
      for (const money of ['987654', '123456', '555000', 'Java batch']) expect(text).not.toContain(money);
    });

    it('still shows the owner and Super Admin the full detail, including requirements, deals and contact', async () => {
      const { service } = build();
      const view: any = await service.findOne('abcd', subrat());
      expect(view).toMatchObject({ email: SECRET_EMAIL, phone: SECRET_PHONE });
      expect(view.requirements).toHaveLength(1);
      expect(view.deals).toHaveLength(1);
      expect(view.followups[0].voiceNote).not.toBeNull();
      expect(view.access.canEdit).toBe(true);
    });

    it('answers 404 for an archived lead', async () => {
      const { service } = build();
      await expect(service.findOne('archived', snehal())).rejects.toBeInstanceOf(NotFoundException);
    });

    it('does not hand a leads.contact.view shortcut to a viewer outside their operational scope', async () => {
      const { service } = build();
      const viewer: any = crmUser('snehal', { actions: ['leads.view', 'leads.contact.view'] });
      const shared: any = ((await service.findAll({}, viewer)) as any[]).find((i) => i.id === 'abcd');
      expect(shared.email).toBeNull();
      expect(shared.access.canViewContact).toBe(false);
    });

    it('marks a scoped Manager\'s out-of-scope shared lead read-only even though leads.update is held', async () => {
      const { service } = build();
      const manager: any = crmUser('mgr', { role: 'MANAGER', actions: ['leads.view', 'leads.update'], scope: { level: 'DEPARTMENT', departmentIds: ['d9'], teamIds: [] } });
      const shared: any = ((await service.findAll({}, manager)) as any[]).find((i) => i.id === 'abcd');
      expect(shared.access).toMatchObject({ canEdit: false, isReadOnly: true, canViewContact: false });
    });
  });

  describe('writes keep the operational scope', () => {
    it('refuses every mutation helper on a lead another user owns', async () => {
      const { access, service, creation, deals } = build();
      const user = snehal();
      await expect(access.findAccessibleLead('abcd', user, undefined, 'write')).rejects.toBeInstanceOf(ForbiddenException);
      await expect(access.findAccessibleLead('abcd', user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(access.assertCanEditLead(user, lead())).rejects.toBeInstanceOf(ForbiddenException);
      await expect(access.assertCanChangeLeadOwner(user, lead())).rejects.toBeInstanceOf(ForbiddenException);
      await expect(access.assertCanDeleteLead(user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(access.assertCanBulkManageLeads(user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.update('abcd', { company: 'Hijack' } as any, user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.remove('abcd', user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.addRequirement('abcd', { title: 'x' } as any, user)).rejects.toBeInstanceOf(ForbiddenException);
      expect(creation.createForLead).not.toHaveBeenCalled();
      expect(deals.create).not.toHaveBeenCalled();
    });

    it('keeps child-resource reads on the scoped lookup: the shared directory does not widen them', async () => {
      const { access } = build();
      await expect(access.findAccessibleLead('abcd', snehal(), undefined, 'read')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('lets the owner and Super Admin still work the lead', async () => {
      const { access } = build();
      await expect(access.findAccessibleLead('abcd', subrat(), undefined, 'write')).resolves.toMatchObject({ id: 'abcd' });
      await expect(access.findAccessibleLead('snehal-own', snehal(), undefined, 'write')).resolves.toMatchObject({ id: 'snehal-own' });
    });

    it('keeps the scoped builder unchanged: an OWN-scope user still reaches only their own leads', async () => {
      const { access, prisma } = build();
      const where = await access.buildLeadWhereForUser({}, snehal());
      expect((await prisma.lead.findMany({ where })).map((r: any) => r.id)).toEqual(['snehal-own']);
    });
  });
});
