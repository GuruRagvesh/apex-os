import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import AnalyticsWorkspace from "../components/AnalyticsWorkspace";

const mockOptions = jest.fn();
const mockOverview = jest.fn();
const mockManagers = jest.fn();
const mockLifecycle = jest.fn();
const mockDrilldown = jest.fn();
const mockExport = jest.fn();
const push = jest.fn();
let mockEntitlement: any = null;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmAnalyticsApi: {
    filterOptions: (...a: unknown[]) => mockOptions(...a), overview: (...a: unknown[]) => mockOverview(...a), managers: (...a: unknown[]) => mockManagers(...a),
    lifecycle: (...a: unknown[]) => mockLifecycle(...a), drilldown: (...a: unknown[]) => mockDrilldown(...a), export: (...a: unknown[]) => mockExport(...a),
  },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const STAGES = ["Created", "Cold", "Level 0", "Level 0(A)", "Level 1", "Level 1(A)", "Level 2", "Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6", "Closed", "Invalid", "Hold"];
const entitlement = (actions = ["crm.workspace.open", "analytics.view"], hasWorkspaceAccess = true) => ({ hasWorkspaceAccess, actions, scope: { level: "COMPANY", overridden: false } });
const options = () => ({ owners: [{ id: "o1", name: "Omar Owner" }], departments: [{ id: "d1", name: "Sales" }], leadSources: ["Referral"], stages: STAGES, employees: [{ id: "o1", name: "Omar Owner" }] });
const overview = (money: number | null = 1250000) => ({
  filters: {}, activeLeads: 7,
  kpis: { newClientsAdded: 4, newClientsApproached: 3, pipelineValue: money, requirementsAdded: 2, leadInformationRatio: 41.5, revenueAdded: money, conversionRate: 25 },
  stageDistribution: STAGES.map((stage, index) => ({ stage, leadCount: index === 6 ? 5 : 0, percentageOfTotal: index === 6 ? 100 : 0, requirementsCount: 0, averageStageAgeDays: 0 })),
  newBusinessVsRepeatBusiness: [{ companyId: "c1", companyName: "Acme", leadId: "l1", ownerId: "o1", ownerName: "Omar Owner", stage: "Level 5", clientType: "New Client", businessType: "Pipeline & Repeat Revenue", businessValue: money, newBusinessPipeline: money, repeatRevenue: money === null ? null : 0, requirementsCount: 1, activityCount: 2, connectedCallCount: 1, latestActivityType: "Call", latestActivityDescription: "Spoke", latestActivityBy: "Omar Owner", latestActivityAt: "2026-11-10T06:00:00.000Z", daysSinceLastActivity: 6 }],
  companyAnalysis: [{ companyId: "c1", companyName: "Acme", leadCount: 2, requirementsCount: 1, informationCompleteness: 50, pipelineValue: money, revenueAdded: money }],
  requirementContributors: [{ companyId: "c1", companyName: "Acme", requirementCount: 1, requirementStatusDistribution: { "New Requirement": 1 }, requirementOwner: "Omar Owner", currentLeadOwners: ["Omar Owner"], openPipeline: money, wonRevenue: money, lastRequirementAt: "2026-11-09T06:00:00.000Z" }],
  companyWiseLeads: [{ companyId: "c1", companyName: "Acme", leadCount: 2, owners: ["Omar Owner"], currentStageDistribution: { "Level 2": 2 }, averageLeadScore: 40, informationCompleteness: 50 }],
});
const managers = () => ({
  filters: {}, kpis: { newLeadsAdded: 3, callCount: 9, connectedCalls: 5, engagements: 12, stageChanges: 4, informationAdded: 2 },
  attentionCounts: { overdueTasks: 2, missedTasks: 1, pendingTasks: 3, leadsWithNoTask: 4, highScoreEngagements: 1, informationAdded: 2 },
  followups: { onTime: 3, completedLate: 1, missed: 1, overdue: 2, pending: 3, onTimeRate: 75, timeline: [] },
  recentPattern: { granularity: "day", timeline: [] },
  leaders: { leadGeneration: { personId: "o1", personName: "Omar Owner", metric: "newLeads", value: 3 }, calling: null, stageMovement: null, information: null },
  personPerformance: [{ personId: "o1", personName: "Omar Owner", role: "EMPLOYEE", department: "Sales", newLeads: 3, calls: 9, connectedCalls: 5, otherCalls: 4, connectionRate: 55.6, stageChanges: 4, informationAdded: 2, engagementActivities: 12, onTimeFollowups: 3, completedLateFollowups: 1, pendingFollowups: 3, overdueFollowups: 2, missedFollowups: 1, conversionsPerformed: 1, pipelineOwned: null, revenueGenerated: null, currentLeadPortfolio: 6, totalActivity: 21 }],
});
const lifecycle = () => ({ filters: {}, totalMovements: 2, stages: STAGES, transitions: [{ employeeId: "o1", employeeName: "Omar Owner", departmentId: "d1", departmentName: "Sales", previousStage: "Level 1", newStage: "Level 2", direction: "forward", movementCount: 2 }] });

