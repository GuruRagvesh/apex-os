import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';

describe('dashboard observers reuse the writer transaction', () => {
  const now = new Date('2026-12-08T06:00:00Z');
  const unavailable = () => { throw new Error('Must not acquire another pool connection'); };

  it.each([true, false])('evaluates current active=%s authority through the supplied connection', async isActive => {
    const root = { user: { findUnique: jest.fn(unavailable) } };
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin', isActive, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null,
        departmentId: null, role: { name: 'SUPER_ADMIN' }, department: null,
        salesCrmMember: { state: 'ACTIVE', departmentId: null }, salesCrmAccessProfile: null,
      }) },
      employmentPeriod: { findFirst: jest.fn().mockResolvedValue({ id: 'period' }) },
    };
    const auth = new SalesCrmAuthorizationService(root as any, { now: () => now } as any, {} as any, {} as any);
    const result = await auth.snapshot('admin', now, tx as any);
    expect(result.hasWorkspaceAccess).toBe(isActive);
    expect(tx.user.findUnique).toHaveBeenCalledTimes(1);
    expect(root.user.findUnique).not.toHaveBeenCalled();
  });

  it('resolves team members and membership eligibility without taking another connection', async () => {
    const root = {
      team: { findMany: jest.fn(unavailable) },
      teamMember: { findMany: jest.fn(unavailable) },
      user: { findMany: jest.fn(unavailable) },
    };
    const tx = {
      team: { findMany: jest.fn().mockResolvedValue([{ teamLeadId: 'lead' }]) },
      teamMember: { findMany: jest.fn().mockResolvedValue([{ userId: 'peer' }]) },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'lead' }, { id: 'peer' }]) },
    };
    const service = new SalesAccessService(root as any, {} as any);
    const where = await service.buildLeadWhereForUser({}, {
      id: 'lead', salesCrmEntitlement: {
        userId: 'lead', hasWorkspaceAccess: true,
        scope: { level: 'TEAM', departmentIds: [], teamIds: ['team'] },
      },
    }, { includeGrants: false, db: tx as any });
    expect(JSON.stringify(where)).toContain('peer');
    expect(tx.user.findMany).toHaveBeenCalledTimes(1);
    for (const delegate of Object.values(root)) expect(delegate.findMany).not.toHaveBeenCalled();
  });

  it('reads live former-owner grants through the supplied connection too', async () => {
    const root = { salesCrmLeadAccessGrant: { findMany: jest.fn(unavailable) } };
    const tx = { salesCrmLeadAccessGrant: { findMany: jest.fn().mockResolvedValue([
      { leadId: 'shared-lead', userId: 'owner', revokedAt: null },
    ]) } };
    const service = new SalesAccessService(root as any, {} as any);
    const where = await service.buildLeadWhereForUser({}, {
      id: 'owner', salesCrmEntitlement: {
        userId: 'owner', hasWorkspaceAccess: true,
        scope: { level: 'OWN', departmentIds: [], teamIds: [] },
      },
    }, { db: tx as any });
    expect(JSON.stringify(where)).toContain('shared-lead');
    expect(root.salesCrmLeadAccessGrant.findMany).not.toHaveBeenCalled();
  });
});
