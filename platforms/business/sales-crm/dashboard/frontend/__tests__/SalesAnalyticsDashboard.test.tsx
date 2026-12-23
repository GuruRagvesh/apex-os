import * as fs from "fs";
import * as path from "path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmDashboard, { AnalyticsSectionPage } from "../components/SalesCrmDashboard";
import AnalyticsCatalogue from "../components/AnalyticsCatalogue";
import { dashboardAccess } from "../lib/dashboard-access";
import { FILTER_KEYS, legacyAnalyticsTarget, parseFilters, parseVisualGroupings, resetFilters, resolveSection, shareUrl, withRangeChoice, writeDashboardParams, writeVisualGrouping } from "../lib/dashboard-url";
import { defaultCalendarRange } from "../components/DateRangePicker";
import { bucketLabels, defaultConversionPeople, shadeOf, visibleSlots } from "../components/LeadsFollowupCharts";
import { StageRateDialog, formatShare, participationShares } from "../components/ActivityCharts";
import { chooseOption, getSelect, optionLabels, querySelect, selectedLabel } from "@apex/shared-ui/testing/select-helpers";
// The type-to-search picker (SearchableSelect) takes the same <option> children and onChange(e.target.value) as a native select;
// it is rendered as one here so these tests keep asserting the options, values and change behaviour they always did.
jest.mock("@apex/shared-ui", () => {
  const { createElement } = jest.requireActual("react");
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const SearchableSelect = ({ className, triggerClassName, searchPlaceholder, value, ...props }: Record<string, unknown>) => createElement("select", { ...props, value: value ?? "" });
  return { ...jest.requireActual("@apex/shared-ui"), SearchableSelect };
});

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
  MANAGER: [...BASE, "dashboard.analytics.view", "dashboard.export", "dashboard.data_health.view", "dashboard.revenue.view", "deals.work", "deals.amount.view", "trainers.view"],
  ADMIN: [...BASE, "dashboard.analytics.view", "dashboard.export", "dashboard.data_health.view", "dashboard.revenue.view", "deals.work", "leads.import", "database.import", "trainers.view"],
};
ROLES.SUPER_ADMIN = ROLES.ADMIN;
const entitle = (actions: string[]) => ({ hasWorkspaceAccess: true, actions, scope: { level: "OWN", overridden: false } });

const employeeOverview = {
  kpis: { totalLeads: 17, activeLeads: 14, newLeads: 9, requirements: 6, overdueFollowups: 2, leadsWithNoTask: 3 },
  person: { id: "u1", isSelf: true },
  window: { from: "2026-11-01", to: "2026-11-25" },
  actionBoard: { timezone: "Asia/Kolkata", counts: { calls: 0, followups: 0, meetings: 0, requirements: 0 }, preview: { calls: [], followups: [], meetings: [], requirements: [] } },
  newLeadsOverTime: [{ key: "2026-10-26", label: "26 Oct – 01 Nov", count: 4 }],
  funnel: [{ groupName: "Level 2", stages: ["Level 2"], count: 4, meaning: "Qualified", color: "#3B82F6", isBottleneck: true }],
  stageTransitions: [{ previousStage: "Level 1", newStage: "Level 2", label: "Level 1 → Level 2", leads: 5 }],
};
const leads = {
  kpis: { ...employeeOverview.kpis, conversionRate: 41 },
  person: employeeOverview.person,
  window: employeeOverview.window,
  newLeadsWindow: employeeOverview.window,
  actionBoard: employeeOverview.actionBoard,
  newLeadsOverTime: employeeOverview.newLeadsOverTime,
  stageTransitions: employeeOverview.stageTransitions,
  pipelineSnapshot: [{ stage: "Level 2", leadCount: 4 }],
  lifecycle: { totalMovements: 3, stages: ["Level 1", "Level 2"], transitions: [] },
  companies: [{ companyKey: "acme", companyName: "Acme", leadCount: 4, owners: ["User One"], averageLeadScore: 72 }],
};
const followup = {
  kpis: { pending: 2, dueToday: 0, overdue: 0, missed: 1, completedOnTime: 0, completedLate: 0, onTimeRate: 0 },
  followups: { onTime: 0, completedLate: 0, missed: 1, overdue: 0, pending: 2, onTimeRate: 0, timeline: [] },
  activityPeople: [{ personId: "u2", personName: "Mona", calls: 1, connectedCalls: 1, otherCalls: 0, connectionRate: 100, meetings: 0, engagements: 1, informationAdded: 0, stageChanges: 0 }],
};
const revenue = {
  kpis: { pipelineValue: null, wonRevenue: 0, newBusinessPipeline: null, repeatRevenue: 0 },
  trend: [{ date: "2026-11-01", value: null, deals: 1 }],
  business: [], companies: [], people: [{ personId: "u2", personName: "Mona", pipelineOwned: null, revenueGenerated: 0 }],
};
const requirements = {
  kpis: { total: 5, addedInPeriod: 2, pending: 3, converted: 1, fulfilled: 0, cancelled: 0 },
  byStatus: [], byClient: [], byOwner: [], trainerSelection: [], companies: [], clientActivity: [], clientPipeline: [], moneyIncluded: false,
};
const WEEKS = [{ key: "2026-11-02", label: "02 Nov – 08 Nov" }, { key: "2026-11-09", label: "09 Nov – 15 Nov" }];
const CATEGORIES = [
  { key: "otherLead", label: "Other Lead Activity" }, { key: "call", label: "Calls" }, { key: "meeting", label: "Meetings" }, { key: "followup", label: "Follow-ups" },
  { key: "requirement", label: "Requirements" }, { key: "client", label: "Client Activity" }, { key: "informationAdded", label: "Information Added" }, { key: "stageChange", label: "Stage Changes" },
];
const summaryRow = { totalActivities: 9, leadActivities: 6, completedCalls: 2, meetingsHeld: 1, requirementActivities: 2, followupsCompleted: 1, informationFieldsAdded: 4, stageChanges: 3 };
const activity = {
  // The earlier figures Overview's cards read.
  kpis: { calls: 4, connectedCalls: 2, otherCalls: 2, meetings: 1, engagements: 5, informationAdded: 0, stageChanges: 3, highScoreEngagements: 0 },
  summary: summaryRow,
  granularity: "week", buckets: WEEKS, categories: CATEGORIES,
  sources: [{ key: "lead", label: "Lead work" }, { key: "followup", label: "Follow-up work" }, { key: "requirement", label: "Requirement work" }, { key: "client", label: "Client work" }],
  typeByPerson: [{ personId: "u2", personName: "Mona", counts: [1, 2, 1, 1, 2, 0, 1, 1], total: 9 }, { personId: "u3", personName: "Ravi", counts: [0, 0, 0, 0, 0, 0, 0, 0], total: 0 }],
  typeOverTime: [{ key: WEEKS[0].key, label: WEEKS[0].label, counts: [1, 2, 1, 1, 2, 0, 1, 1], total: 9 }, { key: WEEKS[1].key, label: WEEKS[1].label, counts: [0, 0, 0, 0, 0, 0, 0, 0], total: 0 }],
  stageChangeRate: [{ personId: "u2", personName: "Mona", numerator: 1, denominator: 4, rate: 25 }, { personId: "u3", personName: "Ravi", numerator: 0, denominator: 0, rate: 0 }],
  informationAddedRate: [{ personId: "u2", personName: "Mona", numerator: 1, denominator: 4, rate: 25, fieldsAdded: 4 }, { personId: "u3", personName: "Ravi", numerator: 0, denominator: 0, rate: 0, fieldsAdded: 0 }],
  callsMeetingsOverTime: [{ key: WEEKS[0].key, label: WEEKS[0].label, calls: 2, meetings: 1 }, { key: WEEKS[1].key, label: WEEKS[1].label, calls: 0, meetings: 0 }],
  workDistribution: [{ personId: "u2", personName: "Mona", total: 9, counts: [6, 1, 2, 0] }, { personId: "u3", personName: "Ravi", total: 0, counts: [0, 0, 0, 0] }],
  table: [{ personId: "u2", personName: "Mona", ...summaryRow }, { personId: "u3", personName: "Ravi", totalActivities: 0, leadActivities: 0, completedCalls: 0, meetingsHeld: 0, requirementActivities: 0, followupsCompleted: 0, informationFieldsAdded: 0, stageChanges: 0 }],
  achievements: { cards: achievementCards() },
};
/** The eight Overview achievement cards as the server sends them (2026-12-02). */
function achievementCards() {
  const base = (key: string, title: string, over: Record<string, unknown> = {}) => ({
    key, title, unit: "lead", status: "ok", leaders: [], definition: `${title} definition.`, formula: `${title} formula`, denominatorLabel: "leads worked", transition: null, notes: [], ...over,
  });
  const leader = (personId: string, personName: string, count: number, numerator: number, denominator: number, percent: number | null, extra: Record<string, unknown> = {}) => ({ personId, personName, count, numerator, denominator, percent, ...extra });
  return [
    base("leadGeneration", "Lead Generation Champion", { denominatorLabel: "leads created in scope", leaders: [leader("u2", "Mona", 10, 10, 40, 25)], laggards: [leader("u4", "Tara", 2, 2, 40, 5)] }),
    base("topCalling", "Top Calling Champion", { unit: "call", denominatorLabel: "scheduled calls due", notes: ["A logged call and a call follow-up marked Done are separate records."], leaders: [leader("u2", "Mona", 7, 3, 4, 75, { calls: { total: 7, completedFollowups: 3, scheduledDue: 4, scheduledCompleted: 3, unscheduled: 4 } })], laggards: [leader("u5", "Uma", 1, 1, 2, 50, { calls: { total: 1, completedFollowups: 1, scheduledDue: 2, scheduledCompleted: 1, unscheduled: 0 } }), leader("u6", "Veer", 1, 0, 0, null, { calls: { total: 1, completedFollowups: 0, scheduledDue: 0, scheduledCompleted: 0, unscheduled: 1 } })] }),
    base("meetingMaker", "Meeting Maker", { transition: "Any stage → Level 3", leaders: [leader("u2", "Mona", 3, 3, 4, 75), leader("u3", "Ravi", 3, 3, 12, 25)] }),
    base("meetingCompletion", "Meeting Completion Champion", { status: "none", transition: "Any stage → Level 4" }),
    base("topRequirement", "Top Requirement Champion", { transition: "Any stage → Level 4(A)", leaders: [leader("u3", "Ravi", 2, 2, 0, null)] }),
    base("trainingCompletion", "Training Completion Leader", { definition: "Based on leads moved into Level 4(B), indicating training confirmation.", transition: "Any stage → Level 4(B)", leaders: [leader("u2", "Mona", 1, 1, 4, 25)] }),
    base("leadClosure", "Lead Closure", { definition: "Distinct leads the person moved to Closed, from any stage.", transition: "Any stage → Closed", leaders: [leader("u2", "Mona", 4, 4, 8, 50)] }),
    base("repeatBusiness", "Repeat Business Leader", { status: "unavailable", reason: "The records behind this card could not be read for this period, so no leader is shown.", transition: "Level 6 → Level 4(A)" }),
  ];
}
const STAGES = ["Created", "Cold", "Level 0", "Level 0(A)", "Level 1", "Level 1(A)", "Level 2", "Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6", "Closed", "Invalid", "Hold"];
const visuals = {
  granularity: "week", buckets: WEEKS,
  leadsOverTime: [3, 0],
  leadsByPerson: [{ personId: "u2", personName: "Mona", leads: 4 }, { personId: "u3", personName: "Ravi", leads: 0 }],
  leadsByStage: STAGES.map((stage) => ({ stage, leads: stage === "Level 2" ? 3 : stage === "Cold" ? 1 : 0, percent: stage === "Level 2" ? 75 : stage === "Cold" ? 25 : 0 })),
  stageTotal: 4,
  followupsCreated: [{ personId: "u2", personName: "Mona", counts: [2, 0], total: 2 }, { personId: "u3", personName: "Ravi", counts: [0, 1], total: 1 }],
  followupsDue: [{ personId: "u2", personName: "Mona", counts: [5, 1], total: 6 }, { personId: "u3", personName: "Ravi", counts: [0, 0], total: 0 }],
  conversion: [{ personId: "u2", personName: "Mona", converted: [1, 0], worked: [4, 0], rate: [25, 0] }, { personId: "u3", personName: "Ravi", converted: [0, 0], worked: [0, 0], rate: [0, 0] }],
  leadsByDepartment: [{ departmentId: "d1", departmentName: "Sales & Delivery", leads: 3 }, { departmentId: "d2", departmentName: "Corporate Training", leads: 1 }],
  leadsOutsideSalesDepartments: 0,
};
const trainersData = { poolScope: "company", kpis: { empanelledTrainers: 12, readyAvailable: 5, assignedOnRole: 4, averageRating: 4.2 }, trainerSelection: [{ status: "SELECTED", label: "Selected", count: 3 }] };
const leadsFollowup = { leads, followup, visuals };
const payloadFor = (section: string): unknown =>
  ({ revenue, "follow-up": followup, "requirements-clients": requirements, dashboard: employeeOverview, "leads-followup": leadsFollowup, activity, trainers: trainersData } as Record<string, unknown>)[section] ?? leads;
