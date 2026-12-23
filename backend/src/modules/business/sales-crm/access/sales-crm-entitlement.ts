import {
  ADMIN_ONLY_ACTIONS,
  DASHBOARD_ROLE_ACTIONS,
  EVERYONE_ACTIONS,
  FUNCTION_ACTIONS,
  INTERN_EXCLUDED_ACTIONS,
  MANAGER_ONLY_ACTIONS,
  ROLE_BASELINE_ACTIONS,
  SALES_CRM_ACTIONS,
  SALES_CRM_FUNCTIONS,
  SalesCrmAccessSource,
  SalesCrmAccessStatus,
  SalesCrmAction,
  SalesCrmFunctionId,
  SalesCrmScope,
  isSalesCrmAction,
  isSalesCrmFunction,
} from './sales-crm-access.constants';

/**
 * The pure Sales CRM entitlement rule. No database, no clock of its own:
 * everything it needs is passed in, so every branch is unit-testable and the
 * service, guards, /auth/me and admin screens all share one answer.
 *
 * Department and role access are always computed here from the user's current
 * Apex data. Only explicit decisions (grant, deny, functions, dates, scope and
 * action overrides) are stored.
 */

export interface EntitlementUserInput {
  id: string;
  roleName: string;
  departmentId: string | null;
  isActive: boolean;
  isSystemAccount?: boolean;
  employmentState?: string | null;
  accessEndsAt?: Date | null;
  /** Department.salesCrmDefaultAccess for the user's current Apex department. */
  departmentDefaultAccess: boolean;
  /** The user's current open employment period, if any. */
  currentEmploymentPeriodId: string | null;
  /**
   * Sales CRM membership (allowlist): true only when the person has an ACTIVE sales_crm_members row. Required for everyone,
   * ADMIN and SUPER_ADMIN included. Anything other than `true` (absent, false, unresolved) means no access: fail closed.
   */
  crmMember?: boolean;
  /**
   * The CRM-only department from the membership row. Replaces the global department for CRM scope only; it never changes the
   * Apex profile and never grants access (membership plus the canonical role / department default still decide that).
   */
  crmDepartmentId?: string | null;
}

export interface EntitlementProfileInput {
  mode: 'DERIVED' | 'GRANT' | 'DENY';
  startsAt: Date | null;
  expiresAt: Date | null;
  scopeLevel: SalesCrmScope | null;
  scopeDepartmentIds: string[];
  scopeTeamIds: string[];
  functions: string[];
  actionOverrides: Array<{ action: string; effect: 'ALLOW' | 'DENY' }>;
  reason: string | null;
  endedAt: Date | null;
  employmentPeriodId: string | null;
  version: number;
}

export interface EntitlementScopeContext {
  /** MANAGER: own department plus ManagerDeptAccess departments. */
  managedDepartmentIds: string[];
  /** TEAM_LEAD: teams the user leads (Team.teamLeadId). */
  ledTeamIds: string[];
}

export interface SalesCrmScopeSnapshot {
  level: SalesCrmScope;
  departmentIds: string[];
  teamIds: string[];
  overridden: boolean;
  /** Team Lead on the role's own TEAM scope: people whose reporting manager is this Team Lead, so a new Team Lead's team follows the org chart. */
  reportUserIds?: string[];
  /** Team Lead only: the juniors in this scope (never a peer or a senior), people who have left included. Their leads show in full detail. */
  leadTeamUserIds?: string[];
}

export interface SalesCrmEntitlement {
  userId: string;
  hasWorkspaceAccess: boolean;
  status: SalesCrmAccessStatus;
  accessSource: SalesCrmAccessSource;
  startsAt: string | null;
  expiresAt: string | null;
  functions: SalesCrmFunctionId[];
  actions: SalesCrmAction[];
  scope: SalesCrmScopeSnapshot;
  reason: string | null;
  policySource: string;
  profileVersion: number | null;
  evaluatedAt: string;
}

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const NO_SCOPE: SalesCrmScopeSnapshot = { level: 'OWN', departmentIds: [], teamIds: [], overridden: false };

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function denied(
  user: EntitlementUserInput,
  now: Date,
  status: SalesCrmAccessStatus,
  accessSource: SalesCrmAccessSource,
  policySource: string,
  profile?: EntitlementProfileInput | null,
): SalesCrmEntitlement {
  return {
    userId: user.id,
    hasWorkspaceAccess: false,
    status,
    accessSource,
    startsAt: iso(profile?.startsAt),
    expiresAt: iso(profile?.expiresAt),
    functions: [],
    actions: [],
    scope: NO_SCOPE,
    reason: profile?.reason ?? null,
    policySource,
    profileVersion: profile?.version ?? null,
    evaluatedAt: now.toISOString(),
  };
}

