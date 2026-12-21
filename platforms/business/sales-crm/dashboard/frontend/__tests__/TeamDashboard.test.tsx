import type * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { chooseOption, getSelect } from "@apex/shared-ui/testing/select-helpers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmDashboard, { AnalyticsSectionPage, todaysDashboardHeading } from "../components/SalesCrmDashboard";
import ReportPage from "../components/ReportPage";
import { hasTeamFilters, leadsDrillHref, parseTeamFilters, withPreset, writeTeamFilters } from "../lib/team-filters";
import { legacyDashboardSectionTarget } from "../lib/dashboard-url";
import { REPORT_CATALOGUE, isReportSlug } from "../lib/report-catalogue";

/** Team Dashboard and Analytics and Reports (2026-12-07): layout order, KPI drill-through, filter URL, reports and headings. */

const push = jest.fn();
const replace = jest.fn();
const mockDashboard = jest.fn();
const mockOptions = jest.fn();
const mockRecords = jest.fn();
const mockReport = jest.fn();
const mockSection = jest.fn();
let mockEntitlement: any = null;
let mockParams = new URLSearchParams();
let mockPath = "/sales-crm/dashboard";

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmTeamDashboardApi: {
    options: (...a: unknown[]) => mockOptions(...a),
    dashboard: (...a: unknown[]) => mockDashboard(...a),
    records: (...a: unknown[]) => mockRecords(...a),
    report: (...a: unknown[]) => mockReport(...a),
  },
  salesCrmDashboardApi: { section: (...a: unknown[]) => mockSection(...a), filterOptions: jest.fn().mockResolvedValue({ scopeLevel: "TEAM", departments: [], people: [], companies: [], stages: [], sources: [], periods: [] }) },
  salesCrmLeadsApi: { getPage: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100 }) },
  salesCrmImportExportApi: { leadImport: jest.fn(), history: jest.fn().mockResolvedValue([]) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Asha Rao" } }),
}));
jest.mock("@apex/sales-crm-analytics", () => ({
  StageDistributionChart: () => <div>stage chart</div>,
  FollowupChart: () => <div>follow-up chart</div>,
  RecentPatternChart: () => <div>pattern chart</div>,
  LifecycleGrid: () => <div>grid</div>,
  PersonTransitionMatrix: () => <div>matrix</div>,
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => mockPath,
  useSearchParams: () => mockParams,
}));

const BASE = ["crm.workspace.open", "leads.view", "leads.create", "leads.activity.create"];
const TEAM_LEAD = [...BASE, "dashboard.analytics.view", "dashboard.export"];
const MANAGER = ["dashboard.reports.view", ...TEAM_LEAD, "dashboard.revenue.view", "trainers.view", "dashboard.data_health.view"];
const entitle = (actions: string[]) => ({ hasWorkspaceAccess: true, actions, scope: { level: "TEAM", overridden: false } });