const envelope = (section: string, data: unknown) => ({ section, snapshotAt: "2026-11-25T06:30:00.000Z", scopeLevel: "TEAM", range: { from: "2026-11-01", to: "2026-11-25", basis: "period", period: "month", month: null }, groupBy: "day", filters: {}, data });

const heroOf = () => screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement;
/**
 * Since 2026-12-07 the report sections live at /sales-crm/analytics/<section> and a report viewer's /sales-crm/dashboard is the
 * Team Dashboard. This harness opens the section the old `?section=` address names on its new page, so the section behaviour
 * below is still checked; an employee still gets their own Dashboard.
 */
function SectionHarness() {
  const access = dashboardAccess(mockEntitlement);
  if (!access.filters) return <SalesCrmDashboard />;
  return <AnalyticsSectionPage section={resolveSection(mockParams, access.sections)} />;
}
const renderPage = (ui = <SectionHarness />) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = new URLSearchParams("section=leads");
  mockEntitlement = entitle(ROLES.TEAM_LEAD);
  mockSection.mockImplementation(async (section: string) => envelope(section, payloadFor(section)));
  mockOptions.mockResolvedValue({ scopeLevel: "TEAM", departments: [{ id: "d1", name: "Sales" }], people: [{ id: "u2", name: "Mona", departmentId: "d1" }], companies: [{ key: "acme", name: "Acme" }], stages: ["Level 1"], sources: ["Web"], periods: ["month"] });
  mockLeads.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100 });
});

