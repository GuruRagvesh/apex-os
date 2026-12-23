/**
 * Sales CRM Phase 0B — the pure entitlement rule. No database: every case is
 * an input to evaluateSalesCrmEntitlement and its answer.
 */
import {
  EntitlementProfileInput,
  EntitlementUserInput,
  actionsFor,
  evaluateSalesCrmEntitlement,
  hasSalesCrmAction,
  publicEntitlement,
} from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { ADMIN_ONLY_ACTIONS, SALES_CRM_FUNCTIONS } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';

const NOW = new Date('2026-11-02T12:00:00.000Z');
const PERIOD = 'period-1';
const SALES_DEPT = 'dept-sales-delivery';
const OPS_DEPT = 'dept-company-operations';

function user(over: Partial<EntitlementUserInput> = {}): EntitlementUserInput {
  return {
    id: 'u1', roleName: 'EMPLOYEE', departmentId: OPS_DEPT, isActive: true, isSystemAccount: false,
    employmentState: 'ACTIVE', accessEndsAt: null, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: PERIOD,
    ...over,
  };
}

function profile(over: Partial<EntitlementProfileInput> = {}): EntitlementProfileInput {
  return {
    mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [],
    functions: [], actionOverrides: [], reason: 'Approved by admin', endedAt: null, employmentPeriodId: PERIOD, version: 1,
    ...over,
  };
}

const CTX = { managedDepartmentIds: [], ledTeamIds: [] };

describe('Dashboard report and Trainer tab role access', () => {
  it.each(['MANAGER', 'ADMIN', 'SUPER_ADMIN'])('%s can open Analytics and Reports and Trainers', role => {
    expect(actionsFor(role, [])).toEqual(expect.arrayContaining(['dashboard.reports.view', 'trainers.view']));
  });
  it('Team Lead can read Trainers, their team dashboard and Sales Reports', () => {
    const actions = actionsFor('TEAM_LEAD', []);
    expect(actions).toEqual(expect.arrayContaining(['trainers.view', 'dashboard.analytics.view', 'dashboard.reports.view']));
    expect(actions).not.toContain('trainers.manage');
  });
  // Sales Reports is for everyone with Sales CRM access (owner, 23 Dec 2026); a DENY override still removes it for one person.
  it.each(['EMPLOYEE', 'INTERN', 'TEAM_LEAD', 'MANAGER'])('%s holds Sales Reports with no function or override, and a DENY removes it', role => {
    expect(actionsFor(role, [])).toContain('dashboard.reports.view');
    expect(actionsFor(role, [], [{ action: 'dashboard.reports.view', effect: 'DENY' }])).not.toContain('dashboard.reports.view');
  });
  it.each(['EMPLOYEE', 'INTERN'])('%s gets no other dashboard action with it', role => {
    expect(actionsFor(role, []).filter((action) => action.startsWith('dashboard.'))).toEqual(['dashboard.reports.view']);
  });
});
const evalFor = (u: EntitlementUserInput, p?: EntitlementProfileInput | null, ctx = CTX, now = NOW) => evaluateSalesCrmEntitlement(u, p ?? null, ctx, now);

