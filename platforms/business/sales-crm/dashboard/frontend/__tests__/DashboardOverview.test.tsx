import { readFileSync } from "fs";
import { join } from "path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { ActionBoardRow, DashboardOverviewData } from "@apex/sales-crm-shared";
import OverviewSection from "../components/sections/OverviewSection";
import { axisTicks } from "../components/DashboardCharts";
import { linksFor } from "../lib/dashboard-view";

const mockPage = jest.fn();
const mockComplete = jest.fn();
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmDashboardApi: { actionBoardPage: (...a: unknown[]) => mockPage(...a) },
  salesCrmFollowupsApi: { complete: (...a: unknown[]) => mockComplete(...a) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { hasWorkspaceAccess: true, actions: ["crm.workspace.open"] } }),
}));
// The Leads screen's completion dialog (note required), stubbed to its contract.
jest.mock("@apex/sales-crm-leads", () => ({
  syncLeadAfterMutation: jest.fn(async () => undefined),
  FollowupCompleteDialog: ({ summary, onComplete, onClose }: any) => (
    <div role="dialog" aria-label="Mark Follow-up as Completed">
      <p>{summary}</p>
      <button type="button" onClick={() => void onComplete("Spoke to them")}>Complete</button>
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  ),
}));

// The Requirements component's requirement view, stubbed to its contract (it loads the record and decides every action itself).
jest.mock("@apex/sales-crm-requirements", () => ({
  RequirementDetail: ({ requirementId, embedded }: { requirementId: string; embedded?: boolean }) => (
    <div data-testid="requirement-detail" data-embedded={String(Boolean(embedded))}>
      Requirement {requirementId}
      <button type="button">Add note</button>
    </div>
  ),
}));

let observers: Array<{ cb: IntersectionObserverCallback; node: Element | null }> = [];
beforeEach(() => {
  jest.clearAllMocks();
  observers = [];
  (global as any).IntersectionObserver = class {
    cb: IntersectionObserverCallback; node: Element | null = null;
    constructor(cb: IntersectionObserverCallback) { this.cb = cb; observers.push(this as any); }
    observe(node: Element) { this.node = node; }
    disconnect() { /* none */ }
  };
});

const row = (id: string, over: Partial<ActionBoardRow> = {}): ActionBoardRow => ({ id, kind: "followup", title: "Callback", detail: "Ring", company: `Company ${id}`, poc: `Person ${id}`, leadId: `lead-${id}`, stage: "Level 1", status: "Pending", dueAt: "2026-11-26T05:00:00.000Z", ...over });
const data = (over: Partial<DashboardOverviewData> = {}): DashboardOverviewData => ({
  kpis: { totalLeads: 17, activeLeads: 14, newLeads: 9, requirements: 6, overdueFollowups: 2, leadsWithNoTask: 3 },
  person: { id: "u1", isSelf: true },
  window: { from: "2026-11-01", to: "2026-11-26" },
  newLeadsWindow: { from: "2026-11-01", to: "2026-11-26" },
  actionBoard: {
    timezone: "Asia/Kolkata",
    counts: { calls: 7, followups: 1, meetings: 0, requirements: 1 },
    preview: {
      calls: ["a", "b", "c", "d", "e", "f", "g"].map((id) => row(id)),
      followups: [row("fu1", { title: "Follow-up" })],
      meetings: [],
      requirements: [row("r1", { kind: "requirement", title: "Java training", status: "Proposal", leadId: "l9", createdAt: "2026-11-25T05:00:00.000Z", dueAt: undefined })],
    },
  },
  newLeadsOverTime: [{ key: "2026-10-26", label: "26 Oct – 01 Nov", count: 0 }, { key: "2026-11-02", label: "02 Nov – 08 Nov", count: 3 }, { key: "2026-11-09", label: "09 Nov – 15 Nov", count: 0 }],
  funnel: [{ groupName: "Level 2", stages: ["Level 2"], count: 4, meaning: "Qualified", color: "#3B82F6", isBottleneck: true }],
  stageTransitions: [{ previousStage: "Level 1", newStage: "Level 2", label: "Level 1 → Level 2", leads: 5 }, { previousStage: "Level 6", newStage: "Level 4", label: "Level 6 → Level 4", leads: 1 }],
  ...over,
});

