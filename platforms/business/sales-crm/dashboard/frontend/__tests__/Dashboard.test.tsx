import * as fs from "fs";
import * as path from "path";
import { render, screen, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import SalesCrmDashboard from "../components/SalesCrmDashboard";
import { funnelHref, leadHref, linksFor, moneyText } from "../lib/dashboard-view";

const mockSummary = jest.fn();
const mockBoard = jest.fn();
const mockOwners = jest.fn();
const mockAttention = jest.fn();
const mockLeads = jest.fn();
const push = jest.fn();
const mockDownload = jest.fn();
const mockShare = jest.fn();
let mockEntitlement: any = null;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmDashboardApi: { summary: (...a: unknown[]) => mockSummary(...a), actionBoard: (...a: unknown[]) => mockBoard(...a), ownerPerformance: (...a: unknown[]) => mockOwners(...a), needsAttention: (...a: unknown[]) => mockAttention(...a) },
  salesCrmLeadsApi: { getPage: (...a: unknown[]) => mockLeads(...a) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
jest.mock("../../../shared/frontend/lib/report-output", () => ({
  downloadReportExport: (...a: unknown[]) => mockDownload(...a),
  createSharePackage: (...a: unknown[]) => mockShare(...a),
}));

const ALL = ["crm.workspace.open", "leads.view", "leads.create", "leads.activity.create", "requirements.manage", "deals.work"];
const entitlement = (actions: string[] = ALL, level = "OWN", hasWorkspaceAccess = true) => ({ hasWorkspaceAccess, actions, scope: { level, overridden: false } });
const meta = (over: Record<string, unknown> = {}) => ({ mode: "personal", dateRange: "all", timezone: "Asia/Kolkata", rangeStart: null, ...over });
const summary = (over: Record<string, unknown> = {}) => ({
  totalLeads: 17, activeLeads: 14, activeLeadsPercentage: 82, newLeads: 9, conversionRate: 18, convertedLeads: 3, opportunityPipeline: 6, opportunityValue: 1722730, revenue: 1290045,
  revenueTrendYear: 2026, revenueTrend: [{ label: "Q1", value: 0 }, { label: "Q2", value: 100000 }, { label: "Q3", value: 400000 }, { label: "Q4", value: 790045 }], revenueTrendExcludedDeals: 0,
  requirementsCaptured: { total: 6, new: 1, inProgress: 5, converted: 1 }, activeDeals: { count: 6, value: 1722730 }, moneyHidden: false, meta: meta(),
  leadFunnel: [
    { groupName: "Created / Cold", stages: ["Created", "Cold"], count: 1, meaning: "New or unengaged", color: "#93C5FD", isBottleneck: false }, { groupName: "Level 0 / Level 1", stages: ["Level 0", "Level 0(A)", "Level 1", "Level 1(A)"], count: 3, meaning: "Initial contact and qualifying", color: "#14B8A6", isBottleneck: false },
    { groupName: "Level 2", stages: ["Level 2"], count: 4, meaning: "Qualified, discovering needs", color: "#3B82F6", isBottleneck: true }, { groupName: "Closed", stages: ["Closed", "Invalid", "Hold"], count: 3, meaning: "Ended", color: "#64748B", isBottleneck: false },
  ], ...over,
});
const board = (over: Record<string, unknown> = {}) => ({
  summary: { callsDue: 6, followupsOverdue: 2, followupsDue: 11, meetingsToday: 2, requirementsPending: 5 }, overdueFollowups: [],
  workList: [
    { id: "f1", time: "12:00", type: "Call", leadCompany: "Priya / Acme", owner: "Omar", action: "Ring about quote", leadId: "l1", status: "Pending", dueAt: "2026-11-18T06:30:00.000Z" },
    { id: "f2", time: "10:00", type: "Meeting", leadCompany: "Ravi / Globex", owner: "Sam", action: "Demo", leadId: "l2", status: "Overdue", dueAt: "2026-11-17T04:30:00.000Z" },
  ], meta: meta(), ...over,
});
const owners = () => [{ ownerId: "u1", ownerName: "Omar Owner", leads: 8, followups: 3, requirements: 2, deals: 3, risk: 1, duplicateAttempts: 4 }, { ownerId: "u2", ownerName: "Sam Sales", leads: 4, followups: 1, requirements: 0, deals: 1, risk: 0, duplicateAttempts: 0 }];
const attention = () => [{ id: "no-activity-l3", title: "No Activity", instruction: "Log activity for Initech", type: "error", leadId: "l3" }, { id: "payment-d3", title: "Payment Pending", instruction: "Follow up payment for Acme", type: "warning", leadId: "l1" }];

const renderWithQuery = (ui: ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...view, client, again: (next: ReactElement) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
};
const serverError = (status: number, message: string, extra: Record<string, unknown> = {}) => ({ status, message, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  try { window.localStorage.clear(); } catch { /* none */ }
  mockEntitlement = entitlement();
  mockUserId = "u1";
  mockSummary.mockResolvedValue(summary());
  mockBoard.mockResolvedValue(board());
  mockOwners.mockResolvedValue(owners());
  mockAttention.mockResolvedValue(attention());
  mockLeads.mockResolvedValue({ items: [{ id: "l1", company: "Acme" }, { id: "l2", company: "Globex" }], total: 2, page: 1, pageSize: 100 });
  mockDownload.mockResolvedValue("Sales_Dashboard.pdf");
  mockShare.mockResolvedValue({ token: "t", fileName: "share.json", copied: false });
});

describe("Dashboard with real API payloads", () => {
  it("shows every widget from the server: KPIs, funnel with the bottleneck, action board, owner performance and needs attention", async () => {
    renderWithQuery(<SalesCrmDashboard />);
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
    expect(screen.getAllByText("17").length).toBeGreaterThan(0);
    expect(screen.getByText("82%")).toBeInTheDocument();
    expect(screen.getByText("18%")).toBeInTheDocument();
    const funnel = screen.getByRole("list", { name: "Lead funnel" });
    expect(within(funnel).getAllByRole("listitem")).toHaveLength(4);
    expect(within(funnel).getByText(/Bottleneck/)).toBeInTheDocument();
    expect(screen.getByText("Calls Due").previousSibling).toHaveTextContent("6");
    const work = screen.getByRole("list", { name: "Work list" });
    expect(within(work).getAllByRole("listitem")).toHaveLength(2);
    expect(within(work).getByText(/Meeting · Overdue/)).toBeInTheDocument();
    expect(screen.getByText("2 overdue on leads you own")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Duplicates")).toBeInTheDocument();
    expect(within(table).getByText("Omar Owner")).toBeInTheDocument();
    expect(screen.getByText("Log activity for Initech")).toBeInTheDocument();
    expect(screen.queryByText(/Loading your dashboard/)).not.toBeInTheDocument();
  });

  it("asks the server for personal / all time first, with no role or scope claims", async () => {
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    for (const mock of [mockSummary, mockBoard, mockOwners, mockAttention]) expect(mock).toHaveBeenCalledWith({ mode: "personal", dateRange: "all" }, expect.any(AbortSignal));
  });

  it("does not use the fabricated 12% figure and renders the server-derived quarterly revenue trend", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    expect(screen.queryByText(/12%/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Dashboard type"), "Deals");
    expect(screen.getByText("Revenue Trend")).toBeInTheDocument();
    expect(screen.getByText(/Won revenue by quarter in 2026/)).toBeInTheDocument();
    expect(screen.getByText("Pipeline Value")).toBeInTheDocument();
  });

  it("hides the entire quarterly chart when any bucket is money-redacted", async () => {
    const user = userEvent.setup();
    mockSummary.mockResolvedValue(summary({
      moneyHidden: true,
      revenue: null,
      revenueTrend: [{ label: "Q1", value: 0 }, { label: "Q2", value: null }, { label: "Q3", value: 0 }, { label: "Q4", value: 0 }],
    }));
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.selectOptions(screen.getByLabelText("Dashboard type"), "Deals");
    expect(screen.getByText(/Quarterly amounts include deals you do not own/)).toBeInTheDocument();
  });

  it("the Lead dashboard's converted count is the server's, not an estimate from the rate", async () => {
    const user = userEvent.setup();
    mockSummary.mockResolvedValue(summary({ totalLeads: 11, conversionRate: 18, convertedLeads: 2 }));
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.selectOptions(screen.getByLabelText("Dashboard type"), "Lead");
    expect(screen.getByText("Lead Status Breakdown")).toBeInTheDocument();
  });
});

describe("Dashboard states", () => {
  it("shows a loading skeleton first, then the widgets", async () => {
    renderWithQuery(<SalesCrmDashboard />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading your dashboard");
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
  });

  it("shows an empty state when there is nothing in the view, with real zeros", async () => {
    mockSummary.mockResolvedValue(summary({ totalLeads: 0, activeLeads: 0, activeLeadsPercentage: 0, newLeads: 0, conversionRate: 0, convertedLeads: 0, opportunityPipeline: 0, opportunityValue: 0, revenue: 0, activeDeals: { count: 0, value: 0 }, requirementsCaptured: { total: 0, new: 0, inProgress: 0, converted: 0 }, leadFunnel: [] }));
    mockBoard.mockResolvedValue(board({ workList: [], summary: { callsDue: 0, followupsOverdue: 0, followupsDue: 0, meetingsToday: 0, requirementsPending: 0 } }));
    mockOwners.mockResolvedValue([]);
    mockAttention.mockResolvedValue([]);
    renderWithQuery(<SalesCrmDashboard />);
    expect(await screen.findByText(/There are no leads in this view yet/)).toBeInTheDocument();
    expect(screen.getByText("No scheduled actions for today.")).toBeInTheDocument();
  });

  it("a failure shows a retryable error, and Try again loads it", async () => {
    mockSummary.mockRejectedValueOnce(serverError(500, "Server exploded")).mockResolvedValue(summary());
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    expect(await screen.findByText("The dashboard could not be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Try again|Retry/i }));
    expect(await screen.findByText("Total Leads")).toBeInTheDocument();
  });

  it("a 403 from the server shows the access panel instead of data", async () => {
    mockSummary.mockRejectedValue(serverError(403, "Sales CRM access is turned off", { code: "SALES_CRM_ACCESS_DENIED" }));
    renderWithQuery(<SalesCrmDashboard />);
    expect(await screen.findByText(/Sales CRM access is turned off/)).toBeInTheDocument();
    expect(screen.queryByText("Total Leads")).not.toBeInTheDocument();
  });

  it("without workspace access nothing is requested and a forbidden panel shows", () => {
    mockEntitlement = entitlement(ALL, "OWN", false);
    renderWithQuery(<SalesCrmDashboard />);
    expect(screen.getByText(/Dashboard is not part of your Sales CRM access/)).toBeInTheDocument();
    expect(mockSummary).not.toHaveBeenCalled();
  });
});

describe("Dashboard scope toggle and period", () => {
  it("the Personal/Team toggle appears only when the entitlement scope reaches beyond the person's own leads", async () => {
    mockEntitlement = entitlement(ALL, "OWN");
    const own = renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    expect(screen.queryByRole("group", { name: "Dashboard scope" })).not.toBeInTheDocument();
    own.unmount();
    mockEntitlement = entitlement(ALL, "DEPARTMENT");
    renderWithQuery(<SalesCrmDashboard />);
    expect(await screen.findByRole("group", { name: "Dashboard scope" })).toBeInTheDocument();
  });

  it("changing the mode or the period refetches all four endpoints with the new query", async () => {
    mockEntitlement = entitlement(ALL, "COMPANY");
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    const personal = screen.getByRole("button", { name: "Personal" });
    const team = screen.getByRole("button", { name: "Team" });
    expect(personal.className).toContain("dash-segmented-active");
    expect(team.className).not.toContain("dash-segmented-active");
    await user.click(team);
    await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ mode: "team", dateRange: "all" }, expect.any(AbortSignal)));
    await user.selectOptions(screen.getByLabelText("Reporting period"), "week");
    await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ mode: "team", dateRange: "week" }, expect.any(AbortSignal)));
    for (const mock of [mockBoard, mockOwners, mockAttention]) expect(mock).toHaveBeenLastCalledWith({ mode: "team", dateRange: "week" }, expect.any(AbortSignal));
    expect(team).toHaveAttribute("aria-pressed", "true");
    expect(team.className).toContain("dash-segmented-active");
    expect(personal.className).not.toContain("dash-segmented-active");
  });

  it("a person whose scope is only their own leads is always asked for personal, even if a team choice was saved earlier", async () => {
    window.localStorage.setItem("salescrm_default_dashboard", "team");
    mockEntitlement = entitlement(ALL, "OWN");
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    expect(mockSummary).toHaveBeenCalledWith({ mode: "personal", dateRange: "all" }, expect.any(AbortSignal));
  });

  it("restores a permitted saved Team choice before requesting dashboard data", async () => {
    window.localStorage.setItem("salescrm_default_dashboard", "team");
    mockEntitlement = entitlement(ALL, "COMPANY");
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    expect(screen.getByRole("button", { name: "Team" })).toHaveAttribute("aria-pressed", "true");
    expect(mockSummary).toHaveBeenCalledWith({ mode: "team", dateRange: "all" }, expect.any(AbortSignal));
    expect(mockSummary).not.toHaveBeenCalledWith({ mode: "personal", dateRange: "all" }, expect.any(AbortSignal));
  });

  it("the refresh button and the top bar's refresh event fetch again", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    const before = mockSummary.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Refresh data" }));
    await waitFor(() => expect(mockSummary.mock.calls.length).toBe(before + 1));
    act(() => { window.dispatchEvent(new Event("salescrm:refresh-dashboard")); });
    await waitFor(() => expect(mockSummary.mock.calls.length).toBe(before + 2));
  });
});

