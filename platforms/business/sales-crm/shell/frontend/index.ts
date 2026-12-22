// Sales CRM — shell frontend surface.
//
// SalesCrmShell composes Sidebar and Topbar, which stay internal.
//
// PlannedPane is deliberately NOT re-exported here. Two placeholder routes
// render it and nothing else; pulling it through this barrel also pulled
// SalesCrmShell, Sidebar, Topbar and motion/react into them, costing +26 kB of
// First Load JS each. It is published as an exact subpath instead.

export { default as SalesCrmShell } from './components/SalesCrmShell';
export { default as SalesCrmPublicRoot } from './components/SalesCrmPublicRoot';
export { CRM_ROUTES, canOpenRoute, routeForPath, seesUnmigratedPreview, firstOpenRoute, isRouteLive } from './lib/crm-routes';
export type { CrmRoute, CrmEntitlementLike } from './lib/crm-routes';
// WP-20 S5: the session guard the workspace layout mounts once.
export { useSalesCrmSessionGuard, purgeSalesCrmQueries, SALES_CRM_EXIT_HREF } from './lib/use-session-guard';
export type { SalesCrmSessionGuardOptions } from './lib/use-session-guard';
// TechnoEdge Green: the read-only palette store (html[data-palette], set by Apex Settings), for the workspace layout's access screens.
export { getPaletteSnapshot, getServerPaletteSnapshot, subscribeToPalette } from './lib/theme';
export type { CrmPalette } from './lib/theme';