export function isAccountInactive(user: EntitlementUserInput, now: Date): boolean {
  if (!user.isActive || user.isSystemAccount) return true;
  if (user.employmentState && user.employmentState !== 'ACTIVE') return true;
  if (user.accessEndsAt && user.accessEndsAt.getTime() <= now.getTime()) return true;
  return false;
}

/** A stored decision from an earlier employment period never comes back on rehire. */
function profileIsLive(profile: EntitlementProfileInput | null | undefined, user: EntitlementUserInput): profile is EntitlementProfileInput {
  if (!profile || profile.endedAt) return false;
  // Strict equality: a decision recorded with no period stops applying as soon
  // as a period opens (a rehire), and one from an old period never returns.
  if ((profile.employmentPeriodId ?? null) !== (user.currentEmploymentPeriodId ?? null)) return false;
  return true;
}

function roleScope(user: EntitlementUserInput, ctx: EntitlementScopeContext): SalesCrmScopeSnapshot {
  if (ADMIN_ROLES.includes(user.roleName)) return { level: 'COMPANY', departmentIds: [], teamIds: [], overridden: false };
  if (user.roleName === 'MANAGER') {
    const home = user.crmDepartmentId ?? user.departmentId;
    const ids = [...new Set([...(home ? [home] : []), ...ctx.managedDepartmentIds])];
    return { level: 'DEPARTMENT', departmentIds: ids, teamIds: [], overridden: false };
  }
  if (user.roleName === 'TEAM_LEAD') {
    return { level: 'TEAM', departmentIds: [], teamIds: [...new Set(ctx.ledTeamIds)], overridden: false };
  }
  return { level: 'OWN', departmentIds: [], teamIds: [], overridden: false };
}

function effectiveScope(user: EntitlementUserInput, profile: EntitlementProfileInput | null, ctx: EntitlementScopeContext): SalesCrmScopeSnapshot {
  if (!profile?.scopeLevel) return roleScope(user, ctx);
  return {
    level: profile.scopeLevel,
    departmentIds: profile.scopeLevel === 'DEPARTMENT' ? [...new Set(profile.scopeDepartmentIds)] : [],
    teamIds: profile.scopeLevel === 'TEAM' ? [...new Set(profile.scopeTeamIds)] : [],
    overridden: true,
  };
}

export function actionsFor(roleName: string, functions: SalesCrmFunctionId[], overrides: EntitlementProfileInput['actionOverrides'] = []): SalesCrmAction[] {
  if (ADMIN_ROLES.includes(roleName)) return [...SALES_CRM_ACTIONS];
  const set = new Set<SalesCrmAction>(EVERYONE_ACTIONS);
  for (const fn of functions) for (const action of FUNCTION_ACTIONS[fn] ?? []) set.add(action);
  // Role baselines apply with or without functions (a manager with none keeps the source CRM's working set).
  for (const action of ROLE_BASELINE_ACTIONS[roleName] ?? []) set.add(action);
  if (roleName === 'INTERN') for (const action of INTERN_EXCLUDED_ACTIONS) set.delete(action);
  for (const override of overrides) {
    if (!isSalesCrmAction(override.action)) continue;
    if (override.effect === 'DENY') set.delete(override.action);
    else if (!ADMIN_ONLY_ACTIONS.includes(override.action) && override.action !== 'crm.workspace.open') set.add(override.action);
  }
  // Dashboard section and export actions belong to roles only: a function or an ALLOW override never adds them.
  for (const [action, roles] of Object.entries(DASHBOARD_ROLE_ACTIONS)) if (!roles?.includes(roleName)) set.delete(action as SalesCrmAction);
  // Manager-only actions stay with managers even when an ALLOW override names them.
  if (roleName !== 'MANAGER') for (const action of MANAGER_ONLY_ACTIONS) set.delete(action);
  // Admin-only actions can never reach a non-admin, whatever was stored.
  for (const action of ADMIN_ONLY_ACTIONS) set.delete(action);
  // Workspace access itself is decided above, not by an override.
  set.add('crm.workspace.open');
  return SALES_CRM_ACTIONS.filter((action) => set.has(action));
}