describe('Sales CRM entitlement — workspace access', () => {
  it('grants access from a department flagged salesCrmDefaultAccess', () => {
    const e = evalFor(user({ departmentId: SALES_DEPT, crmMember: true, departmentDefaultAccess: true }));
    expect(e.hasWorkspaceAccess).toBe(true);
    expect(e.accessSource).toBe('DEPARTMENT_DEFAULT');
    expect(e.policySource).toBe('department.salesCrmDefaultAccess');
  });

  it('gives no access in a department that is not flagged', () => {
    const e = evalFor(user());
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.status).toBe('NOT_GRANTED');
    expect(e.actions).toEqual([]);
  });

  it.each(['ADMIN', 'SUPER_ADMIN'])('%s has full access regardless of department', (roleName) => {
    const e = evalFor(user({ roleName, crmMember: true, departmentDefaultAccess: false }));
    expect(e.hasWorkspaceAccess).toBe(true);
    expect(e.accessSource).toBe('ROLE');
    expect(e.scope.level).toBe('COMPANY');
    expect(e.functions).toEqual([...SALES_CRM_FUNCTIONS]);
    for (const action of ADMIN_ONLY_ACTIONS) expect(e.actions).toContain(action);
  });

  it('an explicit denial does not affect ADMIN', () => {
    expect(evalFor(user({ roleName: 'ADMIN' }), profile({ mode: 'DENY' })).hasWorkspaceAccess).toBe(true);
  });

  it('an explicit grant gives access outside eligible departments', () => {
    const e = evalFor(user(), profile({ functions: ['PRE_SALES'] }));
    expect(e.hasWorkspaceAccess).toBe(true);
    expect(e.accessSource).toBe('EXPLICIT_GRANT');
    expect(e.functions).toEqual(['PRE_SALES']);
  });

  it('an explicit denial overrides the department default', () => {
    const e = evalFor(user({ crmMember: true, departmentDefaultAccess: true }), profile({ mode: 'DENY' }));
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.status).toBe('EXPLICIT_DENY');
  });

  it('a denial scheduled for the future does not apply yet', () => {
    const e = evalFor(user({ crmMember: true, departmentDefaultAccess: true }), profile({ mode: 'DENY', startsAt: new Date('2026-12-01T00:00:00Z') }));
    expect(e.hasWorkspaceAccess).toBe(true);
  });

  describe('temporary grant', () => {
    const p = profile({ startsAt: new Date('2026-11-01T00:00:00Z'), expiresAt: new Date('2026-11-05T00:00:00Z'), functions: ['SALES'] });
    it('before the window is SCHEDULED', () => {
      const e = evalFor(user(), p, CTX, new Date('2026-10-31T23:59:59Z'));
      expect(e.hasWorkspaceAccess).toBe(false);
      expect(e.status).toBe('SCHEDULED');
      expect(e.startsAt).toBe('2026-11-01T00:00:00.000Z');
    });
    it('during the window is TEMPORARY_GRANT', () => {
      const e = evalFor(user(), p);
      expect(e.hasWorkspaceAccess).toBe(true);
      expect(e.accessSource).toBe('TEMPORARY_GRANT');
      expect(e.expiresAt).toBe('2026-11-05T00:00:00.000Z');
    });
    it('at and after expiry is EXPIRED', () => {
      const e = evalFor(user(), p, CTX, new Date('2026-11-05T00:00:00Z'));
      expect(e.hasWorkspaceAccess).toBe(false);
      expect(e.status).toBe('EXPIRED');
    });
    it('after expiry in an eligible department falls back to the department default without the grant functions', () => {
      const e = evalFor(user({ crmMember: true, departmentDefaultAccess: true }), p, CTX, new Date('2026-11-06T00:00:00Z'));
      expect(e.hasWorkspaceAccess).toBe(true);
      expect(e.accessSource).toBe('DEPARTMENT_DEFAULT');
      expect(e.functions).toEqual([]);
    });
  });

  it('a future-start grant is SCHEDULED', () => {
    const e = evalFor(user(), profile({ startsAt: new Date('2027-01-01T00:00:00Z') }));
    expect(e.status).toBe('SCHEDULED');
    expect(e.hasWorkspaceAccess).toBe(false);
  });

  it('a manually removed (ended) grant gives no access', () => {
    const e = evalFor(user(), profile({ endedAt: new Date('2026-11-01T00:00:00Z') }));
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.status).toBe('NOT_GRANTED');
  });
});

describe('Sales CRM entitlement — account state', () => {
  const cases: Array<[string, Partial<EntitlementUserInput>]> = [
    ['inactive', { isActive: false }],
    ['archived', { employmentState: 'ARCHIVED' }],
    ['deactivated', { employmentState: 'DEACTIVATED' }],
    ['scheduled to join', { employmentState: 'SCHEDULED_TO_JOIN' }],
    ['exited (access ended)', { accessEndsAt: new Date('2026-11-02T00:00:00Z') }],
    ['system account', { isSystemAccount: true }],
  ];
  it.each(cases)('%s users have no access even with a grant and an eligible department', (_label, over) => {
    const e = evalFor(user({ crmMember: true, departmentDefaultAccess: true, ...over }), profile({ functions: ['SALES'] }));
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.status).toBe('ACCOUNT_INACTIVE');
  });

  it('inactive ADMIN has no access', () => {
    expect(evalFor(user({ roleName: 'ADMIN', isActive: false })).hasWorkspaceAccess).toBe(false);
  });

  it('access-end in the future still allows access today', () => {
    expect(evalFor(user({ crmMember: true, departmentDefaultAccess: true, accessEndsAt: new Date('2026-12-01T00:00:00Z') })).hasWorkspaceAccess).toBe(true);
  });
});

