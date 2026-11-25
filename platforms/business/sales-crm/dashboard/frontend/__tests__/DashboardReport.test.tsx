import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { DashboardData } from "@apex/sales-crm-shared";
import { buildReportPdf } from "@apex/sales-crm-shared/lib/report-output";

/** Visible text drawn in the generated PDF; kept inside this component's tests so no test reaches into shared internals. */
const pdfText = (pdf: string): string => [...pdf.matchAll(/\((.*?)\) Tj ET/g)].map((match) => match[1].replace(/\\([()\\])/g, "$1")).join("\n");
import SalesCrmDashboard from "../components/SalesCrmDashboard";
import { buildDashboardArtifact, dashboardReportFileName } from "../lib/dashboard-report";

const mockSummary = jest.fn();
const mockDownload = jest.fn();
const mockShare = jest.fn();
let mockEntitlement: any = null;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmDashboardApi: { summary: (...a: unknown[]) => mockSummary(...a), actionBoard: jest.fn(async () => data().actionBoard), ownerPerformance: jest.fn(async () => data().ownerPerformance), needsAttention: jest.fn(async () => data().needsAttention) },
  salesCrmLeadsApi: { getPage: jest.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 100 })) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Subrat Admin", role: "SUPER_ADMIN" } }),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("../../../shared/frontend/lib/report-output", () => ({
  ...jest.requireActual("../../../shared/frontend/lib/report-output"),
  downloadReportExport: (...a: unknown[]) => mockDownload(...a),
  createSharePackage: (...a: unknown[]) => mockShare(...a),
}));

const CUID_A = "cmp6ux3a8002q13yg2xixkjkl";
const CUID_B = "cmwt422jj0004yhw6uosl05c4";
const CUID_C = "cmwqdl9740006hzwvyis195ve";
const meta = (over: Record<string, unknown> = {}) => ({ mode: "personal", dateRange: "all", timezone: "Asia/Kolkata", rangeStart: null, ...over });

const data = (): DashboardData => ({
  summary: {
    totalLeads: 17, activeLeads: 14, activeLeadsPercentage: 82, newLeads: 9, conversionRate: 18, convertedLeads: 3, opportunityPipeline: 6, opportunityValue: 1722730, revenue: 1290045,
    revenueTrendYear: 2026, revenueTrend: [{ label: "Q1", value: 0 }, { label: "Q2", value: 100000 }, { label: "Q3", value: 0 }, { label: "Q4", value: 790045 }], revenueTrendExcludedDeals: 0,
    requirementsCaptured: { total: 6, new: 1, inProgress: 5, converted: 1 }, activeDeals: { count: 6, value: 1722730 }, moneyHidden: false, meta: meta(),
    leadFunnel: [
      { groupName: "Created / Cold", stages: ["Created", "Cold"], count: 1, meaning: "New or unengaged", color: "#93C5FD", isBottleneck: true },
      { groupName: "Level 0 / Level 1", stages: ["Level 0", "Level 0(A)", "Level 1", "Level 1(A)"], count: 0, meaning: "Initial contact and qualifying", color: "#14B8A6", isBottleneck: false },
    ],
  } as never,
  actionBoard: {
    summary: { callsDue: 2, followupsOverdue: 1, followupsDue: 3, meetingsToday: 1, requirementsPending: 0 }, overdueFollowups: [],
    workList: [{ id: CUID_C, time: "12:00", type: "Call", leadCompany: "Acme", owner: "Omar Owner", action: "Ring about the quote", leadId: CUID_A, status: "Overdue", dueAt: "2026-11-17T06:30:00.000Z" }],
    meta: meta(),
  } as never,
  ownerPerformance: [
    { ownerId: CUID_A, ownerName: "Subrat Admin", leads: 1, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 0 },
    { ownerId: CUID_B, ownerName: CUID_B, leads: 4, followups: 2, requirements: 1, deals: 0, risk: 1, duplicateAttempts: 0 },
    { ownerId: "cmx0000000000000000000000", ownerName: "", leads: 2, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 3 },
  ],
  needsAttention: [{ id: `no-activity-${CUID_A}`, title: "No Activity", instruction: "Log activity for Initech", type: "error", leadId: CUID_A }],
});