const person = (personId: string | null, personName: string, count: number, extra?: Record<string, number>) => ({ personId, personName, inScopeDirectory: personId !== "gone", count, leads: count, ...(extra ? { extra } : {}) });
const RANGE = { status: "ok", preset: "today", label: "Today · 2026-12-07", from: "2026-12-07", to: "2026-12-07", toExclusive: "2026-12-07T18:30:00.000Z", timezone: "Asia/Kolkata" };
const dashboardPayload = {
  snapshotAt: "2026-12-07T06:30:00.000Z",
  scopeLevel: "TEAM",
  range: RANGE,
  filters: { date: RANGE.label, person: null, stage: null, source: null },
  kpis: {
    totalLeads: { value: 40, drill: { inScope: "1" }, confirmed: false },
    activeLeads: { value: 31, drill: { inScope: "1", kpi: "active" }, confirmed: false },
    newLeads: { value: 3, drill: { inScope: "1", createdFrom: "2026-12-07", createdTo: "2026-12-07" }, confirmed: true, period: RANGE.label },
    overdueFollowups: { value: 2, drill: { inScope: "1", overdueFollowups: "1" }, confirmed: false },
  },
  panels: {
    leadsByPerson: { basis: "Leads created in the period, by current owner", rows: [person("u2", "Mona", 2), person("gone", "Former member", 1)], total: 3 },
    funnel: { basis: "by stage", rows: [{ stage: "Cold", leads: 1, configured: true }, { stage: "Closed", leads: 0, configured: true }] },
    callsByPerson: { basis: "calls", rows: [person("u2", "Mona", 1, { planned: 3, pending: 2 })], done: 1, planned: 3 },
    newLeads: { basis: "Leads created in the period, by creator", total: 1, rows: [{ leadId: "l1", lead: "Asha", company: "Acme", createdAt: "2026-12-07T05:00:00.000Z", creator: "Mona", owner: "Ravi" }], byCreator: [] },
    stageChanges: { basis: "stage changes", rows: [person("u2", "Mona", 3)], total: 3 },
    activities: { basis: "activities", rows: [person("u2", "Mona", 5)], total: 5, leads: 2, label: "5 activities across 2 leads" },
  },
};

const renderUi = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = new URLSearchParams();
  mockPath = "/sales-crm/dashboard";
  mockEntitlement = entitle(TEAM_LEAD);
  mockDashboard.mockResolvedValue(dashboardPayload);
  mockOptions.mockResolvedValue({ scopeLevel: "TEAM", people: [{ id: "u2", name: "Mona" }], stages: ["Cold", "Level 1"], activityTypes: ["Call", "Email"], sources: ["Web"], datePresets: [] });
  mockRecords.mockResolvedValue({ panel: "activities", status: "ok", range: RANGE, total: 1, offset: 0, pageSize: 100, label: "5 activities across 2 leads", records: [{ leadId: "l1", lead: "Acme", activityType: "Call", occurredAt: "2026-12-07T05:00:00.000Z", activities: 5 }] });
});

