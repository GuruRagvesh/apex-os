import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';

/** A request user as the Sales CRM guard leaves it: role plus the evaluated entitlement snapshot. */
export function crmUser(id: string, options: { role?: string; actions?: string[]; scope?: any; departmentId?: string | null } = {}) {
  return {
    id,
    name: `User ${id}`,
    departmentId: options.departmentId ?? null,
    role: { name: options.role ?? 'EMPLOYEE' },
    salesCrmEntitlement: {
      userId: id,
      hasWorkspaceAccess: true,
      actions: options.actions ?? [],
      scope: options.scope ?? { level: 'OWN', departmentIds: [], teamIds: [] },
    },
  };
}

export const admin = (id = 'admin') => crmUser(id, { role: 'ADMIN' });
export const owner = (id = 'u1') => crmUser(id);

export function leadPolicy(): LeadAccessPolicy {
  return new LeadAccessPolicy(new AccessPolicyService({} as any));
}

/** A lead row as findAccessibleLead returns it. */
export function leadRow(over: Record<string, any> = {}) {
  return {
    id: 'l1', ownerId: 'u1', departmentId: 'd1', company: 'Acme', poc: 'Asha', email: 'asha@acme.test', phone: '+919000000001', alternatePhone: null,
    leadStage: 'Created', priority: 'Medium', entryType: 'STANDARD', deletedAt: null, tags: null, tagsNext: ['hot'], lastActivityDate: null,
    legacyId: null, legacyOwnerId: null, legacyCreatedById: null, migrationBatchId: null, accessGrants: [] as any[], ...over,
  };
}

/**
 * A tiny shared mock database for compare-and-set tests: `updateMany` honours
 * the `where` fields it is given, so two overlapping callers genuinely race.
 */
export function fakeLeadStore(initial: Record<string, any>) {
  const row = { ...initial };
  const matches = (where: any) => Object.entries(where).every(([key, value]) => {
    if (key === 'OR' || key === 'AND') return true;
    if (value && typeof value === 'object' && 'not' in (value as any)) return row[key] !== (value as any).not;
    return row[key] === value;
  });
  return {
    row,
    lead: {
      updateMany: jest.fn(async ({ where, data }: any) => {
        await Promise.resolve(); // yield, so concurrent callers interleave
        if (!matches(where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
  };
}