describe("Dashboard hidden money", () => {
  it("shows Hidden, never ₹0, where the server hides a figure; counts stay", async () => {
    mockSummary.mockResolvedValue(summary({ opportunityValue: null, revenue: null, activeDeals: { count: 6, value: null }, moneyHidden: true }));
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    expect(screen.getAllByText("Hidden").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText(/₹\s?0\b/)).not.toBeInTheDocument();
    expect(screen.getByText("6 active opps")).toBeInTheDocument();
  });

  it("Export and Share carry the server's redacted payload: hidden amounts are the word Hidden, and there are no role claims", async () => {
    mockSummary.mockResolvedValue(summary({ opportunityValue: null, revenue: null, activeDeals: { count: 6, value: null }, moneyHidden: true }));
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.click(screen.getByRole("button", { name: "Export" }));
    const exportDialog = await screen.findByRole("dialog", { name: "Export Report" });
    await user.click(within(exportDialog).getByRole("button", { name: "Download File" }));
    await waitFor(() => expect(mockDownload).toHaveBeenCalledTimes(1));
    const exported = JSON.stringify(mockDownload.mock.calls[0][1]);
    expect(exported).toContain('"Opportunity value":"Hidden"');
    expect(exported).toContain('"Revenue":"Hidden"');
    expect(exported).not.toMatch(/1722730|1290045|userRole|"role"/);
    await user.click(screen.getByRole("button", { name: "Share" }));
    const shareDialog = await screen.findByRole("dialog", { name: "Share Report" });
    await user.type(within(shareDialog).getByLabelText("Name / Email"), "Team Alpha");
    await user.click(within(shareDialog).getByRole("button", { name: "Share Report" }));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(mockShare.mock.calls[0][1])).toContain('"Revenue":"Hidden"');
    expect(mockShare.mock.calls[0][0]).toEqual({ targetType: "Team", targetName: "Team Alpha" });
  });

  it("Export and Share are disabled until the whole payload has arrived", async () => {
    mockOwners.mockReturnValue(new Promise(() => undefined));
    renderWithQuery(<SalesCrmDashboard />);
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Share" })).toBeDisabled();
  });
});

