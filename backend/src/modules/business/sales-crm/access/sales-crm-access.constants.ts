/**
 * Sales CRM access vocabulary (Phase 0B).
 *
 * Functions are what a person does in the CRM. Actions are the typed
 * operations every backend guard checks. A function grants actions; it never
 * widens record visibility, which comes only from role scope or an explicit
 * scope override. Unknown action ids are rejected wherever they are accepted.
 */

export const SALES_CRM_FUNCTIONS = [
  'CLIENT_MEETING',
  'DEAL_CLOSING',
  'DELIVERY_OPERATION',
  'FOLLOW_UP',
  'LEADERSHIP',
  'PRE_SALES',
  'SALES',
  'SOURCING',
  'SYSTEM_ADMINISTRATION',
] as const;
export type SalesCrmFunctionId = (typeof SALES_CRM_FUNCTIONS)[number];

export const SALES_CRM_FUNCTION_LABEL: Record<SalesCrmFunctionId, string> = {
  CLIENT_MEETING: 'Client Meeting',
  DEAL_CLOSING: 'Deal Closing',
  DELIVERY_OPERATION: 'Delivery Operation',
  FOLLOW_UP: 'Follow-up',
  LEADERSHIP: 'Leadership',
  PRE_SALES: 'Pre-Sales',
  SALES: 'Sales',
  SOURCING: 'Sourcing',
  SYSTEM_ADMINISTRATION: 'System Administration',
};

export const SALES_CRM_ACTIONS = [
  'crm.workspace.open',
  'leads.view',
  'leads.create',
  'leads.update',
  'leads.reassign',
  'leads.bulk',
  'leads.delete',
  'leads.export',
  'leads.contact.view',
  'leads.activity.create',
  'presales.work',
  'requirements.manage',
  'sales.pipeline.update',
  'sourcing.work',
  'meetings.manage',
  'followups.manage',
  'deals.work',
  'deals.amount.view',
  'delivery.work',
  'analytics.view',
  'crm.settings.manage',
  'crm.access.admin',
  // WP-02: catalogue completed from the ported CRM permissions (phase-2 doc 05 §1).
  'leads.sensitive.edit',
  'leads.import',
  'requirements.budget.view',
  'sourcing.trainer_budget.view',
  'clients.view',
  'clients.manage',
  'trainers.view',
  'trainers.manage',
  'database.view',
  'database.manage',
  'database.archive',
  'database.import',
  'database.export',
  'crm.audit.view',
  // Unified Sales Analytics Dashboard (2026-11-25): the report sections beyond the Dashboard overview, and their export.
  // Held by role only (DASHBOARD_ROLE_ACTIONS); a function or an ALLOW override never hands them out. The exception is
  // `dashboard.reports.view`, which everyone with Sales CRM access holds (EVERYONE_ACTIONS).
  'dashboard.analytics.view',
  'dashboard.reports.view',
  'dashboard.data_health.view',
  'dashboard.revenue.view',
  'dashboard.export',
] as const;
export type SalesCrmAction = (typeof SALES_CRM_ACTIONS)[number];

export function isSalesCrmAction(value: unknown): value is SalesCrmAction {
  return typeof value === 'string' && (SALES_CRM_ACTIONS as readonly string[]).includes(value);
}

export function isSalesCrmFunction(value: unknown): value is SalesCrmFunctionId {
  return typeof value === 'string' && (SALES_CRM_FUNCTIONS as readonly string[]).includes(value);
}

/**
 * Approved function-to-capability baseline (user decision, 2026-11-02), with
 * the WP-02 additions that restore what each function could do in the
 * standalone CRM (phase-2 doc 05 §2). A function grants actions; it never
 * widens record scope.
 */
