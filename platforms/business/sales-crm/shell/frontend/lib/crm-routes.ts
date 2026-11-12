// Sales CRM — which workspace pages a person may open (Phase 0E).
//
// Derived only from the backend entitlement's typed actions, never from role
// or department. This decides what the navigation shows; the backend still
// authorizes every API call on its own.
//
// `migrated` marks pages whose data comes from the Apex backend.
// Leads, Clients, Trainers and Database have migrated. The other pages still render the standalone CRM's local
// sample data, so people without Admin authority see a "pending migration"
// notice instead of sample records presented as real.
//
// Leads and Database are live on Apex data in every environment (WP-08, WP-10), and Clients and
// Trainers since WP-13; the build-time Leads flag is gone.

export interface CrmEntitlementLike {
  hasWorkspaceAccess: boolean;
  actions: string[];
  accessSource?: string;
}

export interface CrmRoute {
  href: string;
  label: string;
  /** Any one of these actions opens the page. Empty: workspace access is enough. */
  anyOf: string[];
  migrated: boolean;
}

export const CRM_ROUTES: CrmRoute[] = [
  { href: '/sales-crm/dashboard', label: 'Dashboard', anyOf: [], migrated: false },
  { href: '/sales-crm/leads', label: 'Leads', anyOf: ['leads.view'], migrated: true },
  { href: '/sales-crm/requirements-sourcing', label: 'Requirements & Sourcing', anyOf: ['requirements.manage', 'sourcing.work', 'delivery.work'], migrated: false },
  { href: '/sales-crm/deals', label: 'Deals', anyOf: ['deals.work'], migrated: false },
  { href: '/sales-crm/clients', label: 'Clients', anyOf: ['clients.view'], migrated: true },
  { href: '/sales-crm/trainers', label: 'Trainers', anyOf: ['trainers.view'], migrated: true },
  { href: '/sales-crm/database', label: 'Database', anyOf: ['database.view'], migrated: true },
  { href: '/sales-crm/analytics', label: 'Analytics', anyOf: ['analytics.view'], migrated: false },
  { href: '/sales-crm/settings', label: 'Settings', anyOf: ['crm.settings.manage', 'crm.audit.view'], migrated: false },
];

/**
 * WP-02: gates for pages that are not menu entries. `/sales-crm/pipeline` was the standalone CRM's pipeline
 * landing; it has no page of its own and redirects to Clients (or the first page the person can open). Kept out
 * of CRM_ROUTES so the sidebar never links to it.
 */
export const CRM_PLANNED_ROUTES: CrmRoute[] = [
  { href: '/sales-crm/pipeline', label: 'Pipeline', anyOf: ['clients.view'], migrated: false },
];

/** Whether a page shows live Apex data in this environment. */
export function isRouteLive(route: CrmRoute): boolean {
  return route.migrated;
}

export function canOpenRoute(route: CrmRoute, e: CrmEntitlementLike | null | undefined): boolean {
  if (!e?.hasWorkspaceAccess) return false;
  if (!route.anyOf.length) return true;
  return route.anyOf.some((a) => e.actions.includes(a));
}

/** The route a path belongs to (/sales-crm itself is the dashboard). */
export function routeForPath(pathname: string): CrmRoute | null {
  if (pathname === '/sales-crm' || pathname === '/sales-crm/') return CRM_ROUTES[0];
  return CRM_ROUTES.find((r) => pathname === r.href || pathname.startsWith(`${r.href}/`)) ?? null;
}

/** Admin and Super Admin keep the standalone preview screens (sample data, labelled). */
export function seesUnmigratedPreview(e: CrmEntitlementLike | null | undefined): boolean {
  return e?.accessSource === 'ROLE';
}

/** First page this person can open, for the /sales-crm landing redirect. */
export function firstOpenRoute(e: CrmEntitlementLike | null | undefined): CrmRoute | null {
  return CRM_ROUTES.find((r) => canOpenRoute(r, e) && (isRouteLive(r) || seesUnmigratedPreview(e))) ?? CRM_ROUTES.find((r) => canOpenRoute(r, e)) ?? null;
}