const renderWithQuery = (ui: ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...view, client, again: (next: ReactElement) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockEntitlement = entitlement();
  mockUserId = "u1";
  mockOptions.mockResolvedValue(options());
  mockOverview.mockResolvedValue(overview());
  mockManagers.mockResolvedValue(managers());
  mockLifecycle.mockResolvedValue(lifecycle());
  mockDrilldown.mockResolvedValue({ kind: "attention.overdue", title: "overdue", records: [{ leadId: "l9", company: "Initech", poc: "Priya", owner: "Omar Owner", stage: "Level 2" }] });
  mockExport.mockResolvedValue({ blob: new Blob(["{}"], { type: "application/json" }), fileName: "crm-analytics-2026-11-01-to-2026-11-16.json" });
  (URL as any).createObjectURL = jest.fn(() => "blob:test");
  (URL as any).revokeObjectURL = jest.fn();
});

describe("Analytics workspace (WP-17)", () => {
  it("is refused without analytics.view and reads nothing from the server", async () => {
    mockEntitlement = entitlement(["crm.workspace.open"]);
    renderWithQuery(<AnalyticsWorkspace />);
    expect(await screen.findByText("Analytics is not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockOverview).not.toHaveBeenCalled();
    expect(mockOptions).not.toHaveBeenCalled();
  });

  it("shows the overview figures from the server, with all three views available", async () => {
    renderWithQuery(<AnalyticsWorkspace />);
    expect(await screen.findByText("New leads added")).toBeInTheDocument();
    expect((await screen.findAllByText("₹12.5 L")).length).toBeGreaterThan(0);
    const tabs = screen.getByRole("navigation", { name: "Analytics views" });
    for (const name of ["Overview", "Manager analysis", "Lead lifecycle"]) expect(within(tabs).getByRole("button", { name })).toBeInTheDocument();
    expect(mockOverview).toHaveBeenCalledWith(expect.objectContaining({ from: expect.any(String), to: expect.any(String) }), expect.anything());
    expect(mockManagers).toHaveBeenCalled(); // the team activity leaders on the overview
  });

  it("shows a hidden amount as Hidden, never as zero", async () => {
    mockOverview.mockResolvedValue(overview(null));
    renderWithQuery(<AnalyticsWorkspace />);
    expect((await screen.findAllByText("Hidden")).length).toBeGreaterThan(0);
    expect(screen.queryByText("₹0")).not.toBeInTheDocument();
  });

  it("keeps company analysis and table schemas visible when no company data matches", async () => {
    mockOverview.mockResolvedValue({
      ...overview(),
      companyAnalysis: [],
      requirementContributors: [],
      companyWiseLeads: [],
    });
    renderWithQuery(<AnalyticsWorkspace />);
    expect(await screen.findByRole("heading", { name: "Company-based analysis" })).toBeInTheDocument();
    expect(screen.getAllByText("No companies match the selected filters.").length).toBeGreaterThan(0);
    expect(screen.getByRole("columnheader", { name: "Company" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Last requirement" })).toBeInTheDocument();
  });

  it("loads the manager analysis and the lifecycle only when their view is opened", async () => {
    const user = userEvent.setup();
    renderWithQuery(<AnalyticsWorkspace />);
    await screen.findByText("New leads added");
    expect(mockLifecycle).not.toHaveBeenCalled();
    const tabs = screen.getByRole("navigation", { name: "Analytics views" });
    await user.click(within(tabs).getByRole("button", { name: "Lead lifecycle" }));
    await waitFor(() => expect(mockLifecycle).toHaveBeenCalled());
    await user.click(within(tabs).getByRole("button", { name: "Manager analysis" }));
    expect(await screen.findByText("Manager KPIs and attention")).toBeInTheDocument();
  });

  it("applies the chosen filters to every read", async () => {
    const user = userEvent.setup();
    renderWithQuery(<AnalyticsWorkspace />);
    await screen.findByText("New leads added");
    await screen.findByRole("option", { name: "Omar Owner" });
    await user.selectOptions(screen.getByLabelText("Owner"), "o1");
    expect(mockOverview).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => expect(mockOverview).toHaveBeenLastCalledWith(expect.objectContaining({ ownerId: "o1" }), expect.anything()));
    expect(mockOptions).toHaveBeenLastCalledWith(expect.objectContaining({ ownerId: "o1" }), expect.anything());
  });

  it("opens the drill-down as an accessible dialog that closes with Escape and gives focus back", async () => {
    const user = userEvent.setup();
    renderWithQuery(<AnalyticsWorkspace />);
    await screen.findByText("New leads added");
    await user.click(within(screen.getByRole("navigation", { name: "Analytics views" })).getByRole("button", { name: "Manager analysis" }));
    const opener = await screen.findByRole("button", { name: /Overdue tasks/ });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "overdue" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(mockDrilldown).toHaveBeenCalledWith(expect.anything(), "attention.overdue", "", expect.anything());
    await user.click(await within(dialog).findByRole("button", { name: /Initech/ }));
    expect(push).toHaveBeenCalledWith("/sales-crm/leads?leadId=l9");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it("downloads the server's export file under the server's name and closes the dialog", async () => {
    const user = userEvent.setup();
    const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderWithQuery(<AnalyticsWorkspace />);
    await screen.findByText("New leads added");
    await user.click(screen.getByRole("button", { name: /Export report/ }));
    const dialog = await screen.findByRole("dialog", { name: "Export analytics" });
    expect(within(dialog).getByText(/no internal record ids/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Download JSON" }));
    await waitFor(() => expect(mockExport).toHaveBeenCalledWith(expect.objectContaining({ from: expect.any(String) })));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(click).toHaveBeenCalledTimes(1);
    expect((URL as any).createObjectURL).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("keeps the export dialog open and says why when the server refuses", async () => {
    const user = userEvent.setup();
    mockExport.mockRejectedValue({ status: 403, message: "Analytics view is not available" });
    renderWithQuery(<AnalyticsWorkspace />);
    await screen.findByText("New leads added");
    await user.click(screen.getByRole("button", { name: /Export report/ }));
    await user.click(await screen.findByRole("button", { name: "Download JSON" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Analytics view is not available");
    expect(screen.getByRole("dialog", { name: "Export analytics" })).toBeInTheDocument();
  });

  it("shows a load failure with a retry that reads again", async () => {
    const user = userEvent.setup();
    mockOverview.mockRejectedValueOnce({ status: 500, message: "Server error" });
    renderWithQuery(<AnalyticsWorkspace />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/./);
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("New leads added")).toBeInTheDocument();
    expect(mockOverview).toHaveBeenCalledTimes(2);
  });

  it("drops the previous person's results when the account changes", async () => {
    const { again } = renderWithQuery(<AnalyticsWorkspace />);
    await screen.findAllByText("₹12.5 L");
    mockOverview.mockResolvedValue(overview(null));
    mockUserId = "u2";
    again(<AnalyticsWorkspace />);
    await waitFor(() => expect(screen.queryAllByText("₹12.5 L")).toHaveLength(0));
    expect((await screen.findAllByText("Hidden")).length).toBeGreaterThan(0);
  });

  it("closes an open dialog the moment analytics.view is revoked", async () => {
    const user = userEvent.setup();
    const { again } = renderWithQuery(<AnalyticsWorkspace />);
    await screen.findByText("New leads added");
    await user.click(screen.getByRole("button", { name: /Export report/ }));
    await screen.findByRole("dialog", { name: "Export analytics" });
    mockEntitlement = entitlement(["crm.workspace.open"]);
    again(<AnalyticsWorkspace />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Analytics is not part of your Sales CRM access")).toBeInTheDocument();
  });

  describe("Export report dialog", () => {
    const openExport = async (user: ReturnType<typeof userEvent.setup>) => {
      renderWithQuery(<AnalyticsWorkspace />);
      await screen.findByText("New leads added");
      await user.click(screen.getByRole("button", { name: /Export report/ }));
      return screen.findByRole("dialog", { name: "Export analytics" });
    };
    const captureDownloads = () => {
      const saved: Array<{ name: string; blob?: unknown }> = [];
      (URL as any).createObjectURL = jest.fn((blob: unknown) => { saved.push({ name: "", blob }); return "blob:test"; });
      const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved[saved.length - 1].name = this.download; });
      return { saved, restore: () => click.mockRestore() };
    };
    const textOf = (blob: Blob) => new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blob); });

    it("offers the PDF as the primary action and the JSON as the secondary one, and explains both", async () => {
      const user = userEvent.setup();
      const dialog = await openExport(user);
      const pdf = within(dialog).getByRole("button", { name: "Download PDF" });
      const json = within(dialog).getByRole("button", { name: "Download JSON" });
      expect(pdf.className).toContain("ui-btn-primary");
      expect(json.className).toContain("ui-btn-secondary");
      expect(json.className).not.toContain("ui-btn-primary");
      expect(dialog).toHaveTextContent(/PDF is a formatted report/);
      expect(dialog).toHaveTextContent(/JSON is the machine-readable export/);
      expect(dialog).toHaveTextContent(/records the download in the export log/);
      expect(screen.queryByRole("button", { name: /Export JSON/ })).not.toBeInTheDocument();
    });

    it("keeps the explanation notice as one flowing block, not separate flex columns", async () => {
      const user = userEvent.setup();
      const dialog = await openExport(user);
      const notice = within(dialog).getByText(/PDF/, { selector: "strong" }).closest("[class*=ui-notice]") as HTMLElement;
      expect(notice.children).toHaveLength(1); // a single text container, so the notice cannot lay its words out in flex columns
      expect(notice.children[0].tagName).toBe("SPAN");
      expect(notice).toHaveTextContent(/PDF is a formatted report for reading and sharing. JSON is the machine-readable export/);
    });

    it("builds the PDF from the applied filters, names the file, and never calls the audited JSON endpoint", async () => {
      const user = userEvent.setup();
      renderWithQuery(<AnalyticsWorkspace />);
      await screen.findByText("New leads added");
      await screen.findByRole("option", { name: "Omar Owner" });
      await user.selectOptions(screen.getByLabelText("Owner"), "o1");
      await user.click(screen.getByRole("button", { name: "Apply filters" }));
      await waitFor(() => expect(mockOverview).toHaveBeenLastCalledWith(expect.objectContaining({ ownerId: "o1" }), expect.anything()));
      const { saved, restore } = captureDownloads();
      await user.click(screen.getByRole("button", { name: /Export report/ }));
      await user.click(await screen.findByRole("button", { name: "Download PDF" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      for (const read of [mockOverview, mockManagers, mockLifecycle]) expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ ownerId: "o1" }));
      expect(mockExport).not.toHaveBeenCalled();
      expect(saved).toHaveLength(1);
      expect(saved[0].name).toMatch(/^Sales_CRM_Analytics_Report_\d{4}-\d{2}-\d{2}\.pdf$/);
      const blob = saved[0].blob as Blob;
      expect(blob.type).toBe("application/pdf");
      const text = await textOf(blob);
      expect(text).toMatch(/^%PDF-1\.4/);
      expect(text).toContain("Sales CRM Analytics Report");
      expect(text).toContain("Omar Owner");
      restore();
    });

    it("does not use filter changes that were not applied", async () => {
      const user = userEvent.setup();
      renderWithQuery(<AnalyticsWorkspace />);
      await screen.findByText("New leads added");
      await screen.findByRole("option", { name: "Omar Owner" });
      await user.selectOptions(screen.getByLabelText("Owner"), "o1"); // chosen, not applied
      const { restore } = captureDownloads();
      await user.click(screen.getByRole("button", { name: /Export report/ }));
      await user.click(await screen.findByRole("button", { name: "Download PDF" }));
      await waitFor(() => expect(mockLifecycle).toHaveBeenCalled());
      expect(mockLifecycle.mock.calls[0][0]).not.toHaveProperty("ownerId");
      restore();
    });

    it("keeps the dialog open with a clear message when the PDF cannot be created, and downloads nothing", async () => {
      const user = userEvent.setup();
      const dialog = await openExport(user);
      mockLifecycle.mockRejectedValue({ status: 500, message: "Lifecycle is unavailable" });
      const { saved, restore } = captureDownloads();
      await user.click(within(dialog).getByRole("button", { name: "Download PDF" }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("The PDF report could not be created. Lifecycle is unavailable");
      expect(screen.getByRole("dialog", { name: "Export analytics" })).toBeInTheDocument();
      expect(saved).toHaveLength(0);
      expect(within(dialog).getByRole("button", { name: "Download PDF" })).toBeEnabled();
      restore();
    });

    it("still saves the server JSON under the server name, and a JSON refusal keeps the dialog open", async () => {
      const user = userEvent.setup();
      const dialog = await openExport(user);
      const { saved, restore } = captureDownloads();
      await user.click(within(dialog).getByRole("button", { name: "Download JSON" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(mockExport).toHaveBeenCalledTimes(1);
      expect(saved[0].name).toBe("crm-analytics-2026-11-01-to-2026-11-16.json");
      restore();
      mockExport.mockRejectedValue({ status: 403, message: "Analytics view is not available" });
      await user.click(screen.getByRole("button", { name: /Export report/ }));
      await user.click(await screen.findByRole("button", { name: "Download JSON" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Analytics view is not available");
      expect(screen.getByRole("dialog", { name: "Export analytics" })).toBeInTheDocument();
    });
  });
});