export const FUNCTION_ACTIONS: Record<SalesCrmFunctionId, readonly SalesCrmAction[]> = {
  PRE_SALES: [
    'leads.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.activity.create', 'presales.work', 'requirements.manage',
    'followups.manage', 'clients.view', 'database.view', 'leads.import',
  ],
  SALES: [
    'leads.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.activity.create', 'sales.pipeline.update', 'deals.work',
    'followups.manage', 'requirements.manage', 'clients.view', 'clients.manage', 'database.view',
  ],
  SOURCING: [
    'sourcing.work', 'leads.activity.create',
    'requirements.manage', 'trainers.view', 'trainers.manage', 'clients.view', 'database.view', 'sourcing.trainer_budget.view',
  ],
  CLIENT_MEETING: ['leads.view', 'meetings.manage', 'leads.activity.create', 'followups.manage', 'clients.view'],
  FOLLOW_UP: ['leads.view', 'followups.manage', 'leads.activity.create'],
  DEAL_CLOSING: ['leads.view', 'deals.work', 'deals.amount.view'],
  DELIVERY_OPERATION: ['leads.view', 'delivery.work', 'requirements.manage', 'trainers.view', 'clients.view'],
  LEADERSHIP: [
    'leads.view', 'analytics.view', 'leads.reassign', 'leads.bulk',
    'deals.amount.view', 'requirements.budget.view', 'clients.view', 'trainers.view', 'database.view', 'crm.audit.view',
  ],
  // The administrative actions it once carried are reserved for Admin / Super Admin (ADMIN_ONLY_ACTIONS), so a function can never hand them out.
  SYSTEM_ADMINISTRATION: ['crm.audit.view'],
};

/**
 * Never granted by a function, a role baseline or an ALLOW override: Apex ADMIN/SUPER_ADMIN only (approved access policy, 2026-11).
 * Lead archive/delete, lead and Database export, sensitive activity and follow-up edits, CRM configuration, Database management,
 * archive and import, Sales CRM access administration, and company-wide contact visibility (`leads.contact.view`). Owners still see their own leads' contact details through the ownership rule, which does not use this action. `actionsFor` removes them last, and the administration service refuses
 * to store an ALLOW override for any of them.
 */
export const ADMIN_ONLY_ACTIONS: readonly SalesCrmAction[] = [
  'leads.delete', 'leads.export', 'leads.sensitive.edit', 'leads.contact.view',
  'crm.settings.manage', 'crm.access.admin',
  'database.manage', 'database.archive', 'database.import', 'database.export',
];

/**
 * Bulk management stays with MANAGER (and admins). Applied after overrides,
 * so an ALLOW override cannot hand it to anyone else.
 */
export const MANAGER_ONLY_ACTIONS: readonly SalesCrmAction[] = ['leads.bulk'];

/**
 * Held by everyone who can open the Sales CRM, whatever their role or functions (owner, 23 Dec 2026: "the reports are visible to
 * everyone"). Sales Reports opens for all, and each report answers inside the person's own record scope and the reporting hierarchy,
 * so a person with nobody under them sees only their own leads and work. A DENY override still removes it for one person.
 */
export const EVERYONE_ACTIONS: readonly SalesCrmAction[] = ['crm.workspace.open', 'dashboard.reports.view'];

/** Interns work their own records with limited actions. */
export const INTERN_EXCLUDED_ACTIONS: readonly SalesCrmAction[] = [
  'leads.reassign', 'leads.bulk', 'analytics.view',
  'leads.import', 'database.import', 'database.export',
];

/**
 * Role-derived actions held whenever the role has workspace access, with or
 * without functions. A standalone-CRM manager skipped function checks
 * (rbac/permissions.guard.ts), so a manager with no functions keeps that
 * working set; a team lead kept deal-money visibility (dashboard.service.ts).
 */