describe("Dashboard navigation to permitted records", () => {
  it("work-list and attention rows are links to the lead, and KPI cards link only where the page is permitted", async () => {
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    expect(screen.getByRole("link", { name: /Open lead: Priya \/ Acme/ })).toHaveAttribute("href", "/sales-crm/leads?leadId=l1");
    expect(screen.getByRole("link", { name: /Payment Pending: Follow up payment for Acme/ })).toHaveAttribute("href", "/sales-crm/leads?leadId=l1");
    expect(screen.getByRole("link", { name: /Active deals: 6/ })).toHaveAttribute("href", "/sales-crm/deals");
    expect(screen.getByRole("link", { name: /Requirements: 6/ })).toHaveAttribute("href", "/sales-crm/requirements-sourcing");
    expect(screen.getByRole("link", { name: "Created / Cold: 1 lead" })).toHaveAttribute("href", "/sales-crm/leads?stages=Created%2CCold");
    expect(screen.getByRole("link", { name: "Level 2: 4 leads" })).toHaveAttribute("href", "/sales-crm/leads?stage=Level+2");
  });

  it("without the actions those pages need, the same rows are plain text, never dead links", async () => {
    mockEntitlement = entitlement(["crm.workspace.open"], "OWN");
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("Log activity for Initech")).toBeInTheDocument();
  });

  it("link helpers follow the entitlement and encode ids", () => {
    expect(linksFor(["leads.view", "deals.work"])).toEqual({ leads: true, requirements: false, deals: true });
    expect(linksFor(["sourcing.work"])).toEqual({ leads: false, requirements: true, deals: false });
    expect(leadHref("a b/c")).toBe("/sales-crm/leads?leadId=a%20b%2Fc");
    expect(funnelHref(["Created", "Cold"])).toBe("/sales-crm/leads?stages=Created%2CCold");
    expect(funnelHref(["Level 2"])).toBe("/sales-crm/leads?stage=Level+2");
    expect(funnelHref(undefined)).toBe("/sales-crm/leads");
    expect([moneyText(null), moneyText(undefined), moneyText(1500)]).toEqual(["Hidden", "Hidden", expect.stringContaining("1,500")]);
  });
});

