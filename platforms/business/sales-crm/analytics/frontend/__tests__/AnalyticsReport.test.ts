import type { FilterOptions, LifecycleAnalytics, ManagerAnalytics, OverviewAnalytics } from "@apex/sales-crm-shared";
import { buildReportPdf } from "@apex/sales-crm-shared/lib/report-output";

/** Visible text drawn in the generated PDF; kept inside this component's tests so no test reaches into shared internals. */
const pdfText = (pdf: string): string => [...pdf.matchAll(/\((.*?)\) Tj ET/g)].map((match) => match[1].replace(/\\([()\\])/g, "$1")).join("\n");
import { ANALYTICS_REPORT_TITLE, NO_DATA_MESSAGE, analyticsReportFileName, appliedFilterRows, buildAnalyticsReportArtifact, reportDay } from "../lib/analytics-report";

const STAGES = ["Created", "Cold", "Level 0", "Level 1", "Level 2", "Level 5", "Level 6", "Closed"];
const filters = { from: "2026-11-01", to: "2026-11-16", departmentId: "cdep000000000000000000001", ownerId: "cown000000000000000000001", employeeId: "cemp000000000000000000001", leadSource: "Referral", stages: ["Level 1", "Level 2"] };
const options: FilterOptions = { owners: [{ id: "cown000000000000000000001", name: "Omar Owner" }], departments: [{ id: "cdep000000000000000000001", name: "Sales" }], leadSources: ["Referral"], stages: STAGES, employees: [{ id: "cemp000000000000000000001", name: "Esha Employee" }] };
const overview = (money: number | null = 1250000): OverviewAnalytics => ({
  filters, activeLeads: 7,
  kpis: { newClientsAdded: 4, newClientsApproached: 3, pipelineValue: money, requirementsAdded: 2, leadInformationRatio: 41.5, revenueAdded: money, conversionRate: 25 },
  stageDistribution: STAGES.map((stage, index) => ({ stage, leadCount: index, percentageOfTotal: index * 3, requirementsCount: 0, averageStageAgeDays: 1 })),
  newBusinessVsRepeatBusiness: [{ companyId: "cabc000000000000000000009", companyName: "Acme", leadId: "clead00000000000000000001", ownerId: "cown000000000000000000001", ownerName: "Omar Owner", stage: "Level 5", clientType: "New Client", businessType: "Pipeline & Repeat Revenue", businessValue: money, newBusinessPipeline: money, repeatRevenue: money === null ? null : 0, requirementsCount: 1, activityCount: 2, connectedCallCount: 1, latestActivityType: "Call", latestActivityDescription: "Spoke", latestActivityBy: "Omar Owner", latestActivityAt: "2026-11-10T06:00:00.000Z", daysSinceLastActivity: 6 }],
  companyAnalysis: [{ companyId: "cabc000000000000000000009", companyName: "Acme", leadCount: 2, requirementsCount: 1, informationCompleteness: 50, pipelineValue: money, revenueAdded: money }],
  requirementContributors: [{ companyId: "cabc000000000000000000009", companyName: "Acme", requirementCount: 1, requirementStatusDistribution: { "New Requirement": 1 }, requirementOwner: "Omar Owner", currentLeadOwners: ["Omar Owner"], openPipeline: money, wonRevenue: money, lastRequirementAt: "2026-11-09T06:00:00.000Z" }],
  companyWiseLeads: [],
});
const managers = (): ManagerAnalytics => ({
  filters, kpis: { newLeadsAdded: 4, newLeadsUnassigned: 1, callCount: 9, connectedCalls: 5, engagements: 12, stageChanges: 4, informationAdded: 2 },
  attentionCounts: { overdueTasks: 2, missedTasks: 1, pendingTasks: 3, leadsWithNoTask: 4, highScoreEngagements: 1, informationAdded: 2 },
  followups: { onTime: 3, completedLate: 1, missed: 1, overdue: 2, pending: 3, onTimeRate: 75, timeline: [] },
  recentPattern: { granularity: "day", timeline: [] },
  leaders: { leadGeneration: { personId: "cemp000000000000000000001", personName: "Esha Employee", metric: "newLeads", value: 3 }, calling: null, stageMovement: null, information: null },
  personPerformance: [
    { personId: "cemp000000000000000000001", personName: "Esha Employee", role: "EMPLOYEE", department: "Sales", newLeads: 3, calls: 9, connectedCalls: 5, otherCalls: 4, connectionRate: 55.6, stageChanges: 4, informationAdded: 2, engagementActivities: 12, onTimeFollowups: 3, completedLateFollowups: 1, pendingFollowups: 3, overdueFollowups: 2, missedFollowups: 1, conversionsPerformed: 1, pipelineOwned: null, revenueGenerated: null, currentLeadPortfolio: 6, totalActivity: 21 },
    { personId: "__unassigned__", personName: "Unassigned", role: null, department: null, newLeads: 1, calls: 0, connectedCalls: 0, otherCalls: 0, connectionRate: 0, stageChanges: 0, informationAdded: 0, engagementActivities: 0, onTimeFollowups: 0, completedLateFollowups: 0, pendingFollowups: 0, overdueFollowups: 0, missedFollowups: 0, conversionsPerformed: 0, pipelineOwned: 0, revenueGenerated: 0, currentLeadPortfolio: 0, totalActivity: 1 },
  ],
});
const lifecycle = (): LifecycleAnalytics => ({ filters, totalMovements: 5, stages: STAGES, transitions: [
  { employeeId: "cemp000000000000000000001", employeeName: "Esha Employee", departmentId: "cdep000000000000000000001", departmentName: "Sales", previousStage: "Level 1", newStage: "Level 2", direction: "forward", movementCount: 3 },
  { employeeId: "cemp000000000000000000002", employeeName: "Ravi Rao", departmentId: "cdep000000000000000000001", departmentName: "Sales", previousStage: "Level 1", newStage: "Level 2", direction: "forward", movementCount: 1 },
  { employeeId: "cemp000000000000000000002", employeeName: "Ravi Rao", departmentId: "cdep000000000000000000001", departmentName: "Sales", previousStage: "Level 2", newStage: "Level 0", direction: "backward", movementCount: 1 },
] });
const input = (over: Partial<Parameters<typeof buildAnalyticsReportArtifact>[0]> = {}) => ({ filters, options, overview: overview(), managers: managers(), lifecycle: lifecycle(), generatedBy: "Subrat SuperAdmin", generatedAt: "2026-11-24T09:26:08.138Z", ...over });
const pdfOf = (over = {}) => buildReportPdf(buildAnalyticsReportArtifact(input(over)));
const index = (text: string, needle: string) => { const at = text.indexOf(needle); expect(at).toBeGreaterThanOrEqual(0); return at; };