const onDrill = jest.fn();
const renderOverview = (props: Partial<Parameters<typeof OverviewSection>[0]> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const element: ReactElement = (
    <QueryClientProvider client={client}>
      <OverviewSection data={data()} links={linksFor(["crm.workspace.open", "leads.view", "requirements.manage"])} groupBy="week" onGroupBy={jest.fn()} canFilter onDrill={onDrill}
        boardFilters={{ personId: undefined, companyKey: "acme" }} userId="u1" personName="Mona" canComplete {...props} />
    </QueryClientProvider>
  );
  return { ...render(element), client };
};

describe("layout and removed blocks", () => {
  it("six KPI cards unchanged, then Action Board, Lead Funnel, New Leads, Stage Changes in that order; removed blocks never render", () => {
    renderOverview();
    const kpis = screen.getByRole("region", { name: "Dashboard headline figures" });
    expect([...kpis.querySelectorAll("[data-kpi]")].map((n) => n.getAttribute("data-kpi"))).toEqual(["totalLeads", "activeLeads", "newLeads", "requirements", "overdueFollowups", "leadsWithNoTask"]);
    expect(within(kpis).getByText("17").closest("a")).toHaveAttribute("href", "/sales-crm/leads");
    expect(within(kpis).getByText("14").closest("a")).toHaveAttribute("href", "/sales-crm/leads?kpi=active");
    const grid = screen.getByTestId("overview-grid");
    const headings = within(grid).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(["Today's Action Board", "Lead Funnel", "New Leads over time", "Stage Changes by Person"]);
    for (const gone of [/Needs Attention/, /Leads by Stage Group/, /Owner Performance/]) expect(screen.queryByText(gone)).toBeNull();
  });

  it("the grid is two fixed 50/50 columns that stack below 820px of page width; the chart scrolls inside its card", () => {
    const css = readFileSync(join(__dirname, "../styles/sales-analytics.module.css"), "utf8");
    const block = (selector: string) => css.slice(css.indexOf(`${selector} {`), css.indexOf("}", css.indexOf(`${selector} {`)));
    expect(block(".overviewGrid")).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/@container \(max-width: 820px\) \{\s*\.overviewGrid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    expect(block(".overviewGrid > *")).toMatch(/min-width:\s*0/);
    expect(block(".chartScroll")).toMatch(/overflow-x:\s*auto/);
    expect(block(".chartScroll")).toMatch(/max-width:\s*100%/);
  });

  it("shows the full annual window and all twelve monthly bars inside the fixed-width scrolling chart", () => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    renderOverview({
      groupBy: "month",
      data: data({
        newLeadsWindow: { from: "2026-01-01", to: "2026-12-31" },
        newLeadsOverTime: months.map((label, index) => ({ key: `2026-${String(index + 1).padStart(2, "0")}-01`, label: `${label} 2026`, count: index })),
      }),
    });
    expect(screen.getByText("2026-01-01 to 2026-12-31 · leads you created")).toBeInTheDocument();
    const chart = screen.getByRole("region", { name: "New leads over time chart" });
    expect(within(chart).getAllByRole("listitem")).toHaveLength(12);
    expect(within(chart).getByRole("listitem", { name: "Jan 2026: 0 new leads" })).toBeInTheDocument();
    expect(within(chart).getByRole("listitem", { name: "Dec 2026: 11 new leads" })).toBeInTheDocument();
  });

  it("says whose data the blocks show: you by default, the selected person otherwise", () => {
    const { unmount } = renderOverview();
    expect(screen.getByRole("status")).toHaveTextContent("Details for You.");
    unmount();
    renderOverview({ data: data({ person: { id: "m1", isSelf: false } }) });
    expect(screen.getByRole("status")).toHaveTextContent("Details for Mona.");
  });
});

