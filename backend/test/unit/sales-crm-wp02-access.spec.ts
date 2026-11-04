/**
 * Sales CRM migration WP-02: complete action catalogue, role/function rules,
 * record-scope helpers and menu/action alignment. These are pure or mocked
 * tests: no schema, migration or database is required by this work package.
 */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  ADMIN_ONLY_ACTIONS,
  INTERN_EXCLUDED_ACTIONS,
  MANAGER_ONLY_ACTIONS,
  SALES_CRM_ACTIONS,
  SALES_CRM_FUNCTIONS,
  SalesCrmAction,
  isSalesCrmAction,
} from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import {
  EntitlementProfileInput,
  EntitlementUserInput,
  actionsFor,
  evaluateSalesCrmEntitlement,
} from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import {
  NO_RECORDS,
  SalesAccessService,
  activeGrantLeadIds,
  auditScopeLevel,
  auditScopeWhere,
  canMutateMasterRecord,
  leadChildScopeWhere,
  leadScopeWhere,
  notificationScopeWhere,
  ownershipRequestScopeWhere,
  requirementScopeWhere,
  ResolvedCrmScope,
} from '../../src/common/services/sales-access.service';
import {
  CRM_PLANNED_ROUTES,
  CRM_ROUTES,
  canOpenRoute,
} from '../../../platforms/business/sales-crm/shell/frontend/lib/crm-routes';

const NOW = new Date('2026-11-03T06:30:00.000Z');
const PERIOD = 'period-wp02';

const baseUser = (over: Partial<EntitlementUserInput> = {}): EntitlementUserInput => ({
  id: 'u1', roleName: 'EMPLOYEE', departmentId: 'dept-ops', isActive: true,
  isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null,
  departmentDefaultAccess: false, currentEmploymentPeriodId: PERIOD, ...over,
});

const grant = (over: Partial<EntitlementProfileInput> = {}): EntitlementProfileInput => ({
  mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null,
  scopeDepartmentIds: [], scopeTeamIds: [], functions: [], actionOverrides: [],
  reason: 'WP-02 test', endedAt: null, employmentPeriodId: PERIOD, version: 1,
  ...over,
});

const evaluate = (
  user: EntitlementUserInput,
  profile: EntitlementProfileInput | null = null,
  context = { managedDepartmentIds: [] as string[], ledTeamIds: [] as string[] },
  now = NOW,
) => evaluateSalesCrmEntitlement(user, profile, context, now);

const EXPECTED_ACTIONS: SalesCrmAction[] = [
  'crm.workspace.open', 'leads.view', 'leads.create', 'leads.update',
  'leads.reassign', 'leads.bulk', 'leads.delete', 'leads.export',
  'leads.contact.view', 'leads.activity.create', 'presales.work',
  'requirements.manage', 'sales.pipeline.update', 'sourcing.work',
  'meetings.manage', 'followups.manage', 'deals.work', 'deals.amount.view',
  'delivery.work', 'analytics.view', 'crm.settings.manage', 'crm.access.admin',
  'leads.sensitive.edit', 'leads.owner.approve', 'leads.import',
  'requirements.budget.view', 'sourcing.trainer_budget.view', 'clients.view',
  'clients.manage', 'trainers.view', 'trainers.manage', 'database.view',
  'database.manage', 'database.archive', 'database.import', 'database.export',
  'crm.audit.view',
];

