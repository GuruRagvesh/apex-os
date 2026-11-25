import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DashboardActionBoard, DashboardData, DashboardOwnerRow } from "@apex/sales-crm-shared";
import OwnerPerformance from "../components/OwnerPerformance";
import SalesDashboard from "../components/SalesDashboard";
import TodayActionBoard from "../components/TodayActionBoard";
import { linksFor } from "../lib/dashboard-view";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const css = readFileSync(join(__dirname, "../../../shared/frontend/styles/dashboard.module.css"), "utf8");
const rule = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
};
const source = (file: string) => readFileSync(join(__dirname, file), "utf8");
const links = linksFor(["crm.workspace.open", "leads.view"]);

const meta = { mode: "team", dateRange: "all", timezone: "Asia/Kolkata", rangeStart: null };
const board = (count: number): DashboardActionBoard => ({
  summary: { callsDue: count, followupsOverdue: 0, followupsDue: count, meetingsToday: 0, requirementsPending: 0 }, overdueFollowups: [], meta: meta as never,
  workList: Array.from({ length: count }, (_v, i) => ({ id: `f${i}`, time: "10:00", type: "Call", leadCompany: `Company ${i}`, owner: "Omar", action: `Action ${i}`, leadId: `l${i}`, status: "Pending" as const, dueAt: "2026-11-23T05:00:00.000Z" })),
});
const TWELVE = ["Ajay Singh", "Gunjan Ranglani", "Harshal Tilekar", "Krunal Mehta", "Mitali Kamble", "Pavan Lalwani", "Snehal Pokharkar", "Subrat Admin", "Sumedh Sadaphal", "Sushant Gire", "Tejas Kadam", "Vaishnavi Bhandarkawthekar"];
const owners = (names: string[], over: Partial<DashboardOwnerRow> = {}): DashboardOwnerRow[] => names.map((ownerName, i) => ({ ownerId: `u${i}`, ownerName, leads: 0, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 0, ...over }));

describe("dashboard row spacing", () => {
  it("the Sales sections are spaced by one gap token, the same one the columns use, so vertical equals horizontal", () => {
    expect(rule(".dash-sections")).toMatch(/display:\s*flex/);
    expect(rule(".dash-sections")).toMatch(/flex-direction:\s*column/);
    expect(rule(".dash-sections")).toMatch(/gap:\s*var\(--space-6\)/);
    expect(rule(".dash-row")).toMatch(/gap:\s*var\(--space-6\)/);
  });

  it("no section carries a margin of its own, so a wrapping layout cannot double the gap", () => {
    for (const selector of [".dash-sections", ".dash-row", ".dash-kpi-strip"]) expect(rule(selector)).not.toMatch(/margin(-top|-bottom)?:\s*(?!0)/);
    expect(rule(".dash-kpi-strip-secondary")).not.toMatch(/margin-top:\s*var/);
    expect(rule(".dash-sections")).not.toMatch(/position:\s*absolute|margin[^;]*-\d/); // no absolute positioning or negative margins
  });

  it("the Sales view puts every section directly inside the spaced wrapper and no longer borrows a tab margin for the first row", () => {
    const text = source("../components/SalesDashboard.tsx");
    const sales = text.slice(text.indexOf("const renderSalesDashboard"), text.indexOf("const renderLeadDashboard"));
    expect(sales).toMatch(/dash-sections/);
    expect(sales).not.toMatch(/analytics-tabs-container|analytics-mb-|analytics-mt-/);
  });

  it("renders the KPI strips and both card rows as direct children of the wrapper, in order", () => {
    const data: DashboardData = {
      summary: { totalLeads: 1, activeLeads: 1, activeLeadsPercentage: 100, newLeads: 1, conversionRate: 0, convertedLeads: 0, opportunityPipeline: 0, opportunityValue: 0, revenue: 0, revenueTrendYear: 2026, revenueTrend: [], revenueTrendExcludedDeals: 0, requirementsCaptured: { total: 0, new: 0, inProgress: 0, converted: 0 }, activeDeals: { count: 0, value: 0 }, moneyHidden: false, meta: meta as never, leadFunnel: [] } as never,
      actionBoard: board(0), ownerPerformance: owners(["Subrat Admin"]), needsAttention: [],
    };
    const { container } = render(<SalesDashboard data={data} dashboardType="Sales" links={links} />);
    const wrapper = container.querySelector('[class*="dash-sections"]')!;
    const kinds = [...wrapper.children].map((child) => (/dash-row/.test(child.className) ? "row" : /dash-kpi-strip/.test(child.className) ? "kpi" : "other"));
    expect(kinds).toEqual(["kpi", "kpi", "row", "row"]);
    for (const child of wrapper.children) expect((child as HTMLElement).style.margin).toBe("");
    expect(within(wrapper as HTMLElement).getByText("Owner Performance")).toBeInTheDocument();
    expect(within(wrapper as HTMLElement).getByText("Needs Attention")).toBeInTheDocument();
  });
});

