import { CommunicationModeResolver } from '../../src/modules/business/sales-crm/communications/communication-mode.resolver';
import { CommunicationRenderContextService } from '../../src/modules/business/sales-crm/communications/communication-render-context.service';
import { CommunicationTemplatesReader } from '../../src/modules/business/sales-crm/communications/communication-templates.reader';
import { CommunicationsService } from '../../src/modules/business/sales-crm/communications/communications.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { crmUser, leadPolicy, leadRow } from './sales-crm-wp09-fixtures';

/** A request user who may log messages (PRE_SALES baseline holds `leads.activity.create`). */
export const composer = (id = 'u1', role = 'EMPLOYEE') => crmUser(id, { role, actions: ['leads.view', 'leads.activity.create'] });

/** A WP-18 template as stored in the `communication-templates` document. */
export function storedTemplate(over: Record<string, any> = {}) {
  return {
    id: 'tpl_email1', name: 'Intro', channel: 'email', category: 'intro', subject: 'Hello {{contact_person}}', body: 'Dear {{contact_person}}, about {{company_name}}.',
    status: 'active', revision: 1, createdAt: '2026-11-17T08:00:00.000Z', createdById: 'admin', updatedAt: '2026-11-17T08:00:00.000Z', updatedById: 'admin', ...over,
  };
}

export interface KitOptions {
  lead?: Record<string, any>;
  mode?: 'DISABLED' | 'LOG_ONLY';
  entitlementActions?: string[];
  actorActive?: boolean;
  lockedOwnerId?: string | null;
  lockedDeleted?: boolean;
  templates?: any[];
  users?: Record<string, { name: string; email: string }>;
  deals?: any[];
  requirements?: Array<{ title: string; ownerId: string }>;
  notes?: Array<{ body: string }>;
}