describe('WP-02 action catalogue and entitlement matrix', () => {
  it('contains exactly the approved 37 unique actions', () => {
    expect(SALES_CRM_ACTIONS).toEqual(EXPECTED_ACTIONS);
    expect(SALES_CRM_ACTIONS).toHaveLength(37);
    expect(new Set(SALES_CRM_ACTIONS).size).toBe(37);
  });

  it.each(EXPECTED_ACTIONS)('recognizes the typed action %s', (action) => {
    expect(isSalesCrmAction(action)).toBe(true);
    expect(actionsFor('ADMIN', [])).toContain(action);
    expect(actionsFor('SUPER_ADMIN', [])).toContain(action);
  });

  it('ADMIN and SUPER_ADMIN receive all 37 actions and COMPANY scope', () => {
    for (const roleName of ['ADMIN', 'SUPER_ADMIN']) {
      const result = evaluate(baseUser({ roleName }), null);
      expect(result.actions).toEqual(EXPECTED_ACTIONS);
      expect(result.scope.level).toBe('COMPANY');
    }
  });

  it('Manager receives the seven-action baseline with zero functions, but no admin-only action', () => {
    const actions = actionsFor('MANAGER', []);
    expect(actions).toEqual(expect.arrayContaining([
      'crm.workspace.open', 'leads.view', 'requirements.manage',
      'leads.owner.approve', 'analytics.view', 'deals.amount.view',
      'requirements.budget.view', 'sourcing.trainer_budget.view',
    ]));
    for (const action of ADMIN_ONLY_ACTIONS) expect(actions).not.toContain(action);
  });

  it('Team Lead keeps TEAM scope and deal amount visibility', () => {
    const result = evaluate(
      baseUser({ roleName: 'TEAM_LEAD', departmentDefaultAccess: true }),
      null,
      { managedDepartmentIds: [], ledTeamIds: ['team-a'] },
    );
    expect(result.scope).toMatchObject({ level: 'TEAM', teamIds: ['team-a'] });
    expect(result.actions).toContain('deals.amount.view');
  });

  it('Intern exclusions are applied after every function baseline', () => {
    const actions = actionsFor('INTERN', [...SALES_CRM_FUNCTIONS]);
    for (const action of INTERN_EXCLUDED_ACTIONS) expect(actions).not.toContain(action);
  });

  it('an explicit DENY removes a normal action', () => {
    expect(actionsFor('EMPLOYEE', ['PRE_SALES'], [{ action: 'leads.update', effect: 'DENY' }])).not.toContain('leads.update');
  });

  it('an explicit grant gives an eligible action to a user with no function baseline', () => {
    expect(actionsFor('EMPLOYEE', [], [{ action: 'analytics.view', effect: 'ALLOW' }])).toContain('analytics.view');
  });

  it('non-admin ALLOW overrides cannot grant admin-only or manager-only actions', () => {
    const requested = [...ADMIN_ONLY_ACTIONS, ...MANAGER_ONLY_ACTIONS];
    const actions = actionsFor('EMPLOYEE', [], requested.map((action) => ({ action, effect: 'ALLOW' as const })));
    for (const action of requested) expect(actions).not.toContain(action);
  });

  it.each([
    ['NOT_GRANTED', baseUser(), null, NOW],
    ['SCHEDULED', baseUser(), grant({ startsAt: new Date('2026-11-04T00:00:00Z') }), NOW],
    ['EXPIRED', baseUser(), grant({ startsAt: new Date('2026-10-01T00:00:00Z'), expiresAt: new Date('2026-11-03T00:00:00Z') }), NOW],
    ['EXPLICIT_DENY', baseUser({ departmentDefaultAccess: true }), grant({ mode: 'DENY' }), NOW],
    ['ACCOUNT_INACTIVE', baseUser({ isActive: false }), grant({ functions: ['SALES'] }), NOW],
  ] as const)('%s blocks workspace actions', (status, user, profile, now) => {
    const result = evaluate(user, profile, undefined, now);
    expect(result.status).toBe(status);
    expect(result.hasWorkspaceAccess).toBe(false);
    expect(result.actions).toEqual([]);
  });
});