describe("Today's Action Board", () => {
  it("four tabs with server counts; Calls Due selected first; five-row preview; arrow keys move between tabs", async () => {
    renderOverview();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["7Calls Due", "1Follow-ups Due", "0Meetings Scheduled", "1Requirements Pending"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getAllByRole("listitem")).toHaveLength(5);
    expect(within(panel).getByRole("link", { name: "Person a" })).toHaveAttribute("href", "/sales-crm/leads?leadId=lead-a&tab=followup");
    tabs[0].focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem")).toHaveLength(1);
    expect(within(screen.getByRole("tabpanel")).queryByRole("button", { name: /View all/ })).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: /Requirements Pending/ }));
    // A requirement opens over the Dashboard (a button, not a link to the requirement page).
    expect(within(screen.getByRole("tabpanel")).queryByRole("link", { name: "Person r1" })).toBeNull();
    expect(within(screen.getByRole("tabpanel")).getByRole("button", { name: "Person r1" })).toHaveAttribute("aria-haspopup", "dialog");
    await userEvent.click(screen.getByRole("tab", { name: /Meetings Scheduled/ }));
    expect(screen.getByText("Nothing in this category for today.")).toBeInTheDocument();
  });

  it("View all opens a dialog (no navigation), loads the next page once as the end scrolls into view, ends cleanly, restores focus", async () => {
    mockPage
      .mockResolvedValueOnce({ category: "calls", total: 7, items: ["a", "b", "c", "d"].map((id) => row(id)), nextCursor: "c1", hasMore: true, snapshotAt: "x" })
      .mockResolvedValueOnce({ category: "calls", total: 7, items: ["e", "f", "g"].map((id) => row(id)), nextCursor: null, hasMore: false, snapshotAt: "x" });
    renderOverview();
    const viewAll = screen.getByRole("button", { name: "View all 7" });
    await userEvent.click(viewAll);
    const dialog = await screen.findByRole("dialog", { name: /Calls Due/ });
    await within(dialog).findByRole("link", { name: "Person d" });
    expect(mockPage).toHaveBeenCalledWith("calls", { personId: undefined, companyKey: "acme", cursor: undefined, limit: 20 }, expect.anything());
    expect(document.body.style.overflow).toBe("hidden");
    const visible = [{ isIntersecting: true } as IntersectionObserverEntry];
    act(() => { for (const o of observers) o.cb(visible, o as any); for (const o of observers) o.cb(visible, o as any); });
    await within(dialog).findByRole("link", { name: "Person g" });
    expect(mockPage).toHaveBeenCalledTimes(2);
    expect(mockPage.mock.calls[1][1]).toMatchObject({ cursor: "c1" });
    expect(within(dialog).getByText("End of list")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "View all 7" }));
    expect(document.body.style.overflow).toBe("");
  });

  it("a failed page offers Retry", async () => {
    mockPage.mockRejectedValueOnce({ status: 500, message: "Boom" }).mockResolvedValueOnce({ category: "calls", total: 0, items: [], nextCursor: null, hasMore: false, snapshotAt: "x" });
    renderOverview();
    await userEvent.click(screen.getByRole("button", { name: "View all 7" }));
    const dialog = await screen.findByRole("dialog", { name: /Calls Due/ });
    await userEvent.click(await within(dialog).findByRole("button", { name: "Retry" }));
    expect(await within(dialog).findByText("Nothing in this category.")).toBeInTheDocument();
  });

  it("completing an item removes it at once, lowers the count, moves the next item up and refreshes in the background", async () => {
    mockComplete.mockResolvedValue({});
    const { client } = renderOverview();
    const invalidate = jest.spyOn(client, "invalidateQueries");
    await userEvent.click(screen.getByRole("button", { name: "Mark done: Callback for Person a" }));
    await userEvent.click(await screen.findByRole("button", { name: "Complete" }));
    await waitFor(() => expect(screen.getAllByRole("tab")[0]).toHaveTextContent("6Calls Due"));
    expect(mockComplete).toHaveBeenCalledWith("lead-a", "a", "Spoke to them", undefined);
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).queryByRole("link", { name: "Person a" })).toBeNull();
    expect(within(panel).getByRole("link", { name: "Person f" })).toBeInTheDocument();
    expect(within(panel).getAllByRole("listitem")).toHaveLength(5);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sales-crm", "dashboard", "u1"] });
  });

  it("without follow-up rights there is no Mark done", () => {
    renderOverview({ canComplete: false });
    expect(screen.queryByRole("button", { name: /Mark done/ })).toBeNull();
  });
});