/** A fully mocked CommunicationsService for unit tests. Real PostgreSQL behaviour is proven by s19/s19b. */
export function communicationsKit(options: KitOptions = {}) {
  const lead = leadRow({ phones: [{ id: 'ph1', type: 'WHATSAPP', normalizedPhone: '+919000000009' }], poc: 'Asha', serviceInterest: 'Cloud', initialNotes: null, nextFollowUpAt: null, ...options.lead });
  const keys: any[] = [];
  const activities: any[] = [];
  const followups: any[] = [];
  const audit: any[] = [];
  const templateDoc = { config: { templates: options.templates ?? [] } };
  const users: Record<string, { name: string; email: string }> = { u1: { name: 'Uma Owner', email: 'uma@apex.test' }, a1: { name: 'Anil Admin', email: 'anil@apex.test' }, ...options.users };
  const deals = options.deals ?? [];
  const requirements = options.requirements ?? [];
  const notes = options.notes ?? [];

  const readers = {
    salesCrmConfiguration: { findUnique: jest.fn(async () => templateDoc) },
    deal: { findFirst: jest.fn(async ({ where }: any) => deals.find((d) => !where.status || d.status === where.status) ?? null) },
    requirement: { findFirst: jest.fn(async ({ where }: any) => { const ownerId = where.AND?.[1]?.ownerId; return requirements.find((r) => !ownerId || r.ownerId === ownerId) ?? null; }) },
    salesCrmLeadNote: { findMany: jest.fn(async () => notes) },
  };
  const tx: any = {
    ...readers,
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      if (strings.join('?').includes('sales_crm_configurations')) return [{ config: templateDoc.config }];
      return [{ id: lead.id, ownerId: options.lockedOwnerId === undefined ? lead.ownerId : options.lockedOwnerId, deletedAt: options.lockedDeleted ? new Date() : null }];
    }),
    user: {
      findUnique: jest.fn(async ({ where, select }: any) => (select?.isActive
        ? { isActive: options.actorActive ?? true, role: { name: String(where.id).startsWith('a') ? 'ADMIN' : 'EMPLOYEE' } }
        : users[where.id] ?? null)),
    },
    followUp: { create: jest.fn(async ({ data }: any) => { const row = { id: `fu${followups.length + 1}`, ...data }; followups.push(row); return row; }), findFirst: jest.fn(async () => null) },
    leadActivity: { create: jest.fn(async ({ data }: any) => { const row = { id: `act${activities.length + 1}`, createdBy: { id: data.createdById, name: 'User' }, ...data }; activities.push(row); return row; }) },
    lead: {
      updateMany: jest.fn(async () => ({ count: 1 })),
      update: jest.fn(async () => ({})),
      findUnique: jest.fn(async () => ({ ...lead, ownerId: options.lockedOwnerId === undefined ? lead.ownerId : options.lockedOwnerId })),
    },
    salesCrmIdempotencyKey: {
      findUnique: jest.fn(async ({ where }: any) => keys.find((k) => k.key === where.key) ?? null),
      create: jest.fn(async ({ data }: any) => { const row = { ...data, createdAt: new Date() }; keys.push(row); return row; }),
    },
  };
  const prisma: any = {
    ...readers,
    $transaction: jest.fn(async (fn: any) => {
      const saved = { keys: [...keys], activities: [...activities], followups: [...followups], audit: [...audit] };
      try { return await fn(tx); } catch (error) {
        keys.splice(0, keys.length, ...saved.keys); activities.splice(0, activities.length, ...saved.activities);
        followups.splice(0, followups.length, ...saved.followups); audit.splice(0, audit.length, ...saved.audit);
        throw error;
      }
    }),
    salesCrmIdempotencyKey: tx.salesCrmIdempotencyKey,
    leadActivity: {
      findFirst: jest.fn(async ({ where }: any) => activities.find((a) => a.leadId === where.leadId && (where.id ? a.id === where.id : true) && (where.stageDetails?.path?.[0] === 'idempotencyKey' ? a.stageDetails.idempotencyKey === where.stageDetails.equals : true)) ?? null),
      findMany: jest.fn(async () => [...activities].reverse()),
    },
    followUp: { findUnique: jest.fn(async ({ where }: any) => followups.find((f) => f.id === where.id) ?? null) },
    user: {
      findMany: jest.fn(async ({ where }: any) => (where.id.in as string[]).filter((id) => id.startsWith('active-')).map((id) => ({ id }))),
      findUnique: jest.fn(async ({ where }: any) => users[where.id] ?? null),
    },
    team: { findMany: jest.fn(async ({ where }: any) => (where.id.in as string[]).filter((id) => id.startsWith('active-')).map((id) => ({ id }))) },
    department: { findMany: jest.fn(async ({ where }: any) => (where.id.in as string[]).filter((id) => id.startsWith('active-')).map((id) => ({ id }))) },
  };
  // Requirement scope as WP-12 builds it for a non-admin with OWN scope: only their own requirements.
  const access: any = {
    findAccessibleLead: jest.fn(async () => lead),
    buildRequirementWhere: jest.fn(async (user: any) => (String(user?.role?.name ?? user?.role) === 'ADMIN' ? {} : { ownerId: user?.id })),
  };
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { audit.push(input); return []; }),
    deliverAfterCommit: jest.fn(),
  };
  const actions = options.entitlementActions ?? ['leads.view', 'leads.activity.create'];
  const profile = (mode: string, functions: string[]) => ({ mode, startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions, actionOverrides: [], reason: null, endedAt: null, employmentPeriodId: null, version: 1 });
  const authz: any = {
    load: jest.fn(async () => ({
      user: { id: 'u1', roleName: 'EMPLOYEE', departmentId: null, isActive: options.actorActive ?? true, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: null },
      // A revocation is modelled as an explicit DENY profile.
      profile: actions.includes('leads.activity.create') ? profile('GRANT', [actions.includes('deals.work') ? 'SALES' : 'PRE_SALES']) : profile('DENY', []),
      ctx: { managedDepartmentIds: [], ledTeamIds: [] },
    })),
    now: () => new Date(),
  };
  const modes = { resolve: jest.fn(() => ({ mode: options.mode ?? 'LOG_ONLY', reason: 'default', liveDeliveryAvailable: false })) } as unknown as CommunicationModeResolver;
  const idempotency = new SalesCrmIdempotencyService(prisma);
  const policy = leadPolicy();
  const templates = new CommunicationTemplatesReader(prisma);
  const renderContext = new CommunicationRenderContextService(prisma, access, policy);
  const service = new CommunicationsService(prisma, access, policy, events, idempotency, authz, modes, templates, renderContext);
  return { service, lead, tx, prisma, access, events, authz, modes, keys, activities, followups, audit, templateDoc, templates, renderContext, policy };
}

export const emailBody = (over: Record<string, any> = {}) => ({ channel: 'email' as const, destinationRef: 'lead.email', subject: 'Workshop dates', body: 'Hello Asha, sharing the proposed dates.', confirm: true, ...over });
export const templateBody = (over: Record<string, any> = {}) => ({ channel: 'email' as const, destinationRef: 'lead.email', templateId: 'tpl_email1', templateRevision: 1, confirm: true, ...over });
export const futureIso = (hours = 48) => new Date(Date.now() + hours * 3_600_000).toISOString();