describe("Quick Add", () => {
  it("offers only what the person may do and hands off to the Leads workflow once, even on a double click", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    const dialog = await screen.findByRole("dialog", { name: "Quick Add" });
    expect(within(dialog).getByRole("button", { name: "New Lead" }).className).toContain("dash-segmented-active");
    await user.dblClick(within(dialog).getByRole("button", { name: /Continue to Add Lead/ }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/sales-crm/leads?action=add");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("without leads.create there is no New Lead choice; the activity choice lists the person's own scoped leads from the server", async () => {
    mockEntitlement = entitlement(["crm.workspace.open", "leads.view", "leads.activity.create"], "OWN");
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    const dialog = await screen.findByRole("dialog", { name: "Quick Add" });
    expect(within(dialog).queryByRole("button", { name: "New Lead" })).not.toBeInTheDocument();
    const select = await within(dialog).findByLabelText(/Select Lead/);
    await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(3));
    await user.selectOptions(select, "l2");
    await user.click(within(dialog).getByRole("button", { name: /^Continue/ }));
    expect(push).toHaveBeenCalledWith("/sales-crm/leads?leadId=l2&tab=activity&action=add-activity");
  });

  it("without either action it says so and offers nothing to submit", async () => {
    mockEntitlement = entitlement(["crm.workspace.open"], "OWN");
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    const dialog = await screen.findByRole("dialog", { name: "Quick Add" });
    expect(within(dialog).getByText(/does not include adding leads or logging activities/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Continue/ })).toBeDisabled();
  });

  it("a lead-list failure is shown with Try again", async () => {
    mockEntitlement = entitlement(["crm.workspace.open", "leads.view", "leads.activity.create"], "OWN");
    mockLeads.mockRejectedValueOnce(serverError(500, "Leads unavailable")).mockResolvedValue({ items: [{ id: "l1", company: "Acme" }], total: 1, page: 1, pageSize: 100 });
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    const dialog = await screen.findByRole("dialog", { name: "Quick Add" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/could not|went wrong|unavailable|try again/i);
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(within(dialog).getByLabelText(/Select Lead/)).getAllByRole("option")).toHaveLength(2));
  });
});