describe("requirements open over the Dashboard", () => {
  const requirementRows = ["r1", "r2", "r3", "r4", "r5", "r6"].map((id) => row(id, { kind: "requirement", title: `Need ${id}`, status: "Proposal", createdAt: "2026-11-25T05:00:00.000Z", dueAt: undefined }));
  const withRequirements = () => data({ actionBoard: { timezone: "Asia/Kolkata", counts: { calls: 0, followups: 0, meetings: 0, requirements: 6 }, preview: { calls: [], followups: [], meetings: [], requirements: requirementRows.slice(0, 5) } } });

  it("a preview row opens the existing requirement view in a drawer; Escape closes it, focus returns and the figures refresh", async () => {
    const { client } = renderOverview({ data: withRequirements() });
    const invalidate = jest.spyOn(client, "invalidateQueries");
    await userEvent.click(screen.getByRole("tab", { name: /Requirements Pending/ }));
    const opener = within(screen.getByRole("tabpanel")).getByRole("button", { name: "Person r2" });
    await userEvent.click(opener);
    const drawer = await screen.findByRole("dialog", { name: "Requirement" });
    expect(await within(drawer).findByTestId("requirement-detail")).toHaveTextContent("Requirement r2");
    expect(within(drawer).getByTestId("requirement-detail")).toHaveAttribute("data-embedded", "true");
    expect(within(drawer).getByText("Person r2 · Need r2")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    // The Dashboard is still there underneath: nothing navigated.
    expect(screen.getByRole("region", { name: "Dashboard headline figures" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Requirement" })).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe("");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sales-crm", "dashboard", "u1"] });
  });

  it("a row in View all opens the same drawer above the list; closing it returns to the list", async () => {
    mockPage.mockResolvedValue({ category: "requirements", total: 6, items: requirementRows, nextCursor: null, hasMore: false, snapshotAt: "x" });
    renderOverview({ data: withRequirements() });
    await userEvent.click(screen.getByRole("tab", { name: /Requirements Pending/ }));
    await userEvent.click(screen.getByRole("button", { name: "View all 6" }));
    const list = await screen.findByRole("dialog", { name: /Requirements Pending/ });
    await userEvent.click(await within(list).findByRole("button", { name: "Person r6" }));
    const drawer = await screen.findByRole("dialog", { name: "Requirement" });
    expect(await within(drawer).findByTestId("requirement-detail")).toHaveTextContent("Requirement r6");
    await userEvent.click(within(drawer).getByRole("button", { name: "Close requirement" }));
    expect(screen.queryByRole("dialog", { name: "Requirement" })).toBeNull();
    expect(screen.getByRole("dialog", { name: /Requirements Pending/ })).toBeInTheDocument();
    expect(document.activeElement).toBe(within(list).getByRole("button", { name: "Person r6" }));
  });

  it("without requirement rights the company is plain text and nothing opens", async () => {
    renderOverview({ data: withRequirements(), links: linksFor(["crm.workspace.open", "leads.view"]) });
    await userEvent.click(screen.getByRole("tab", { name: /Requirements Pending/ }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).queryByRole("button", { name: "Person r1" })).toBeNull();
    expect(within(panel).queryByRole("link", { name: "Person r1" })).toBeNull();
    expect(within(panel).getByText("Person r1")).toBeInTheDocument();
  });
});

describe("graphs", () => {
  it("New Leads shows every interval, zeros included, with the exact count and an accessible value", () => {
    renderOverview();
    const list = screen.getByRole("list", { name: "New leads per interval" });
    expect(within(list).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["26 Oct – 01 Nov: 0 new leads", "02 Nov – 08 Nov: 3 new leads", "09 Nov – 15 Nov: 0 new leads"]);
    expect(within(list).getAllByText("0")).toHaveLength(2);
    expect(within(list).getByText("3")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Group new leads" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Group new leads" })).getByRole("button", { name: "By Week" })).toHaveAttribute("aria-pressed", "true");
  });

  it("Stage Changes shows one person's 'from → to' bars with counts; a bar opens the unique-lead list for that pair", async () => {
    renderOverview({ data: data({ person: { id: "m1", isSelf: false } }) });
    const rows = screen.getByRole("list", { name: "Stage changes, unique leads per transition" });
    expect(within(rows).getAllByRole("button").map((b) => b.textContent)).toEqual(["Level 1 → Level 25", "Level 6 → Level 41"]);
    expect(screen.queryByText(/Tara|Suresh/)).toBeNull();
    await userEvent.click(within(rows).getByRole("button", { name: /Level 1 to Level 2: 5 leads/ }));
    expect(onDrill).toHaveBeenCalledWith({ kind: "stage-transition", title: "Level 1 → Level 2 (Mona)", previousStage: "Level 1", newStage: "Level 2" });
  });

  it("axis ticks scale with the largest count and never use a fixed ceiling", () => {
    expect(axisTicks(3)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(axisTicks(5)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(axisTicks(37)).toEqual([0, 10, 20, 30, 40]);
    expect(axisTicks(500)).toEqual([0, 100, 200, 300, 400, 500]);
    expect(axisTicks(1234).at(-1)).toBeGreaterThanOrEqual(1234);
  });
});