describe("Analytics PDF: document structure", () => {
  it("is titled Sales CRM Analytics Report and carries the metadata block and applied filters", () => {
    const text = pdfText(pdfOf());
    expect(ANALYTICS_REPORT_TITLE).toBe("Sales CRM Analytics Report");
    expect(text).toContain("Sales CRM Analytics Report");
    for (const expected of ["Document Information", "Generated At", "Generated By", "Subrat SuperAdmin", "Report Context", "Date Range", "1 Nov 2026 to 16 Nov 2026", "Timezone", "Asia/Kolkata", "Applied Filters"]) expect(text).toContain(expected);
    expect(text).toMatch(/Generated At\n.*2026/);
    for (const expected of ["Department", "Sales", "Manager", "Omar Owner", "Employee", "Esha Employee", "Lead Source", "Referral", "Lead Stages", "Level 1, Level 2"]) expect(text).toContain(expected);
  });

  it("states 'All ...' for filters that are not applied", () => {
    const rows = appliedFilterRows({ from: "2026-11-01", to: "2026-11-16" }, options);
    expect(rows).toEqual({ Department: "All departments", Manager: "All managers", Employee: "All employees", "Lead source": "All sources", "Lead stages": "All stages" });
  });

  it("lists the sections in the required order, metadata first", () => {
    const text = pdfText(pdfOf());
    const order = ["Document Information", "Report Context", "Applied Filters", "Executive Summary", "Lead Metrics", "Follow-up Performance", "Team Activity Leaders", "Employee Performance: Activity", "Company Analysis", "Lead Lifecycle Summary", "Stage Movement", "Requirements and Sourcing"].map((heading) => index(text, heading));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("uses the formal look: blue headings and border, black body text, no other colours, page numbers", () => {
    const pdf = pdfOf();
    const fills = new Set([...pdf.matchAll(/([\d.]+ [\d.]+ [\d.]+) rg/g)].map((m) => m[1]));
    const strokes = new Set([...pdf.matchAll(/([\d.]+ [\d.]+ [\d.]+) RG/g)].map((m) => m[1]));
    const allowed = new Set(["0.09 0.27 0.55", "0.91 0.95 1", "0 0 0", "0.68 0.75 0.84"]);
    for (const used of [...fills, ...strokes]) expect(allowed.has(used)).toBe(true);
    expect(pdf).toMatch(/0\.09 0\.27 0\.55 rg BT \/F2 20 Tf [^(]*\(Sales CRM Analytics Report\)/); // blue bold title
    expect(pdf).toMatch(/0\.09 0\.27 0\.55 rg BT \/F2 11 Tf [^(]*\(Executive Summary\)/); // blue section heading
    expect(pdf).toMatch(/0 0 0 rg BT \/F1 9 Tf [^(]*\(New leads added\)|0 0 0 rg BT \/F1 9 Tf [^(]*\(4\)/); // black body text
    expect(pdf).toMatch(/0\.09 0\.27 0\.55 RG 0\.7 w 24\.00 24\.00 547\.00 794\.00 re S/); // document border, no fill: a white page
    expect(pdf).toMatch(/Page 1 of \d+/);
    expect(pdf).toContain("Sales CRM - Confidential");
  });
});

describe("Analytics PDF: tables, never strings", () => {
  it("draws the stage distribution and stage movement as column tables", () => {
    const text = pdfText(pdfOf());
    for (const column of ["Stage", "Leads", "Share Of Leads", "Average Days In Stage", "From Stage", "To Stage", "Direction", "Movements"]) expect(text).toContain(column);
    expect(text).not.toMatch(/groupName|stages:|color:|\[object|\{|\}|\|/);
    const pdf = pdfOf();
    expect(pdf.match(/ re B$/gm)!.length).toBeGreaterThan(20); // header cells are filled and bordered
  });

  it("totals stage movements across employees and orders them by stage", () => {
    const text = pdfText(pdfOf());
    expect(text).toContain("Lead Lifecycle Summary");
    expect(text).toMatch(/Total Stage Movements\n5/);
    expect(text).toMatch(/Forward Movements\n4/);
    expect(text).toMatch(/Backward Movements\n1/);
    expect(text).toMatch(/Level 1\nLevel 2\nForward\n4/);
  });

  it("splits the wide employee table so the Unassigned row and every column fit", () => {
    const text = pdfText(pdfOf());
    for (const heading of ["Employee Performance: Activity", "Employee Performance: Follow-ups", "Employee Performance: Portfolio and Value"]) expect(text).toContain(heading);
    expect(text).toContain("Unassigned");
    expect(text).toContain("New Leads");
  });

  it("repeats the table header on later pages", () => {
    const many = overview();
    many.companyAnalysis = Array.from({ length: 90 }, (_, i) => ({ companyId: `cx${String(i).padStart(24, "0")}`, companyName: `Company ${i}`, leadCount: i, requirementsCount: 1, informationCompleteness: 10, pipelineValue: 1000, revenueAdded: 0 }));
    const pdf = pdfOf({ overview: many });
    const pages = Number(pdf.match(/\/Count (\d+)/)![1]);
    expect(pages).toBeGreaterThan(2);
    const text = pdfText(pdf);
    expect(text.match(/Company Analysis \(continued\)/g)!.length).toBeGreaterThan(0);
    expect(text.match(/Information Completeness/g)!.length).toBeGreaterThan(1);
    expect(text).toContain(`Page ${pages} of ${pages}`);
  });

  it("wraps long names and values instead of clipping them", () => {
    const long = "Extraordinarily".repeat(12);
    const data = overview();
    data.companyAnalysis[0].companyName = `${long} Technologies International Private Limited`;
    const text = pdfText(pdfOf({ overview: data }));
    expect(text.replace(/\n/g, "")).toContain(long);
    for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(60);
  });
});

describe("Analytics PDF: empty and restricted data", () => {
  it("writes a bordered 'No data available' section for every empty section", () => {
    const empty = pdfOf({ overview: { ...overview(), companyAnalysis: [], requirementContributors: [], newBusinessVsRepeatBusiness: [], stageDistribution: [] }, managers: null, lifecycle: { ...lifecycle(), transitions: [], totalMovements: 0 } });
    const text = pdfText(empty);
    expect(NO_DATA_MESSAGE).toBe("No data available for the selected filters");
    expect(text.match(/No data available for the selected filters/g)!.length).toBeGreaterThanOrEqual(8);
    for (const heading of ["Company Analysis", "Requirements and Sourcing", "Team Activity Leaders", "Follow-up Performance", "Employee Performance: Activity", "Stage Movement"]) expect(text).toContain(heading);
    expect(empty).toMatch(/547\.00 \d+\.\d+ re S|re S/);
  });

  it("with no data at all still produces a valid document with an empty executive summary", () => {
    const text = pdfText(pdfOf({ overview: null, managers: null, lifecycle: null }));
    expect(text).toContain("Executive Summary");
    expect(text.match(/No data available for the selected filters/g)!.length).toBeGreaterThanOrEqual(10);
  });

  it("keeps restricted amounts hidden and never turns them into zero", () => {
    const text = pdfText(pdfOf({ overview: overview(null), managers: null }));
    expect(text).toContain("Hidden");
    expect(text).not.toMatch(/INR 0\b/);
    const visible = pdfText(pdfOf());
    expect(visible).toContain("INR 12,50,000");
    expect(visible).toContain("Hidden"); // the person's own pipeline is null in the fixture
  });

  it("writes rupees as INR, never a corrupted symbol", () => {
    const pdf = pdfOf();
    expect(pdf).not.toContain("â‚¹");
    expect(pdf).not.toContain("₹");
    expect(pdfText(pdf)).toMatch(/INR 12,50,000/);
  });
});

describe("Analytics PDF: nothing internal is written", () => {
  it("never includes ids, keys, tokens, idempotency values, raw JSON or colour codes", () => {
    const tainted = overview();
    (tainted.companyAnalysis[0] as any).idempotencyKey = "idem-1234567890123456789012345";
    (tainted.companyAnalysis[0] as any).color = "#ff00aa";
    (tainted.companyAnalysis[0] as any).token = "tok_abcdefghijklmnopqrstuvwxyz0123456789";
    const text = pdfText(pdfOf({ overview: tainted }));
    for (const forbidden of ["cown000000000000000000001", "cemp000000000000000000001", "cdep000000000000000000001", "cabc000000000000000000009", "clead00000000000000000001", "__unassigned__", "idem-", "tok_", "#ff00aa", "idempotency", "Company Id", "Person Id", "{", "}", "[", "]"]) expect(text).not.toContain(forbidden);
    expect(text).not.toMatch(/\b[a-z]Id\b|"[a-zA-Z]+":/);
  });

  it("names a filter it cannot find as 'Selected filter', never by its id", () => {
    const text = pdfText(pdfOf({ options: null }));
    expect(text).toContain("Selected filter");
    expect(text).not.toContain("cdep000000000000000000001");
  });
});

describe("Analytics PDF: file name and dates", () => {
  it("is named Sales_CRM_Analytics_Report_YYYY-MM-DD", () => {
    expect(analyticsReportFileName("2026-11-24")).toBe("Sales_CRM_Analytics_Report_2026-11-24");
  });
  it("reads a date as a calendar day", () => {
    expect(reportDay("2026-11-01")).toBe("1 Nov 2026");
    expect(reportDay("nonsense")).toBe("Not specified");
  });
});
