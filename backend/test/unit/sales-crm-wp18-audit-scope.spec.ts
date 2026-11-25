import 'reflect-metadata';
import { SalesAccessService } from '../../src/common/services/sales-access.service';

/**
 * D7: the audit scope comes from the evaluated entitlement scope (overrides included), never from the role name.
 * Row-level behaviour (what each scope actually sees in both stores) is proven on real PostgreSQL in s18.
 */

function prismaFake() {
  return {
    // Both expansions return only ACTIVE CRM members: by department (members whose CRM or Apex department is in scope) and by id list (team scope).
    user: { findMany: jest.fn(async ({ where }: any) => {
      if (where.id?.in) return where.id.in.map((id: string) => ({ id }));
      const dept = where.salesCrmMember?.is?.OR?.[0]?.departmentId?.in ?? [];
      return dept.includes('d-sales') ? [{ id: 'm1' }, { id: 'e1' }, { id: 'e2' }] : [];
    }) },
    teamMember: { findMany: jest.fn(async () => [{ userId: 't1' }, { userId: 't2' }]) },
    team: { findMany: jest.fn(async () => [{ teamLeadId: 'lead1' }]) },
  };
}

function caller(id: string, role: string, scope: any, actions: string[] = ['crm.workspace.open', 'crm.audit.view']) {
  return { id, role: { name: role }, departmentId: 'd-sales', salesCrmEntitlement: { userId: id, hasWorkspaceAccess: true, actions, scope } };
}

describe('WP-18 audit scope from the entitlement (D7)', () => {
  const service = () => new SalesAccessService(prismaFake() as any, { roleName: (u: any) => u?.role?.name, isAdmin: () => false } as any);

  it('COMPANY scope sees every actor', async () => {
    const s = service();
    expect(await s.buildAuditWhere(caller('a1', 'ADMIN', { level: 'COMPANY', departmentIds: [], teamIds: [] }))).toEqual({});
    expect((await s.resolveAuditScope(caller('a1', 'ADMIN', { level: 'COMPANY', departmentIds: [], teamIds: [] })))?.level).toBe('COMPANY');
  });

  it('DEPARTMENT scope covers the people in the scope departments plus the caller', async () => {
    expect(await service().buildAuditWhere(caller('m1', 'MANAGER', { level: 'DEPARTMENT', departmentIds: ['d-sales'], teamIds: [] }))).toEqual({ userId: { in: ['m1', 'e1', 'e2'] } });
  });

  it('TEAM scope covers team members and leads plus the caller', async () => {
    expect(await service().buildAuditWhere(caller('lead1', 'TEAM_LEAD', { level: 'TEAM', departmentIds: [], teamIds: ['team-a'] }))).toEqual({ userId: { in: ['lead1', 't1', 't2'] } });
  });

  it('OWN scope is the caller only', async () => {
    expect(await service().buildAuditWhere(caller('e1', 'EMPLOYEE', { level: 'OWN', departmentIds: [], teamIds: [] }))).toEqual({ userId: 'e1' });
  });

  it('a scope override wins over the role: an EMPLOYEE given DEPARTMENT scope sees the department', async () => {
    expect(await service().buildAuditWhere(caller('e1', 'EMPLOYEE', { level: 'DEPARTMENT', departmentIds: ['d-sales'], teamIds: [] }))).toEqual({ userId: { in: ['e1', 'm1', 'e2'] } });
  });

  it('the role no longer widens scope: a MANAGER whose entitlement scope is OWN sees only their own rows', async () => {
    expect(await service().buildAuditWhere(caller('m1', 'MANAGER', { level: 'OWN', departmentIds: [], teamIds: [] }))).toEqual({ userId: 'm1' });
  });

  it('an ADMIN role name alone does not give COMPANY scope', async () => {
    expect(await service().buildAuditWhere(caller('a1', 'ADMIN', { level: 'TEAM', departmentIds: [], teamIds: ['team-a'] }))).toEqual({ userId: { in: ['a1', 't1', 't2', 'lead1'] } });
  });

  it('honours the actor column name', async () => {
    expect(await service().buildAuditWhere(caller('e1', 'EMPLOYEE', { level: 'OWN', departmentIds: [], teamIds: [] }), 'actorId')).toEqual({ actorId: 'e1' });
  });

  it.each([
    ['no crm.audit.view', caller('e1', 'ADMIN', { level: 'COMPANY', departmentIds: [], teamIds: [] }, ['crm.workspace.open'])],
    ['no entitlement', { id: 'e1', role: { name: 'ADMIN' } }],
    ['no workspace access', { ...caller('e1', 'ADMIN', { level: 'COMPANY' }), salesCrmEntitlement: { userId: 'e1', hasWorkspaceAccess: false, actions: ['crm.audit.view'], scope: { level: 'COMPANY' } } }],
    ['an entitlement for someone else', { ...caller('e1', 'ADMIN', { level: 'COMPANY' }), salesCrmEntitlement: { userId: 'other', hasWorkspaceAccess: true, actions: ['crm.audit.view'], scope: { level: 'COMPANY' } } }],
  ])('fails closed with %s', async (_name, user) => {
    const s = service();
    expect(await s.buildAuditWhere(user)).toEqual({ id: { in: [] } });
    expect(await s.resolveAuditScope(user)).toBeNull();
  });
});