export const ROLE_BASELINE_ACTIONS: Record<string, readonly SalesCrmAction[]> = {
  // Approved Manager policy: operate the department's leads and deals, manage requirements, see departmental Analytics and Activity Logs.
  // Contact details stay with the lead's owner (LeadAccessPolicy), and none of the reserved Admin-only actions is ever included.
  MANAGER: [
    'leads.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.bulk', 'leads.activity.create', 'followups.manage',
    'requirements.manage', 'deals.work', 'deals.amount.view', 'requirements.budget.view', 'sourcing.trainer_budget.view',
    'clients.view', 'trainers.view', 'database.view', 'analytics.view', 'crm.audit.view',
    'dashboard.analytics.view', 'dashboard.data_health.view', 'dashboard.revenue.view', 'dashboard.export',
  ],
  // `leads.view` (owner, 23 Dec 2026): a Team Lead opens Leads whatever CRM functions they were given; it is read only.
  TEAM_LEAD: ['leads.view', 'trainers.view', 'deals.amount.view', 'dashboard.analytics.view', 'dashboard.export'],
};

/**
 * The unified Dashboard's section and export actions belong to roles, never to functions or overrides (approved role matrix,
 * 2026-11-25): Team Lead opens the four operational report sections and exports; Manager also opens Data Health and Revenue;
 * Admin / Super Admin hold every action. A DENY override still removes them. `actionsFor` applies this after overrides.
 * Sales Reports (`dashboard.reports.view`) is not here: everyone holds it (EVERYONE_ACTIONS).
 */
export const DASHBOARD_ROLE_ACTIONS: Readonly<Partial<Record<SalesCrmAction, readonly string[]>>> = {
  'dashboard.analytics.view': ['TEAM_LEAD', 'MANAGER'],
  'dashboard.export': ['TEAM_LEAD', 'MANAGER'],
  'dashboard.data_health.view': ['MANAGER'],
  'dashboard.revenue.view': ['MANAGER'],
};

export const SALES_CRM_SCOPE_LEVELS = ['COMPANY', 'DEPARTMENT', 'TEAM', 'OWN'] as const;
export type SalesCrmScope = (typeof SALES_CRM_SCOPE_LEVELS)[number];

export type SalesCrmAccessStatus =
  | 'ACTIVE'
  | 'NOT_GRANTED'
  | 'SCHEDULED'
  | 'EXPIRED'
  | 'EXPLICIT_DENY'
  | 'ACCOUNT_INACTIVE';

export type SalesCrmAccessSource =
  | 'ROLE'
  | 'DEPARTMENT_DEFAULT'
  | 'EXPLICIT_GRANT'
  | 'TEMPORARY_GRANT'
  | 'EXPLICIT_DENY'
  | 'NONE';

/** Stable 403 codes the frontend keys its redirect and messages on. */
export const SALES_CRM_ERROR = {
  ACCESS_DENIED: 'SALES_CRM_ACCESS_DENIED',
  ACCESS_SCHEDULED: 'SALES_CRM_ACCESS_SCHEDULED',
  ACCESS_EXPIRED: 'SALES_CRM_ACCESS_EXPIRED',
  FUNCTION_REQUIRED: 'SALES_CRM_FUNCTION_REQUIRED',
  ACTION_REQUIRED: 'SALES_CRM_ACTION_REQUIRED',
  ADMIN_REQUIRED: 'SALES_CRM_ADMIN_REQUIRED',
} as const;

/**
 * Prisma filter for people who are ACTIVE Sales CRM members. Every CRM people list, report, filter and assignment control
 * derives from this, so the wider Apex directory (global ADMIN / SUPER_ADMIN included) never leaks into the CRM.
 */
export const CRM_ACTIVE_MEMBER_WHERE = { salesCrmMember: { is: { state: 'ACTIVE' as const } } } as const;

/**
 * Candidates for Sales CRM oversight notifications whose access comes from their Apex role (ACTIVE members who are
 * ADMIN / SUPER_ADMIN, usually with no access profile row). Only narrows the scan: the evaluated `crm.access.admin`
 * action still decides who is told (18 Dec 2026, "all notifications should go to the super admin").
 */
export const CRM_ROLE_ADMIN_MEMBER_WHERE = { ...CRM_ACTIVE_MEMBER_WHERE, role: { name: { in: ['ADMIN', 'SUPER_ADMIN'] } } } as const;