export function evaluateSalesCrmEntitlement(
  user: EntitlementUserInput,
  profileInput: EntitlementProfileInput | null | undefined,
  ctx: EntitlementScopeContext,
  now: Date,
): SalesCrmEntitlement {
  if (isAccountInactive(user, now)) return denied(user, now, 'ACCOUNT_INACTIVE', 'NONE', 'account.inactive');
  // Membership is decided before role, so a global ADMIN / SUPER_ADMIN who is not a CRM member has no CRM access.
  if (user.crmMember !== true) return denied(user, now, 'NOT_GRANTED', 'NONE', 'membership.not_member');

  if (ADMIN_ROLES.includes(user.roleName)) {
    return {
      userId: user.id,
      hasWorkspaceAccess: true,
      status: 'ACTIVE',
      accessSource: 'ROLE',
      startsAt: null,
      expiresAt: null,
      functions: [...SALES_CRM_FUNCTIONS],
      actions: actionsFor(user.roleName, []),
      scope: roleScope(user, ctx),
      reason: null,
      policySource: `role.${user.roleName}`,
      profileVersion: profileInput?.version ?? null,
      evaluatedAt: now.toISOString(),
    };
  }

  const profile = profileIsLive(profileInput, user) ? profileInput : null;
  const started = !profile?.startsAt || profile.startsAt.getTime() <= now.getTime();
  const expired = Boolean(profile?.expiresAt && profile.expiresAt.getTime() <= now.getTime());

  let source: SalesCrmAccessSource;
  let policySource: string;
  if (profile?.mode === 'DENY' && started && !expired) {
    return denied(user, now, 'EXPLICIT_DENY', 'EXPLICIT_DENY', 'profile.deny', profile);
  }
  if (profile?.mode === 'GRANT') {
    if (!started) return denied(user, now, 'SCHEDULED', 'EXPLICIT_GRANT', 'profile.grant.scheduled', profile);
    if (expired) {
      // An expired explicit grant falls back to the department default, never to itself.
      if (!user.departmentDefaultAccess) return denied(user, now, 'EXPIRED', profile.expiresAt ? 'TEMPORARY_GRANT' : 'EXPLICIT_GRANT', 'profile.grant.expired', profile);
      source = 'DEPARTMENT_DEFAULT';
      policySource = 'department.salesCrmDefaultAccess';
    } else {
      source = profile.expiresAt ? 'TEMPORARY_GRANT' : 'EXPLICIT_GRANT';
      policySource = 'profile.grant';
    }
  } else if (user.departmentDefaultAccess) {
    source = 'DEPARTMENT_DEFAULT';
    policySource = 'department.salesCrmDefaultAccess';
  } else {
    return denied(user, now, 'NOT_GRANTED', 'NONE', 'default.none', profile);
  }

  // A DERIVED profile carries functions/scope only while it is in date range.
  const profileApplies = Boolean(profile && !(profile.mode === 'GRANT' && expired) && (profile.mode !== 'DERIVED' || (started && !expired)));
  const usable = profileApplies ? profile : null;
  const functions = (usable?.functions ?? []).filter(isSalesCrmFunction);
  const uniqueFunctions = SALES_CRM_FUNCTIONS.filter((fn) => functions.includes(fn));
  return {
    userId: user.id,
    hasWorkspaceAccess: true,
    status: 'ACTIVE',
    accessSource: source,
    startsAt: iso(usable?.startsAt),
    expiresAt: iso(usable?.expiresAt),
    functions: uniqueFunctions,
    actions: actionsFor(user.roleName, uniqueFunctions, usable?.actionOverrides ?? []),
    scope: effectiveScope(user, usable, ctx),
    reason: usable?.reason ?? null,
    policySource,
    profileVersion: profileInput?.version ?? null,
    evaluatedAt: now.toISOString(),
  };
}

export function hasSalesCrmAction(entitlement: SalesCrmEntitlement | null | undefined, action: SalesCrmAction): boolean {
  return Boolean(entitlement?.hasWorkspaceAccess && entitlement.actions.includes(action));
}

/** The safe summary exposed on /auth/me and /sales-crm/access/me. */
export function publicEntitlement(entitlement: SalesCrmEntitlement) {
  return {
    hasWorkspaceAccess: entitlement.hasWorkspaceAccess,
    status: entitlement.status,
    accessSource: entitlement.accessSource,
    startsAt: entitlement.startsAt,
    expiresAt: entitlement.expiresAt,
    functions: entitlement.functions,
    actions: entitlement.actions,
    scope: { level: entitlement.scope.level, overridden: entitlement.scope.overridden },
    evaluatedAt: entitlement.evaluatedAt,
  };
}
