import * as fs from "fs";
import * as path from "path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmDashboard from "../components/SalesCrmDashboard";
import AnalyticsRedirect from "../components/AnalyticsRedirect";
import { dashboardAccess } from "../lib/dashboard-access";
import { FILTER_KEYS, legacyAnalyticsTarget, parseFilters, resetFilters, resolveSection, withRangeChoice, writeDashboardParams } from "../lib/dashboard-url";

const mockSection = jest.fn();
const mockOptions = jest.fn();
const mockExport = jest.fn();
const mockLeads = jest.fn();
const mockDownload = jest.fn();
const mockCsv = jest.fn();
const mockDrill = jest.fn();
const push = jest.fn();
const replace = jest.fn();
let mockEntitlement: any = null;
let mockParams = new URLSearchParams();

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmDashboardApi: {
    section: (...a: unknown[]) => mockSection(...a),
    filterOptions: (...a: unknown[]) => mockOptions(...a),
    exportSection: (...a: unknown[]) => mockExport(...a),
    exportSectionCsv: (...a: unknown[]) => mockCsv(...a),
    drilldown: (...a: unknown[]) => mockDrill(...a),
  },
  salesCrmLeadsApi: { getPage: (...a: unknown[]) => mockLeads(...a) },
  salesCrmImportExportApi: { leadImport: jest.fn(), history: jest.fn().mockResolvedValue([]) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User One" } }),
}));
jest.mock("@apex/sales-crm-analytics", () => ({
  StageDistributionChart: () => <div>stage chart</div>,
  FollowupChart: () => <div>follow-up chart</div>,
  RecentPatternChart: () => <div>pattern chart</div>,
  LifecycleGrid: ({ onCell }: any) => <button type="button" onClick={() => onCell?.("Level 1", "Level 2")}>Level 1 to Level 2: 3 movements</button>,
  PersonTransitionMatrix: ({ onPerson }: any) => <button type="button" onClick={() => onPerson?.("u2")}>Show only Mona (matrix)</button>,
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => "/sales-crm/dashboard",
  useSearchParams: () => mockParams,
}));
jest.mock("../../../shared/frontend/lib/report-output", () => ({ downloadReportExport: (...a: unknown[]) => mockDownload(...a) }));

const BASE = ["crm.workspace.open", "leads.view", "leads.create", "leads.activity.create", "requirements.manage"];
const ROLES: Record<string, string[]> = {
  EMPLOYEE: [...BASE, "leads.import"],
  TEAM_LEAD: [...BASE, "dashboard.analytics.view", "dashboard.export", "deals.amount.view"],
  MANAGER: [...BASE, "dashboard.analytics.view", "dashboard.export", "dashboard.data_health.view", "dashboard.revenue.view", "deals.work", "deals.amount.view"],
  ADMIN: [...BASE, "dashboard.analytics.view", "dashboard.export", "dashboard.data_health.view", "dashboard.revenue.view", "deals.work", "leads.import", "database.import"],
};
ROLES.SUPER_ADMIN = ROLES.ADMIN;
const entitle = (actions: string[]) => ({ hasWorkspaceAccess: true, actions, scope: { level: "OWN", overridden: false } });

const overview = {
  kpis: { totalLeads: 17, activeLeads: 14, newLeads: 9, requirements: 6, overdueFollowups: 2, leadsWithNoTask: 3 },
  person: { id: "u1", isSelf: true },
  window: { from: "2026-11-01", to: "2026-11-25" },
  actionBoard: { timezone: "Asia/Kolkata", counts: { calls: 0, followups: 0, meetings: 0, requirements: 0 }, preview: { calls: [], followups: [], meetings: [], requirements: [] } },
  newLeadsOverTime: [{ key: "2026-10-26", label: "26 Oct – 01 Nov", count: 4 }],
  funnel: [{ groupName: "Level 2", stages: ["Level 2"], count: 4, meaning: "Qualified", color: "#3B82F6", isBottleneck: true }],
  stageTransitions: [{ previousStage: "Level 1", newStage: "Level 2", label: "Level 1 → Level 2", leads: 5 }],
};
const revenue = {
  kpis: { pipelineValue: null, wonRevenue: 0, newBusinessPipeline: null, repeatRevenue: 0 },
  trend: [{ date: "2026-11-01", value: null, deals: 1 }],
  business: [], companies: [], people: [{ personId: "u2", personName: "Mona", pipelineOwned: null, revenueGenerated: 0 }],
};
const envelope = (section: string, data: unknown) => ({ section, snapshotAt: "2026-11-25T06:30:00.000Z", scopeLevel: "TEAM", range: { from: "2026-11-01", to: "2026-11-25", basis: "period", period: "month", month: null }, groupBy: "day", filters: {}, data });