describe("role matrix in the page", () => {
  it("EMPLOYEE: the Meeting and Call buttons passed by the app replace Share in the Dashboard hero (19 Dec 2026)", async () => {
    mockEntitlement = entitle(ROLES.EMPLOYEE);
    renderPage(<SalesCrmDashboard heroActions={<button type="button">Meeting</button>} />);
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    const hero = heroOf();
    expect(within(hero).getByRole("button", { name: "Meeting" })).toBeInTheDocument();
    expect(within(hero).queryByRole("button", { name: /Share/ })).toBeNull();
  });

  it.each(["EMPLOYEE"])("%s: the Productivity Timeline passed by the app is drawn below the Dashboard reports (21 Dec 2026)", async (role) => {
    mockEntitlement = entitle(ROLES[role]);
    renderPage(<SalesCrmDashboard timeline={<div>Timeline here</div>} />);
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    const slot = await screen.findByRole("region", { name: "Productivity Timeline" });
    expect(within(slot).getByText("Timeline here")).toBeInTheDocument();
    expect(heroOf().contains(slot)).toBe(false);
  });

  const tabs = () => within(screen.queryByRole("navigation", { name: "Report sections" }) ?? document.createElement("div")).queryAllByRole("button").map((b) => b.textContent);
  it.each([
    ["EMPLOYEE", [], false],
    // A Sales Team Lead holds neither the Revenue action nor trainers.view; Manager and Admin hold both.
    ["TEAM_LEAD", ["Overview", "Leads & Follow-up", "Activity", "Requirements & Clients"], true],
    ["MANAGER", ["Overview", "Leads & Follow-up", "Activity", "Requirements & Clients", "Revenue", "Trainers"], true],
    ["ADMIN", ["Overview", "Leads & Follow-up", "Activity", "Requirements & Clients", "Revenue", "Trainers"], true],
    ["SUPER_ADMIN", ["Overview", "Leads & Follow-up", "Activity", "Requirements & Clients", "Revenue", "Trainers"], true],
  ])("%s: tabs, filter bar, and a hero without Refresh, Import, Export or Quick Add", async (role, expectedTabs, filters) => {
    mockEntitlement = entitle(ROLES[role]);
    renderPage();
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    expect(tabs()).toEqual(expectedTabs);
    for (const gone of ["Data Health", "Leads", "Follow-up"]) expect(tabs()).not.toContain(gone);
    expect(!!screen.queryByRole("region", { name: "Report filters" })).toBe(filters);
    const hero = heroOf();
    for (const gone of [/Refresh/, /Export/, /^Import$/, /Quick Add/]) expect(within(hero).queryByRole("button", { name: gone })).toBeNull();
    expect(within(hero).getByRole("button", { name: /Share/ })).toBeInTheDocument();
    // 2026-12-09: an employee's Dashboard greets them by full name ("Welcome back, <Name>"); a report page is titled with its section.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(role === "EMPLOYEE" ? "Welcome back, User One" : "Leads & Follow-up");
  });

  it.each(["TEAM_LEAD", "MANAGER", "ADMIN", "SUPER_ADMIN"])("%s: Overview is the default tab and Share comes right after the last tab", async (role) => {
    mockEntitlement = entitle(ROLES[role]);
    mockParams = new URLSearchParams();
    renderPage();
    expect(await screen.findByTestId("overview-summary")).toBeInTheDocument();
    // The section is the page address now (/sales-crm/analytics/overview): no ?section= is ever written.
    expect(replace.mock.calls.map((call) => String(call[0])).filter((url) => url.includes("section="))).toEqual([]);
    const nav = screen.getByRole("navigation", { name: "Report sections" });
    expect(within(nav).getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    // Share is the next element after the tab row, in the same container: never before or between tabs.
    expect(nav.nextElementSibling).toBe(screen.getByRole("button", { name: /Share/ }));
    expect(nav.parentElement).toContainElement(screen.getByRole("button", { name: /Share/ }));
  });

  it("an employee keeps the personal Dashboard: no tabs, no filters; its KPI cards sit inside the hero (2026-12-02)", async () => {
    mockEntitlement = entitle(ROLES.EMPLOYEE);
    mockParams = new URLSearchParams("section=dashboard");
    renderPage();
    await screen.findByText("Total Leads");
    expect(screen.queryByRole("navigation", { name: "Report sections" })).toBeNull();
    expect(screen.getByTestId("hero-kpis")).toContainElement(screen.getByRole("region", { name: "Dashboard headline figures" }));
    expect(within(heroOf()).getByText("Total Leads")).toBeInTheDocument();
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["dashboard"]);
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

  it("a refused or unknown section is never requested: the first allowed section loads", async () => {
    mockEntitlement = entitle(ROLES.TEAM_LEAD);
    mockParams = new URLSearchParams("section=revenue");
    renderPage();
    await screen.findByText("Total Leads");
    // A Team Lead asking for Revenue gets Overview instead: only the sections they may open are requested, never Revenue or Trainers.
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["leads-followup", "activity", "requirements-clients"]);
    expect(replace.mock.calls.map((call) => String(call[0])).filter((url) => url.includes("section="))).toEqual([]);
  });

  it("without workspace access nothing is requested and the access panel shows", () => {
    mockEntitlement = { hasWorkspaceAccess: false, actions: [], scope: { level: "OWN" } };
    renderPage();
    expect(screen.getByText("Dashboard is not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockSection).not.toHaveBeenCalled();
  });
});

describe("URL-backed sections and filters", () => {
  it("filters run Date range, Company / Lead, Department, Owner, Stage, Source; Department narrows Owner; Reset exists only for applied filters", async () => {
    mockOptions.mockResolvedValue({
      scopeLevel: "COMPANY",
      departments: [{ id: "d1", name: "Sales" }, { id: "d2", name: "Training" }],
      people: [
        { id: "u1", name: "User One", departmentId: "d1" },
        { id: "u2", name: "Mona", departmentId: "d1" },
        { id: "u3", name: "Ravi", departmentId: "d2" },
      ],
      companies: [], stages: [], sources: ["Web"], periods: ["month"],
    });
    renderPage();
    await screen.findByText("Total Leads");
    const bar = screen.getByRole("region", { name: "Report filters" });
    // Exact order of the controls in the bar: the Date range trigger first, then the five selects. No Reset by default.
    expect(Array.from(bar.querySelectorAll("label")).map((label) => label.firstChild?.textContent))
      .toEqual(["Date range", "Company / Lead", "Department", "Owner", "Stage", "Source"]);
    // Drop-down triggers are buttons too (aria-haspopup="listbox"); the only other button is the Date range trigger.
    expect(within(bar).getAllByRole("button").filter((button) => button.getAttribute("aria-haspopup") !== "listbox").map((button) => button.textContent)).toEqual([expect.stringMatching(/\d{4}/)]);
    // The five selects in order: shared drop-down triggers plus the (mocked, native) searchable ones.
    const selects = Array.from(bar.querySelectorAll<HTMLSelectElement | HTMLButtonElement>('select, button[aria-haspopup="listbox"]'));
    expect(selects.map((select) => select.labels?.[0]?.firstChild?.textContent)).toEqual(["Company / Lead", "Department", "Owner", "Stage", "Source"]);
    expect(within(bar).getByRole("combobox", { name: "Owner" })).toBeInTheDocument();
    expect(within(bar).queryByRole("combobox", { name: "Person" })).toBeNull();
    expect(querySelect(/^Person/, bar)).toBeNull();
    expect(within(bar).queryByText(/Person/)).toBeNull();
    expect(within(bar).queryByRole("button", { name: "Reset" })).toBeNull();
    await waitFor(() => expect(getSelect("Department", bar)).not.toBeDisabled());
    chooseOption(getSelect("Department", bar), "Sales");
    expect(push.mock.calls.at(-1)?.[0]).toContain("departmentId=d1");
  });

  it("Department limits Owner to that department and clears an Owner from another department", async () => {
    mockOptions.mockResolvedValue({
      scopeLevel: "COMPANY",
      departments: [{ id: "d1", name: "Sales" }, { id: "d2", name: "Training" }],
      people: [{ id: "u2", name: "Mona", departmentId: "d1" }, { id: "u3", name: "Ravi", departmentId: "d2" }],
      companies: [], stages: [], sources: [], periods: ["month"],
    });
    mockParams = new URLSearchParams("section=follow-up&departmentId=d2");
    renderPage();
    const owner = await screen.findByRole("combobox", { name: "Owner" });
    await waitFor(() => expect(owner).not.toBeDisabled());
    expect(within(owner).getAllByRole("option").map((o) => o.textContent)).toEqual(["All owners in this department", "Ravi"]);
    cleanup();
    mockParams = new URLSearchParams("section=follow-up&personId=u2");
    renderPage();
    const department = await waitFor(() => getSelect("Department"));
    await waitFor(() => expect(department).not.toBeDisabled());
    chooseOption(department, "Training");
    const next = new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]);
    expect(next.get("departmentId")).toBe("d2");
    expect(next.get("personId")).toBeNull();
  });

  it("Reset: absent by default (the page's default dates do not count), shown after a filter, gone again once filters are cleared", async () => {
    mockParams = new URLSearchParams(`section=leads&ranges=${defaultCalendarRange()}`);
    const first = renderPage();
    await screen.findByText("Total Leads");
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    first.unmount();

    for (const applied of ["source=Web", "companyKey=acme", "departmentId=d1", "personId=u2", "stage=Level%201", "ranges=2026-04-01:2026-04-30"]) {
      mockParams = new URLSearchParams(`section=leads&${applied}`);
      const view = renderPage();
      expect(await screen.findByRole("button", { name: "Reset" })).toBeEnabled();
      view.unmount();
    }

    mockParams = new URLSearchParams("section=leads&source=Web&groupBy=week");
    const withFilter = renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Reset" }));
    const target = new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]);
    expect(Object.fromEntries(target)).toEqual({ section: "leads", groupBy: "week" });
    withFilter.unmount();
    mockParams = target;
    renderPage();
    await screen.findByText("Total Leads");
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    // The cleared view asks the server again with only the default dates (the same targeted section query, no other refetch).
    expect(mockSection).toHaveBeenLastCalledWith("leads-followup", { ranges: defaultCalendarRange(), groupBy: "week" }, expect.anything());
  });

  it("a legacy Data Health address does not crash: it opens Overview", async () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=data-health&source=Web");
    renderPage();
    expect(await screen.findByTestId("overview-summary")).toBeInTheDocument();
    expect(mockSection.mock.calls.map((call) => call[0])).not.toContain("data-health");
    expect(replace.mock.calls.map((call) => String(call[0])).filter((url) => url.includes("section="))).toEqual([]);
    expect(screen.queryByText("Data Health")).toBeNull();
  });

  it("back / forward: the tab and filters follow the address (direct links render that view)", async () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=revenue&source=Web");
    const { rerender } = renderPage();
    expect(await screen.findByText("Pipeline Value")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revenue" })).toHaveAttribute("aria-current", "page");
    // Going back changes only the address; the page follows it.
    mockParams = new URLSearchParams("section=activity");
    rerender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><SectionHarness /></QueryClientProvider>);
    expect(await screen.findByRole("region", { name: "Activity headline figures" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activity" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    // Tabs and filters use push (a history entry each), never replace, so Back returns to the previous view.
    await userEvent.click(screen.getByRole("button", { name: "Leads & Follow-up" }));
    expect(push).toHaveBeenLastCalledWith("/sales-crm/analytics/leads-followup", { scroll: false });
  });

  it.each(["leads", "follow-up"])("a legacy section=%s address opens Leads & Follow-up and moves there, keeping its filters", async (legacy) => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams(`section=${legacy}&source=Web`);
    renderPage();
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    expect(screen.getByText("Completed On Time")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leads & Follow-up" })).toHaveAttribute("aria-current", "page");
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["leads-followup"]);
    // The old Dashboard address itself moves to the Analytics page, keeping its filters.
    cleanup();
    replace.mockClear();
    renderPage(<SalesCrmDashboard />);
    expect(replace).toHaveBeenLastCalledWith("/sales-crm/analytics/leads-followup?source=Web");
  });

  it("choosing a tab and a filter writes the address; filters reach the server as sent", async () => {
    mockParams = new URLSearchParams("section=leads&personId=u2&period=week");
    renderPage();
    await screen.findByText("Total Leads");
    expect(mockSection).toHaveBeenCalledWith("leads-followup", { personId: "u2", period: "week" }, expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Activity" }));
    expect(push).toHaveBeenLastCalledWith("/sales-crm/analytics/activity?personId=u2&period=week", { scroll: false });
    await waitFor(() => expect(getSelect("Source")).not.toBeDisabled());
    chooseOption(getSelect("Source"), "Web");
    expect(push.mock.calls.at(-1)?.[0]).toContain("source=Web");
  });

  it("Leads: Owner defaults to the signed-in user with no 'All owners'; another owner can be chosen", async () => {
    mockOptions.mockResolvedValue({ scopeLevel: "TEAM", departments: [{ id: "d1", name: "Sales" }], people: [{ id: "u1", name: "User One", departmentId: "d1" }, { id: "u2", name: "Mona", departmentId: "d1" }], companies: [], stages: [], sources: [], periods: ["month"] });
    renderPage();
    await screen.findByText("Total Leads");
    const person = screen.getByRole("combobox", { name: "Owner" });
    await waitFor(() => expect(person).not.toBeDisabled());
    expect(person).toHaveValue("u1");
    expect(within(person).getAllByRole("option").map((o) => o.textContent)).toEqual(["You (User One)", "Mona"]);
    expect(within(person).queryByRole("option", { name: /All owners/ })).toBeNull();
    // By default no Person filter is sent, so the report resolves the signed-in person server-side.
    expect(mockSection.mock.calls[0][1]).not.toHaveProperty("personId");
    await userEvent.selectOptions(person, "u2");
    expect(push.mock.calls.at(-1)?.[0]).toContain("personId=u2");
  });

  it("Leads: choosing yourself again clears the Owner filter instead of sending your id", async () => {
    mockParams = new URLSearchParams("section=leads&personId=u2");
    renderPage();
    await screen.findByText("Total Leads");
    const person = screen.getByRole("combobox", { name: "Owner" });
    await waitFor(() => expect(person).not.toBeDisabled());
    expect(person).toHaveValue("u2");
    await userEvent.selectOptions(person, "u1");
    expect(push.mock.calls.at(-1)?.[0]).not.toContain("personId");
  });

  it.each(["MANAGER", "ADMIN", "SUPER_ADMIN"])("%s: the Leads Owner selector starts on the signed-in user", async (role) => {
    mockEntitlement = entitle(ROLES[role]);
    renderPage();
    await screen.findByText("Total Leads");
    const person = screen.getByRole("combobox", { name: "Owner" });
    expect(person).toHaveValue("u1");
    expect(within(person).queryByRole("option", { name: /All owners/ })).toBeNull();
  });

  it("Requirements keeps 'All owners in your view'", async () => {
    mockParams = new URLSearchParams("section=requirements-clients");
    mockSection.mockResolvedValueOnce(envelope("requirements-clients", { kpis: { total: 0, addedInPeriod: 0, pending: 0, converted: 0, fulfilled: 0, cancelled: 0 }, byStatus: [], byClient: [], byOwner: [], trainerSelection: [], companies: [], clientActivity: [], clientPipeline: [], moneyIncluded: false }));
    renderPage();
    await screen.findByText("Company Analytics");
    expect(within(screen.getByRole("combobox", { name: "Owner" })).getByRole("option", { name: "All owners in your view" })).toBeInTheDocument();
  });

  it("Reset removes only the Dashboard filter keys", async () => {
    mockParams = new URLSearchParams("section=leads&personId=u2&source=Web&groupBy=week&other=keep");
    mockSection.mockResolvedValueOnce(envelope("leads-followup", leadsFollowup));
    renderPage();
    await screen.findByText("Completed On Time");
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    const target = new URLSearchParams(push.mock.calls.at(-1)?.[0].split("?")[1]);
    expect(Object.fromEntries(target)).toEqual({ section: "leads", groupBy: "week", other: "keep" });
  });

  it("a custom range with From later than To cannot be applied", async () => {
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.click(screen.getByLabelText("Date range"));
    await userEvent.type(screen.getByLabelText("From"), "2026-11-20");
    await userEvent.type(screen.getByLabelText("To"), "2026-11-10");
    expect(screen.getByRole("button", { name: "Use dates" })).toBeDisabled();
    expect(push.mock.calls.some((call) => String(call[0]).includes("ranges=2026-11-20"))).toBe(false);
  });

  it("Ctrl-select keeps separate months and Apply writes both ranges without the gap", async () => {
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.click(screen.getByLabelText("Date range"));
    await userEvent.click(screen.getByRole("button", { name: "Apr" }));
    fireEvent.click(screen.getByRole("button", { name: "Jun" }), { ctrlKey: true });
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    const target = new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]);
    expect(target.get("ranges")).toBe("2026-04-01:2026-04-30,2026-06-01:2026-06-30");
  });

  it("selects complete Monday-to-Sunday weeks even when they cross a month boundary", async () => {
    renderPage();
    await screen.findByText("Total Leads");
    await userEvent.click(screen.getByLabelText("Date range"));
    await userEvent.click(screen.getByRole("button", { name: "Choose weeks in Apr" }));
    await userEvent.click(screen.getByRole("button", { name: /W1.*30 Mar.*5 Apr/ }));
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    const target = new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]);
    expect(target.get("ranges")).toBe("2026-03-30:2026-04-05");
  });

  it("helpers: section fallback, well-formed filters only, precedence of one range choice, legacy redirect", () => {
    expect(resolveSection(new URLSearchParams("section=revenue"), ["dashboard", "leads"])).toBe("dashboard");
    expect(parseFilters(new URLSearchParams("personId=u2&period=nope&from=2026-11-10&to=2026-11-01&month=2026-13"), true)).toEqual({ personId: "u2" });
    expect(parseFilters(new URLSearchParams("personId=u2"), false)).toEqual({});
    expect(withRangeChoice({ period: "week", month: "2026-01" }, { from: "2026-11-01", to: "2026-11-02" })).toEqual({ from: "2026-11-01", to: "2026-11-02" });
    expect(Object.fromEntries(resetFilters(writeDashboardParams(new URLSearchParams("x=1"), { section: "leads", filters: { stage: "Level 1" }, groupBy: "month" })))).toEqual({ x: "1", section: "leads", groupBy: "month" });
    expect(FILTER_KEYS).not.toContain("section");
    const manager = dashboardAccess(entitle(ROLES.MANAGER));
    expect(legacyAnalyticsTarget(new URLSearchParams("view=managers&from=2026-11-01&to=2026-11-10"))).toBe("/sales-crm/analytics/leads-followup?from=2026-11-01&to=2026-11-10");
    expect(legacyAnalyticsTarget(new URLSearchParams("view=lifecycle&from=bad"))).toBe("/sales-crm/analytics/leads-followup");
    expect(legacyAnalyticsTarget(new URLSearchParams(""))).toBeNull();
    // Retired tab keys map to their replacement; one with none falls back to the first allowed tab.
    expect(resolveSection(new URLSearchParams("section=leads"), manager.sections)).toBe("leads-followup");
    expect(resolveSection(new URLSearchParams("section=follow-up"), manager.sections)).toBe("leads-followup");
    expect(resolveSection(new URLSearchParams("section=data-health"), manager.sections)).toBe("overview");
    expect(manager.sections).toEqual(["overview", "leads-followup", "activity", "requirements-clients", "revenue", "trainers"]);
    expect(dashboardAccess(entitle(ROLES.TEAM_LEAD)).sections).toEqual(["overview", "leads-followup", "activity", "requirements-clients"]);
    expect(dashboardAccess(entitle(ROLES.EMPLOYEE)).sections).toEqual(["dashboard"]);
  });
});

