import { SECTION_ORDER, type DashboardTab } from "./dashboard-url";

/**
 * What the unified Dashboard shows, read from the evaluated entitlement's typed actions (never from a role name). It mirrors the
 * server's `allowedSections` / `dashboardCapabilities`; the server checks every section, filter, export and import again on each
 * request, so this only decides what is drawn and what is never requested.
 *
 * Report tabs (2026-11-30): Overview, Leads & Follow-up, Activity, Requirements & Clients, Revenue (`dashboard.revenue.view`) and
 * Trainers (`trainers.view`), each also needing `dashboard.analytics.view`. Data Health and the separate Leads / Follow-up tabs are
 * not offered; their server sections stay for other consumers.
 */
const SECTION_ACTION: Record<DashboardTab, string> = {
  dashboard: "crm.workspace.open",
  overview: "dashboard.analytics.view",
  "leads-followup": "dashboard.analytics.view",
  activity: "dashboard.analytics.view",
  "requirements-clients": "dashboard.analytics.view",
  revenue: "dashboard.revenue.view",
  trainers: "trainers.view",
  leads: "dashboard.analytics.view",
  "follow-up": "dashboard.analytics.view",
  "data-health": "dashboard.data_health.view",
};

const REPORT_TABS: DashboardTab[] = ["overview", "leads-followup", "activity", "requirements-clients", "revenue", "trainers"];

export interface DashboardAccess {
  sections: DashboardTab[];
  filters: boolean;
  export: boolean;
  import: boolean;
  quickAdd: boolean;
  /** Sales Reports (owner 23 Dec 2026: everyone with Sales CRM access); each report answers in the person's own scope. */
  reports: boolean;
}

export function dashboardAccess(entitlement: { hasWorkspaceAccess?: boolean; actions?: readonly string[] } | null | undefined): DashboardAccess {
  const actions = entitlement?.hasWorkspaceAccess ? entitlement.actions ?? [] : [];
  const open = actions.includes("crm.workspace.open");
  const reports = open && actions.includes("dashboard.analytics.view");
  const sections = reports
    ? REPORT_TABS.filter((section) => actions.includes(SECTION_ACTION[section]))
    : open ? (["dashboard"] as DashboardTab[]) : [];
  return {
    sections: SECTION_ORDER.filter((section) => sections.includes(section)),
    filters: reports,
    export: open && actions.includes("dashboard.export"),
    // Admin / Super Admin only: the admin-only Database import action marks it, and the lead import action runs it.
    import: open && actions.includes("database.import") && actions.includes("leads.import"),
    quickAdd: open,
    reports: open && actions.includes("dashboard.reports.view"),
  };
}