const renderPage = (ui = <SalesCrmDashboard />) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = new URLSearchParams("section=dashboard");
  mockEntitlement = entitle(ROLES.TEAM_LEAD);
  mockSection.mockImplementation(async (section: string) => envelope(section, section === "revenue" ? revenue : overview));
  mockOptions.mockResolvedValue({ scopeLevel: "TEAM", people: [{ id: "u2", name: "Mona" }], businessUnits: [{ id: "d1", name: "Sales" }], companies: [{ key: "acme", name: "Acme" }], stages: ["Level 1"], sources: ["Web"], periods: ["month"] });
  mockLeads.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100 });
});

describe("role matrix in the page", () => {
  const tabs = () => within(screen.queryByRole("navigation", { name: "Report sections" }) ?? document.createElement("div")).queryAllByRole("button").map((b) => b.textContent);
  it.each([
    ["EMPLOYEE", [], false, false, false],
    ["TEAM_LEAD", ["Dashboard", "Leads", "Activity", "Follow-up", "Requirements & Clients"], true, true, false],
    ["MANAGER", ["Dashboard", "Leads", "Activity", "Follow-up", "Requirements & Clients", "Data Health", "Revenue"], true, true, false],
    ["ADMIN", ["Dashboard", "Leads", "Activity", "Follow-up", "Requirements & Clients", "Data Health", "Revenue"], true, true, true],
    ["SUPER_ADMIN", ["Dashboard", "Leads", "Activity", "Follow-up", "Requirements & Clients", "Data Health", "Revenue"], true, true, true],
  ])("%s: tabs, filter bar, Export, Import and Quick Add", async (role, expectedTabs, filters, exportButton, importButton) => {
    mockEntitlement = entitle(ROLES[role]);
    renderPage();
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    expect(tabs()).toEqual(expectedTabs);
    expect(!!screen.queryByRole("region", { name: "Report filters" })).toBe(filters);
    expect(!!screen.queryByRole("button", { name: /Export/ })).toBe(exportButton);
    expect(!!screen.queryByRole("button", { name: /^Import$/ })).toBe(importButton);
    expect(screen.getByRole("button", { name: /Quick Add/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Sales Analytics");
  });

  it("an employee sends no filters (even from a hand-edited address), keeps the By Day / Week / Month control and never loads filter options", async () => {
    mockEntitlement = entitle(ROLES.EMPLOYEE);
    mockParams = new URLSearchParams("section=dashboard&personId=u9&period=all&from=2026-01-01&to=2026-02-01&groupBy=week");
    renderPage();
    await screen.findByText("Total Leads");
    expect(mockSection).toHaveBeenCalledWith("dashboard", { groupBy: "week" }, expect.anything());
    expect(mockOptions).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Group new leads" })).toBeInTheDocument();
    expect(screen.getByText(/Your own leads and work, all time/)).toBeInTheDocument();
  });

  it("a refused or unknown section is never requested: the first allowed section loads and the address is corrected", async () => {
    mockEntitlement = entitle(ROLES.TEAM_LEAD);
    mockParams = new URLSearchParams("section=revenue");
    renderPage();
    await screen.findByText("Total Leads");
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["dashboard"]);
    expect(replace).toHaveBeenCalledWith(expect.stringContaining("section=dashboard"), { scroll: false });
  });

  it("without workspace access nothing is requested and the access panel shows", () => {
    mockEntitlement = { hasWorkspaceAccess: false, actions: [], scope: { level: "OWN" } };
    renderPage();
    expect(screen.getByText("Dashboard is not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockSection).not.toHaveBeenCalled();
  });
});

describe("URL-backed sections and filters", () => {
  it("choosing a tab and a filter writes the address; filters reach the server as sent", async () => {
    mockParams = new URLSearchParams("section=dashboard&personId=u2&period=week");
    renderPage();
    await screen.findByText("Total Leads");
    expect(mockSection).toHaveBeenCalledWith("dashboard", { personId: "u2", period: "week" }, expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Leads" }));
    expect(push).toHaveBeenLastCalledWith(expect.stringMatching(/section=leads.*personId=u2|personId=u2.*section=leads/), { scroll: false });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Source" })).not.toBeDisabled());
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Source" }), "Web");
    expect(push.mock.calls.at(-1)?.[0]).toContain("source=Web");
  });

  it("Dashboard: Person defaults to the signed-in user with no 'All people'; another person can be chosen; the KPI request is unchanged", async () => {
    mockOptions.mockResolvedValue({ scopeLevel: "TEAM", people: [{ id: "u1", name: "User One" }, { id: "u2", name: "Mona" }], businessUnits: [], companies: [], stages: [], sources: [], periods: ["month"] });
    renderPage();
    await screen.findByText("Total Leads");
    const person = screen.getByRole("combobox", { name: "Person" });
    await waitFor(() => expect(person).not.toBeDisabled());
    expect(person).toHaveValue("u1");
    expect(within(person).getAllByRole("option").map((o) => o.textContent)).toEqual(["You (User One)", "Mona"]);
    expect(within(person).queryByRole("option", { name: /All people/ })).toBeNull();
    // By default no Person filter is sent, so the six KPI cards are calculated exactly as before.
    expect(mockSection.mock.calls[0][1]).not.toHaveProperty("personId");
    await userEvent.selectOptions(person, "u2");
    expect(push.mock.calls.at(-1)?.[0]).toContain("personId=u2");
  });

  it("Dashboard: choosing yourself again clears the Person filter instead of sending your id", async () => {
    mockParams = new URLSearchParams("section=dashboard&personId=u2");
    renderPage();
    await screen.findByText("Total Leads");
    const person = screen.getByRole("combobox", { name: "Person" });
    await waitFor(() => expect(person).not.toBeDisabled());
    expect(person).toHaveValue("u2");
    await userEvent.selectOptions(person, "u1");
    expect(push.mock.calls.at(-1)?.[0]).not.toContain("personId");
  });

  it.each(["MANAGER", "ADMIN", "SUPER_ADMIN"])("%s: the Dashboard Person selector also starts on the signed-in user", async (role) => {
    mockEntitlement = entitle(ROLES[role]);
    renderPage();
    await screen.findByText("Total Leads");
    const person = screen.getByRole("combobox", { name: "Person" });
    expect(person).toHaveValue("u1");
    expect(within(person).queryByRole("option", { name: /All people/ })).toBeNull();
  });

  it("other sections keep 'All people in your view'", async () => {
    mockParams = new URLSearchParams("section=leads");
    mockSection.mockResolvedValueOnce(envelope("leads", { kpis: { leadsAdded: 1, totalLeads: 1, activeLeads: 1, stageChanges: 0, conversionRate: 0 }, leadsAddedOverTime: [], pipelineSnapshot: [], progression: [], lifecycle: { totalMovements: 0, stages: [], transitions: [] }, sources: [], people: [], companies: [] }));
    renderPage();
    await screen.findAllByText("Leads Added");
    expect(within(screen.getByRole("combobox", { name: "Person" })).getByRole("option", { name: "All people in your view" })).toBeInTheDocument();
  });

  it("Reset removes only the Dashboard filter keys", async () => {
    mockParams = new URLSearchParams("section=leads&personId=u2&source=Web&groupBy=week&other=keep");
    mockSection.mockResolvedValueOnce(envelope("leads", { kpis: { leadsAdded: 1, totalLeads: 1, activeLeads: 1, stageChanges: 0, conversionRate: 0 }, leadsAddedOverTime: [], pipelineSnapshot: [], progression: [], lifecycle: { totalMovements: 0, stages: [], transitions: [] }, sources: [], people: [], companies: [] }));
    renderPage();
    await screen.findAllByText("Leads Added");
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    const target = new URLSearchParams(push.mock.calls.at(-1)?.[0].split("?")[1]);
    expect(Object.fromEntries(target)).toEqual({ section: "leads", groupBy: "week", other: "keep" });
  });

  it("From later than To is flagged and never sent", async () => {
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.type(screen.getByLabelText("From"), "2026-11-20");
    await userEvent.type(screen.getByLabelText("To"), "2026-11-10");
    expect(screen.getByRole("alert")).toHaveTextContent("From must not be later than To.");
    expect(push.mock.calls.some((call) => String(call[0]).includes("from=2026-11-20"))).toBe(false);
  });

  it("helpers: section fallback, well-formed filters only, precedence of one range choice, legacy redirect", () => {
    expect(resolveSection(new URLSearchParams("section=revenue"), ["dashboard", "leads"])).toBe("dashboard");
    expect(parseFilters(new URLSearchParams("personId=u2&period=nope&from=2026-11-10&to=2026-11-01&month=2026-13"), true)).toEqual({ personId: "u2" });
    expect(parseFilters(new URLSearchParams("personId=u2"), false)).toEqual({});
    expect(withRangeChoice({ period: "week", month: "2026-01" }, { from: "2026-11-01", to: "2026-11-02" })).toEqual({ from: "2026-11-01", to: "2026-11-02" });
    expect(Object.fromEntries(resetFilters(writeDashboardParams(new URLSearchParams("x=1"), { section: "leads", filters: { stage: "Level 1" }, groupBy: "month" })))).toEqual({ x: "1", section: "leads", groupBy: "month" });
    expect(FILTER_KEYS).not.toContain("section");
    const manager = dashboardAccess(entitle(ROLES.MANAGER));
    expect(legacyAnalyticsTarget(new URLSearchParams("view=managers&from=2026-11-01&to=2026-11-10"), manager)).toBe("/sales-crm/dashboard?section=activity&from=2026-11-01&to=2026-11-10");
    expect(legacyAnalyticsTarget(new URLSearchParams("view=lifecycle&from=bad"), manager)).toBe("/sales-crm/dashboard?section=leads");
    expect(legacyAnalyticsTarget(new URLSearchParams("view=managers&from=2026-11-01&to=2026-11-10"), dashboardAccess(entitle(ROLES.EMPLOYEE)))).toBe("/sales-crm/dashboard?section=dashboard");
  });
});

describe("states", () => {
  it("loading first, then the section", async () => {
    renderPage();
    expect(screen.getByText("Loading Dashboard…")).toBeInTheDocument();
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    expect(screen.getByText(/Data as of/)).toBeInTheDocument();
  });
  it("an error offers Try again", async () => {
    mockSection.mockRejectedValueOnce({ status: 500, message: "Boom" });
    renderPage();
    expect(await screen.findByText("This report could not be loaded")).toBeInTheDocument();
  });
  it("a 403 shows the access panel", async () => {
    mockSection.mockRejectedValueOnce({ status: 403, message: "This report is not part of your Sales CRM access" });
    renderPage();
    expect(await screen.findByText("This report is not part of your Sales CRM access")).toBeInTheDocument();
    expect(screen.queryByText("Total Leads")).not.toBeInTheDocument();
  });
  it("empty tables say so instead of drawing zero rows", async () => {
    mockParams = new URLSearchParams("section=revenue");
    mockEntitlement = entitle(ROLES.MANAGER);
    mockSection.mockResolvedValueOnce(envelope("revenue", { ...revenue, people: [] }));
    renderPage();
    expect(await screen.findByText("No people in this view.")).toBeInTheDocument();
  });
});

describe("drilldowns and protected data", () => {
  it("KPI cards open the operational pages the person may open, and plain cards stay plain", async () => {
    renderPage();
    await screen.findByText("Total Leads");
    expect(screen.getByText("Total Leads").closest("a")).toHaveAttribute("href", "/sales-crm/leads");
    expect(screen.getByText("Active Leads").closest("a")).toHaveAttribute("href", "/sales-crm/leads?kpi=active");
    // Overdue Follow-ups opens the exact overdue follow-up records in place.
    expect(screen.getByText("Overdue Follow-ups").closest("button")).toHaveAttribute("data-kpi", "overdueFollowups");
    expect(screen.getByText("Requirements").closest("a")).toHaveAttribute("href", "/sales-crm/requirements-sourcing");
    expect(screen.getByText("Leads with No Task").closest("a")).toBeNull();
  });

  it("hidden money reads Hidden, never ₹0, and the trend is not drawn", async () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=revenue");
    renderPage();
    expect(await screen.findByText("Pipeline Value")).toBeInTheDocument();
    expect(screen.getAllByText("Hidden").length).toBeGreaterThan(0);
    expect(screen.getByText(/trend is not drawn/)).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/@|linkedin\.com|\+91/);
  });

  it("a person row narrows the Dashboard for people with the filter bar", async () => {
    mockParams = new URLSearchParams("section=activity");
    mockSection.mockResolvedValueOnce(envelope("activity", { kpis: { calls: 1, connectedCalls: 1, otherCalls: 0, meetings: 0, engagements: 1, informationAdded: 0, stageChanges: 0 }, pattern: { granularity: "day", timeline: [] }, leaders: {}, people: [{ personId: "u2", personName: "Mona", calls: 1, connectedCalls: 1, otherCalls: 0, connectionRate: 100, meetings: 0, engagements: 1, informationAdded: 0, stageChanges: 0 }] }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Show only Mona" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("personId=u2");
    expect(screen.getByText(/No daily target is configured/)).toBeInTheDocument();
  });
});

describe("Export, Import and Quick Add", () => {
  it("the export dialog offers exactly Download PDF and Download CSV", async () => {
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.click(screen.getByRole("button", { name: /^Export$/ }));
    const dialog = await screen.findByRole("dialog", { name: /Export Dashboard/ });
    const labels = within(dialog).getAllByRole("button").map((b) => b.textContent?.trim()).filter((t) => /Download/.test(t ?? ""));
    expect(labels).toEqual(["Download PDF", "Download CSV"]);
    expect(within(dialog).queryByText(/Excel|JSON/i)).toBeNull();
  });

  it("PDF asks the server for the active section with the current filters, then draws the file from that payload", async () => {
    mockParams = new URLSearchParams("section=dashboard&personId=u2");
    mockExport.mockResolvedValue({ format: "pdf", fileName: "sales-analytics-dashboard", section: "dashboard", snapshotAt: "2026-11-25T06:30:00.000Z", scopeLevel: "TEAM", range: { from: "2026-11-01", to: "2026-11-25", basis: "period" }, filters: { person: "Mona" }, tables: [{ title: "Headline figures", rows: [] }] });
    mockDownload.mockResolvedValue("sales-analytics-dashboard.pdf");
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.click(screen.getByRole("button", { name: /^Export$/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mockExport).toHaveBeenCalledWith("dashboard", { personId: "u2" }, "pdf"));
    expect(mockDownload.mock.calls[0][0]).toEqual({ format: "pdf", fileName: "sales-analytics-dashboard" });
    expect(mockDownload.mock.calls[0][1]).toMatchObject({ title: "Sales Analytics: Dashboard", context: { Scope: "Your team" }, filters: { Person: "Mona" } });
    expect(mockCsv).not.toHaveBeenCalled();
  });

  it("CSV downloads the server-written file for the active section and filters", async () => {
    mockParams = new URLSearchParams("section=leads&source=Web");
    mockSection.mockResolvedValueOnce(envelope("leads", { kpis: { leadsAdded: 1, totalLeads: 1, activeLeads: 1, stageChanges: 0, conversionRate: 0 }, leadsAddedOverTime: [], pipelineSnapshot: [], progression: [], lifecycle: { totalMovements: 0, stages: [], transitions: [] }, sources: [], people: [], companies: [] }));
    mockCsv.mockResolvedValue({ blob: new Blob(["a,b"]), fileName: "sales-analytics-leads-2026-11-01-to-2026-11-25.csv" });
    const created = jest.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: jest.fn() });
    renderPage();
    await screen.findAllByText("Leads Added");
    await userEvent.click(screen.getByRole("button", { name: /^Export$/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(mockCsv).toHaveBeenCalledWith("leads", { source: "Web" }));
    expect(created).toHaveBeenCalled();
    expect(mockExport).not.toHaveBeenCalled();
  });

  it("Quick Add opens the existing popup", async () => {
    mockEntitlement = entitle(ROLES.EMPLOYEE);
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.click(screen.getByRole("button", { name: /Quick Add/ }));
    expect(await screen.findByRole("dialog", { name: /Quick Add/ })).toBeInTheDocument();
  });
});

describe("legacy Analytics route and navigation", () => {
  it("the old address redirects to the matching Dashboard section", () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("view=lifecycle");
    renderPage(<AnalyticsRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/dashboard?section=leads");
  });

  it("Analytics is gone from the menu, the top bar and the shared nav list; the interactive page code is gone", () => {
    const root = path.join(__dirname, "../../..");
    const read = (...parts: string[]) => fs.readFileSync(path.join(root, ...parts), "utf8");
    expect(read("shell", "frontend", "lib", "crm-routes.ts")).not.toMatch(/label: 'Analytics'/);
    expect(read("shell", "frontend", "components", "Topbar.tsx")).not.toMatch(/'\/sales-crm\/analytics'/);
    expect(read("shell", "frontend", "components", "Sidebar.tsx")).not.toMatch(/'\/sales-crm\/analytics'/);
    expect(read("shared", "shared", "constants", "constants.ts")).not.toMatch(/\/sales-crm\/analytics/);
    for (const gone of ["AnalyticsWorkspace.tsx", "SalesCrmAnalytics.tsx", "DashboardGrid.tsx", "ReportsView.tsx"]) expect(fs.existsSync(path.join(root, "analytics", "frontend", "components", gone))).toBe(false);
  });
});

describe("section tabs at narrow widths", () => {
  it("only allowed tabs render; the selected tab is scrolled into view; arrow keys, Home and End reach every tab", async () => {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) { scrolled.push(this.textContent ?? ""); };
    try {
      mockEntitlement = entitle(ROLES.MANAGER);
      mockParams = new URLSearchParams("section=revenue");
      renderPage();
      await screen.findByText("Pipeline Value");
      const nav = screen.getByRole("navigation", { name: "Report sections" });
      const tabs = within(nav).getAllByRole("button").filter((b) => !/sections$/.test(b.getAttribute("aria-label") ?? ""));
      expect(tabs.map((t) => t.textContent)).toEqual(["Dashboard", "Leads", "Activity", "Follow-up", "Requirements & Clients", "Data Health", "Revenue"]);
      expect(scrolled).toContain("Revenue");
      tabs[0].focus();
      await userEvent.keyboard("{End}");
      expect(document.activeElement).toBe(tabs[6]);
      await userEvent.keyboard("{ArrowLeft}");
      expect(document.activeElement).toBe(tabs[5]);
      await userEvent.keyboard("{Home}");
      expect(document.activeElement).toBe(tabs[0]);
      await userEvent.keyboard("{ArrowRight}");
      expect(document.activeElement).toBe(tabs[1]);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("a Team Lead never gets Data Health or Revenue tabs", async () => {
    renderPage();
    await screen.findByText("Total Leads");
    const nav = screen.getByRole("navigation", { name: "Report sections" });
    expect(within(nav).queryByRole("button", { name: "Data Health" })).toBeNull();
    expect(within(nav).queryByRole("button", { name: "Revenue" })).toBeNull();
  });
});

describe("Share", () => {
  const writeText = jest.fn();
  beforeEach(() => { Object.assign(navigator, { clipboard: { writeText } }); writeText.mockReset(); });

  it("copies a link to this view only: section, filters the viewer may choose, grouping and Company Analytics options", async () => {
    mockParams = new URLSearchParams("section=requirements-clients&personId=u2&businessUnitId=d-other&companyKey=acme&stage=Level 1&source=Web&period=week&groupBy=week&includeZero=1&companyMetric=requirements&leadId=x&token=secret");
    mockSection.mockResolvedValueOnce(envelope("requirements-clients", { kpis: { total: 0, addedInPeriod: 0, pending: 0, converted: 0, fulfilled: 0, cancelled: 0 }, byStatus: [], byClient: [], byOwner: [], trainerSelection: [], companies: [], clientActivity: [], clientPipeline: [], moneyIncluded: false }));
    writeText.mockResolvedValue(undefined);
    renderPage();
    await waitFor(() => expect(mockOptions).toHaveBeenCalled());
    await screen.findByText("Company Analytics");
    await userEvent.click(screen.getByRole("button", { name: /Share/ }));
    const url = new URL(writeText.mock.calls[0][0]);
    expect(url.pathname).toBe("/sales-crm/dashboard");
    expect(Object.fromEntries(url.searchParams)).toEqual({ section: "requirements-clients", personId: "u2", companyKey: "acme", stage: "Level 1", source: "Web", period: "week", groupBy: "week", includeZero: "1", companyMetric: "requirements" });
    expect(await screen.findByText(/Link copied/)).toHaveAttribute("role", "status");
  });

  it("a failed copy says so", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.click(screen.getByRole("button", { name: /Share/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be copied/);
  });
});

describe("drilldowns", () => {
  const reqData = (over: Record<string, unknown> = {}) => ({
    kpis: { total: 2, addedInPeriod: 1, pending: 1, converted: 1, fulfilled: 0, cancelled: 0 }, byStatus: [], byClient: [], byOwner: [{ personId: "u2", personName: "Mona", requirements: 2, pending: 1, converted: 1, fulfilled: 0 }], trainerSelection: [],
    companies: [{ companyKey: "acme", companyName: "Acme", leadCount: 3, requirementsCount: 2, informationCompleteness: 50 }, { companyKey: "zero co", companyName: "Zero Co", leadCount: 1, requirementsCount: 0, informationCompleteness: 10 }],
    clientActivity: [], clientPipeline: [], moneyIncluded: false, ...over,
  });

  it("company click applies the Company filter and keeps the section and other filters", async () => {
    mockParams = new URLSearchParams("section=requirements-clients&period=week&source=Web");
    mockSection.mockResolvedValueOnce(envelope("requirements-clients", reqData()));
    renderPage();
    const buttons = await screen.findAllByRole("button", { name: /Show only Acme/ });
    await userEvent.click(buttons[0]);
    const next = new URLSearchParams(push.mock.calls.at(-1)?.[0].split("?")[1]);
    expect(Object.fromEntries(next)).toMatchObject({ section: "requirements-clients", period: "week", source: "Web", companyKey: "acme" });
  });

  it("person click (requirements owner, stage-movement matrix) applies the Person filter and stays on the section", async () => {
    mockParams = new URLSearchParams("section=requirements-clients");
    mockSection.mockResolvedValueOnce(envelope("requirements-clients", reqData()));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Show only Mona" }));
    expect(push.mock.calls.at(-1)?.[0]).toMatch(/section=requirements-clients.*personId=u2|personId=u2.*section=requirements-clients/);
  });

  it("an employee gets plain names: no person or company drilldown controls", async () => {
    mockEntitlement = entitle(ROLES.EMPLOYEE);
    renderPage();
    await screen.findByText("Total Leads");
    expect(screen.queryByRole("button", { name: /^Show only/ })).toBeNull();
  });

  it("Company Analytics: zero-value companies hidden by default, the toggle and the measure live in the address, Reset clears them", async () => {
    mockParams = new URLSearchParams("section=requirements-clients");
    mockSection.mockResolvedValue(envelope("requirements-clients", reqData()));
    const { unmount } = renderPage();
    await screen.findByText("Company Analytics");
    const toggle = screen.getByRole("switch", { name: /Include companies with zero activity\/value/ });
    expect(toggle).not.toBeChecked();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Measure" }), "requirements");
    expect(push.mock.calls.at(-1)?.[0]).toContain("companyMetric=requirements");
    unmount();
    mockParams = new URLSearchParams("section=requirements-clients&companyMetric=requirements");
    renderPage();
    await screen.findByText("Company Analytics");
    expect(screen.queryByRole("button", { name: /Show only Zero Co: Requirements/ })).toBeNull();
    await userEvent.click(screen.getByRole("switch", { name: /Include companies with zero activity\/value/ }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("includeZero=1");
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    const reset = new URLSearchParams(push.mock.calls.at(-1)?.[0].split("?")[1]);
    expect(reset.get("includeZero")).toBeNull();
    expect(reset.get("companyMetric")).toBeNull();
  });

  it("money never reaches a Team Lead: no pipeline or revenue measure to choose", async () => {
    mockParams = new URLSearchParams("section=requirements-clients&companyMetric=revenue");
    mockSection.mockResolvedValue(envelope("requirements-clients", reqData()));
    renderPage();
    await screen.findByText("Company Analytics");
    const measure = screen.getByRole("combobox", { name: "Measure" });
    expect(within(measure).getAllByRole("option").map((o) => o.textContent)).toEqual(["Leads", "Requirements"]);
    expect(measure).toHaveValue("leads");
    expect(document.body.innerHTML).not.toMatch(/₹|Open pipeline|Won revenue/);
  });

  it("a manager can chart revenue; hidden amounts read Hidden", async () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=requirements-clients&companyMetric=revenue&includeZero=1");
    mockSection.mockResolvedValue(envelope("requirements-clients", reqData({ moneyIncluded: true, companies: [{ companyKey: "acme", companyName: "Acme", leadCount: 3, requirementsCount: 2, informationCompleteness: 50, pipelineValue: 900, revenueAdded: null }] })));
    renderPage();
    await screen.findByText("Company Analytics");
    expect(screen.getByRole("combobox", { name: "Measure" })).toHaveValue("revenue");
    expect(screen.getByRole("button", { name: /Show only Acme: Won revenue Hidden/ })).toBeInTheDocument();
  });

  it("Stage Movement cell (click or keyboard) opens the matching record list with exact lead links", async () => {
    mockParams = new URLSearchParams("section=leads&period=week");
    mockSection.mockResolvedValueOnce(envelope("leads", { kpis: { leadsAdded: 1, totalLeads: 1, activeLeads: 1, stageChanges: 3, conversionRate: 0 }, leadsAddedOverTime: [], pipelineSnapshot: [], progression: [], lifecycle: { totalMovements: 3, stages: [], transitions: [] }, sources: [], people: [], companies: [] }));
    mockDrill.mockResolvedValue({ kind: "stage-movement", total: 1, records: [{ id: "a1", leadId: "lead-1", company: "Acme", previousStage: "Level 1", newStage: "Level 2", actor: "Mona", changedAt: "2026-11-20T06:00:00.000Z" }], snapshotAt: "x", filters: {} });
    renderPage();
    const cell = await screen.findByRole("button", { name: /Level 1 to Level 2: 3 movements/ });
    cell.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Level 1 to Level 2" });
    expect(mockDrill).toHaveBeenCalledWith("stage-movement", { period: "week", previousStage: "Level 1", newStage: "Level 2" }, expect.anything());
    expect(await within(dialog).findByRole("link", { name: "Acme" })).toHaveAttribute("href", "/sales-crm/leads?leadId=lead-1");
    expect(within(dialog).getByText("Mona")).toBeInTheDocument();
  });

  it("Pending and Missed follow-up cards open their own lists", async () => {
    mockParams = new URLSearchParams("section=follow-up");
    mockSection.mockResolvedValue(envelope("follow-up", { kpis: { pending: 2, dueToday: 0, overdue: 0, missed: 1, completedOnTime: 0, completedLate: 0, onTimeRate: 0 }, followups: { onTime: 0, completedLate: 0, missed: 1, overdue: 0, pending: 2, onTimeRate: 0, timeline: [] }, people: [], overdueList: [], overdueTotal: 0 }));
    mockDrill.mockImplementation(async (kind: string) => ({ kind, total: 1, records: [{ id: "f1", leadId: "lead-2", company: "Globex", type: "Call", dueAt: "2026-11-20T06:00:00.000Z", status: kind === "followups-missed" ? "Missed" : "Pending", responsible: "Mona", daysOverdue: kind === "followups-missed" ? 3 : 0 }], snapshotAt: "x", filters: {} }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /^Pending: 2/ }));
    let dialog = await screen.findByRole("dialog", { name: "Pending follow-ups" });
    expect(await within(dialog).findByText("Pending")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getByRole("button", { name: /^Missed: 1/ }));
    dialog = await screen.findByRole("dialog", { name: "Missed follow-ups" });
    expect(await within(dialog).findByText("3")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Globex" })).toHaveAttribute("href", "/sales-crm/leads?leadId=lead-2");
    expect(mockDrill.mock.calls.map((c) => c[0])).toEqual(["followups-pending", "followups-missed"]);
  });

  it("Activity: High-score and Information Added open their lists; leaders apply the Person filter; empty leaders say so", async () => {
    mockParams = new URLSearchParams("section=activity");
    mockSection.mockResolvedValue(envelope("activity", { kpis: { calls: 2, connectedCalls: 1, otherCalls: 1, meetings: 0, engagements: 2, informationAdded: 4, stageChanges: 0, highScoreEngagements: 1 }, pattern: { granularity: "day", timeline: [] }, leaders: { calling: { personId: "u2", personName: "Mona", metric: "calls", value: 2 }, meetings: null }, people: [] }));
    mockDrill.mockImplementation(async (kind: string) => ({ kind, total: 1, records: kind === "high-score" ? [{ id: "l3", leadId: "l3", company: "Initech", stage: "Level 3", score: 90, owner: "Mona" }] : [{ id: "a1", leadId: "l1", company: "Acme", actor: "Mona", addedAt: "2026-11-20T06:00:00.000Z", fieldsAdded: 2, fields: ["industry", "website"] }], snapshotAt: "x", filters: {} }));
    renderPage();
    const leaders = await screen.findByRole("region", { name: "Activity leaders" });
    expect(within(leaders).getAllByText("No activity in this view yet").length).toBeGreaterThan(0);
    await userEvent.click(within(leaders).getByRole("button", { name: "Show only Mona" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("personId=u2");
    await userEvent.click(screen.getByRole("button", { name: /^High-score Engagements: 1/ }));
    let dialog = await screen.findByRole("dialog", { name: "High-score engagements" });
    expect(await within(dialog).findByText("90")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getByRole("button", { name: /^Information Added: 4/ }));
    dialog = await screen.findByRole("dialog", { name: "Information added" });
    expect(await within(dialog).findByText("industry, website")).toBeInTheDocument();
  });

  it("drilldowns use push, so the browser Back button returns to the same Dashboard view", async () => {
    mockParams = new URLSearchParams("section=requirements-clients&period=week");
    mockSection.mockResolvedValueOnce(envelope("requirements-clients", reqData()));
    renderPage();
    await userEvent.click((await screen.findAllByRole("button", { name: /Show only Acme/ }))[0]);
    expect(push).toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalledWith(expect.stringContaining("companyKey"), expect.anything());
  });
});