describe("states", () => {
  it("loading first, then the section", async () => {
    renderPage();
    expect(screen.getByText("Loading Leads & Follow-up…")).toBeInTheDocument();
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    expect(screen.getByText(/Data as of/)).toBeInTheDocument();
  });
  it("an error offers Try again", async () => {
    mockSection.mockRejectedValueOnce({ status: 500, message: "Boom" });
    renderPage();
    expect(await screen.findByText("This report could not be loaded")).toBeInTheDocument();
  });
  it("an old Leads payload after hot reload shows a recoverable error instead of crashing", async () => {
    mockSection.mockResolvedValueOnce(envelope("leads-followup", { leads: { kpis: { totalLeads: 1 }, pipelineSnapshot: [], lifecycle: {}, companies: [] }, followup }));
    renderPage();
    expect(await screen.findByText("This report could not be loaded")).toBeInTheDocument();
    expect(screen.getByText(/outdated Leads report/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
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
    // Overdue and Missed open the exact follow-up records in place; plain cards stay plain.
    expect(screen.getByText("Overdue").closest("button")).toHaveAttribute("data-kpi", "overdue");
    expect(screen.getByText("Missed").closest("button")).toHaveAttribute("data-kpi", "missed");
    expect(screen.getByText("Leads with No Task").closest("a")).toBeNull();
    expect(screen.getByText("Due Today").closest("a, button")).toBeNull();
    // Requirements is not one of this tab's cards (it is on Requirements & Clients), so there is no Requirements card link here.
    expect(screen.queryByText("Requirements")).toBeNull();
  });

  it("Requirements & Clients keeps its Requirements card link", async () => {
    mockParams = new URLSearchParams("section=requirements-clients");
    renderPage();
    await screen.findByText("Company Analytics");
    expect(within(screen.getByTestId("hero-kpis")).getByText("Requirements").closest("a")).toHaveAttribute("href", "/sales-crm/requirements-sourcing");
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

  it("the Activity tab no longer draws the Activity by person table; an information-added bar still narrows the view", async () => {
    mockParams = new URLSearchParams("section=activity");
    renderPage();
    await screen.findByRole("region", { name: "Activity headline figures" });
    expect(screen.queryByRole("heading", { name: "Activity by person" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Activity by person" })).toBeNull();
    await userEvent.click(within(screen.getByRole("list", { name: "Information-added rate by person" })).getByRole("button", { name: /^Show only Mona/ }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("personId=u2");
    expect(screen.queryByText("Follow-up performance by person")).toBeNull();
  });

  it("the Leads & Follow-up tab carries no Activity by person and no Stage Changes by Person", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    await screen.findByText("Completed On Time");
    expect(screen.queryByRole("heading", { name: "Activity by person" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Stage Changes by Person" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show only Mona" })).toBeNull();
  });
});

describe("Overview (report viewers)", () => {
  const overview = async (role: string, query = "section=overview&source=Web") => {
    mockEntitlement = entitle(ROLES[role]);
    mockParams = new URLSearchParams(query);
    const view = renderPage();
    const summary = await screen.findByTestId("overview-summary");
    return { summary, view };
  };
  const ORDER = ["Total Leads", "Total Calls", "Total Meetings", "Total Engagements", "Total Requirements", "Total Empanelled Trainers", "Won Revenue", "Total Overdue"];
  const cardsOf = (summary: HTMLElement) => Array.from(summary.querySelectorAll("[data-kpi]")) as HTMLElement[];
  const valueOf = (summary: HTMLElement, key: string) => summary.querySelector(`[data-kpi="${key}"] strong`)?.textContent;

  it("shows exactly eight plain cards, in order, in one eight-column strip inside the hero; values from the sections that calculate them", async () => {
    const { summary } = await overview("MANAGER");
    await waitFor(() => expect(valueOf(summary, "empanelledTrainers")).toBe("12"));
    const cards = cardsOf(summary);
    expect(cards.map((card) => card.firstChild?.textContent)).toEqual(ORDER);
    const keys = cards.map((card) => card.getAttribute("data-kpi"));
    expect(keys).toEqual(["totalLeads", "calls", "meetings", "engagements", "requirements", "empanelledTrainers", "wonRevenue", "overdue"]);
    expect(new Set(keys).size).toBe(8);
    expect(within(summary).getByRole("region", { name: "Overview headline figures" }).className).toMatch(/kpisEight/);
    expect(heroOf()).toContainElement(summary);
    expect(screen.getByTestId("hero-kpis")).toContainElement(summary);
    // The existing calculations: Leads total, Activity calls / meetings / engagements, Requirements total, Trainers pool, Revenue won, Follow-up overdue.
    expect(valueOf(summary, "totalLeads")).toBe("17");
    expect(valueOf(summary, "calls")).toBe("4");
    expect(valueOf(summary, "meetings")).toBe("1");
    expect(valueOf(summary, "engagements")).toBe("5");
    expect(valueOf(summary, "requirements")).toBe("5");
    expect(valueOf(summary, "wonRevenue")).toMatch(/₹\s?0/);
    expect(valueOf(summary, "overdue")).toBe("0");
    // One request per section, shared with the tabs, all with the active filters: never one per card.
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["leads-followup", "activity", "requirements-clients", "revenue", "trainers"]);
    for (const call of mockSection.mock.calls) expect(call[1]).toEqual({ source: "Web", ranges: defaultCalendarRange() });
  });

  it("has no grouped panels, no Open buttons, no charts or tables, and the cards are not links or buttons", async () => {
    const { summary } = await overview("ADMIN");
    await waitFor(() => expect(valueOf(summary, "totalLeads")).toBe("17"));
    expect(within(summary).queryAllByRole("heading")).toEqual([]);
    for (const heading of ["Leads & Follow-up summary", "Activity summary", "Requirements & Clients summary", "Revenue summary", "Trainers summary"]) expect(screen.queryByRole("region", { name: heading })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Open/ })).toBeNull();
    // The KPI strip has no buttons; the achievement cards below it are buttons only to open their details.
    expect(within(within(summary).getByRole("region", { name: "Overview headline figures" })).queryAllByRole("button")).toEqual([]);
    expect(within(summary).queryAllByRole("link")).toEqual([]);
    for (const card of cardsOf(summary)) {
      expect(card.tagName).toBe("DIV");
      expect(card.closest("a, button")).toBeNull();
    }
    // Nothing else is drawn for Overview: no report blocks, charts or tables below the hero.
    expect(document.querySelectorAll("main h3, main table").length).toBe(0);
    // Clicking a card changes nothing: no section change, no address change, no record list.
    push.mockClear(); replace.mockClear();
    await userEvent.click(cardsOf(summary)[0]);
    await userEvent.click(cardsOf(summary)[7]);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(mockDrill).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  });

  it("the detailed tabs stay available and open from Overview", async () => {
    await overview("SUPER_ADMIN");
    const nav = screen.getByRole("navigation", { name: "Report sections" });
    expect(within(nav).getAllByRole("button").filter((b) => !/sections$/.test(b.getAttribute("aria-label") ?? "")).map((b) => b.textContent)).toEqual(["Overview", "Leads & Follow-up", "Activity", "Requirements & Clients", "Revenue", "Trainers"]);
    await userEvent.click(within(nav).getByRole("button", { name: "Activity" }));
    expect(push).toHaveBeenLastCalledWith(expect.stringMatching(new RegExp("^/sales-crm/analytics/activity([?]|$)")), { scroll: false });
  });

  it("a filter change asks every source again with the new filter and updates the figures", async () => {
    const { summary, view } = await overview("MANAGER", "section=overview");
    await waitFor(() => expect(valueOf(summary, "calls")).toBe("4"));
    mockSection.mockImplementation(async (section: string) => envelope(section, section === "activity" ? { ...activity, kpis: { ...activity.kpis, calls: 9 } } : payloadFor(section)));
    mockParams = new URLSearchParams("section=overview&stage=Level 1");
    view.rerender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><SectionHarness /></QueryClientProvider>);
    await waitFor(() => expect(valueOf(screen.getByTestId("overview-summary"), "calls")).toBe("9"));
    expect(mockSection).toHaveBeenCalledWith("activity", { stage: "Level 1", ranges: defaultCalendarRange() }, expect.anything());
  });

  it("a Team Lead never requests Revenue or Trainers; those two cards say they are not part of the access", async () => {
    const { summary } = await overview("TEAM_LEAD");
    await waitFor(() => expect(valueOf(summary, "requirements")).toBe("5"));
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["leads-followup", "activity", "requirements-clients"]);
    expect(cardsOf(summary)).toHaveLength(8);
    for (const key of ["wonRevenue", "empanelledTrainers"]) {
      expect(valueOf(summary, key)).toBe("—");
      expect(summary.querySelector(`[data-kpi="${key}"]`)).toHaveTextContent("Not part of your access");
    }
    expect(document.body.innerHTML).not.toMatch(/₹/);
  });

  it("loading is safe, and a failed source marks only its own cards and offers one Retry", async () => {
    let failActivity = true;
    mockSection.mockImplementation(async (section: string) => {
      if (section === "activity" && failActivity) throw { status: 500, message: "Boom" };
      return envelope(section, payloadFor(section));
    });
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=overview");
    renderPage();
    const summary = await screen.findByTestId("overview-summary");
    // Before data arrives every card is present with a neutral placeholder, never a wrong number.
    expect(cardsOf(summary)).toHaveLength(8);
    await waitFor(() => expect(within(summary).getByRole("alert")).toHaveTextContent("Some figures could not be loaded."));
    for (const key of ["calls", "meetings", "engagements"]) expect(summary.querySelector(`[data-kpi="${key}"]`)).toHaveTextContent("Could not be loaded");
    expect(valueOf(summary, "totalLeads")).toBe("17");
    failActivity = false;
    await userEvent.click(within(summary).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(valueOf(summary, "calls")).toBe("4"));
  });
});

describe("Overview achievements (2026-12-02)", () => {
  const TITLES = ["Lead Generation Champion", "Top Calling Champion", "Meeting Maker", "Meeting Completion Champion", "Top Requirement Champion", "Training Completion Leader", "Lead Closure", "Repeat Business Leader"];
  const open = async (role = "MANAGER") => {
    mockEntitlement = entitle(ROLES[role]);
    mockParams = new URLSearchParams("section=overview");
    renderPage();
    const grid = await screen.findByTestId("overview-achievements");
    await waitFor(() => expect(within(grid).getByTestId("achievement-leadGeneration")).toHaveAttribute("data-status", "ok"));
    return grid;
  };
  const cardEl = (key: string) => screen.getByTestId(`achievement-${key}`);
  const buttonOf = (key: string) => within(cardEl(key)).getByRole("button");
  const titlesOf = (grid: HTMLElement) => Array.from(grid.querySelectorAll("[data-testid^='achievement-']")).filter((el) => !/-(details|laggard)$/.test(el.getAttribute("data-testid") ?? "")).map((el) => el.querySelector("span span:last-child")?.textContent);

  it("eight cards in the approved order, below the KPI strip inside the same hero, from the Activity payload (no extra request)", async () => {
    const grid = await open();
    expect(titlesOf(grid)).toEqual(TITLES);
    const summary = screen.getByTestId("overview-summary");
    const strip = within(summary).getByRole("region", { name: "Overview headline figures" });
    expect(summary).toContainElement(grid);
    expect(heroOf()).toContainElement(grid);
    expect(strip.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(grid.className).toMatch(/achGrid/);
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["leads-followup", "activity", "requirements-clients", "revenue", "trainers"]);
    // The KPI cards are unchanged.
    expect(summary.querySelectorAll("[data-kpi]")).toHaveLength(8);
  });

  it("a card shows only its title, the leader and \"count · percentage\": no formula or paragraph", async () => {
    await open();
    const lead = buttonOf("leadGeneration");
    expect(lead).toHaveTextContent("Lead Generation Champion");
    expect(lead).toHaveTextContent("Mona");
    expect(lead).toHaveTextContent("10 leads · 25%");
    expect(buttonOf("topCalling")).toHaveTextContent("7 calls · 75%");
    for (const key of ["leadGeneration", "topCalling", "meetingMaker", "leadClosure"]) {
      expect(buttonOf(key).textContent).not.toMatch(/formula|definition|÷/i);
      expect(cardEl(key).querySelector("p")).toBeNull();
    }
  });

  it("joint leaders are all shown, each with their own percentage", async () => {
    await open();
    const maker = buttonOf("meetingMaker");
    expect(maker).toHaveTextContent("Mona");
    expect(maker).toHaveTextContent("Ravi");
    expect(maker).toHaveTextContent("3 leads · 75%");
    expect(maker).toHaveTextContent("3 leads · 25%");
  });

  it("versus (2026-12-02): the lagging person sits beside the leader with name and \"count · percentage\"; a tie shows one name and +N, every name in the details", async () => {
    await open();
    const lagging = screen.getByTestId("achievement-leadGeneration-laggard");
    expect(lagging).toHaveTextContent("Tara");
    expect(lagging).toHaveTextContent("2 leads · 5%");
    expect(buttonOf("leadGeneration")).toHaveTextContent(/vs/);
    const calls = screen.getByTestId("achievement-topCalling-laggard");
    expect(calls).toHaveTextContent("Uma+1");
    expect(calls).toHaveTextContent("1 call · 50%");
    expect(calls).not.toHaveTextContent("Veer");
    await userEvent.hover(cardEl("topCalling"));
    const lagDetails = within(screen.getByTestId("achievement-topCalling-details")).getAllByTestId("achievement-topCalling-laggard-detail");
    expect(lagDetails.map((el) => el.querySelector("p")?.textContent)).toEqual(["Uma", "Veer"]);
    expect(screen.getByTestId("achievement-topCalling-details")).toHaveTextContent("2 people tied on the lowest count");
    for (const key of ["meetingCompletion", "trainingCompletion", "leadClosure", "repeatBusiness"]) expect(screen.queryByTestId(`achievement-${key}-laggard`)).toBeNull();
  });

  it("no achiever, zero denominator and unavailable states", async () => {
    await open();
    expect(buttonOf("meetingCompletion")).toHaveTextContent("No achievement in this period");
    expect(buttonOf("topRequirement")).toHaveTextContent("2 leads · —");
    await userEvent.click(buttonOf("topRequirement"));
    expect(screen.getByTestId("achievement-topRequirement-details")).toHaveTextContent("No eligible denominator");
    expect(buttonOf("repeatBusiness")).toHaveTextContent("Unavailable");
    await userEvent.click(buttonOf("repeatBusiness"));
    expect(screen.getByTestId("achievement-repeatBusiness-details")).toHaveTextContent("could not be read for this period");
  });

  it("details: definition, count, denominator, formula, stage transition; the Lead Generation, Level 4(B) and calls wording", async () => {
    await open();
    await userEvent.click(buttonOf("leadGeneration"));
    const lead = screen.getByTestId("achievement-leadGeneration-details");
    expect(lead).toHaveTextContent("Created 10 of 40 leads within the selected scope and period.");
    expect(lead).toHaveTextContent("Lead Generation Champion formula");
    expect(lead).toHaveTextContent("Denominator (leads created in scope)40");
    await userEvent.click(buttonOf("trainingCompletion"));
    const training = screen.getByTestId("achievement-trainingCompletion-details");
    expect(training).toHaveTextContent("Based on leads moved into Level 4(B), indicating training confirmation.");
    expect(training).toHaveTextContent("Stage transition: Any stage → Level 4(B)");
    await userEvent.click(buttonOf("topCalling"));
    const calls = screen.getByTestId("achievement-topCalling-details");
    for (const text of ["Total completed calls7", "Completed scheduled calls3", "Scheduled calls due4", "Additional unscheduled calls4", "Scheduled-call completion75%"]) expect(calls).toHaveTextContent(text);
  });

  it("Lead Closure is neutral: no trophy, a neutral style, no celebration wording; the revenue disclaimer is in the details", async () => {
    await open();
    const closure = cardEl("leadClosure");
    expect(closure.querySelector("svg")).toBeNull();
    expect(closure.className).toMatch(/achNeutral/);
    expect(cardEl("leadGeneration").querySelector("svg")).not.toBeNull();
    expect(closure.textContent).not.toMatch(/champion|congrat|well done|🎉|🏆/i);
    await userEvent.click(buttonOf("leadClosure"));
    const details = screen.getByTestId("achievement-leadClosure-details");
    expect(details).toHaveTextContent("4 of 8 leads worked were moved to Closed. Closure does not imply won revenue.");
    expect(details.textContent).not.toMatch(/congrat|well done|🎉/i);
  });

  it("details open on hover and close on leave; open on keyboard focus and close on Escape; a tap pins them until a second tap or a tap elsewhere", async () => {
    await open();
    const button = buttonOf("meetingMaker");
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.hover(cardEl("meetingMaker"));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Meeting Maker");
    expect(button).toHaveAttribute("aria-describedby", screen.getByRole("tooltip").id);
    await userEvent.unhover(cardEl("meetingMaker"));
    expect(screen.queryByRole("tooltip")).toBeNull();

    // Keyboard: Tab focus opens, Escape closes.
    button.blur();
    act(() => { buttonOf("leadGeneration").focus(); });
    await userEvent.tab();
    expect(document.activeElement).toBe(buttonOf("topCalling"));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Top Calling Champion");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();

    // Tap: pinned open (leaving does not close it), a second tap closes, a tap elsewhere closes.
    fireEvent.click(buttonOf("leadClosure"));
    expect(buttonOf("leadClosure")).toHaveAttribute("aria-expanded", "true");
    fireEvent.pointerLeave(cardEl("leadClosure"));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Lead Closure");
    fireEvent.click(buttonOf("leadClosure"));
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(buttonOf("leadClosure"));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("an older payload without achievements keeps the KPIs and marks every card unavailable; a failed Activity load says so", async () => {
    mockSection.mockImplementation(async (section: string) => envelope(section, section === "activity" ? { ...activity, achievements: undefined } : payloadFor(section)));
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=overview");
    const view = renderPage();
    const grid = await screen.findByTestId("overview-achievements");
    await waitFor(() => expect(within(grid).getByTestId("achievement-leadGeneration")).toHaveAttribute("data-status", "unavailable"));
    expect(titlesOf(grid)).toEqual(TITLES);
    expect(within(grid).getAllByText("Unavailable")).toHaveLength(8);
    view.unmount();

    mockSection.mockImplementation(async (section: string) => { if (section === "activity") throw { status: 500, message: "Boom" }; return envelope(section, payloadFor(section)); });
    renderPage();
    const failed = await screen.findByTestId("overview-achievements");
    await waitFor(() => expect(within(failed).getAllByText("Could not be loaded")).toHaveLength(8));
    expect(screen.getByTestId("overview-summary").querySelector('[data-kpi="totalLeads"] strong')?.textContent).toBe("17");
  });
});

describe("KPI cards inside the hero", () => {
  it.each([
    ["leads", "Total Leads"],
    ["follow-up", "Completed On Time"],
    ["requirements-clients", "Converted to Deal"],
    ["revenue", "Repeat Revenue"],
    ["activity", "Unique CRM actions by people"],
    ["trainers", "Empanelled Trainers"],
  ])("%s: the section's cards sit in the hero below the filters, once", async (section, card) => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams(`section=${section}`);
    renderPage();
    const label = await screen.findByText(card);
    const slot = screen.getByTestId("hero-kpis");
    expect(slot).toContainElement(label);
    expect(screen.getByRole("region", { name: "Report filters" }).compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText(card)).toHaveLength(1);
  });
});

describe("restructured sections (2026-11-30)", () => {
  it("Leads & Follow-up: one request, and exactly the eight approved cards in one strip in the hero, in order, none twice", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    await screen.findByText("Completed On Time");
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["leads-followup"]);
    const slot = screen.getByTestId("hero-kpis");
    const strip = within(slot).getByRole("region", { name: "Leads and follow-up headline figures" });
    expect(strip.className).toMatch(/kpisEight/);
    expect(within(slot).getAllByRole("region")).toHaveLength(1);
    const keys = Array.from(strip.querySelectorAll("[data-kpi]")).map((node) => node.getAttribute("data-kpi"));
    expect(keys).toEqual(["totalLeads", "newLeads", "activeLeads", "leadsWithNoTask", "dueToday", "overdue", "missed", "onTime"]);
    expect(new Set(keys).size).toBe(8);
    expect(document.querySelectorAll("[data-kpi]")).toHaveLength(8);
    expect(Array.from(strip.querySelectorAll("[data-kpi]")).map((node) => node.firstChild?.textContent)).toEqual(["Total Leads", "New Leads", "Active Leads", "Leads with No Task", "Due Today", "Overdue", "Missed", "Completed On Time"]);
    // Completed On Time carries the existing on-time percentage as its hint.
    expect(strip.querySelector('[data-kpi="onTime"]')).toHaveTextContent("0% on time");
    for (const gone of ["Requirements", "Overdue Follow-ups", "Pending", "Completed Late", "Reached Level 5/6"]) expect(screen.queryByText(gone)).toBeNull();
    // The Owner selector defaults to the signed-in user, as the Leads report did.
    expect(screen.getByRole("combobox", { name: "Owner" })).toHaveValue("u1");
  });

  it("Leads & Follow-up shows exactly the six redesigned visuals, in order, in the two-column grid", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    await screen.findByText("Completed On Time");
    const grid = screen.getByTestId("leads-followup-grid");
    expect(grid.className).toMatch(/lfGrid/);
    expect(within(grid).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Leads Over Time", "Leads by Person", "Leads by Stage", "Follow-ups Over Time by Person", "Leads by Department", "Conversion Rate by Person Over Time",
    ]);
    // Every heading sits in the light blue banner; no explanatory sentence is visible under any of them.
    for (const heading of within(grid).getAllByRole("heading", { level: 3 })) expect(heading.parentElement?.className).toMatch(/cardHead/);
    expect(grid.querySelectorAll("[class*=cardNote]")).toHaveLength(0);
    for (const gone of [/Distinct leads created in each interval/, /Select a column/, /Current stage, in CRM order/, /Showing \d+ of \d+/]) {
      for (const node of within(grid).queryAllByText(gone)) expect(node.className).toBe("sr-only");
    }
    // The definitions move into the heading tooltip and the card's accessible description.
    const overTime = within(grid).getByRole("heading", { name: "Leads Over Time" });
    expect(overTime).toHaveAttribute("title", expect.stringMatching(/^Distinct leads created in each interval/));
    expect(overTime.closest("section")).toHaveAccessibleDescription(expect.stringMatching(/^Distinct leads created in each interval/));
    expect(within(grid).getByRole("heading", { name: "Conversion Rate by Person Over Time" }).closest("section")).toHaveAccessibleDescription(/Level 5, Level 6 or Closed/);
    expect(screen.getAllByRole("heading", { level: 3 }).filter((h) => !grid.contains(h))).toEqual([]);
    for (const gone of ["Today's Action Board", "Follow-ups due over time by person", "Follow-up trend", "Pipeline Snapshot", "Company Breakdown", "Activity by person"]) {
      expect(screen.queryByRole("heading", { name: gone })).toBeNull();
    }
    // The eight KPI cards are unchanged.
    expect(document.querySelectorAll("[data-kpi]")).toHaveLength(8);
  });

  it("Leads Over Time: an area chart with hollow markers and every bucket's value; Day / Week / Month control", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    await screen.findByText("Completed On Time");
    const chart = screen.getByRole("img", { name: "Leads created over time" });
    expect(chart.querySelectorAll("circle")).toHaveLength(WEEKS.length);
    for (const point of Array.from(chart.querySelectorAll("circle"))) expect(point.getAttribute("class")).toMatch(/hollowPoint/);
    expect(chart.querySelector("path[fill^='url(#']")).not.toBeNull();
    expect(screen.getByRole("list", { name: "Leads created over time, values" })).toHaveTextContent(`${WEEKS[0].label}: 3`);
    expect(screen.getByRole("list", { name: "Leads created over time, values" })).toHaveTextContent(`${WEEKS[1].label}: 0`);
    await userEvent.click(within(screen.getByRole("group", { name: "Group leads over time" })).getByRole("button", { name: "By Month" }));
    // Only this visual's own grouping changes; the page grouping (and so the other visuals) stays as it was.
    const next = new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]);
    expect(next.get("leadsGroupBy")).toBe("month");
    expect(next.get("groupBy")).toBeNull();
  });

  it("Leads by Person: columns in a horizontal scroller with a fixed axis, normalised blue shades, zero neutral, selection applies the Owner filter", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    await screen.findByText("Completed On Time");
    const scroller = screen.getByRole("region", { name: "Leads by current owner" });
    expect(scroller.className).toMatch(/columnsViewport/);
    expect(scroller.parentElement?.querySelector("[class*='columnsAxis']")).not.toBeNull();
    expect(scroller.contains(scroller.parentElement?.querySelector("[class*='columnsAxis']") ?? null)).toBe(false);
    // Six equal slots in view (the default 480px measure before layout gives six 80px slots); the rest scroll.
    expect((within(scroller).getByRole("list") as HTMLElement).style.gridTemplateColumns).toBe("repeat(2, 80px)");
    const columns = within(scroller).getAllByRole("listitem");
    expect(columns.map((column) => column.title)).toEqual(["Mona: 4 leads", "Ravi: 0 leads"]);
    const bars = columns.map((column) => column.querySelector("[class*='personBar']") as HTMLElement);
    // Heights are proportional to the counts against the fixed axis maximum.
    const axisTop = Number(Array.from(scroller.parentElement?.querySelectorAll("[class*='columnsAxis'] span") ?? []).at(-1)?.textContent);
    expect(bars[0].style.height).toBe(`${(4 / axisTop) * 100}%`);
    expect(bars[1].style.height).toBe("0%");
    expect(bars[1].className).toMatch(/shade0/);
    expect(bars[0].className).not.toMatch(/shade0/);
    await userEvent.click(within(scroller).getByRole("button", { name: "Show only Mona: 4 leads" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("personId=u2");
  });

  it("shadeOf: bounded scale normalised to the values shown; zero, equal and all-zero values are safe", () => {
    expect(shadeOf(0, [0, 5, 10])).toBe(0);
    expect(shadeOf(10, [0, 5, 10])).toBe(6);
    expect(shadeOf(1, [1, 5, 10])).toBe(1);
    expect(shadeOf(5, [1, 5, 10])).toBeGreaterThan(1);
    expect(shadeOf(5, [1, 5, 10])).toBeLessThan(6);
    // Equal values share the middle shade; all-zero data stays neutral and never divides by zero.
    expect(shadeOf(7, [7, 7, 7])).toBe(3);
    expect([0, 0, 0].map((v) => shadeOf(v, [0, 0, 0]))).toEqual([0, 0, 0]);
    // A large outlier does not push the rest outside the bounded range.
    for (const v of [1, 2, 3, 1000]) expect(shadeOf(v, [1, 2, 3, 1000])).toBeGreaterThanOrEqual(1);
    expect(shadeOf(1000, [1, 2, 3, 1000])).toBe(6);
  });

  it("Leads by Stage: all 17 stages in CRM order with zeros, count inside long bars and outside short ones, share in its own column", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    await screen.findByText("Completed On Time");
    const list = screen.getByRole("list", { name: "Leads by current stage" });
    expect(list.className).toMatch(/stageList/);
    const stages = within(list).getAllByRole("listitem");
    expect(stages.map((row) => row.querySelector("span")?.textContent)).toEqual(STAGES);
    expect(stages[0]).toHaveAccessibleName("Created: 0 leads, 0%");
    expect(stages[0].querySelector("[class*='stageFill']")).toBeNull();
    expect(stages[0].querySelector("[class*='stageCountOut']")).toHaveTextContent("0");
    expect(stages[6].querySelector("[class*='stageCountIn']")).toHaveTextContent("3");
    expect(stages[6].querySelector("[class*='stagePercent']")).toHaveTextContent("75%");
    // Cold (1 of a max of 3) is a third of the bar: long enough to hold its count inside.
    expect((stages[1].querySelector("[class*='stageFill']") as HTMLElement).style.width).toMatch(/^33\.3/);
  });

  it("Follow-up Heatmap: one card switching created / due, sticky Person header and names, values in every cell, colour legend", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    await screen.findByText("Completed On Time");
    const toggle = screen.getByRole("group", { name: "Follow-up view" });
    expect(within(toggle).getByRole("button", { name: "Follow-ups" })).toHaveAttribute("aria-pressed", "true");
    const created = screen.getByRole("table", { name: "Follow-ups created by person and interval" });
    expect(within(created).getAllByRole("row").map((row) => row.textContent)).toEqual([`Person${WEEKS[0].label}${WEEKS[1].label}`, "Mona20", "Ravi01"]);
    expect(within(created).getByRole("columnheader", { name: "Person" }).className).toMatch(/heatCorner/);
    for (const head of within(created).getAllByRole("columnheader").slice(1)) expect(head.className).toMatch(/heatHead/);
    for (const name of within(created).getAllByRole("rowheader")) expect(name.className).toMatch(/heatName/);
    expect(within(created).getByLabelText(`Ravi, ${WEEKS[0].label}: 0 follow-ups created`).className).toMatch(/heatC0/);
    expect(within(created).getByLabelText(`Mona, ${WEEKS[0].label}: 2 follow-ups created`).className).toMatch(/heatC5/);
    expect(screen.getByLabelText("Colour scale: low to high")).toBeInTheDocument();

    await userEvent.click(within(toggle).getByRole("button", { name: "Due Follow-ups" }));
    const dueHeading = screen.getByRole("heading", { name: "Follow-ups Due Over Time by Person" });
    expect(dueHeading.parentElement?.className).toMatch(/cardHead/);
    expect(screen.queryByRole("heading", { name: "Follow-ups Over Time by Person" })).toBeNull();
    expect(dueHeading.closest("section")).toHaveAccessibleDescription(/Open follow-ups by due date/);
    expect(screen.queryByRole("table", { name: "Follow-ups created by person and interval" })).toBeNull();
    const due = screen.getByRole("table", { name: "Open follow-ups due by person and interval" });
    expect(within(due).getAllByRole("row").map((row) => row.textContent)).toEqual([`Person${WEEKS[0].label}${WEEKS[1].label}`, "Mona51", "Ravi00"]);
    expect(within(due).getByLabelText(`Mona, ${WEEKS[0].label}: 5 open follow-ups due`).className).toMatch(/heatD5/);
    expect(within(due).getByLabelText(`Mona, ${WEEKS[1].label}: 1 open follow-up due`).className).toMatch(/heatD1/);
    expect(within(due).getByLabelText(`Ravi, ${WEEKS[0].label}: 0 open follow-ups due`).className).toMatch(/heatD0/);
    // Switching uses the data already loaded: no second request.
    expect(mockSection.mock.calls.filter(([section]) => section === "leads-followup")).toHaveLength(1);
  });

  it("Follow-up Heatmap stays a heatmap with one person in view", async () => {
    const one = { ...visuals, followupsCreated: [visuals.followupsCreated[0]], followupsDue: [visuals.followupsDue[0]], conversion: [visuals.conversion[0]] };
    mockSection.mockImplementation(async (section: string) => envelope(section, section === "leads-followup" ? { leads, followup, visuals: one } : payloadFor(section)));
    mockParams = new URLSearchParams("section=leads-followup&personId=u2");
    renderPage();
    const created = await screen.findByRole("table", { name: "Follow-ups created by person and interval" });
    expect(within(created).getAllByRole("row").map((row) => row.textContent)).toEqual([`Person${WEEKS[0].label}${WEEKS[1].label}`, "Mona20"]);
    // A single person's conversion is still a percentage line with the value at each point.
    expect(screen.getByRole("img", { name: "Conversion rate by person over time" })).toHaveTextContent("25%");
  });

  it("Leads by Department: a two-slice pie with counts and shares; the larger slice is the strong blue; zero total shows an empty state", async () => {
    mockParams = new URLSearchParams("section=leads-followup");
    const view = renderPage();
    await screen.findByText("Completed On Time");
    const pie = screen.getByRole("img", { name: /^Leads by department:/ });
    expect(pie).toHaveAccessibleName("Leads by department: Sales & Delivery 3 (75%), Corporate Training 1 (25%)");
    const slices = Array.from(pie.querySelectorAll("path"));
    expect(slices).toHaveLength(2);
    expect(slices.map((slice) => slice.getAttribute("fill"))).toEqual(["var(--nb-pie-strong)", "var(--nb-pie-soft)"]);
    const legend = within(screen.getByRole("list", { name: "Leads by department" })).getAllByRole("listitem");
    expect(legend.map((row) => row.textContent)).toEqual(["Sales & Delivery375%", "Corporate Training125%"]);
    expect(screen.queryByText(/R&D/)).toBeNull();
    view.unmount();

    const empty = { ...visuals, leadsByDepartment: visuals.leadsByDepartment.map((row) => ({ ...row, leads: 0 })) };
    mockSection.mockImplementation(async (section: string) => envelope(section, section === "leads-followup" ? { leads, followup, visuals: empty } : payloadFor(section)));
    renderPage();
    expect(await screen.findByText("No leads were created in these departments in this period.")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /^Leads by department:/ })).toBeNull();
  });

  it("Conversion stays a percentage line chart with more than five people: five shown by default, selectable legend, Owner filter untouched", async () => {
    const people = Array.from({ length: 7 }, (_, i) => ({ personId: `p${i}`, personName: `Person ${i}`, converted: [i, 0], worked: [10, 0], rate: [i * 10, 0] }));
    mockSection.mockImplementation(async (section: string) => envelope(section, section === "leads-followup" ? { leads, followup, visuals: { ...visuals, conversion: people } } : payloadFor(section)));
    mockParams = new URLSearchParams("section=leads-followup");
    renderPage();
    const chart = await screen.findByRole("img", { name: "Conversion rate by person over time" });
    expect(screen.queryByRole("table", { name: /Conversion rate/ })).toBeNull();
    expect(chart.querySelectorAll("polyline")).toHaveLength(5);
    expect(chart).toHaveTextContent("100%");
    expect(screen.getByText(/Showing 5 of 7 people/)).toBeInTheDocument();
    // Deterministic default: most converted first.
    const picker = screen.getByRole("list", { name: "People in the conversion chart" });
    const pressed = within(picker).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
    expect(pressed).toEqual(["Person 2", "Person 3", "Person 4", "Person 5", "Person 6"]);
    expect(within(picker).getByRole("button", { name: "Person 0" })).toBeDisabled();
    expect(picker.className).toMatch(/seriesPicker/);
    expect(within(picker).getAllByRole("listitem")).toHaveLength(7);
    expect(chart.querySelector("title")?.textContent).toMatch(/: \d+% \(\d+ converted of \d+ worked leads\)$/);
    const pushes = push.mock.calls.length;
    await userEvent.click(within(picker).getByRole("button", { name: "Person 6" }));
    expect(screen.getByText(/Showing 4 of 7 people/)).toBeInTheDocument();
    await userEvent.click(within(picker).getByRole("button", { name: "Person 0" }));
    expect(within(picker).getByRole("button", { name: "Person 0" })).toHaveAttribute("aria-pressed", "true");
    expect(push.mock.calls.length).toBe(pushes);
  });

  it("only Leads Over Time has its own Day / Week / Month; the heatmap and conversion follow the page grouping with no grouping buttons", async () => {
    const MONTHS = [{ key: "2026-11-01", label: "November 2026" }];
    mockSection.mockImplementation(async (section: string, params: { groupBy?: string }) => ({
      ...envelope(section, section === "leads-followup"
        ? { leads, followup, visuals: params.groupBy === "month" ? { ...visuals, granularity: "month", buckets: MONTHS, leadsOverTime: [7] } : { ...visuals, granularity: "week" } }
        : payloadFor(section)),
      groupBy: params.groupBy ?? "week",
    }));
    mockParams = new URLSearchParams("section=leads-followup&leadsGroupBy=month");
    renderPage();
    await screen.findByText("Completed On Time");
    await waitFor(() => expect(screen.getByRole("list", { name: "Leads created over time, values" })).toHaveTextContent("November 2026: 7"));
    // Exactly one grouping control on the tab, on Leads Over Time.
    expect(screen.getAllByRole("button", { name: "By Day" })).toHaveLength(1);
    expect(screen.queryByRole("group", { name: "Group the follow-up heatmap" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Group conversion rate" })).toBeNull();
    // The heatmap and conversion keep the page's weekly buckets.
    const heat = screen.getByRole("table", { name: "Follow-ups created by person and interval" });
    expect(within(heat).getAllByRole("columnheader").slice(1).map((h) => h.textContent)).toEqual(WEEKS.map((w) => w.label));
    expect(screen.getByRole("list", { name: "Conversion rate by person over time, values" })).toHaveTextContent(`${WEEKS[0].label}: Mona 25%`);
    // Two requests: the page and Leads Over Time's month.
    const groupings = mockSection.mock.calls.filter(([section]) => section === "leads-followup").map(([, params]) => (params as { groupBy?: string }).groupBy ?? "page");
    expect([...new Set(groupings)].sort()).toEqual(["month", "page"]);
    // The Follow-up switch still works.
    await userEvent.click(within(screen.getByRole("group", { name: "Follow-up view" })).getByRole("button", { name: "Due Follow-ups" }));
    expect(screen.getByRole("table", { name: "Open follow-ups due by person and interval" })).toBeInTheDocument();
  });

  it("main filter changes, Reset and Share keep Leads Over Time's own grouping", () => {
    let url = new URLSearchParams("section=leads-followup&leadsGroupBy=month&followupGroupBy=week");
    url = writeDashboardParams(url, { filters: { stage: "Level 2", departmentId: "d1" } });
    expect(parseVisualGroupings(url)).toEqual({ leadsOverTime: "month" });
    expect(parseVisualGroupings(resetFilters(url))).toEqual({ leadsOverTime: "month" });
    expect(parseVisualGroupings(writeVisualGrouping(url, "leadsOverTime", "day"))).toEqual({ leadsOverTime: "day" });
    expect(parseVisualGroupings(new URLSearchParams("leadsGroupBy=year"))).toEqual({});
    const shared = new URL(shareUrl("https://x.test", "/sales-crm/dashboard", { section: "leads-followup", filters: {}, view: { includeZero: false, companyMetric: "leads" }, allowedPeople: new Set(), visualGroupings: { leadsOverTime: "month" } }));
    expect(parseVisualGroupings(shared.searchParams)).toEqual({ leadsOverTime: "month" });
  });
  it("visibleSlots: six person columns on desktop and laptop, fewer on narrow viewports", () => {
    expect(visibleSlots(504)).toBe(6);
    expect(visibleSlots(376)).toBe(6);
    expect(visibleSlots(235)).toBe(3);
    expect(visibleSlots(150)).toBe(2);
    expect(visibleSlots(0)).toBe(2);
  });

  it("defaultConversionPeople picks the same five every time, breaking ties by worked leads then name", () => {
    const row = (personId: string, personName: string, converted: number, worked: number) => ({ personId, personName, converted: [converted], worked: [worked], rate: [0] });
    const rows = [row("a", "Zed", 1, 5), row("b", "Amy", 1, 5), row("c", "Bo", 1, 9), row("d", "Cy", 3, 3), row("e", "Di", 0, 0), row("f", "Ed", 0, 1)];
    expect(defaultConversionPeople(rows)).toEqual(["d", "c", "b", "a", "f"]);
    expect(defaultConversionPeople([...rows].reverse())).toEqual(["d", "c", "b", "a", "f"]);
  });

  it("bucketLabels: months as short names with the year in context; a range across years keeps each year", () => {
    const one = bucketLabels([{ key: "2026-01-01", label: "January 2026" }, { key: "2026-02-01", label: "February 2026" }], "month");
    expect(one).toEqual({ labels: ["Jan", "Feb"], years: "2026" });
    const two = bucketLabels([{ key: "2025-12-01", label: "December 2025" }, { key: "2026-01-01", label: "January 2026" }], "month");
    expect(two).toEqual({ labels: ["Dec '25", "Jan '26"], years: "2025–2026" });
  });
  it("Leads & Follow-up drilldowns keep working: Overdue and Missed cards open their record lists with the filters", async () => {
    mockParams = new URLSearchParams("section=leads-followup&period=week");
    mockDrill.mockImplementation(async (kind: string) => ({ kind, total: 0, records: [], snapshotAt: "x", filters: {} }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /^Overdue: 0/ }));
    expect(await screen.findByRole("dialog", { name: "Overdue follow-ups" })).toBeInTheDocument();
    expect(mockDrill).toHaveBeenLastCalledWith("followups-overdue", { period: "week" }, expect.anything());
    await userEvent.click(within(screen.getByRole("dialog", { name: "Overdue follow-ups" })).getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getByRole("button", { name: /^Missed: 1/ }));
    expect(await screen.findByRole("dialog", { name: "Missed follow-ups" })).toBeInTheDocument();
    expect(mockDrill).toHaveBeenLastCalledWith("followups-missed", { period: "week" }, expect.anything());
  });

  it("Activity: eight cards, then the five visuals in their rows and order; no person table and no Activity Type over Time; one request", async () => {
    mockParams = new URLSearchParams("section=activity");
    renderPage();
    const strip = await screen.findByRole("region", { name: "Activity headline figures" });
    expect(strip.className).toMatch(/kpisEight/);
    const cards = Array.from(strip.querySelectorAll("[data-kpi]"));
    expect(cards.map((card) => card.firstChild?.textContent)).toEqual(["Total Activities", "Lead Activities", "Completed Calls", "Meetings Held", "Requirement Activities", "Follow-ups Completed", "Information Fields Added", "Stage Changes"]);
    expect(cards.map((card) => card.querySelector("strong")?.textContent)).toEqual(["9", "6", "2", "1", "2", "1", "4", "3"]);
    const grid = screen.getByTestId("activity-grid");
    expect(grid.className).toMatch(/lfGrid/);
    const headings = within(grid).getAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual([
      "Stage-change Participation by Person", "Completed Calls vs Meetings Over Time", "CRM Work Distribution by Person", "Information-added Rate by Person", "Activity Type by Person",
    ]);
    // Rows 1 and 2 are half-width pairs; Activity Type by Person spans the row. Headings sit in the banner with no visible notes.
    const sections = headings.map((h) => h.closest("section") as HTMLElement);
    expect(sections.map((s) => /wide/.test(s.className))).toEqual([false, false, false, false, true]);
    for (const heading of headings) expect(heading.parentElement?.className).toMatch(/cardHead/);
    expect(grid.querySelectorAll("[class*=cardNote]")).toHaveLength(0);
    for (const gone of ["Activity by person", "Activity Type over Time", "Stage-change Rate by Person", "Completed Calls and Meetings over Time"]) expect(screen.queryByRole("heading", { name: gone })).toBeNull();
    expect(screen.queryByRole("table", { name: "Activity by person" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Activities over time by type" })).toBeNull();
    expect(mockSection.mock.calls.map((call) => call[0])).toEqual(["activity"]);
  });

  it("Activity visuals: category heatmap kept, lollipop counts match the calls and meetings totals, information-added bars and 100% work bars unchanged", async () => {
    mockParams = new URLSearchParams("section=activity");
    renderPage();
    const map = await screen.findByRole("table", { name: "Activity types by person" });
    expect(within(map).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Person", ...CATEGORIES.map((c) => c.label)]);
    expect(within(map).getByLabelText("Ravi, Stage Changes: 0")).toBeInTheDocument();
    // Lollipop: one stem and one marker per series per interval, zero intervals kept, never a connecting line.
    const lolli = screen.getByRole("img", { name: "Completed calls and meetings held over time" });
    expect(lolli.querySelectorAll("polyline, path")).toHaveLength(0);
    expect(lolli.querySelectorAll("[data-series=calls] circle")).toHaveLength(WEEKS.length);
    expect(lolli.querySelectorAll("[data-series=meetings] circle")).toHaveLength(WEEKS.length);
    expect(lolli.querySelectorAll("[data-series] line")).toHaveLength(WEEKS.length * 2);
    const calls = Array.from(lolli.querySelectorAll("[data-series=calls] circle")), meetings = Array.from(lolli.querySelectorAll("[data-series=meetings] circle"));
    // Equal zero values sit side by side, not on top of each other.
    expect(calls[1].getAttribute("cx")).not.toBe(meetings[1].getAttribute("cx"));
    expect(calls[1].getAttribute("cy")).toBe(meetings[1].getAttribute("cy"));
    expect(calls[0].querySelector("title")?.textContent).toBe(`Completed Calls, ${WEEKS[0].label}: 2`);
    expect(screen.getByRole("list", { name: "Completed calls and meetings held over time, values" })).toHaveTextContent(`${WEEKS[0].label}: Completed Calls 2, Meetings Held 1`);
    const sum = (key: "calls" | "meetings") => activity.callsMeetingsOverTime.reduce((total, bucket) => total + bucket[key], 0);
    expect(sum("calls")).toBe(activity.summary.completedCalls);
    expect(sum("meetings")).toBe(activity.summary.meetingsHeld);
    expect(screen.getByRole("list", { name: "Completed calls and meetings held over time, series" })).toHaveTextContent("Completed CallsMeetings Held");
    expect(screen.getByRole("list", { name: "Information-added rate by person" })).toHaveTextContent("1 of 4 leads · 4 fields");
    const work = within(screen.getByRole("list", { name: "CRM work distribution by person" })).getAllByRole("listitem");
    expect(work[0]).toHaveAttribute("aria-label", expect.stringContaining("Mona: 9 activities. Lead work 66.7% (6)"));
    expect(work[1]).toHaveAttribute("aria-label", "Ravi: 0 activities. No activity");
  });

  it("participationShares: shares come from stage-changed lead counts, not from the independent rates; zero-count people are left out", () => {
    const rows = [
      { personId: "a", personName: "Mina Sampleton", numerator: 182, denominator: 222, rate: 82 },
      { personId: "b", personName: "Ravi", numerator: 65, denominator: 100, rate: 65 },
      { personId: "c", personName: "Zero", numerator: 0, denominator: 40, rate: 0 },
      { personId: "d", personName: "Tiny", numerator: 1, denominator: 3000, rate: 0 },
    ];
    const shares = participationShares(rows);
    expect(shares.map((row) => row.personId)).toEqual(["a", "b", "d"]);
    expect(shares.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(100, 10);
    expect(shares[0].share).toBeCloseTo((182 / 248) * 100, 10);
    // Using the rates (82 + 65 + 0) would not make 100%; the shares never depend on them.
    expect(shares[1].share).toBeCloseTo((65 / 248) * 100, 10);
    // A positive share is never shown as 0%.
    expect(formatShare(shares[2].share)).toBe("0.4%");
    expect(formatShare(0.04)).toBe("<0.1%");
    expect(formatShare(100)).toBe("100%");
    expect(participationShares(rows.map((row) => ({ ...row, numerator: 0 })))).toEqual([]);
  });

  it("Stage-change participation donut: slices and legend use participation shares; a person opens their own rate without touching the filters", async () => {
    const stageChangeRate = [
      { personId: "u2", personName: "Mina Sampleton", numerator: 182, denominator: 222, rate: 82 },
      { personId: "u3", personName: "Ravi", numerator: 60, denominator: 120, rate: 50 },
      { personId: "u4", personName: "Nobody Yet", numerator: 0, denominator: 12, rate: 0 },
    ];
    mockSection.mockImplementation(async (section: string) => envelope(section, section === "activity" ? { ...activity, stageChangeRate } : payloadFor(section)));
    mockParams = new URLSearchParams("section=activity&stage=Level%202");
    renderPage();
    const legend = await screen.findByRole("list", { name: "Stage-change participation share by person" });
    expect(within(legend).getAllByRole("button").map((b) => b.textContent)).toEqual(["Mina Sampleton75.2%", "Ravi24.8%"]);
    const figure = screen.getByRole("group", { name: /^Stage-change participation by person:/ });
    expect(figure.querySelectorAll("path")).toHaveLength(2);
    expect(within(figure).getByRole("button", { name: "Mina Sampleton: 75.2% participation. Open stage-change rate" })).toBeInTheDocument();
    expect(screen.queryByText("Nobody Yet")).toBeNull();
    const pushes = push.mock.calls.length;
    const trigger = within(legend).getByRole("button", { name: /^Mina Sampleton/ });
    await userEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Mina Sampleton" });
    expect(dialog).toHaveTextContent("Stage-change rate: 82%");
    expect(dialog).toHaveTextContent("182 of 222 leads worked");
    expect(within(dialog).getByText("Stage-changed leads").closest("div")).toHaveTextContent("182");
    expect(within(dialog).getByText("Other worked leads").closest("div")).toHaveTextContent("40");
    expect(within(dialog).getByText("Total worked leads").closest("div")).toHaveTextContent("222");
    expect(dialog).toHaveTextContent("Share of team stage-change participation: 75.2%");
    // Opening the detail changes no filter and asks the server nothing.
    expect(push.mock.calls.length).toBe(pushes);
    expect(mockSection.mock.calls.filter(([section]) => section === "activity")).toHaveLength(1);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    // A slice opens the same detail from the keyboard.
    within(figure).getByRole("button", { name: /^Ravi:/ }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Ravi" })).toHaveTextContent("60 of 120 leads worked");
    await userEvent.click(within(screen.getByRole("dialog", { name: "Ravi" })).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Stage-change participation donut: one participant is 100% while their own rate stays lower; all zero shows an empty state", async () => {
    mockParams = new URLSearchParams("section=activity");
    const view = renderPage();
    // Fixture: Mona changed 1 of 4 worked leads; Ravi changed none.
    const legend = await screen.findByRole("list", { name: "Stage-change participation share by person" });
    expect(within(legend).getAllByRole("button").map((b) => b.textContent)).toEqual(["Mona100%"]);
    const figure = screen.getByRole("group", { name: /^Stage-change participation by person:/ });
    expect(figure.querySelectorAll("path")).toHaveLength(0);
    expect(figure.querySelectorAll("circle")).toHaveLength(1);
    await userEvent.click(within(legend).getByRole("button"));
    expect(screen.getByRole("dialog", { name: "Mona" })).toHaveTextContent("Stage-change rate: 25%");
    view.unmount();

    mockSection.mockImplementation(async (section: string) => envelope(section, section === "activity" ? { ...activity, stageChangeRate: activity.stageChangeRate.map((row) => ({ ...row, numerator: 0, rate: 0 })) } : payloadFor(section)));
    renderPage();
    expect(await screen.findByText("No stage changes by anyone in this view.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /^Stage-change participation by person:/ })).toBeNull();
  });

  it("the person detail handles a zero denominator safely", () => {
    render(<StageRateDialog row={{ personId: "z", personName: "A very long person name that keeps going", numerator: 0, denominator: 0, rate: 0 }} share={0} onClose={() => {}} />);
    expect(screen.getByRole("dialog", { name: "A very long person name that keeps going" })).toHaveTextContent("No worked leads in this period, so there is no stage-change rate.");
  });

  it("the calls vs meetings grouping is its own: By Month changes only callsGroupBy and asks for that grouping alone", async () => {
    const MONTHS = [{ key: "2026-11-01", label: "November 2026" }];
    mockSection.mockImplementation(async (section: string, params: { groupBy?: string }) => ({
      ...envelope(section, section === "activity"
        ? (params.groupBy === "month" ? { ...activity, granularity: "month", buckets: MONTHS, callsMeetingsOverTime: [{ key: MONTHS[0].key, label: MONTHS[0].label, calls: 2, meetings: 1 }] } : activity)
        : payloadFor(section)),
      groupBy: params.groupBy ?? "week",
    }));
    mockParams = new URLSearchParams("section=activity&callsGroupBy=month&stage=Level%201");
    renderPage();
    await waitFor(() => expect(screen.getByRole("list", { name: "Completed calls and meetings held over time, values" })).toHaveTextContent("November 2026: Completed Calls 2, Meetings Held 1"));
    const pressed = within(screen.getByRole("group", { name: "Group calls and meetings" })).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed?.textContent).toBe("By Month");
    // The other visuals keep the page response: the heatmap and work bars are unchanged; two requests, the page and the month view.
    expect(mockSection.mock.calls.filter(([s]) => s === "activity").map(([, p]) => (p as { groupBy?: string; stage?: string }))).toEqual([
      expect.objectContaining({ stage: "Level 1" }), expect.objectContaining({ stage: "Level 1", groupBy: "month" }),
    ]);
    await userEvent.click(within(screen.getByRole("group", { name: "Group calls and meetings" })).getByRole("button", { name: "By Day" }));
    const next = new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]);
    expect(next.get("callsGroupBy")).toBe("day");
    expect(next.get("groupBy")).toBeNull();
    expect(next.get("leadsGroupBy")).toBeNull();
    expect(next.get("stage")).toBe("Level 1");
  });
  it("Activity with one person in view: the category map becomes plain bars", async () => {
    mockSection.mockImplementation(async (section: string) => envelope(section, section === "activity" ? { ...activity, typeByPerson: [activity.typeByPerson[0]] } : payloadFor(section)));
    mockParams = new URLSearchParams("section=activity&personId=u2");
    renderPage();
    const bars = await screen.findByRole("list", { name: "Activity types for Mona" });
    expect(within(bars).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.queryByRole("table", { name: "Activity types by person" })).toBeNull();
  });

  it("Trainers needs trainers.view: a Team Lead without it never gets the tab or a Trainers request", async () => {
    mockParams = new URLSearchParams("section=trainers");
    renderPage();
    await screen.findByTestId("overview-summary");
    expect(screen.queryByRole("button", { name: "Trainers" })).toBeNull();
    expect(mockSection.mock.calls.map((call) => call[0])).not.toContain("trainers");
  });

  it("Trainers for a manager: pool figures (company-wide, said so) and trainer selection; no rate or contact field", async () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=trainers");
    renderPage();
    expect(await screen.findByText("Empanelled Trainers")).toBeInTheDocument();
    expect(screen.getByText("Empanelled Trainers").closest("a")).toHaveAttribute("href", "/sales-crm/trainers");
    expect(screen.getByText("4.2")).toBeInTheDocument();
    expect(screen.getByText(/report filters do not change them/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Trainer selection" })).toHaveTextContent("Selected");
    expect(document.body.innerHTML).not.toMatch(/dailyRate|Daily rate|@/);
  });

  it("Revenue stays permission-aware: a Team Lead's direct Revenue link falls back to Overview without a Revenue request", async () => {
    mockParams = new URLSearchParams("section=revenue");
    renderPage();
    await screen.findByTestId("overview-summary");
    expect(mockSection.mock.calls.map((call) => call[0])).not.toContain("revenue");
    expect(screen.queryByRole("button", { name: "Revenue" })).toBeNull();
  });

  it("Requirements & Clients keeps its cards, Company Analytics and drilldowns", async () => {
    mockParams = new URLSearchParams("section=requirements-clients");
    renderPage();
    expect(await screen.findByText("Company Analytics")).toBeInTheDocument();
    expect(within(screen.getByTestId("hero-kpis")).getByText("Converted to Deal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Requirements & Clients" })).toHaveAttribute("aria-current", "page");
  });
});

describe("legacy Analytics route and navigation", () => {
  it("the old Analytics address redirects to the matching Analytics page", () => {
    mockEntitlement = entitle([...ROLES.MANAGER, "dashboard.reports.view"]);
    mockParams = new URLSearchParams("view=lifecycle");
    renderPage(<AnalyticsCatalogue />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/analytics/leads-followup");
  });

  it("the old Dashboard section address moves to its Analytics page with its filters (no loop: the target has no section key)", () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=leads&source=Web&groupBy=week&bogus=1");
    renderPage(<SalesCrmDashboard />);
    const target = String(replace.mock.calls.at(-1)?.[0]);
    expect(target.startsWith("/sales-crm/analytics/leads-followup?")).toBe(true);
    const query = new URLSearchParams(target.split("?")[1]);
    expect(query.get("source")).toBe("Web");
    expect(query.get("groupBy")).toBe("week");
    expect(query.has("section")).toBe(false);
    expect(query.has("bogus")).toBe(false);
  });

  it("an employee keeps their own Dashboard and cannot open the catalogue", async () => {
    mockEntitlement = entitle(ROLES.EMPLOYEE);
    mockParams = new URLSearchParams("view=lifecycle");
    renderPage(<AnalyticsCatalogue />);
    expect(screen.getByText("Sales Reports is not part of your Sales CRM access")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("the menu shows Sales Reports (was Analytics and Reports) below Deals (everyone since 23 Dec 2026); the old interactive Analytics page code stays gone", () => {
    const root = path.join(__dirname, "../../..");
    const read = (...parts: string[]) => fs.readFileSync(path.join(root, ...parts), "utf8");
    const routes = read("shell", "frontend", "lib", "crm-routes.ts");
    expect(routes).not.toMatch(/label: 'Analytics'/);
    const hrefs = [...routes.matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
    expect(hrefs[hrefs.indexOf("/sales-crm/deals") + 1]).toBe("/sales-crm/analytics");
    expect(routes).toContain("{ href: '/sales-crm/analytics', label: 'Sales Reports', anyOf: ['dashboard.reports.view'], migrated: true }");
    expect(read("shell", "frontend", "components", "Topbar.tsx")).toContain("'/sales-crm/analytics': 'Sales Reports'");
    expect(read("shell", "frontend", "components", "Sidebar.tsx")).toContain("'/sales-crm/analytics': BarChart3");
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
      expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Leads & Follow-up", "Activity", "Requirements & Clients", "Revenue", "Trainers"]);
      expect(scrolled).toContain("Revenue");
      // Share comes immediately after the last tab.
      expect(nav.nextElementSibling).toHaveTextContent("Share");
      tabs[0].focus();
      await userEvent.keyboard("{End}");
      expect(document.activeElement).toBe(tabs[5]);
      await userEvent.keyboard("{ArrowLeft}");
      expect(document.activeElement).toBe(tabs[4]);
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
    chooseOption(getSelect("Measure"), "Requirements");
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
    const measure = getSelect("Measure");
    expect(optionLabels(measure)).toEqual(["Leads", "Requirements"]);
    expect(selectedLabel(measure)).toBe("Leads");
    expect(document.body.innerHTML).not.toMatch(/₹|Open pipeline|Won revenue/);
  });

  it("a manager can chart revenue; hidden amounts read Hidden", async () => {
    mockEntitlement = entitle(ROLES.MANAGER);
    mockParams = new URLSearchParams("section=requirements-clients&companyMetric=revenue&includeZero=1");
    mockSection.mockResolvedValue(envelope("requirements-clients", reqData({ moneyIncluded: true, companies: [{ companyKey: "acme", companyName: "Acme", leadCount: 3, requirementsCount: 2, informationCompleteness: 50, pipelineValue: 900, revenueAdded: null }] })));
    renderPage();
    await screen.findByText("Company Analytics");
    expect(selectedLabel(getSelect("Measure"))).toBe("Won revenue");
    expect(screen.getByRole("button", { name: /Show only Acme: Won revenue Hidden/ })).toBeInTheDocument();
  });

  it("follow-ups due: a non-zero cell applies that person as the Owner filter; zero cells are not buttons", async () => {
    mockParams = new URLSearchParams("section=leads-followup&period=week");
    renderPage();
    await userEvent.click(within(await screen.findByRole("group", { name: "Follow-up view" })).getByRole("button", { name: "Due Follow-ups" }));
    const due = screen.getByRole("table", { name: "Open follow-ups due by person and interval" });
    expect(within(due).queryByRole("button", { name: `Ravi, ${WEEKS[0].label}: 0 open follow-ups due` })).toBeNull();
    await userEvent.click(within(due).getByRole("button", { name: `Mona, ${WEEKS[0].label}: 5 open follow-ups due` }));
    const next = new URLSearchParams(String(push.mock.calls.at(-1)?.[0]).split("?")[1]);
    expect(Object.fromEntries(next)).toMatchObject({ section: "leads-followup", period: "week", personId: "u2" });
  });

  it("Overdue and Missed follow-up cards open their own lists", async () => {
    mockParams = new URLSearchParams("section=follow-up");
    mockSection.mockResolvedValue(envelope("leads-followup", leadsFollowup));
    mockDrill.mockImplementation(async (kind: string) => ({ kind, total: 1, records: [{ id: "f1", leadId: "lead-2", company: "Globex", poc: "Mona Shah", type: "Call", dueAt: "2026-11-20T06:00:00.000Z", status: kind === "followups-missed" ? "Missed" : "Overdue", responsible: "Mona", daysOverdue: kind === "followups-missed" ? 3 : 1 }], snapshotAt: "x", filters: {} }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /^Overdue: 0/ }));
    let dialog = await screen.findByRole("dialog", { name: "Overdue follow-ups" });
    expect(await within(dialog).findByText("Overdue")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getByRole("button", { name: /^Missed: 1/ }));
    dialog = await screen.findByRole("dialog", { name: "Missed follow-ups" });
    expect(await within(dialog).findByText("3")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Mona Shah" })).toHaveAttribute("href", "/sales-crm/leads?leadId=lead-2");
    expect(within(dialog).getByRole("cell", { name: "Globex" })).toBeInTheDocument();
    expect(mockDrill.mock.calls.map((c) => c[0])).toEqual(["followups-overdue", "followups-missed"]);
  });

  it("the Leads & Follow-up tab no longer carries Today's Action Board or the removed funnel", async () => {
    renderPage();
    await screen.findByText("Completed On Time");
    // Today's Action Board stays on the Employee Dashboard (its completion flow is covered in ActionBoardCompletion.test.tsx).
    expect(screen.queryByRole("heading", { name: "Today's Action Board" })).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Today's actions" })).toBeNull();
    expect(screen.queryByText("Lead funnel")).toBeNull();
    expect(screen.queryByText("Lead Progression")).toBeNull();
    expect(screen.queryByText("Lead Source")).toBeNull();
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