describe('Sales CRM entitlement — lifecycle', () => {
  it('transfer into a flagged department grants derived access (pure recomputation)', () => {
    expect(evalFor(user({ departmentId: SALES_DEPT, crmMember: true, departmentDefaultAccess: true })).accessSource).toBe('DEPARTMENT_DEFAULT');
  });

  it('transfer out removes only the derived access', () => {
    expect(evalFor(user({ departmentId: OPS_DEPT, crmMember: true, departmentDefaultAccess: false })).hasWorkspaceAccess).toBe(false);
  });

  it('transfer out keeps an explicit grant', () => {
    const e = evalFor(user({ crmMember: true, departmentDefaultAccess: false }), profile({ functions: ['SALES'] }));
    expect(e.accessSource).toBe('EXPLICIT_GRANT');
  });

  it('an explicit denial still overrides after transfer into a flagged department', () => {
    expect(evalFor(user({ crmMember: true, departmentDefaultAccess: true }), profile({ mode: 'DENY' })).status).toBe('EXPLICIT_DENY');
  });

  it('deactivate → reactivate in the same employment period keeps a still-valid grant', () => {
    const p = profile({ functions: ['PRE_SALES'] });
    expect(evalFor(user({ isActive: false, employmentState: 'DEACTIVATED' }), p).hasWorkspaceAccess).toBe(false);
    expect(evalFor(user(), p).accessSource).toBe('EXPLICIT_GRANT');
  });

  it('rehire (new employment period) does not restore an old explicit grant', () => {
    const e = evalFor(user({ currentEmploymentPeriodId: 'period-2' }), profile({ functions: ['SALES'] }));
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.status).toBe('NOT_GRANTED');
  });

  it('rehire does not restore an old explicit denial either (fresh policy evaluation)', () => {
    const e = evalFor(user({ currentEmploymentPeriodId: 'period-2', crmMember: true, departmentDefaultAccess: true }), profile({ mode: 'DENY' }));
    expect(e.accessSource).toBe('DEPARTMENT_DEFAULT');
  });

  it('a grant recorded with no employment period stops applying once a period opens', () => {
    expect(evalFor(user({ currentEmploymentPeriodId: 'period-new' }), profile({ employmentPeriodId: null })).hasWorkspaceAccess).toBe(false);
    expect(evalFor(user({ currentEmploymentPeriodId: null }), profile({ employmentPeriodId: null })).hasWorkspaceAccess).toBe(true);
  });
});

describe('Sales CRM entitlement — functions and actions', () => {
  it('workspace access with no functions opens the landing page and Sales Reports only', () => {
    const e = evalFor(user({ crmMember: true, departmentDefaultAccess: true }));
    expect(e.actions).toEqual(['crm.workspace.open', 'dashboard.reports.view']);
    expect(hasSalesCrmAction(e, 'leads.view')).toBe(false);
  });

  it('Pre-Sales grants pre-sales lead work but no admin or delete', () => {
    const a = actionsFor('EMPLOYEE', ['PRE_SALES']);
    expect(a).toEqual(expect.arrayContaining(['leads.view', 'leads.create', 'leads.update', 'presales.work', 'requirements.manage']));
    expect(a).not.toContain('leads.delete');
    expect(a).not.toContain('crm.settings.manage');
    expect(a).not.toContain('crm.access.admin');
  });

  it('Sourcing grants sourcing work only, not lead viewing', () => {
    const a = actionsFor('EMPLOYEE', ['SOURCING']);
    expect(a).toContain('sourcing.work');
    expect(a).not.toContain('leads.view');
  });

  it('System Administration grants only audit visibility (besides Sales Reports, which everyone holds): every administrative action is reserved for Admin / Super Admin', () => {
    const a = actionsFor('EMPLOYEE', ['SYSTEM_ADMINISTRATION']);
    expect(a).toEqual(['crm.workspace.open', 'crm.audit.view', 'dashboard.reports.view']);
    for (const reserved of ['crm.settings.manage', 'crm.access.admin', 'database.manage', 'database.archive', 'database.import', 'database.export']) expect(a).not.toContain(reserved);
  });

  it('Deal Closing grants deal amount visibility but never delete for an employee', () => {
    const a = actionsFor('EMPLOYEE', ['DEAL_CLOSING']);
    expect(a).toContain('deals.work');
    expect(a).not.toContain('leads.delete');
    expect(a).toContain('deals.amount.view');
  });

  it('Leadership bulk management is Manager-only; Team Lead and Employee do not get it', () => {
    expect(actionsFor('MANAGER', ['LEADERSHIP'])).toContain('leads.bulk');
    expect(actionsFor('TEAM_LEAD', ['LEADERSHIP'])).not.toContain('leads.bulk');
    expect(actionsFor('TEAM_LEAD', ['LEADERSHIP'])).toContain('leads.reassign');
    expect(actionsFor('EMPLOYEE', ['LEADERSHIP'])).not.toContain('leads.bulk');
  });

  it('Manager role keeps its baseline even with no functions', () => {
    expect(actionsFor('MANAGER', ['SALES'])).toContain('deals.amount.view');
    expect(actionsFor('MANAGER', [])).toEqual(expect.arrayContaining([
      'leads.view',
      'requirements.manage',
      'analytics.view',
      'deals.amount.view',
      'requirements.budget.view',
      'sourcing.trainer_budget.view',
    ]));
  });

  it('Interns get limited actions', () => {
    const a = actionsFor('INTERN', ['PRE_SALES', 'LEADERSHIP']);
    expect(a).toContain('leads.view');
    expect(a).not.toContain('leads.reassign');
    expect(a).not.toContain('leads.bulk');
    expect(a).not.toContain('analytics.view');
  });

  it('action overrides ALLOW and DENY apply, but never grant admin-only actions', () => {
    const a = actionsFor('EMPLOYEE', ['PRE_SALES'], [
      { action: 'leads.update', effect: 'DENY' },
      { action: 'analytics.view', effect: 'ALLOW' },
      { action: 'leads.delete', effect: 'ALLOW' },
      { action: 'crm.access.admin', effect: 'ALLOW' },
      { action: 'not.a.real.action', effect: 'ALLOW' },
    ]);
    expect(a).not.toContain('leads.update');
    expect(a).toContain('analytics.view');
    expect(a).not.toContain('leads.delete');
    expect(a).not.toContain('crm.access.admin');
    expect(a).not.toContain('not.a.real.action');
  });

  it('a DENY override cannot remove workspace access itself', () => {
    expect(actionsFor('EMPLOYEE', [], [{ action: 'crm.workspace.open', effect: 'DENY' }])).toContain('crm.workspace.open');
  });

  it('unknown stored functions are ignored', () => {
    expect(evalFor(user(), profile({ functions: ['POST_SALES', 'SALES'] })).functions).toEqual(['SALES']);
  });
});