describe('WP-02 record-scope helpers', () => {
  const own: ResolvedCrmScope = { level: 'OWN', departmentIds: [], userIds: ['u1'] };
  const team: ResolvedCrmScope = { level: 'TEAM', departmentIds: [], userIds: ['u1', 'u2', 'u3'] };
  const department: ResolvedCrmScope = { level: 'DEPARTMENT', departmentIds: ['dept-sales'], userIds: ['u1', 'u4'] };
  const company: ResolvedCrmScope = { level: 'COMPANY', departmentIds: [], userIds: ['u1'] };

  it('builds COMPANY, DEPARTMENT, TEAM and OWN lead filters without widening scope', () => {
    expect(leadScopeWhere('u1', company)).toEqual({});
    expect(leadScopeWhere('u1', department)).toEqual({ OR: [{ ownerId: 'u1' }, { departmentId: { in: ['dept-sales'] } }] });
    expect(leadScopeWhere('u1', team)).toEqual({ ownerId: { in: ['u1', 'u2', 'u3'] } });
    expect(leadScopeWhere('u1', own)).toEqual({ ownerId: 'u1' });
    expect(leadChildScopeWhere('u1', own)).toEqual({ lead: { ownerId: 'u1' } });
  });

  it('includes only active, unexpired former-owner grants and removes duplicates', () => {
    const grants = [
      { leadId: 'l1', userId: 'u1', revokedAt: null, expiresAt: null },
      { leadId: 'l1', userId: 'u1', revokedAt: null, expiresAt: new Date('2026-11-04T00:00:00Z') },
      { leadId: 'l2', userId: 'u1', revokedAt: new Date('2026-11-02T00:00:00Z'), expiresAt: null },
      { leadId: 'l3', userId: 'u1', revokedAt: null, expiresAt: new Date('2026-11-03T00:00:00Z') },
      { leadId: 'l4', userId: 'other', revokedAt: null, expiresAt: null },
    ];
    expect(activeGrantLeadIds(grants, 'u1', NOW)).toEqual(['l1']);
    expect(leadScopeWhere('u1', own, ['l1'])).toEqual({ OR: [{ ownerId: 'u1' }, { id: { in: ['l1'] } }] });
  });

  it('covers every requirement actor and the linked lead owner/department', () => {
    expect(requirementScopeWhere('u1', department)).toEqual({ OR: [
      { ownerId: { in: ['u1', 'u4'] } },
      { createdById: { in: ['u1', 'u4'] } },
      { sourcingLeadId: { in: ['u1', 'u4'] } },
      { lead: { ownerId: { in: ['u1', 'u4'] } } },
      { lead: { departmentId: { in: ['dept-sales'] } } },
    ] });
  });

  it('allows master-data mutation only for company, own, or an in-scope owner', () => {
    expect(canMutateMasterRecord('u1', company, null)).toBe(true);
    expect(canMutateMasterRecord('u1', own, { id: 'u1', departmentId: 'dept-ops' })).toBe(true);
    expect(canMutateMasterRecord('u1', department, { id: 'u4', departmentId: 'dept-sales' })).toBe(true);
    expect(canMutateMasterRecord('u1', team, { id: 'u2', departmentId: 'other' })).toBe(true);
    expect(canMutateMasterRecord('u1', own, null)).toBe(false);
    expect(canMutateMasterRecord('u1', department, { id: 'u9', departmentId: 'other' })).toBe(false);
  });

  it('applies role audit scope and keeps notifications/ownership requests constrained', () => {
    expect(auditScopeLevel('ADMIN')).toBe('COMPANY');
    expect(auditScopeLevel('MANAGER')).toBe('DEPARTMENT');
    expect(auditScopeLevel('TEAM_LEAD')).toBe('TEAM');
    expect(auditScopeLevel('EMPLOYEE')).toBe('OWN');
    expect(auditScopeWhere('u1', team, 'actorId')).toEqual({ actorId: { in: ['u1', 'u2', 'u3'] } });
    expect(notificationScopeWhere('u1')).toEqual({ targetUserId: 'u1' });
    expect(ownershipRequestScopeWhere('u1', true)).toEqual({});
    expect(ownershipRequestScopeWhere('u1', false)).toEqual({ OR: [
      { requestedById: 'u1' }, { fromOwnerId: 'u1' }, { toOwnerId: 'u1' },
      { approvals: { some: { approverId: 'u1' } } },
    ] });
  });

  it('returns 404 for an out-of-scope read and 403 for an out-of-scope write', async () => {
    const prisma: any = {
      lead: {
        findUnique: jest.fn(async () => ({ id: 'lead-1', deletedAt: null })),
        count: jest.fn(async () => 0),
      },
      salesCrmLeadAccessGrant: { findMany: jest.fn(async () => []) },
      teamMember: { findMany: jest.fn(async () => []) },
      team: { findMany: jest.fn(async () => []) },
    };
    const service = new SalesAccessService(prisma, { isAdmin: () => false, roleName: () => 'EMPLOYEE' } as any);
    const user = { id: 'u1', salesCrmEntitlement: { userId: 'u1', hasWorkspaceAccess: true, scope: { level: 'OWN', departmentIds: [], teamIds: [] } } };
    await expect(service.findAccessibleLead('lead-1', user, undefined, 'read')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.findAccessibleLead('lead-1', user, undefined, 'write')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('fails closed when no entitlement snapshot is attached', async () => {
    const prisma: any = { teamMember: { findMany: jest.fn() }, team: { findMany: jest.fn() } };
    const service = new SalesAccessService(prisma, { isAdmin: () => false, roleName: () => 'EMPLOYEE' } as any);
    expect(await service.buildRequirementWhere({ id: 'u1' })).toEqual(NO_RECORDS);
  });
});

describe('WP-02 menu-to-action alignment', () => {
  const allRoutes = [...CRM_ROUTES, ...CRM_PLANNED_ROUTES];

  it.each(allRoutes.map((route) => [route.label, route.anyOf] as const))('%s references only backend-typed actions', (_label, actions) => {
    for (const action of actions) expect(isSalesCrmAction(action)).toBe(true);
  });

  it('every page except Dashboard has an action gate and planned pages are not linked yet', () => {
    expect(CRM_ROUTES.find((route) => route.label === 'Dashboard')?.anyOf).toEqual([]);
    for (const route of allRoutes.filter((route) => route.label !== 'Dashboard')) expect(route.anyOf.length).toBeGreaterThan(0);
    for (const route of CRM_PLANNED_ROUTES) expect(CRM_ROUTES).not.toContainEqual(route);
  });

  it('does not open a menu route unless at least one of its required actions is present', () => {
    for (const route of allRoutes.filter((item) => item.anyOf.length > 0)) {
      expect(canOpenRoute(route, { hasWorkspaceAccess: true, actions: [] })).toBe(false);
      expect(canOpenRoute(route, { hasWorkspaceAccess: true, actions: [route.anyOf[0]] })).toBe(true);
    }
  });
});