describe("Lead Funnel as an inverted triangle (2026-12-02)", () => {
  const groups = [
    { groupName: "Created / Cold", stages: ["Created", "Cold"], count: 10, meaning: "New or unengaged", color: "#64748B", isBottleneck: false },
    { groupName: "Level 2", stages: ["Level 2"], count: 30, meaning: "Qualified, discovering needs", color: "#3B82F6", isBottleneck: true },
    { groupName: "Closed", stages: ["Closed"], count: 0, meaning: "Ended", color: "#94A3B8", isBottleneck: false },
  ];

  it("one blue band per group, narrowing evenly to a point whatever the counts; count and share beside each band; links to Leads", () => {
    renderOverview({ data: data({ funnel: groups }) });
    const funnel = screen.getByRole("list", { name: "Lead funnel" });
    const rows = within(funnel).getAllByTestId("funnel-row");
    expect(rows).toHaveLength(3);
    const bands = rows.map((row) => row.querySelector<HTMLElement>("[aria-hidden='true'] > span")!);
    expect(bands.map((band) => band.style.clipPath)).toEqual([
      "polygon(0% 0, 100% 0, 83.33333333333334% 100%, 16.666666666666664% 100%)",
      "polygon(16.666666666666664% 0, 83.33333333333334% 0, 66.66666666666667% 100%, 33.33333333333333% 100%)",
      "polygon(33.33333333333333% 0, 66.66666666666667% 0, 50% 100%, 50% 100%)",
    ]);
    // Shades of blue, pale at the top to deep at the tip; never the old per-group colours.
    expect(bands.map((band) => band.style.background)).toEqual(["rgb(191, 211, 247)", "rgb(157, 186, 242)", "rgb(122, 160, 234)"]);
    expect(rows[1]).toHaveTextContent("Level 2");
    expect(rows[1]).toHaveTextContent("30");
    expect(rows[1]).toHaveTextContent("75%");
    expect(rows[2]).toHaveTextContent("0%");
    expect(within(rows[1]).getByRole("link")).toHaveAttribute("href", "/sales-crm/leads?stage=Level+2");
    expect(within(rows[1]).getByRole("link")).toHaveAccessibleName("Level 2: 30 leads, 75% of the funnel");
    expect(within(rows[1]).getByText(/Bottleneck/)).toBeInTheDocument();
    expect(within(rows[0]).getByRole("link")).toHaveAttribute("href", "/sales-crm/leads?stages=Created%2CCold");
  });

  it("without access to Leads the bands are not links, and an empty funnel shows 0% rather than dividing by zero", () => {
    renderOverview({ data: data({ funnel: groups.map((group) => ({ ...group, count: 0 })) }), links: linksFor(["crm.workspace.open"]) });
    const funnel = screen.getByRole("list", { name: "Lead funnel" });
    expect(within(funnel).queryByRole("link")).toBeNull();
    expect(within(funnel).getAllByText("0%")).toHaveLength(3);
  });
});
