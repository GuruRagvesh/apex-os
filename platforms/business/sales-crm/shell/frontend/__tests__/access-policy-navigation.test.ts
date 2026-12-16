import { CRM_ROUTES, canOpenRoute } from "../lib/crm-routes";

/** The approved 2026-11 policy as the browser receives it: the modules each approved role may open, derived only from typed actions. */
const entitlement = (actions: string[]) => ({ hasWorkspaceAccess: true, actions });
const open = (actions: string[]) => CRM_ROUTES.filter((route) => canOpenRoute(route, entitlement(actions))).map((route) => route.label);

const MANAGER = ["dashboard.reports.view", "crm.workspace.open", "leads.view", "leads.create", "leads.update", "leads.reassign", "leads.bulk", "leads.activity.create", "followups.manage", "requirements.manage", "deals.work", "deals.amount.view", "requirements.budget.view", "sourcing.trainer_budget.view", "clients.view", "trainers.view", "database.view", "analytics.view", "crm.audit.view", "dashboard.analytics.view"];
const SURESH = ["crm.workspace.open", "leads.view", "leads.create", "leads.update", "leads.reassign", "leads.activity.create", "presales.work", "requirements.manage", "followups.manage", "clients.view", "clients.manage", "database.view", "leads.import", "sales.pipeline.update", "deals.work", "deals.amount.view", "meetings.manage", "analytics.view", "requirements.budget.view", "trainers.view", "crm.audit.view"];
const PRE_SALES = ["crm.workspace.open", "leads.view", "leads.create", "leads.update", "leads.reassign", "leads.activity.create", "presales.work", "requirements.manage", "followups.manage", "clients.view", "database.view", "leads.import"];
const PRE_SALES_SOURCING = [...PRE_SALES, "sourcing.work", "trainers.view", "trainers.manage", "sourcing.trainer_budget.view"];
const ADMIN = ["dashboard.reports.view", "crm.workspace.open", "leads.view", "requirements.manage", "clients.view", "trainers.view", "deals.work", "database.view", "analytics.view", "crm.settings.manage", "crm.audit.view", "crm.access.admin", "dashboard.analytics.view"];

describe("approved access policy: sidebar modules derived from actions", () => {
  it("Managers open Deals, and Settings (Profile + Activity Logs) through the audit action alone", () => {
    expect(open(MANAGER)).toEqual(["Sales Dashboard", "Leads", "Requirements & Sourcing", "Clients", "Trainers", "Deals", "Sales Reports", "Database", "Settings"]);
    expect(MANAGER).not.toContain("crm.settings.manage");
    expect(MANAGER).not.toContain("crm.access.admin");
  });

  it("Suresh opens Deals and Settings (audit only) as the Sales & Delivery department lead", () => {
    expect(open(SURESH)).toEqual(expect.arrayContaining(["Deals", "Settings", "Leads", "Requirements & Sourcing", "Clients", "Trainers", "Database"]));
  });

  it("Employees never open Deals or Sales Reports; database.view opens Settings for its Database tab (owner 2026-12-14)", () => {
    for (const actions of [PRE_SALES, PRE_SALES_SOURCING]) {
      const modules = open(actions);
      for (const hidden of ["Deals", "Analytics", "Sales Reports"]) expect(modules).not.toContain(hidden);
      expect(modules).toEqual(expect.arrayContaining(["Sales Dashboard", "Leads", "Requirements & Sourcing", "Clients", "Database", "Settings"]));
    }
    expect(open(PRE_SALES)).not.toContain("Trainers");
    expect(open(PRE_SALES_SOURCING)).toContain("Trainers");
  });

  it("Admin and Super Admin open every module", () => {
    expect(open(ADMIN)).toEqual(CRM_ROUTES.map((route) => route.label));
  });

  it("a person without workspace access opens nothing, whatever the actions", () => {
    expect(CRM_ROUTES.filter((route) => canOpenRoute(route, { hasWorkspaceAccess: false, actions: ADMIN }))).toEqual([]);
  });
});
