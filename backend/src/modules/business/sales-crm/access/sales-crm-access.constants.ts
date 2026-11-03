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
] as const;
export type SalesCrmAction = (typeof SALES_CRM_ACTIONS)[number];

export function isSalesCrmAction(value: unknown): value is SalesCrmAction {
  return typeof value === 'string' && (SALES_CRM_ACTIONS as readonly string[]).includes(value);
}

export function isSalesCrmFunction(value: unknown): value is SalesCrmFunctionId {
  return typeof value === 'string' && (SALES_CRM_FUNCTIONS as readonly string[]).includes(value);
}

/** Approved function-to-capability baseline (user decision, 2026-11-02). */
export const FUNCTION_ACTIONS: Record<SalesCrmFunctionId, readonly SalesCrmAction[]> = {
  PRE_SALES: ['leads.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.activity.create', 'presales.work', 'requirements.manage'],
  SALES: ['leads.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.activity.create', 'sales.pipeline.update', 'deals.work'],
  SOURCING: ['sourcing.work', 'leads.activity.create'],
  CLIENT_MEETING: ['leads.view', 'meetings.manage', 'leads.activity.create', 'followups.manage'],
  FOLLOW_UP: ['leads.view', 'followups.manage', 'leads.activity.create'],
  DEAL_CLOSING: ['leads.view', 'deals.work'],
  DELIVERY_OPERATION: ['leads.view', 'delivery.work'],
  LEADERSHIP: ['leads.view', 'analytics.view', 'leads.reassign', 'leads.bulk'],
  SYSTEM_ADMINISTRATION: ['crm.settings.manage'],
};

/** Never granted by a function or an override: Apex ADMIN/SUPER_ADMIN only. */
export const ADMIN_ONLY_ACTIONS: readonly SalesCrmAction[] = ['leads.delete', 'leads.export', 'crm.access.admin'];

/** Bulk management stays with MANAGER (and admins), matching the ported CRM rules. */
export const MANAGER_ONLY_ACTIONS: readonly SalesCrmAction[] = ['leads.bulk'];

/** Interns work their own records with limited actions. */
export const INTERN_EXCLUDED_ACTIONS: readonly SalesCrmAction[] = ['leads.reassign', 'leads.bulk', 'analytics.view'];

/** Role-derived actions that do not come from any function. */
export const ROLE_EXTRA_ACTIONS: Record<string, readonly SalesCrmAction[]> = {
  MANAGER: ['deals.amount.view'],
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