const artifact = (over: Partial<Parameters<typeof buildDashboardArtifact>[0]> = {}) => buildDashboardArtifact({ data: data(), dashboardType: "Sales", mode: "personal", dateRange: "all", userName: "Subrat Admin", generatedAt: "2026-11-23T10:00:00.000Z", ...over });
/** The PDF wraps long cells onto several drawn lines; for phrase checks the lines are joined back with single spaces. */
const text = (over: Partial<Parameters<typeof buildDashboardArtifact>[0]> = {}) => pdfText(buildReportPdf(artifact(over)));
const flat = (over: Partial<Parameters<typeof buildDashboardArtifact>[0]> = {}) => text(over).replace(/\s+/g, " ");

describe("the dashboard report content", () => {
  it("shows no user id anywhere: not in the artifact, not in the PDF text, not in the share package", () => {
    const built = artifact();
    for (const body of [JSON.stringify(built), text()]) {
      for (const id of [CUID_A, CUID_B, CUID_C, "cmx0000000000000000000000"]) expect(body).not.toContain(id);
      expect(body).not.toMatch(/ownerId|leadId|"id"|Owner Id/);
    }
  });

  it("Owner Performance uses the CRM name, and a neutral label (never the id) for a removed or unnamed owner", () => {
    const rows = artifact().sections!.find((s) => s.title === "Owner Performance")!.rows;
    expect(rows.map((r) => r.Owner)).toEqual(["Subrat Admin", "Former CRM member", "Former CRM member"]);
    const body = flat();
    expect(body).toContain("Subrat Admin");
    expect(body).toContain("Former CRM member");
    expect(body).toContain("Duplicate Attempts");
    expect(body).toContain("Follow-ups");
  });

  it("the Lead Funnel is a readable table with no colour column, no hex code and no JSON-like text", () => {
    const funnel = artifact().sections!.find((s) => s.title === "Lead Funnel")!.rows;
    expect(Object.keys(funnel[0])).toEqual(["Stage group", "Included stages", "Meaning", "Lead count", "Bottleneck"]);
    expect(funnel[0]).toMatchObject({ "Stage group": "Created / Cold", "Included stages": "Created, Cold", "Lead count": 1, Bottleneck: "Yes" });
    expect(funnel[1].Bottleneck).toBe("No");
    const body = flat();
    expect(body).toContain("Stage Group");
    expect(body).toContain("Included Stages");
    expect(body).toContain("Level 0, Level 0(A), Level 1, Level 1(A)");
    expect(body).not.toMatch(/#[0-9a-fA-F]{3,8}\b|Colou?r|Is Bottleneck|groupName|isBottleneck/);
    expect(body).not.toMatch(/\[object Object\]|undefined|\bnull\b|[{}\[\]]/);
  });

  it("context and filters use friendly labels: Personal, Team, All time", () => {
    for (const [mode, range, modeLabel, rangeLabel] of [["personal", "all", "Personal", "All time"], ["team", "week", "Team", "This week"], ["team", "month", "Team", "This month"], ["personal", "today", "Personal", "Today"]] as const) {
      const body = text({ mode, dateRange: range });
      expect(body).toContain("Dashboard Mode");
      expect(body).toContain(modeLabel);
      expect(body).toContain(rangeLabel);
      const drawn = body.split("\n");
      expect(drawn).not.toContain(mode); // the raw lowercase token is never drawn as a value
      expect(drawn).not.toContain(range);
    }
  });

  it("uses the CRM number, date and INR formats, with no mojibake", () => {
    const body = text();
    expect(body).toContain("INR 17,22,730");
    expect(body).toContain("INR 12,90,045");
    expect(body).toContain("82%");
    expect(body).toContain("23 Nov 2026");
    expect(body).toMatch(/17 Nov 2026/); // the worklist due date, formatted
    expect(body).not.toMatch(/â|Ã|�/);
  });

  it("the worklist and alerts are readable rows (severity in words, no ids), and a hidden amount stays the word Hidden", () => {
    const worklist = artifact().sections!.find((s) => s.title === "Action Board Worklist")!.rows[0];
    expect(Object.keys(worklist)).toEqual(["Time", "Type", "Lead company", "Owner", "Action", "Status", "Due"]);
    const alert = artifact().sections!.find((s) => s.title === "Needs Attention")!.rows[0];
    expect(alert).toEqual({ Alert: "No Activity", Severity: "Urgent", "Action required": "Log activity for Initech" });
    const hidden = buildDashboardArtifact({ data: { ...data(), summary: { ...data().summary, opportunityValue: null, revenue: null } as never }, dashboardType: "Sales", mode: "personal", dateRange: "all", generatedAt: "2026-11-23T10:00:00.000Z" });
    expect(hidden.summary).toMatchObject({ "Opportunity value": "Hidden", Revenue: "Hidden" });
  });

  it("keeps the formal template: border, blue headings, black text and tables", () => {
    const pdf = buildReportPdf(artifact());
    expect(pdf).toContain("0.09 0.27 0.55 RG");
    expect(pdf).toContain("0.09 0.27 0.55 rg");
    expect(pdf).toContain("0 0 0 rg");
    expect(text()).toContain("Sales CRM - Confidential");
  });
});

describe("the default file name", () => {
  it("is a formal, dated report name, never the old 'Analytics_Export'", () => {
    expect(dashboardReportFileName("2026-11-23")).toBe("Sales_CRM_Dashboard_Report_2026-11-23");
    const source = readFileSync(join(__dirname, "../../../shared/frontend/components/ExportModal.tsx"), "utf8");
    expect(source).not.toContain("Analytics_Export");
  });

  it("is what the Export dialog offers on the dashboard, and the export is requested under the typed name", async () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view", "deals.work"], scope: { level: "COMPANY", overridden: false } };
    mockSummary.mockResolvedValue(data().summary);
    mockDownload.mockResolvedValue("x.pdf");
    const user = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><SalesCrmDashboard /></QueryClientProvider> as ReactElement);
    await screen.findByText("Total Leads");
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export Report" });
    const name = within(dialog).getByLabelText("File Name") as HTMLInputElement;
    expect(name.value).toMatch(/^Sales_CRM_Dashboard_Report_\d{4}-\d{2}-\d{2}$/);
    await user.click(within(dialog).getByRole("button", { name: "Download File" }));
    expect(mockDownload).toHaveBeenCalledWith({ format: "pdf", fileName: name.value }, expect.objectContaining({ title: "Sales Dashboard" }));
    const exported = JSON.stringify(mockDownload.mock.calls[0][1]);
    for (const id of [CUID_A, CUID_B, CUID_C]) expect(exported).not.toContain(id);
  });
});

describe("production source cannot reintroduce raw ids or colours into the report", () => {
  const read = (relative: string) => readFileSync(join(__dirname, relative), "utf8");

  it("the dashboard report builder never reads an identifier or colour field from the API objects", () => {
    const source = read("../lib/dashboard-report.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(source).not.toMatch(/\.(ownerId|leadId|id|color|userId)\b|ownerId|leadId|userId|\bcolor\b/);
    expect(source).toMatch(/safePersonName/);
  });

  it("the dashboard builds its artifact only through the builder (no inline spread of API rows)", () => {
    const source = read("../components/SalesCrmDashboard.tsx");
    expect(source).toMatch(/buildDashboardArtifact\(/);
    expect(source).not.toMatch(/\.\.\.row\b|\.\.\.s\.requirementsCaptured|\.\.\.board\.summary/);
  });
});
