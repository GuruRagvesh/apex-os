import type { DashboardSectionId } from "@apex/sales-crm-shared";
import { SECTION_ORDER } from "./dashboard-url";

/**
 * What the unified Dashboard shows, read from the evaluated entitlement's typed actions (never from a role name). It mirrors the
 * server's `dashboardCapabilities`; the server checks every section, filter, export and import again on each request, so this only
 * decides what is drawn and what is never requested.
 */
const SECTION_ACTION: Record<DashboardSectionId, string> = {
  dashboard: "crm.workspace.open",
  leads: "dashboard.analytics.view",
  activity: "dashboard.analytics.view",
  "follow-up": "dashboard.analytics.view",
  "requirements-clients": "dashboard.analytics.view",
  "data-health": "dashboard.data_health.view",
  revenue: "dashboard.revenue.view",
};

export interface DashboardAccess {
  sections: DashboardSectionId[];
  filters: boolean;
  export: boolean;
  import: boolean;
  quickAdd: boolean;
}

export function dashboardAccess(entitlement: { hasWorkspaceAccess?: boolean; actions?: readonly string[] } | null | undefined): DashboardAccess {
  const actions = entitlement?.hasWorkspaceAccess ? entitlement.actions ?? [] : [];
  const open = actions.includes("crm.workspace.open");
  const reports = open && actions.includes("dashboard.analytics.view");
  const sections = reports
    ? (["leads", "follow-up", "requirements-clients", "data-health", "revenue"] as DashboardSectionId[]).filter((section) => actions.includes(SECTION_ACTION[section]))
    : open ? (["dashboard"] as DashboardSectionId[]) : [];
  return {
    sections: SECTION_ORDER.filter((section) => sections.includes(section)),
    filters: reports,
    export: open && actions.includes("dashboard.export"),
    // Admin / Super Admin only: the admin-only Database import action marks it, and the lead import action runs it.
    import: open && actions.includes("database.import") && actions.includes("leads.import"),
    quickAdd: open,
  };
}
