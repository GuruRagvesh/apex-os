import { CommunicationModeResolver } from '../../src/modules/business/sales-crm/communications/communication-mode.resolver';
import { CommunicationsService } from '../../src/modules/business/sales-crm/communications/communications.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { crmUser, leadPolicy, leadRow } from './sales-crm-wp09-fixtures';

/** A request user who may log messages (PRESALES baseline holds `leads.activity.create`). */
export const composer = (id = 'u1', role = 'EMPLOYEE') => crmUser(id, { role, actions: ['leads.view', 'leads.activity.create'] });

/** A fully mocked CommunicationsService for unit tests. Real PostgreSQL behaviour is proven by s19/s19b. */
export function communicationsKit(options: { lead?: Record<string, any>; mode?: 'DISABLED' | 'LOG_ONLY'; entitlementActions?: string[]; actorActive?: boolean; lockedOwnerId?: string | null; lockedDeleted?: boolean } = {}) {
  const lead = leadRow({ phones: [{ id: 'ph1', type: 'WHATSAPP', normalizedPhone: '+919000000009' }], ...options.lead });
  const keys: any[] = [];
  const activities: any[] = [];
  const followups: any[] = [];
  const audit: any[] = [];
  const tx: any = {
    $queryRaw: jest.fn(async () => [{ id: lead.id, ownerId: options.lockedOwnerId === undefined ? lead.ownerId : options.lockedOwnerId, deletedAt: options.lockedDeleted ? new Date() : null }]),
    user: { findUnique: jest.fn(async ({ where }: any) => ({ isActive: options.actorActive ?? true, role: { name: String(where.id).startsWith('a') ? 'ADMIN' : 'EMPLOYEE' } })) },
    followUp: { create: jest.fn(async ({ data }: any) => { const row = { id: `fu${followups.length + 1}`, ...data }; followups.push(row); return row; }), findFirst: jest.fn(async () => null) },
    leadActivity: { create: jest.fn(async ({ data }: any) => { const row = { id: `act${activities.length + 1}`, createdBy: { id: data.createdById, name: 'User' }, ...data }; activities.push(row); return row; }) },
    lead: { updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})) },
    salesCrmIdempotencyKey: {
      findUnique: jest.fn(async ({ where }: any) => keys.find((k) => k.key === where.key) ?? null),
      create: jest.fn(async ({ data }: any) => { const row = { ...data, createdAt: new Date() }; keys.push(row); return row; }),
    },
  };
  const prisma: any = {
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
    user: { findMany: jest.fn(async ({ where }: any) => (where.id.in as string[]).filter((id) => id.startsWith('active-')).map((id) => ({ id }))) },
    team: { findMany: jest.fn(async ({ where }: any) => (where.id.in as string[]).filter((id) => id.startsWith('active-')).map((id) => ({ id }))) },
    department: { findMany: jest.fn(async ({ where }: any) => (where.id.in as string[]).filter((id) => id.startsWith('active-')).map((id) => ({ id }))) },
  };
  const access: any = { findAccessibleLead: jest.fn(async () => lead) };
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { audit.push(input); return []; }),
    deliverAfterCommit: jest.fn(),
  };
  const actions = options.entitlementActions ?? ['leads.view', 'leads.activity.create'];
  const authz: any = {
    load: jest.fn(async () => ({ user: { id: 'u1', roleName: 'EMPLOYEE', departmentId: null, isActive: options.actorActive ?? true, departmentDefaultAccess: false, currentEmploymentPeriodId: null }, profile: { mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: ['PRE_SALES'], actionOverrides: [], reason: null, endedAt: null, employmentPeriodId: null, version: 1 }, ctx: { managedDepartmentIds: [], ledTeamIds: [] } })),
    now: () => new Date(),
  };
  // Action overrides are the simplest way to model a revocation: remove leads.activity.create with a DENY override.
  if (!actions.includes('leads.activity.create')) {
    authz.load = jest.fn(async () => ({ user: { id: 'u1', roleName: 'EMPLOYEE', departmentId: null, isActive: true, departmentDefaultAccess: false, currentEmploymentPeriodId: null }, profile: { mode: 'DENY', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: [], actionOverrides: [], reason: null, endedAt: null, employmentPeriodId: null, version: 1 }, ctx: { managedDepartmentIds: [], ledTeamIds: [] } }));
  }
  const modes = { resolve: jest.fn(() => ({ mode: options.mode ?? 'LOG_ONLY', reason: 'default', liveDeliveryAvailable: false })) } as unknown as CommunicationModeResolver;
  const idempotency = new SalesCrmIdempotencyService(prisma);
  const service = new CommunicationsService(prisma, access, leadPolicy(), events, idempotency, authz, modes);
  return { service, lead, tx, prisma, access, events, authz, modes, keys, activities, followups, audit };
}

export const emailBody = (over: Record<string, any> = {}) => ({ channel: 'email' as const, destinationRef: 'lead.email', subject: 'Workshop dates', body: 'Hello Asha, sharing the proposed dates.', confirm: true, ...over });
export const futureIso = (hours = 48) => new Date(Date.now() + hours * 3_600_000).toISOString();
