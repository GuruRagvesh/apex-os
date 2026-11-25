import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { RequirementAccessPolicy } from '../../src/modules/business/sales-crm/requirements/requirement-access.policy';

function build(over: { activeUsers?: number; inScope?: boolean } = {}) {
  const prisma: any = { user: { count: jest.fn(async () => over.activeUsers ?? 1) }, requirement: { findFirst: jest.fn(async () => (over.inScope === false ? null : { id: 'r1' })) } };
  const access: any = { buildRequirementWhere: jest.fn(async () => ({})) };
  return { policy: new RequirementAccessPolicy(access, prisma, new AccessPolicyService(prisma)), prisma };
}
const crm = (id: string, actions: string[], extra: Record<string, unknown> = {}) => ({ id, role: { name: 'EMPLOYEE' }, salesCrmEntitlement: { userId: id, hasWorkspaceAccess: true, actions, scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } }, ...extra });
const requirement = { id: 'r1', ownerId: 'owner', createdById: 'owner', sourcingLeadId: 'lead', lead: null } as any;

describe('WP-12 document category rule: the uploader exception for Trainer POs', () => {
  const uploader = crm('up1', ['sourcing.work']);

  it('allows the uploader to read their own Trainer PO only when the live checks passed', () => {
    const { policy } = build();
    expect(policy.canViewDocumentCategory(uploader, requirement, 'TRAINER_PO', { uploadedById: 'up1', eligible: true })).toBe(true);
    expect(policy.canViewDocumentCategory(uploader, requirement, 'TRAINER_PO', { uploadedById: 'up1', eligible: false })).toBe(false);
    expect(policy.canViewDocumentCategory(uploader, requirement, 'TRAINER_PO')).toBe(false);
  });

  it('uploader identity alone grants nothing: not another person\'s upload, not a missing uploader, not other categories', () => {
    const { policy } = build();
    expect(policy.canViewDocumentCategory(uploader, requirement, 'TRAINER_PO', { uploadedById: 'someone', eligible: true })).toBe(false);
    expect(policy.canViewDocumentCategory(uploader, requirement, 'TRAINER_PO', { uploadedById: null, eligible: true })).toBe(false);
    expect(policy.canViewDocumentCategory(uploader, requirement, 'TRAINER_INVOICE', { uploadedById: 'up1', eligible: true })).toBe(false);
    expect(policy.canViewDocumentCategory(uploader, requirement, 'CLIENT_PO', { uploadedById: 'up1', eligible: true })).toBe(false);
    expect(policy.canViewDocumentCategory(uploader, requirement, 'CLIENT_INVOICE', { uploadedById: 'up1', eligible: true })).toBe(false);
  });

  it('leaves the existing rules alone: rate action, owner, sourcing lead, administrators; neutral categories open', () => {
    const { policy } = build();
    expect(policy.canViewDocumentCategory(crm('x', ['sourcing.trainer_budget.view']), requirement, 'TRAINER_PO')).toBe(true);
    expect(policy.canViewDocumentCategory(crm('owner', []), requirement, 'TRAINER_PO')).toBe(true);
    expect(policy.canViewDocumentCategory(crm('lead', []), requirement, 'TRAINER_INVOICE')).toBe(true);
    expect(policy.canViewDocumentCategory({ ...crm('adm', []), role: { name: 'ADMIN' } }, requirement, 'TRAINER_PO')).toBe(true);
    expect(policy.canViewDocumentCategory(crm('x', ['requirements.budget.view']), requirement, 'CLIENT_PO')).toBe(true);
    expect(policy.canViewDocumentCategory(crm('x', []), requirement, 'OTHER')).toBe(true);
    expect(policy.canViewDocumentCategory(crm('x', []), requirement, 'CLIENT_PO')).toBe(false);
  });

  it('isActiveSourcerInScope needs an active account, sourcing.work and current scope, each checked live', async () => {
    expect(await build().policy.isActiveSourcerInScope(uploader, 'r1')).toBe(true);
    expect(await build().policy.isActiveSourcerInScope(crm('up1', ['requirements.manage']), 'r1')).toBe(false); // revoked
    expect(await build().policy.isActiveSourcerInScope(crm('up1', []), 'r1')).toBe(false);
    expect(await build({ activeUsers: 0 }).policy.isActiveSourcerInScope(uploader, 'r1')).toBe(false); // inactive in the database
    expect(await build().policy.isActiveSourcerInScope({ ...uploader, isActive: false }, 'r1')).toBe(false); // inactive on the session
    expect(await build({ inScope: false }).policy.isActiveSourcerInScope(uploader, 'r1')).toBe(false); // scope lost
    expect(await build().policy.isActiveSourcerInScope(null, 'r1')).toBe(false);
  });

  it('does not query the database for a caller who already lacks sourcing.work', async () => {
    const { policy, prisma } = build();
    await policy.isActiveSourcerInScope(crm('up1', []), 'r1');
    expect(prisma.user.count).not.toHaveBeenCalled();
  });
});
