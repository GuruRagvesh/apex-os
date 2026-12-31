import { CRM_PLANNED_ROUTES, CRM_ROUTES, PIPELINE_TARGET, pipelineTarget, canOpenRoute, firstOpenRoute, isRouteLive, routeForPath, seesUnmigratedPreview } from "../lib/crm-routes";

const entitlement = (actions: string[], over: Record<string, unknown> = {}) => ({ hasWorkspaceAccess: true, actions, ...over });
const requirements = CRM_ROUTES.find((route) => route.href === "/sales-crm/requirements-sourcing")!;

describe("Requirement Sourcing navigation (WP-12 activation)", () => {
  it("is a live, migrated page, so it carries no Preview or Pending label", () => {
    expect(requirements.migrated).toBe(true);
    expect(isRouteLive(requirements)).toBe(true);
  });

  it("opens for exactly the three requirement actions, from the entitlement and nothing else", () => {
    expect(requirements.anyOf.sort()).toEqual(["delivery.work", "requirements.manage", "sourcing.work"]);
    for (const action of ["sourcing.work", "requirements.manage", "delivery.work"]) expect({ action, open: canOpenRoute(requirements, entitlement([action])) }).toEqual({ action, open: true });
    for (const action of ["leads.view", "clients.view", "trainers.view", "deals.work", "requirements.budget.view", "sourcing.trainer_budget.view"]) expect({ action, open: canOpenRoute(requirements, entitlement([action])) }).toEqual({ action, open: false });
  });

  it("stays hidden without workspace access, whatever the actions say, and for a null entitlement", () => {
    expect(canOpenRoute(requirements, entitlement(["sourcing.work"], { hasWorkspaceAccess: false }))).toBe(false);
    expect(canOpenRoute(requirements, null)).toBe(false);
    expect(canOpenRoute(requirements, undefined)).toBe(false);
  });

  it("a path under the page belongs to the same route (so the requirement page is gated like the list)", () => {
    expect(routeForPath("/sales-crm/requirements-sourcing")).toBe(requirements);
    expect(routeForPath("/sales-crm/requirements-sourcing/abc123")).toBe(requirements);
  });

  it("the Dashboard is the first landing page for a requirements person too (it is live and open to everyone with workspace access); Requirements stays one click away", () => {
    expect(firstOpenRoute(entitlement(["sourcing.work"]))?.href).toBe("/sales-crm/dashboard");
    expect(canOpenRoute(requirements, entitlement(["sourcing.work"]))).toBe(true);
  });

  it("every menu page is live since WP-18 activated Settings, so none shows a preview or pending notice", () => {
    const live = Object.fromEntries(CRM_ROUTES.map((route) => [route.label, route.migrated]));
    expect(live).toEqual({ "Sales Dashboard": true, "Sales Reports": true, Leads: true, "Client journey": true, "Requirement Sourcing": true, Deals: true, Clients: true, Trainers: true, Database: true, Settings: true });
    const settings = CRM_ROUTES.find((route) => route.label === "Settings")!;
    expect(settings.anyOf).toEqual(["crm.settings.manage", "database.view"]); // database.view: the Database tab
    expect(canOpenRoute(settings, entitlement(["crm.audit.view"]))).toBe(false); // the activity log is in Apex OS (owner 2026-12-17)
    expect(canOpenRoute(settings, entitlement(["leads.view"]))).toBe(false);
    expect(seesUnmigratedPreview(entitlement([], { accessSource: "ROLE" }))).toBe(true);
    expect(seesUnmigratedPreview(entitlement([], { accessSource: "GRANT" }))).toBe(false);
  });

  it("Pipeline is a redirect gate to the fulfilled view, never a menu entry or a second screen", () => {
    expect(CRM_PLANNED_ROUTES.map((route) => route.href)).toEqual(["/sales-crm/pipeline"]);
    expect(CRM_PLANNED_ROUTES[0].anyOf).toEqual(["delivery.work", "requirements.manage"]);
    expect(CRM_ROUTES.some((route) => route.href === "/sales-crm/pipeline")).toBe(false);
    expect(PIPELINE_TARGET).toBe("/sales-crm/requirements-sourcing?view=fulfilled");
  });

  it("pipelineTarget follows the entitlement: fulfilled view only with delivery.work or requirements.manage and workspace access", () => {
    expect(pipelineTarget(entitlement(["delivery.work"]))).toBe(PIPELINE_TARGET);
    expect(pipelineTarget(entitlement(["requirements.manage"]))).toBe(PIPELINE_TARGET);
    expect(pipelineTarget(entitlement(["sourcing.work", "clients.view"]))).toBeNull();
    expect(pipelineTarget({ hasWorkspaceAccess: false, actions: ["delivery.work"] })).toBeNull();
    expect(pipelineTarget(null)).toBeNull();
  });
});