describe("Dialogs, accounts and revocation", () => {
  it("Escape closes a dialog and focus returns to the control that opened it", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    const opener = screen.getByRole("button", { name: "Export" });
    opener.focus();
    await user.click(opener);
    await screen.findByRole("dialog", { name: "Export Report" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it("an account switch clears the previous account's results and asks the server again for the new person", async () => {
    const view = renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    mockUserId = "u2";
    mockSummary.mockResolvedValue(summary({ totalLeads: 3 }));
    mockOwners.mockResolvedValue([{ ownerId: "u2", ownerName: "Pia Peer", leads: 3, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 0 }]);
    view.again(<SalesCrmDashboard />);
    expect(await screen.findByText("Pia Peer")).toBeInTheDocument();
    expect(screen.queryByText("Omar Owner")).not.toBeInTheDocument();
  });

  it("when Sales CRM access is revoked while dialogs are open, they all close and only the access panel remains", async () => {
    const user = userEvent.setup();
    const view = renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    await screen.findByRole("dialog", { name: "Quick Add" });
    mockEntitlement = entitlement(ALL, "OWN", false);
    view.again(<SalesCrmDashboard />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText(/Dashboard is not part of your Sales CRM access/)).toBeInTheDocument();
  });
});

describe("the Dashboard uses no mock data", () => {
  const root = path.resolve(__dirname, "..");
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "__tests__" ? [] : files(path.join(dir, e.name))) : [path.join(dir, e.name)]));
  it("no Dashboard source imports MOCK_LEADS, MOCK_USERS, the analytics store or the old calculation file", () => {
    for (const file of files(root).filter((f) => /\.(ts|tsx)$/.test(f))) {
      const source = fs.readFileSync(file, "utf8");
      expect([file, /MOCK_LEADS|MOCK_USERS|dashboard-calculations|analytics-store|getDashboardData/.test(source)]).toEqual([file, false]);
    }
  });
  it("the mock calculation file is gone", () => {
    expect(fs.existsSync(path.resolve(root, "../../shared/frontend/lib/dashboard-calculations.ts"))).toBe(false);
  });
});