describe("Today's Action Board", () => {
  it("empty: a stable message, a quiet region (not focusable) and the counters", () => {
    render(<TodayActionBoard data={board(0)} links={links} />);
    expect(screen.getByText("No scheduled actions for today.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Work list" })).not.toBeInTheDocument();
    expect(document.querySelector('[class*="dash-action-scroll"]')).not.toHaveAttribute("tabindex");
    expect(screen.getByText("Calls Due")).toBeInTheDocument();
  });

  it("the heading and counters sit outside the scrolling region; only the list is inside it", () => {
    render(<TodayActionBoard data={board(60)} links={links} />);
    const region = document.querySelector('[class*="dash-action-scroll"]') as HTMLElement;
    expect(region).toContainElement(screen.getByRole("list", { name: "Work list" }));
    expect(region).not.toContainElement(screen.getByRole("heading", { name: "Today's Action Board" }));
    expect(region).not.toContainElement(screen.getByText("Calls Due"));
    expect(region).not.toContainElement(document.querySelector('[class*="dash-action-grid"]') as HTMLElement);
  });

  it("few actions all render, with no extra machinery; many actions all render inside the one bounded region", () => {
    const few = render(<TodayActionBoard data={board(3)} links={links} />);
    expect(within(screen.getByRole("list", { name: "Work list" })).getAllByRole("listitem")).toHaveLength(3);
    few.unmount();
    render(<TodayActionBoard data={board(60)} links={links} />);
    expect(within(screen.getByRole("list", { name: "Work list" })).getAllByRole("listitem")).toHaveLength(60);
    expect(document.querySelectorAll('[class*="dash-action-scroll"]')).toHaveLength(1);
  });

  it("the region is keyboard reachable and every action row stays reachable after it", async () => {
    const user = userEvent.setup();
    render(<TodayActionBoard data={board(5)} links={links} />);
    const region = screen.getByLabelText("Today action list");
    expect(region).toHaveAttribute("tabindex", "0");
    await user.tab();
    expect(region).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("link", { name: /Open lead: Company 0/ })).toHaveFocus();
    for (let i = 1; i < 5; i += 1) await user.tab();
    expect(screen.getByRole("link", { name: /Open lead: Company 4/ })).toHaveFocus();
  });

  it("is bounded by contract: a finite maximum height, vertical scroll only, contained wheel scrolling, theme-token scrollbar", () => {
    const scroll = rule(".dash-action-scroll");
    expect(scroll).toMatch(/max-height:\s*380px/);
    expect(scroll).toMatch(/min-height:\s*160px/);
    expect(scroll).toMatch(/overflow-y:\s*auto/);
    expect(scroll).not.toMatch(/overflow-x:\s*scroll|overflow:\s*scroll/); // a scrollbar appears only when the list needs one
    expect(scroll).toMatch(/overscroll-behavior:\s*contain/);
    expect(css).toMatch(/\.dash-action-scroll \{ scrollbar-width: thin; \}/); // colour is inherited from the theme (tokens.module.css)
    expect(css).toMatch(/\.dash-action-scroll::-webkit-scrollbar-thumb \{ background: var\(--color-text-secondary\)/);
    expect(rule(".dash-action-board")).toMatch(/display:\s*flex/);
    expect(rule(".dash-action-board")).toMatch(/flex-direction:\s*column/);
  });
});

describe("Owner Performance table", () => {
  it("shows every permitted member once, with numeric zeroes for members who have no activity", () => {
    render(<OwnerPerformance data={owners(TWELVE)} />);
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(12);
    expect(rows.map((row) => within(row).getByRole("rowheader").textContent)).toEqual(TWELVE);
    for (const row of rows) expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["0", "0", "0", "0", "0", "0"]);
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Owner", "Leads", "Follow-ups", "Reqs", "Deals", "Risk", "Duplicates"]);
  });

  it("real non-zero numbers render beside the zeroes, in the server's order", () => {
    const data = owners(["Pavan Lalwani", "Mitali Kamble"]);
    data[0] = { ...data[0], leads: 5, followups: 3, requirements: 2, deals: 1, risk: 4, duplicateAttempts: 1 };
    render(<OwnerPerformance data={data} />);
    const [first, second] = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(within(first).getAllByRole("cell").map((c) => c.textContent)).toEqual(["5", "3", "2", "1", "4", "1"]);
    expect(within(second).getAllByRole("cell").map((c) => c.textContent)).toEqual(["0", "0", "0", "0", "0", "0"]);
    expect(within(first).getByRole("rowheader")).toHaveTextContent("Pavan Lalwani");
  });

  it("the header stays visible, and the empty state (only when there are no permitted members) is one row beneath it", () => {
    render(<OwnerPerformance data={[]} />);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader")).toHaveLength(7);
    const message = within(table).getByText("No owners to show for this view.");
    expect(message.tagName).toBe("TD");
    expect(message).toHaveAttribute("colspan", "7");
  });

  it("a long name keeps its full text for assistive technology and a tooltip, and never widens the page", () => {
    const long = "Vaishnavi Bhandarkawthekar-Deshpande Chakravarthy Venkataraghavan";
    render(<OwnerPerformance data={owners([long])} />);
    const header = screen.getByRole("rowheader", { name: long });
    expect(header).toHaveAttribute("title", long);
    expect(css).toMatch(/tbody th\.dash-owner-name \{[^}]*max-width: 160px/);
    expect(css).toMatch(/tbody th\.dash-owner-name \{[^}]*text-overflow: ellipsis/);
    expect(css).toMatch(/tbody th\.dash-owner-name \{[^}]*background: transparent/); // a row header that looks like a data cell
  });

  it("scrolls inside its own bounded region with a sticky header, and never scrolls the page sideways", () => {
    const scroll = rule(".dash-owner-scroll");
    expect(scroll).toMatch(/overflow:\s*auto/);
    expect(scroll).toMatch(/max-height:\s*460px/);
    expect(css).toMatch(/\.dash-owner-scroll thead th \{ position: sticky; top: 0/);
    expect(rule(".dash-row")).toMatch(/min-width:\s*0/);
  });
});