describe("Team Dashboard (Team Lead and above)", () => {
  it("shows KPI cards, then the filter bar, then the two rows of panels in the agreed order", async () => {
    renderUi(<SalesCrmDashboard />);
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome back, Asha Rao" })).toBeInTheDocument();
    expect(screen.queryByText(/pipeline and activity overview/)).toBeNull();
    const kpis = await screen.findByTestId("team-kpis");
    expect([...kpis.querySelectorAll("[data-kpi]")].map((el) => el.getAttribute("data-kpi"))).toEqual(["totalLeads", "activeLeads", "newLeads", "overdueFollowups"]);
    const filterBar = getSelect("Date");
    const row1 = await screen.findByTestId("team-row-1");
    const row2 = screen.getByTestId("team-row-2");
    // Document order: cards, filter bar, row 1, row 2.
    expect(kpis.compareDocumentPosition(filterBar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(filterBar.compareDocumentPosition(row1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row1.compareDocumentPosition(row2) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const titles = (row: HTMLElement) => within(row).getAllByRole("heading").map((h) => h.textContent);
    expect(titles(row1)).toEqual(["Leads by Person", "Lead Funnel", "Calls by Person"]);
    expect(titles(row2)).toEqual(["Newly Added Leads", "Stage Changes by Person", "Activities by Person"]);
    expect(screen.queryByText(/5 activities across 2 leads/)).not.toBeInTheDocument();
    expect(screen.queryByText(/1 of 3 planned calls done/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("resolved-range")).not.toBeInTheDocument();
    const newLeads = screen.getByRole("table", { name: "Newly Added Leads" });
    expect(within(newLeads).getByRole("columnheader", { name: "Company" })).toBeInTheDocument();
    expect(within(newLeads).getByText("Asha")).toBeInTheDocument();
    expect(within(newLeads).getByText("Acme")).toBeInTheDocument();
    expect(within(newLeads).getByRole("columnheader", { name: "Created by" })).toBeInTheDocument();
    expect(within(newLeads).queryByRole("columnheader", { name: "Owner" })).not.toBeInTheDocument();
  });

  it("the Productivity Timeline passed by the app comes after both rows of reports (21 Dec 2026)", async () => {
    renderUi(<SalesCrmDashboard timeline={<div>Timeline here</div>} />);
    const row2 = await screen.findByTestId("team-row-2");
    const slot = screen.getByRole("region", { name: "Productivity Timeline" });
    expect(within(slot).getByText("Timeline here")).toBeInTheDocument();
    expect(row2.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("each KPI card opens the Leads page with exactly the server's drill parameters", async () => {
    renderUi(<SalesCrmDashboard />);
    const kpis = await screen.findByTestId("team-kpis");
    await within(kpis).findByText("40");
    const hrefs = Object.fromEntries([...kpis.querySelectorAll("a[data-kpi]")].map((a) => [a.getAttribute("data-kpi"), a.getAttribute("href")]));
    expect(hrefs).toEqual({
      totalLeads: "/sales-crm/leads?inScope=1",
      activeLeads: "/sales-crm/leads?inScope=1&kpi=active",
      newLeads: "/sales-crm/leads?inScope=1&createdFrom=2026-12-07&createdTo=2026-12-07",
      overdueFollowups: "/sales-crm/leads?inScope=1&overdueFollowups=1",
    });
    expect(within(kpis).queryByText(/definition awaiting owner confirmation/)).not.toBeInTheDocument();
  });

  it("the filters reach the server from the address; Date defaults to Today (absent from the address)", async () => {
    mockParams = new URLSearchParams("personId=u2&stage=Cold&source=Web&datePreset=this-fy");
    renderUi(<SalesCrmDashboard />);
    await screen.findByTestId("team-row-1");
    expect(mockDashboard).toHaveBeenLastCalledWith({ personId: "u2", stage: "Cold", source: "Web", datePreset: "this-fy" }, expect.anything());
    chooseOption("Date", "Today");
    expect(new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]).has("datePreset")).toBe(false);
  });

  it("Activity Type sits after Stage, keeps the previous names under Other, and travels in the address (owner 2026-12-19)", async () => {
    mockParams = new URLSearchParams("activityType=Call,kind:note");
    renderUi(<SalesCrmDashboard />);
    await screen.findByTestId("team-row-1");
    expect(mockDashboard).toHaveBeenLastCalledWith({ activityType: "Call,kind:note" }, expect.anything());
    const bar = screen.getByRole("region", { name: "Filters" });
    const names = within(bar).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.parentElement?.textContent ?? "");
    const at = (label: string) => names.findIndex((name) => name.startsWith(label));
    expect(at("Stage")).toBeGreaterThan(-1);
    expect([at("Activity Type"), at("Source")]).toEqual([at("Stage") + 1, at("Stage") + 2]);
    const trigger = within(bar).getByRole("button", { name: /^Activity Type/ });
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(trigger).toHaveTextContent("2 selected");
    fireEvent.click(trigger);
    fireEvent.click(within(bar).getByRole("button", { name: "Other" }));
    fireEvent.click(within(bar).getByRole("checkbox", { name: "Add Note" }));
    expect(new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]).get("activityType")).toBe("Call");
  });

  it("a person row opens its popup with the same filters and the person as subject", async () => {
    renderUi(<SalesCrmDashboard />);
    const row2 = await screen.findByTestId("team-row-2");
    await userEvent.click(within(row2).getByRole("button", { name: "Mona: 5. Show the records" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(mockRecords).toHaveBeenCalledWith("activities", expect.objectContaining({ subjectId: "u2" }), expect.anything());
  });

  it.each([
    ["team-row-1", / planned\. Show the records/, "calls-by-person", "planned"],
    ["team-row-2", /^Mona: \d+ leads\. Show the records/, "stage-changes", "leads"],
  ])("the second column opens its own list (%s, owner 2026-12-19)", async (rowId, name, panel, measure) => {
    renderUi(<SalesCrmDashboard />);
    const row = await screen.findByTestId(rowId);
    await userEvent.click(within(row).getAllByRole("button", { name })[0]);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(mockRecords).toHaveBeenLastCalledWith(panel, expect.objectContaining({ measure, subjectId: expect.any(String) }), expect.anything());
  });

  it("the Leads list names each lead once, with how many activities it has", async () => {
    mockRecords.mockResolvedValue({ panel: "activities", status: "ok", range: RANGE, total: 1, offset: 0, pageSize: 100, records: [{ leadId: "l1", lead: "Asha", company: "Acme", currentStage: "Cold", entries: 5, lastAt: "2026-12-07T05:00:00.000Z" }] });
    renderUi(<SalesCrmDashboard />);
    const row2 = await screen.findByTestId("team-row-2");
    const buttons = within(row2).getAllByRole("button", { name: /^Mona: \d+ leads\. Show the records/ });
    await userEvent.click(buttons[buttons.length - 1]);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/^1 lead/)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Lead", "Company", "Current stage", "Activities", "Last activity"]);
  });

  it("Leads by Person lists each lead's Source: Add Lead or Add LinkedIn Lead (owner 2026-12-19)", async () => {
    mockRecords.mockResolvedValue({ panel: "leads-by-person", status: "ok", range: RANGE, total: 1, offset: 0, pageSize: 100, records: [{ leadId: "l1", lead: "Asha", company: "Acme", addedThrough: "Add LinkedIn Lead", stage: "Cold", creator: "Mona", createdAt: "2026-12-07T05:00:00.000Z" }] });
    renderUi(<SalesCrmDashboard />);
    const row1 = await screen.findByTestId("team-row-1");
    await userEvent.click(within(row1).getAllByRole("button", { name: /^Mona: \d+\. Show the records/ })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("cell", { name: "Add LinkedIn Lead" })).toBeInTheDocument();
    expect(within(dialog).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Lead", "Company", "Source", "Current stage", "Created by", "Created"]);
  });

  it("if the server ever answers a date as pending (an unconfirmed preset), the page shows the note, no panels and no invented New Leads figure", async () => {
    mockParams = new URLSearchParams("datePreset=last-week");
    mockDashboard.mockResolvedValue({ ...dashboardPayload, range: { status: "pending", preset: "last-week", label: "Last week", timezone: "Asia/Kolkata", message: "Definition pending owner confirmation" }, kpis: { ...dashboardPayload.kpis, newLeads: { value: null, drill: null, confirmed: true, period: "Last week", pending: true } }, panels: null });
    renderUi(<SalesCrmDashboard />);
    expect(await screen.findByRole("heading", { level: 3, name: "Last week: definition pending owner confirmation" })).toBeInTheDocument();
    expect(within(screen.getByTestId("team-kpis")).getByText("—")).toBeInTheDocument();
    expect(screen.queryByTestId("team-row-1")).toBeNull();
  });
});

describe("headings and routes", () => {
  it("an employee keeps their own Dashboard, titled with their name, and never loads the team Dashboard", async () => {
    mockEntitlement = entitle(BASE);
    mockSection.mockResolvedValue({ section: "dashboard", snapshotAt: "2026-12-07T06:30:00.000Z", scopeLevel: "OWN", range: { from: "2026-12-01", to: "2026-12-07", basis: "period", period: "month", month: null }, groupBy: "day", filters: {}, data: { kpis: {} } });
    renderUi(<SalesCrmDashboard />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Welcome back, Asha Rao");
    expect(mockDashboard).not.toHaveBeenCalled();
    expect(todaysDashboardHeading("")).toBe("Welcome back");
    expect(todaysDashboardHeading("  Snehal   Pokharkar ")).toBe("Welcome back, Snehal Pokharkar");
  });

  it("a section the person may not open shows the forbidden notice and requests nothing", () => {
    mockPath = "/sales-crm/analytics/revenue";
    renderUi(<AnalyticsSectionPage section="revenue" />);
    expect(screen.getByText("This report is not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockSection).not.toHaveBeenCalled();
  });

  it("legacy Dashboard addresses map to the Analytics pages and keep only valid filters (no ?section= loop)", () => {
    expect(legacyDashboardSectionTarget(new URLSearchParams("section=follow-up&personId=u2&period=week"))).toBe("/sales-crm/analytics/leads-followup?personId=u2&period=week");
    expect(legacyDashboardSectionTarget(new URLSearchParams("section=data-health"))).toBe("/sales-crm/analytics/overview");
    expect(legacyDashboardSectionTarget(new URLSearchParams("section=revenue&bogus=1"))).toBe("/sales-crm/analytics/revenue");
    expect(legacyDashboardSectionTarget(new URLSearchParams(""))).toBeNull();
    expect(legacyDashboardSectionTarget(new URLSearchParams("section=dashboard"))).toBeNull();
  });
});

describe("Analytics reports", () => {
  it("a pending report shows its open questions and no figures", async () => {
    mockEntitlement = entitle(MANAGER);
    mockPath = "/sales-crm/analytics/reports/pipeline";
    mockReport.mockResolvedValue({ report: { slug: "pipeline", title: "Pipeline Report", definition: "Days since the last connect.", dateBasis: "Snapshot", person: "Owner", status: "pending", openQuestions: ["Which records count as a connect?"] }, status: "pending", snapshotAt: "2026-12-07T06:30:00.000Z", scopeLevel: "TEAM", range: RANGE, filters: { date: RANGE.label, person: null, stage: null, source: null } });
    renderUi(<ReportPage slug="pipeline" />);
    expect(await screen.findByTestId("report-pending")).toBeInTheDocument();
    expect(screen.getByText("Which records count as a connect?")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("the removed Last Connect report is not found (owner 2026-12-09: the Contact Report replaces it)", () => {
    mockEntitlement = entitle(MANAGER);
    mockPath = "/sales-crm/analytics/reports/last-connect";
    renderUi(<ReportPage slug="last-connect" />);
    expect(screen.getByText("Report not found")).toBeInTheDocument();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it("an employee is refused a report and nothing is requested", () => {
    mockEntitlement = entitle(BASE);
    renderUi(<ReportPage slug="activity" />);
    expect(mockReport).not.toHaveBeenCalled();
  });

  it("the catalogue lists the 12 spec reports (Last Connect removed 2026-12-09)", () => {
    expect(REPORT_CATALOGUE).toHaveLength(12);
    expect(isReportSlug("last-connect")).toBe(false);
    expect(isReportSlug("follow-ups")).toBe(true);
    expect(isReportSlug("../leads")).toBe(false);
  });
});

describe("filter address helpers", () => {
  it("reads only well-formed values; Today is the default and is never written", () => {
    expect(parseTeamFilters(new URLSearchParams("datePreset=today&personId=u2"))).toEqual({ personId: "u2" });
    expect(parseTeamFilters(new URLSearchParams("datePreset=custom&from=2026-12-07&to=2026-12-01"))).toEqual({});
    expect(parseTeamFilters(new URLSearchParams("datePreset=date&date=2026-02-31"))).toEqual({});
    expect(parseTeamFilters(new URLSearchParams("datePreset=date&date=2026-02-28"))).toEqual({ datePreset: "date", date: "2026-02-28" });
    expect(parseTeamFilters(new URLSearchParams("datePreset=forever&personId=a%20b"))).toEqual({});
    expect(withPreset({ personId: "u2", datePreset: "custom", from: "2026-01-01", to: "2026-01-02" }, "today")).toEqual({ personId: "u2" });
    expect(writeTeamFilters(new URLSearchParams("keep=1&stage=Cold"), { source: "Web" }).toString()).toBe("keep=1&source=Web");
    expect(hasTeamFilters({})).toBe(false);
    expect(leadsDrillHref(null)).toBeUndefined();
  });
});
