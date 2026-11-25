import { ForbiddenException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { RequirementAccessPolicy } from '../../src/modules/business/sales-crm/requirements/requirement-access.policy';
import { toRequirementBase } from '../../src/modules/business/sales-crm/requirements/requirement-view';
import { crmUser } from '../helpers/sales-crm-wp09-fixtures';

const req = (over: Record<string, any> = {}) => ({
  id: 'r1', ownerId: 'owner', createdById: 'creator', sourcingLeadId: 'src', lead: { ownerId: 'leadOwner' },
  code: 'REQ-ABCDEFGH', title: 'Java', details: null, priority: 'High', status: 'Requirement Received', origin: 'LEAD', sourcingState: 'SOURCING_MANAGED',
  technologyOrTopic: 'Java, Spring', requirementBudget: { toString: () => '50000.00' }, commercialValue: { toString: () => '60000.00' }, costPerUnit: { toString: () => '10.00' }, trainerBudget: { toString: () => '20000.00' },
  createdAt: new Date(), updatedAt: new Date(), ...over,
});

function build(inScope: boolean) {
  const prisma: any = { requirement: { findFirst: jest.fn(async () => (inScope ? { id: 'r1' } : null)) } };
  const access: any = { buildRequirementWhere: jest.fn(async () => ({ ownerId: 'someone' })) };
  return { policy: new RequirementAccessPolicy(access, prisma, new AccessPolicyService(prisma)), prisma, access };
}
const user = (id: string, actions: string[]) => crmUser(id, { actions });

describe('WP-12 requirement access policy: actions, relationships and scope', () => {
  it('scope is the shared requirement predicate: the same query decides view (404) and change (403)', async () => {
    const { policy, prisma, access } = build(true);
    expect(await policy.inScope(user('u', []), 'r1')).toBe(true);
    expect(access.buildRequirementWhere).toHaveBeenCalled();
    expect(prisma.requirement.findFirst.mock.calls[0][0].where).toEqual({ AND: [{ id: 'r1' }, { ownerId: 'someone' }] });
    expect(await build(false).policy.inScope(user('u', []), 'r1')).toBe(false);
  });

  it.each([
    ['manage + in scope', ['requirements.manage'], true, true],
    ['manage, out of scope', ['requirements.manage'], false, false],
    ['no manage, in scope', ['sourcing.work', 'delivery.work'], true, false],
  ])('edit: %s -> %s', async (_name, actions, inScope, expected) => {
    expect(await build(inScope).policy.canEdit(user('u', actions), req())).toBe(expected);
  });

  it('budget mutation needs requirements.manage AND requirements.budget.view AND scope (D12-11)', async () => {
    const { policy } = build(true);
    expect(await policy.canMutateBudget(user('u', ['requirements.manage', 'requirements.budget.view']), req())).toBe(true);
    expect(await policy.canMutateBudget(user('u', ['requirements.manage']), req())).toBe(false);
    expect(await policy.canMutateBudget(user('u', ['requirements.budget.view']), req())).toBe(false);
    expect(await build(false).policy.canMutateBudget(user('u', ['requirements.manage', 'requirements.budget.view']), req())).toBe(false);
  });

  it('contribute: manage or sourcing, in scope; sourcing actions: sourcing.work and (sourcing lead or scope); deliver: delivery.work and scope', async () => {
    const inScope = build(true).policy;
    const outScope = build(false).policy;
    expect(await inScope.canContribute(user('u', ['sourcing.work']), req())).toBe(true);
    expect(await inScope.canContribute(user('u', ['delivery.work']), req())).toBe(false);
    expect(await outScope.canContribute(user('u', ['requirements.manage']), req())).toBe(false);
    expect(await inScope.canSource(user('u', ['sourcing.work']), req())).toBe(true);
    expect(await outScope.canSource(user('src', ['sourcing.work']), req())).toBe(true); // the sourcing lead needs no wider scope
    expect(await outScope.canSource(user('other', ['sourcing.work']), req())).toBe(false);
    expect(await inScope.canSource(user('u', ['requirements.manage']), req())).toBe(false);
    expect(await inScope.canDeliver(user('u', ['delivery.work']), req())).toBe(true);
    expect(await inScope.canDeliver(user('u', ['sourcing.work']), req())).toBe(false);
  });

  it('assertAnyAction is a 403 with a code unless one listed action is held', () => {
    const { policy } = build(true);
    expect(() => policy.assertAnyAction(user('u', ['delivery.work']), ['requirements.manage', 'delivery.work'])).not.toThrow();
    try { policy.assertAnyAction(user('u', ['clients.view']), ['requirements.manage', 'delivery.work']); fail('expected 403'); } catch (error: any) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.getResponse().code).toBe('SALES_CRM_ACTION_REQUIRED');
    }
  });

  it('assertCan* throw 403 for the denied caller and pass for the allowed one', async () => {
    const { policy } = build(true);
    await expect(policy.assertCanEdit(user('u', []), req())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(policy.assertCanEdit(user('u', ['requirements.manage']), req())).resolves.toBeUndefined();
    await expect(policy.assertCanSource(user('u', []), req())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(policy.assertCanContribute(user('u', []), req())).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('WP-12 redaction in the requirement payload', () => {
  const { policy } = build(true);
  const view = (u: any, r = req()) => toRequirementBase(r, u, policy) as any;

  it.each([
    ['the budget action', user('x', ['requirements.budget.view']), true],
    ['the requirement owner', user('owner', []), true],
    ['the linked lead owner', user('leadOwner', []), true],
    ['an unrelated person without the action', user('x', ['requirements.manage']), false],
  ])('%s: budget, commercial value and cost per unit visible = %s', (_who, u, visible) => {
    const v = view(u);
    expect(v.requirementBudget).toBe(visible ? '50000.00' : null);
    expect(v.commercialValue).toBe(visible ? '60000.00' : null);
    expect(v.costPerUnit).toBe(visible ? '10.00' : null);
  });

  it.each([
    ['sourcing.trainer_budget.view', user('x', ['sourcing.trainer_budget.view']), true],
    ['the sourcing lead', user('src', []), true],
    ['the owner', user('owner', []), true],
    ['an unrelated person', user('x', ['requirements.budget.view']), false],
  ])('%s: trainer budget visible = %s (the trainer-rate rule, not the budget rule)', (_who, u, visible) => {
    expect(view(u).trainerBudget).toBe(visible ? '20000.00' : null);
  });

  it('technologies are a list, ids are not leaked, and the access flags ride along when given', () => {
    const v = toRequirementBase(req(), user('owner', []), policy, { canEdit: true, canMutateBudget: false, canContribute: true, canSource: false, canDeliver: false }) as any;
    expect(v.technologies).toEqual(['Java', 'Spring']);
    expect(v.access).toEqual({ canEdit: true, canMutateBudget: false, canContribute: true, canSource: false, canDeliver: false });
    expect(v).not.toHaveProperty('ownerId');
  });

  it('private notes are for their author and administrators; shared notes for everyone', () => {
    expect(policy.canSeeNote(user('a', []), { visibility: 'OWNER', createdById: 'b' })).toBe(false);
    expect(policy.canSeeNote(user('b', []), { visibility: 'OWNER', createdById: 'b' })).toBe(true);
    expect(policy.canSeeNote(user('a', []), { visibility: 'ALL_AUTHORIZED_USERS', createdById: 'b' })).toBe(true);
  });
});
