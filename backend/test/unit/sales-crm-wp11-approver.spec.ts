import { OwnershipApproverResolver } from '../../src/modules/business/sales-crm/ownership/ownership-approver.resolver';

function build(managersByDepartment: Record<string, string[]>, entitlements: Record<string, { hasWorkspaceAccess: boolean; actions: string[] }>) {
  const prisma: any = {
    user: { findMany: jest.fn(async ({ where }: any) => (managersByDepartment[where.departmentId] ?? []).filter((id) => !(where.id?.notIn ?? []).includes(id)).map((id) => ({ id }))) },
  };
  const authz: any = {
    snapshot: jest.fn(async (id: string) => entitlements[id] ?? { hasWorkspaceAccess: false, actions: [] }),
  };
  return { resolver: new OwnershipApproverResolver(prisma, authz), prisma, authz };
}
const eligible = { hasWorkspaceAccess: true, actions: ['leads.view', 'leads.owner.approve'] };

describe('WP-11 approver resolution (D11-5)', () => {
  it('asks for active MANAGERs of the department, oldest account first and then by id', async () => {
    const { resolver, prisma } = build({ d1: ['m1'] }, { m1: eligible });
    await resolver.resolveForDepartment('d1');
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { departmentId: 'd1', isActive: true, role: { name: 'MANAGER' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
  });

  it('picks the first manager who has workspace access and leads.owner.approve', async () => {
    const { resolver } = build({ d1: ['m1', 'm2', 'm3'] }, {
      m1: { hasWorkspaceAccess: false, actions: ['leads.owner.approve'] },
      m2: { hasWorkspaceAccess: true, actions: ['leads.view'] },
      m3: eligible,
    });
    expect(await resolver.resolveForDepartment('d1')).toBe('m3');
  });

  it('stops at the first eligible manager and does not evaluate the rest', async () => {
    const { resolver, authz } = build({ d1: ['m1', 'm2'] }, { m1: eligible, m2: eligible });
    expect(await resolver.resolveForDepartment('d1')).toBe('m1');
    expect(authz.snapshot).toHaveBeenCalledTimes(1);
  });

  describe('separation of duties', () => {
    it('asks the database to leave out the requester and the proposed owner', async () => {
      const { resolver, prisma } = build({ d1: ['m1'] }, { m1: eligible });
      await resolver.resolveForDepartment('d1', ['owner', 'target']);
      expect(prisma.user.findMany.mock.calls[0][0].where).toEqual({ departmentId: 'd1', isActive: true, role: { name: 'MANAGER' }, id: { notIn: ['owner', 'target'] } });
    });
    it('skips a conflicted manager (the owner) and a conflicted proposed owner, then picks the next eligible manager', async () => {
      const { resolver, authz } = build({ d1: ['owner-mgr', 'target-mgr', 'm3', 'm4'] }, { 'owner-mgr': eligible, 'target-mgr': eligible, m3: eligible, m4: eligible });
      expect(await resolver.resolveForDepartment('d1', ['owner-mgr', 'target-mgr'])).toBe('m3');
      expect(authz.snapshot).not.toHaveBeenCalledWith('owner-mgr');
      expect(authz.snapshot).not.toHaveBeenCalledWith('target-mgr');
    });
    it('still skips an ineligible independent manager before choosing the next one', async () => {
      const { resolver } = build({ d1: ['owner-mgr', 'm2', 'm3'] }, { 'owner-mgr': eligible, m2: { hasWorkspaceAccess: false, actions: [] }, m3: eligible });
      expect(await resolver.resolveForDepartment('d1', ['owner-mgr'])).toBe('m3');
    });
    it('returns null and refuses with 400 when the only managers are the conflicted users', async () => {
      const { resolver } = build({ d1: ['owner-mgr'], d2: ['target-mgr'] }, { 'owner-mgr': eligible, 'target-mgr': eligible });
      expect(await resolver.resolveForDepartment('d1', ['owner-mgr', 'target-mgr'])).toBeNull();
      const error: any = await resolver.resolve(['d1', 'd2'], ['owner-mgr', 'target-mgr']).catch((e) => e);
      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_NO_ELIGIBLE_APPROVER' });
    });
  });

  it('returns null when nobody is eligible', async () => {
    const { resolver } = build({ d1: ['m1'], d2: [] }, { m1: { hasWorkspaceAccess: true, actions: [] } });
    expect(await resolver.resolveForDepartment('d1')).toBeNull();
    expect(await resolver.resolveForDepartment('d2')).toBeNull();
  });

  it('resolves one approver per department, in order', async () => {
    const { resolver } = build({ d1: ['m1'], d2: ['m2'] }, { m1: eligible, m2: eligible });
    expect(await resolver.resolve(['d1', 'd2'])).toEqual([{ departmentId: 'd1', approverId: 'm1' }, { departmentId: 'd2', approverId: 'm2' }]);
  });

  it('refuses with 400 SALES_CRM_NO_ELIGIBLE_APPROVER when any department has none', async () => {
    const { resolver } = build({ d1: ['m1'], d2: [] }, { m1: eligible });
    const error: any = await resolver.resolve(['d1', 'd2']).catch((e) => e);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_NO_ELIGIBLE_APPROVER' });
  });
});
