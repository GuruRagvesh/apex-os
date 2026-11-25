import { ForbiddenException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { canMutateMasterRecord, ResolvedCrmScope } from '../../src/common/services/sales-access.service';
import { FUNCTION_ACTIONS } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { TrainerAccessPolicy } from '../../src/modules/business/sales-crm/trainers/trainer-access.policy';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { buildTrainers } from '../helpers/sales-crm-wp13-trainer-fixtures';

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
const policyFor = (access: any) => new TrainerAccessPolicy(access, new AccessPolicyService({} as any));

describe('WP-13 trainers RBAC: the approved function baselines (doc 05) hold in the code', () => {
  it.each([
    ['SOURCING', true, true],
    ['DELIVERY_OPERATION', true, false],
    ['LEADERSHIP', true, false],
    ['PRE_SALES', false, false],
    ['SALES', false, false],
    ['CLIENT_MEETING', false, false],
    ['FOLLOW_UP', false, false],
    ['DEAL_CLOSING', false, false],
    ['SYSTEM_ADMINISTRATION', false, false],
  ] as const)('%s: trainers.view=%s trainers.manage=%s', (fn, view, manage) => {
    expect(FUNCTION_ACTIONS[fn].includes('trainers.view')).toBe(view);
    expect(FUNCTION_ACTIONS[fn].includes('trainers.manage')).toBe(manage);
  });
});

describe('WP-13 trainers RBAC: who may edit (trainers.manage plus the WP-08 mutation scope)', () => {
  const owners = { owner1: { id: 'owner1', departmentId: 'dSourcing' }, other: { id: 'other', departmentId: 'dSourcing' }, far: { id: 'far', departmentId: 'dOps' } };
  const scope = (level: ResolvedCrmScope['level'], over: Partial<ResolvedCrmScope> = {}): ResolvedCrmScope => ({ level, departmentIds: [], userIds: [], ...over } as ResolvedCrmScope);

  it('without trainers.manage nobody can edit, whatever the scope', async () => {
    const policy = policyFor(scoped(scope('COMPANY'), owners));
    for (const fn of ['DELIVERY_OPERATION', 'LEADERSHIP', 'SALES'] as const) {
      expect(await policy.canMutate(byFunction('u', fn), 'owner1')).toBe(false);
    }
  });

  it.each([
    ['COMPANY scope edits any trainer', scope('COMPANY'), 'far', true],
    ['COMPANY scope edits an ownerless trainer', scope('COMPANY'), null, true],
    ['DEPARTMENT scope edits a trainer owned inside the department', scope('DEPARTMENT', { departmentIds: ['dSourcing'] }), 'other', true],
    ['DEPARTMENT scope cannot edit a trainer owned outside it', scope('DEPARTMENT', { departmentIds: ['dSourcing'] }), 'far', false],
    ['TEAM scope cannot edit a trainer owned outside the team', scope('TEAM', { userIds: ['sam', 'other'] }), 'far', false],
    ['OWN scope cannot edit someone else’s trainer', scope('OWN'), 'other', false],
    ['OWN scope cannot edit an ownerless trainer', scope('OWN'), null, false],
  ])('%s', async (_name, level, ownerId, expected) => {
    const policy = policyFor(scoped(level, owners));
    expect(await policy.canMutate(byFunction('sam', 'SOURCING'), ownerId)).toBe(expected);
  });

  it('OWN scope edits the trainer the caller owns', async () => {
    expect(await policyFor(scoped(scope('OWN'), owners)).canMutate(byFunction('owner1', 'SOURCING'), 'owner1')).toBe(true);
  });

  it('Admin passes through the same function and edits any trainer', async () => {
    expect(await policyFor(scoped(scope('COMPANY'), owners)).canMutate(crmUser('admin', { role: 'ADMIN', actions: ['trainers.view', 'trainers.manage'] }), 'far')).toBe(true);
  });

  it('does not swallow errors that are not 403s', async () => {
    const boom = new Error('database down');
    const policy = policyFor({ buildMasterMutationCheck: jest.fn(async () => { throw boom; }) });
    await expect(policy.canMutate(byFunction('sam', 'SOURCING'), 'owner1')).rejects.toBe(boom);
  });
});

describe('WP-13 trainers RBAC: the rate by function (D13-3)', () => {
  const policy = buildTrainers().policy;

  it.each([
    ['SOURCING', true],
    ['DELIVERY_OPERATION', false],
    ['LEADERSHIP', false],
    ['SALES', false],
  ] as const)('%s sees the rate of someone else’s trainer: %s (from the function baseline)', (fn, expected) => {
    expect(FUNCTION_ACTIONS[fn].includes('sourcing.trainer_budget.view')).toBe(expected);
    expect(policy.canSeeRate(byFunction('u', fn), 'owner1')).toBe(expected);
  });

  it('the owner and Admin always see it, a budget-action holder sees it, a plain viewer does not', () => {
    expect(policy.canSeeRate(crmUser('owner1', { actions: ['trainers.view'] }), 'owner1')).toBe(true);
    expect(policy.canSeeRate(admin(), 'owner1')).toBe(true);
    expect(policy.canSeeRate(crmUser('b', { actions: ['trainers.view', 'sourcing.trainer_budget.view'] }), 'owner1')).toBe(true);
    expect(policy.canSeeRate(crmUser('v', { actions: ['trainers.view'] }), 'owner1')).toBe(false);
    expect(policy.canSeeRate(crmUser('v', { actions: ['trainers.view'] }), null)).toBe(false);
  });
});

describe('WP-13 trainers RBAC: IDOR', () => {
  const viewer = crmUser('viewer', { actions: ['trainers.view'] });
  const manager = crmUser('mgr', { actions: ['trainers.view', 'trainers.manage'] });

  it('an unknown or archived trainer id is 404 on every read and write, never another record', async () => {
    const ctx = buildTrainers({ trainer: null });
    for (const call of [
      () => ctx.service.detail('x', viewer),
      () => ctx.service.listRequirements('x', { page: 1, pageSize: 5 } as any, viewer),
      () => ctx.service.update('x', { location: 'a', expectedUpdatedAt: new Date().toISOString() } as any, manager),
    ]) {
      expect(await call().catch((e: any) => e.getStatus())).toBe(404);
    }
    expect(ctx.trainerDelegate.update).not.toHaveBeenCalled();
  });

  it('an out-of-scope trainer cannot be edited: 403 and no lock, no write, no event', async () => {
    const ctx = buildTrainers({ inScope: false });
    expect(await ctx.service.update('t1', { location: 'a', expectedUpdatedAt: new Date().toISOString() } as any, manager).catch((e: any) => e.getStatus())).toBe(403);
    expect(ctx.calls).toEqual([]);
    expect(ctx.events.record).not.toHaveBeenCalled();
  });

  it('requirement visibility is asked of the read port for the caller, so another person’s requirements never come from Trainers', async () => {
    const ctx = buildTrainers();
    await ctx.service.listRequirements('t1', { page: 1, pageSize: 5 } as any, viewer);
    expect(ctx.requirements.listForTrainer).toHaveBeenCalledWith('t1', viewer, expect.any(Object));
  });
});
