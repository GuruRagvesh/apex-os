import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';

describe('paged Leads preserve department context for contact authorization', () => {
  it.each([
    ['MANAGER', 'sales', true],
    ['MANAGER', 'other', false],
    ['EMPLOYEE', 'sales', false],
    ['TEAM_LEAD', 'sales', false],
  ])('%s viewing a lead routed to %s: canViewContact=%s', async (role, departmentId, allowed) => {
    const user = {
      id: 'viewer', role: { name: role },
      salesCrmEntitlement: {
        hasWorkspaceAccess: true, actions: ['leads.view'],
        scope: { level: 'DEPARTMENT', departmentIds: ['sales'], teamIds: [] },
      },
    };
    const stored = {
      id: 'lead', ownerId: 'owner', departmentId,
      company: 'Example', poc: 'Contact', email: 'contact@example.invalid', phone: '+910000000001',
      owner: { id: 'owner', name: 'Owner' }, accessGrants: [],
    };
    // Mimic Prisma's real projection: an omitted scalar must not appear in the response passed to the policy.
    const prisma: any = { lead: {
      findMany: jest.fn(async ({ select }: any) => [Object.fromEntries(
        Object.keys(select).filter(k => k in stored).map(k => [k, (stored as any)[k]]),
      )]),
      count: jest.fn(async () => 1),
    } };
    const access: any = {
      buildLeadReadWhereForUser: jest.fn(async () => ({})),
      leadScopeFlags: jest.fn(async () => ({ record: new Set(['lead']), write: new Set(['lead']) })),
    };
    const policy = new LeadAccessPolicy({
      roleName: (viewer: any) => viewer.role.name,
      isAdmin: (viewer: any) => ['ADMIN', 'SUPER_ADMIN'].includes(viewer.role.name),
    } as any);
    jest.spyOn(policy, 'canViewContact');
    const service = new LeadsService(prisma, access, {} as any, {} as any, policy, {} as any, {} as any, {} as any, {} as any);
    const result = await service.findAll({ page: 1, pageSize: 25 } as any, user);
    expect(policy.canViewContact).toHaveBeenCalledWith(expect.objectContaining({ departmentId }), user);
    expect((result as any).items[0].access.canViewContact).toBe(allowed);
    expect((result as any).items[0].email).toBe(allowed ? stored.email : null);
    expect((result as any).items[0].phone).toBe(allowed ? stored.phone : null);
    // Retain the small list query: no full child activity/follow-up loading.
    expect(prisma.lead.findMany.mock.calls[0][0].select.activities).toBeUndefined();
    expect(prisma.lead.findMany.mock.calls[0][0].select.followups).toBeUndefined();
  });
});