describe('Sales CRM entitlement — visibility scope', () => {
  it('Manager: authorized Apex department plus ManagerDeptAccess departments', () => {
    const e = evalFor(user({ roleName: 'MANAGER', departmentId: SALES_DEPT, crmMember: true, departmentDefaultAccess: true }), null, { managedDepartmentIds: ['dept-extra'], ledTeamIds: [] });
    expect(e.scope).toEqual({ level: 'DEPARTMENT', departmentIds: [SALES_DEPT, 'dept-extra'], teamIds: [], overridden: false });
  });

  it('Team Lead: the teams they lead', () => {
    const e = evalFor(user({ roleName: 'TEAM_LEAD', crmMember: true, departmentDefaultAccess: true }), null, { managedDepartmentIds: [], ledTeamIds: ['team-a'] });
    expect(e.scope).toEqual({ level: 'TEAM', departmentIds: [], teamIds: ['team-a'], overridden: false });
  });

  it.each(['EMPLOYEE', 'INTERN'])('%s: own records', (roleName) => {
    expect(evalFor(user({ roleName, crmMember: true, departmentDefaultAccess: true })).scope.level).toBe('OWN');
  });

  it('a function never widens scope', () => {
    const e = evalFor(user(), profile({ functions: [...SALES_CRM_FUNCTIONS] }));
    expect(e.scope.level).toBe('OWN');
  });

  it('Tarun case: Company / Operations Manager with a Sales & Delivery DEPARTMENT scope override', () => {
    const tarun = user({ id: 'tarun', roleName: 'MANAGER', departmentId: OPS_DEPT, crmMember: true, departmentDefaultAccess: false });
    const e = evalFor(tarun, profile({ functions: ['LEADERSHIP'], scopeLevel: 'DEPARTMENT', scopeDepartmentIds: [SALES_DEPT] }), { managedDepartmentIds: [], ledTeamIds: [] });
    expect(e.hasWorkspaceAccess).toBe(true);
    expect(e.scope).toEqual({ level: 'DEPARTMENT', departmentIds: [SALES_DEPT], teamIds: [], overridden: true });
    expect(e.actions).toEqual(expect.arrayContaining(['leads.view', 'analytics.view', 'leads.reassign', 'leads.bulk']));
    // The evaluator never changes the Apex identity it was given.
    expect(tarun.departmentId).toBe(OPS_DEPT);
    expect(tarun.roleName).toBe('MANAGER');
  });
});

describe('Sales CRM entitlement — safe summary', () => {
  it('omits ids, reasons and profile internals', () => {
    const summary = publicEntitlement(evalFor(user({ roleName: 'MANAGER' }), profile({ scopeLevel: 'DEPARTMENT', scopeDepartmentIds: [SALES_DEPT], reason: 'secret note' })));
    expect(JSON.stringify(summary)).not.toContain('secret note');
    expect(JSON.stringify(summary)).not.toContain(SALES_DEPT);
    expect(summary).not.toHaveProperty('userId');
    expect(summary).not.toHaveProperty('profileVersion');
    expect(summary.scope).toEqual({ level: 'DEPARTMENT', overridden: true });
  });
});
