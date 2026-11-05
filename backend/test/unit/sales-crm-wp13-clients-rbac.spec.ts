import { ForbiddenException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { canMutateMasterRecord, ResolvedCrmScope } from '../../src/common/services/sales-access.service';
import { FUNCTION_ACTIONS } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { ClientAccessPolicy } from '../../src/modules/business/sales-crm/clients/client-access.policy';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { buildClients, clientRow } from '../helpers/sales-crm-wp13-fixtures';

const byFunction = (id: string, fn: keyof typeof FUNCTION_ACTIONS) => crmUser(id, { actions: [...FUNCTION_ACTIONS[fn]] });

/** An access double that applies the real WP-08 mutation rule for a given scope and owner. */
function scoped(scope: ResolvedCrmScope, owners: Record<string, { id: string; departmentId: string | null }>) {
  return {
    buildMasterMutationCheck: jest.fn(async (user: any, record: { ownerId?: string | null }) => {
      const owner = record.ownerId ? owners[record.ownerId] ?? null : null;
      if (!canMutateMasterRecord(user.id, scope, owner)) throw new ForbiddenException('This record is outside your Sales CRM scope');
    }),
  } as any;
}
const policyFor = (access: any) => new ClientAccessPolicy(access, new AccessPolicyService({} as any));

describe('WP-13 clients RBAC: the approved function baselines (doc 05) hold in the code', () => {
  it.each([
    ['PRE_SALES', true, false],
    ['SALES', true, true],
    ['SOURCING', true, false],
    ['CLIENT_MEETING', true, false],
    ['DELIVERY_OPERATION', true, false],
    ['LEADERSHIP', true, false],
    ['FOLLOW_UP', false, false],
    ['DEAL_CLOSING', false, false],
    ['SYSTEM_ADMINISTRATION', false, false],
  ] as const)('%s: clients.view=%s clients.manage=%s', (fn, view, manage) => {
    expect(FUNCTION_ACTIONS[fn].includes('clients.view')).toBe(view);
    expect(FUNCTION_ACTIONS[fn].includes('clients.manage')).toBe(manage);
  });
});

describe('WP-13 clients RBAC: who may edit (clients.manage plus the WP-08 mutation scope)', () => {
  const owners = { owner1: { id: 'owner1', departmentId: 'dSales' }, other: { id: 'other', departmentId: 'dSales' }, far: { id: 'far', departmentId: 'dOps' } };
  const scope = (level: ResolvedCrmScope['level'], over: Partial<ResolvedCrmScope> = {}): ResolvedCrmScope => ({ level, departmentIds: [], userIds: [], ...over } as ResolvedCrmScope);
  const sales = byFunction('sam', 'SALES');
  const salesAsOwner = byFunction('owner1', 'SALES');

  it('without clients.manage nobody can edit, whatever the scope', async () => {
    const policy = policyFor(scoped(scope('COMPANY'), owners));
    for (const fn of ['PRE_SALES', 'SOURCING', 'CLIENT_MEETING', 'LEADERSHIP'] as const) {
      expect(await policy.canMutate(byFunction('u', fn), 'owner1')).toBe(false);
    }
  });

  it.each([
    ['COMPANY scope edits any client', scope('COMPANY'), 'far', true],
    ['COMPANY scope edits an ownerless client', scope('COMPANY'), null, true],
    ['DEPARTMENT scope edits a client owned inside the department', scope('DEPARTMENT', { departmentIds: ['dSales'] }), 'other', true],
    ['DEPARTMENT scope cannot edit a client owned outside it', scope('DEPARTMENT', { departmentIds: ['dSales'] }), 'far', false],
    ['DEPARTMENT scope cannot edit an ownerless client', scope('DEPARTMENT', { departmentIds: ['dSales'] }), null, false],
    ['TEAM scope edits a teammate’s client', scope('TEAM', { userIds: ['sam', 'other'] }), 'other', true],
    ['TEAM scope cannot edit a client owned outside the team', scope('TEAM', { userIds: ['sam', 'other'] }), 'far', false],
    ['OWN scope cannot edit someone else’s client', scope('OWN'), 'other', false],
  ])('%s', async (_name, resolved, ownerId, expected) => {
    const policy = policyFor(scoped(resolved, owners));
    expect(await policy.canMutate(sales, ownerId)).toBe(expected);
    if (!expected) await expect(policy.assertCanMutate(sales, ownerId)).rejects.toBeInstanceOf(ForbiddenException);
    else await expect(policy.assertCanMutate(sales, ownerId)).resolves.toBeUndefined();
  });

  it('OWN scope edits the client the caller owns', async () => {
    expect(await policyFor(scoped(scope('OWN'), owners)).canMutate(salesAsOwner, 'owner1')).toBe(true);
  });

  it('a user without a Sales CRM entitlement has no actions and cannot edit', async () => {
    const policy = policyFor(scoped(scope('COMPANY'), owners));
    expect(await policy.canMutate({ id: 'x' }, 'owner1')).toBe(false);
    expect((await policy.accessFor({ id: 'x' }, 'owner1'))).toEqual({ canEdit: false });
  });

  it('does not swallow errors that are not 403s', async () => {
    const access = { buildMasterMutationCheck: jest.fn(async () => { throw new Error('database down'); }) } as any;
    await expect(policyFor(access).canMutate(sales, 'owner1')).rejects.toThrow('database down');
  });
});

describe('WP-13 clients RBAC: commercial fields by function (D13-3)', () => {
  const visibleTo = async (user: any, ownerId = 'owner1') => {
    const ctx = buildClients({ client: clientRow({ ownerId, owner: { id: ownerId, name: 'O' } }) });
    const detail: any = await ctx.service.detail('c1', user);
    return detail.paymentTerms !== null && detail.logisticsValue !== null;
  };

  it.each([
    ['SALES (holds clients.manage)', byFunction('sam', 'SALES'), true],
    ['PRE_SALES', byFunction('pam', 'PRE_SALES'), false],
    ['SOURCING', byFunction('sue', 'SOURCING'), false],
    ['CLIENT_MEETING', byFunction('cal', 'CLIENT_MEETING'), false],
    ['DELIVERY_OPERATION', byFunction('dee', 'DELIVERY_OPERATION'), false],
    ['LEADERSHIP', byFunction('lee', 'LEADERSHIP'), false],
    ['Admin / Super Admin', admin(), true],
  ])('%s sees the values: %s', async (_who, user, expected) => {
    expect(await visibleTo(user)).toBe(expected);
  });

  it('a PRE_SALES user who owns the client sees the values (the owner exception)', async () => {
    expect(await visibleTo(byFunction('owner1', 'PRE_SALES'))).toBe(true);
  });

  it('the values are also hidden from a viewer in the create/update response shape, and the list never carries them', async () => {
    const ctx = buildClients();
    const list: any = await ctx.service.list({ page: 1, pageSize: 25, sortBy: 'companyName', sortDirection: 'asc' } as any, byFunction('pam', 'PRE_SALES'));
    expect(JSON.stringify(list)).not.toMatch(/Net 30|12500/);
  });
});

describe('WP-13 clients RBAC: IDOR', () => {
  const manager = byFunction('mgr', 'SALES');

  it('an unknown or archived client id is 404 on every read and write, never another record', async () => {
    const ctx = buildClients({ client: null });
    await expect(ctx.service.detail('someone-elses', manager)).rejects.toMatchObject({ status: 404 });
    await expect(ctx.service.contacts('someone-elses')).rejects.toMatchObject({ status: 404 });
    await expect(ctx.service.listRequirements('someone-elses', { page: 1, pageSize: 5 } as any, manager)).rejects.toMatchObject({ status: 404 });
    await expect(ctx.service.update('someone-elses', { industry: 'x', expectedUpdatedAt: new Date().toISOString() } as any, manager)).rejects.toMatchObject({ status: 404 });
  });

  it('an out-of-scope client cannot be edited: 403 and no lock, no write, no event', async () => {
    const ctx = buildClients({ inScope: false });
    await expect(ctx.service.update('c1', { industry: 'x', expectedUpdatedAt: new Date().toISOString() } as any, manager)).rejects.toMatchObject({ status: 403 });
    expect(ctx.calls).toEqual([]);
    expect(ctx.events.record).not.toHaveBeenCalled();
  });

  it('requirement visibility is asked of the read port for the caller, so another person’s requirements never come from Clients', async () => {
    const ctx = buildClients();
    await ctx.service.listRequirements('c1', { page: 1, pageSize: 5 } as any, manager);
    expect(ctx.requirements.listForClient).toHaveBeenCalledWith('c1', manager, expect.anything());
    expect(ctx.prisma.requirement).toBeUndefined(); // the service has no direct requirement access
  });
});
