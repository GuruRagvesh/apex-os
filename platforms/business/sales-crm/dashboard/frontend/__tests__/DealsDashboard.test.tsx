import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import SalesCrmDashboard from "../components/SalesCrmDashboard";
import RevenueTrendChart, { niceAxisMax, trendX } from "../components/RevenueTrendChart";

const mockSummary = jest.fn();
let mockEntitlement: any = null;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmDashboardApi: { summary: (...a: unknown[]) => mockSummary(...a), actionBoard: jest.fn(async () => board()), ownerPerformance: jest.fn(async () => []), needsAttention: jest.fn(async () => []) },
  salesCrmLeadsApi: { getPage: jest.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 100 })) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User u1", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("../../../shared/frontend/lib/report-output", () => ({ downloadReportExport: jest.fn(), createSharePackage: jest.fn() }));

const meta = (over: Record<string, unknown> = {}) => ({ mode: "personal", dateRange: "all", timezone: "Asia/Kolkata", rangeStart: null, ...over });
const board = () => ({ summary: { callsDue: 0, followupsOverdue: 0, followupsDue: 0, meetingsToday: 0, requirementsPending: 0 }, overdueFollowups: [], workList: [], meta: meta() });
const trend = (...values: Array<number | null>) => values.map((value, index) => ({ label: `Q${index + 1}`, value }));
const summary = (over: Record<string, unknown> = {}) => ({
  totalLeads: 1, activeLeads: 1, activeLeadsPercentage: 100, newLeads: 1, conversionRate: 0, convertedLeads: 0, opportunityPipeline: 0, opportunityValue: 0, revenue: 0,
  revenueTrendYear: 2026, revenueTrend: trend(0, 0, 0, 0), revenueTrendExcludedDeals: 0, requirementsCaptured: { total: 0, new: 0, inProgress: 0, converted: 0 },
  activeDeals: { count: 0, value: 0 }, moneyHidden: false, meta: meta(), leadFunnel: [], ...over,
});
const renderWithQuery = (ui: ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>{ui}</QueryClientProvider>);
const points = (...values: number[]) => values.map((value, index) => ({ label: `Q${index + 1}`, value }));
const dots = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[class*="dash-trend-dot"]')];
const pct = (value: string) => Number.parseFloat(value);

beforeEach(() => {
  jest.clearAllMocks();
  mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view", "deals.work"], scope: { level: "COMPANY", overridden: false } };
  mockSummary.mockResolvedValue(summary());
});

describe("the value axis and positions", () => {
  it("niceAxisMax rounds up to 1, 2, 5 or 10 times a power of ten and is 0 for no revenue", () => {
    expect([0, -5, NaN].map(niceAxisMax)).toEqual([0, 0, 0]);
    expect([1, 1.2, 2, 3, 5, 7, 10, 790045, 1_000_000].map(niceAxisMax)).toEqual([1, 2, 2, 5, 5, 10, 10, 1_000_000, 1_000_000]);
  });
  it("trendX puts one point in the middle and spreads several evenly from edge to edge", () => {
    expect(trendX(0, 1)).toBe(50);
    const xs = [0, 1, 2, 3].map((i) => trendX(i, 4));
    expect(xs[0]).toBe(0);
    expect(xs[3]).toBe(100);
    expect(xs[1]).toBeCloseTo(100 / 3, 6);
    expect(xs[2]).toBeCloseTo(200 / 3, 6);
  });
});

describe("Revenue Trend chart states", () => {
  it("zero revenue: keeps the axes and quarter labels, shows a plain message, and draws no marker or line", () => {
    const { container } = render(<RevenueTrendChart points={points(0, 0, 0, 0)} year={2026} />);
    const chart = screen.getByRole("group", { name: "Revenue trend by quarter" });
    expect(chart).toHaveAttribute("data-empty", "true");
    expect(within(chart).getByRole("note")).toHaveTextContent("No revenue data for 2026");
    expect(dots(container)).toHaveLength(0);
    expect(container.querySelector("polyline")).toBeNull();
    expect(["Q1", "Q2", "Q3", "Q4"].every((label) => within(chart).queryByText(label))).toBe(true);
    expect(within(chart).getByText("₹0")).toBeInTheDocument();
  });

  it("no points at all is the same deliberate empty state, not a crash", () => {
    const { container } = render(<RevenueTrendChart points={[]} year={2026} />);
    expect(screen.getByRole("note")).toHaveTextContent("No revenue data for 2026");
    expect(dots(container)).toHaveLength(0);
  });

  it("one point renders a single marker in the middle with a valid scale and no line", () => {
    const { container } = render(<RevenueTrendChart points={points(250000)} year={2026} />);
    const [dot] = dots(container);
    expect(dots(container)).toHaveLength(1);
    expect(pct(dot.style.left)).toBe(50);
    expect(pct(dot.style.bottom)).toBe(50); // 2,50,000 on an axis that tops out at 5,00,000
    expect(container.querySelector("polyline")).toBeNull();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("several points all sit inside the plot, the highest at the top, with a line through them and real tick labels", () => {
    const { container } = render(<RevenueTrendChart points={points(0, 100000, 400000, 790045)} year={2026} />);
    const marks = dots(container);
    expect(marks).toHaveLength(4);
    for (const mark of marks) {
      expect(pct(mark.style.left)).toBeGreaterThanOrEqual(0);
      expect(pct(mark.style.left)).toBeLessThanOrEqual(100);
      expect(pct(mark.style.bottom)).toBeGreaterThanOrEqual(0);
      expect(pct(mark.style.bottom)).toBeLessThanOrEqual(100);
    }
    expect(pct(marks[0].style.bottom)).toBe(0);
    expect(pct(marks[3].style.bottom)).toBeGreaterThan(70);
    const line = container.querySelector("polyline")!;
    const coords = line.getAttribute("points")!.split(" ").flatMap((pair) => pair.split(",").map(Number));
    expect(coords).toHaveLength(8);
    expect(coords.every((n) => Number.isFinite(n) && n >= 0 && n <= 100)).toBe(true);
    expect(screen.getByText("₹10,00,000")).toBeInTheDocument(); // top of the axis, CRM currency format
    expect(screen.getByText("₹5,00,000")).toBeInTheDocument();
    expect(marks[3].title).toBe("Q4: ₹7,90,045");
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("a single positive quarter among zeros is drawn (the zeros sit on the baseline)", () => {
    const { container } = render(<RevenueTrendChart points={points(0, 0, 50000, 0)} year={2026} />);
    expect(dots(container)).toHaveLength(4);
    expect(pct(dots(container)[2].style.bottom)).toBe(100);
    expect(pct(dots(container)[0].style.bottom)).toBe(0);
  });
});

describe("the layout is bounded by contract, not by luck", () => {
  const css = readFileSync(join(__dirname, "../../../shared/frontend/styles/dashboard.module.css"), "utf8");
  const rule = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
  };

  it("the plot has a fixed pixel height, and the panel has no free minimum height", () => {
    expect(rule(".dash-trend-plot")).toMatch(/height:\s*240px/);
    expect(rule(".dash-deals-trend")).not.toMatch(/min-height/);
    expect(rule(".dash-deals-trend")).toMatch(/overflow:\s*hidden/);
    expect(css).toMatch(/@media \(max-width: 640px\)\s*\{\s*\.dash-trend-plot \{ height: 200px; \}/);
  });

  it("the SVG fills the fixed plot (absolute, inset 0) and is never sized from its own aspect ratio; markers have fixed pixel sizes", () => {
    expect(rule(".dash-trend-svg")).toMatch(/position:\s*absolute/);
    expect(rule(".dash-trend-svg")).toMatch(/inset:\s*0/);
    expect(rule(".dash-trend-svg")).not.toMatch(/calc\(100%/);
    expect(rule(".dash-trend-dot")).toMatch(/width:\s*10px/);
    expect(rule(".dash-trend-dot")).toMatch(/height:\s*10px/);
  });

  it("the KPI cards wrap on their own grid", () => {
    expect(rule(".dash-deals-kpis")).toMatch(/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(190px,\s*1fr\)\)/);
  });

  it("the Deals dashboard no longer uses the shared line Chart, whose SVG takes its height from the width", () => {
    const source = readFileSync(join(__dirname, "../components/SalesDashboard.tsx"), "utf8");
    const deals = source.slice(source.indexOf("const renderDealsDashboard"), source.indexOf("const renderActivityDashboard"));
    expect(deals).not.toMatch(/<Chart\b/);
    expect(deals).toMatch(/<RevenueTrendChart/);
    expect(deals).not.toMatch(/analytics-flex-gap/);
  });

  it("contains no placeholder revenue or deals", () => {
    const source = readFileSync(join(__dirname, "../components/RevenueTrendChart.tsx"), "utf8");
    expect(source).not.toMatch(/Math\.random|mock|placeholder|sample|lorem/i);
  });
});

describe("Deals Dashboard through the real dashboard", () => {
  const openDeals = async () => {
    const user = userEvent.setup();
    renderWithQuery(<SalesCrmDashboard />);
    await screen.findByText("Total Leads");
    await user.selectOptions(screen.getByLabelText("Dashboard type"), "Deals");
    return user;
  };

  it("with no revenue the KPI cards stay (zero values) and the Revenue Trend shows the clean empty state", async () => {
    await openDeals();
    const panel = screen.getByRole("heading", { name: "Revenue Trend" }).closest("section")!;
    expect(screen.getByText("Active Deals")).toBeInTheDocument();
    expect(screen.getByText("Pipeline Value")).toBeInTheDocument();
    expect(screen.getByText("Revenue")).toBeInTheDocument();
    expect(within(panel).getByRole("note")).toHaveTextContent("No revenue data for 2026");
    expect(within(panel).getByText(/Won revenue by quarter in 2026/)).toBeInTheDocument();
    expect(panel.querySelectorAll('[class*="dash-trend-dot"]')).toHaveLength(0);
  });

  it("real revenue renders the chart from the server's quarters, in the CRM currency format", async () => {
    mockSummary.mockResolvedValue(summary({ revenue: 1290045, opportunityValue: 1722730, revenueTrend: trend(0, 100000, 400000, 790045), activeDeals: { count: 6, value: 1722730 } }));
    await openDeals();
    const panel = screen.getByRole("heading", { name: "Revenue Trend" }).closest("section")!;
    expect(panel.querySelectorAll('[class*="dash-trend-dot"]')).toHaveLength(4);
    expect(within(panel).queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByText("₹12,90,045")).toBeInTheDocument();
    expect(screen.getByText("₹17,22,730")).toBeInTheDocument();
  });

  it("Personal and Team mode, and the period, still change the same dashboard query while the Deals view stays open", async () => {
    mockSummary.mockImplementation(async (params: { mode: string; dateRange: string }) => summary({ revenueTrend: params.mode === "team" ? trend(0, 0, 90000, 10000) : trend(0, 0, 0, 0), meta: meta(params) }));
    const user = await openDeals();
    const panel = () => screen.getByRole("heading", { name: "Revenue Trend" }).closest("section")!;
    expect(panel().querySelectorAll('[class*="dash-trend-dot"]')).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Team" }));
    await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ mode: "team", dateRange: "all" }, expect.any(AbortSignal)));
    await waitFor(() => expect(panel().querySelectorAll('[class*="dash-trend-dot"]')).toHaveLength(4));
    await user.selectOptions(screen.getByLabelText("Reporting period"), "month");
    await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ mode: "team", dateRange: "month" }, expect.any(AbortSignal)));
    await user.selectOptions(screen.getByLabelText("Reporting period"), "week");
    await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ mode: "team", dateRange: "week" }, expect.any(AbortSignal)));
    expect(screen.getByLabelText("Dashboard type")).toHaveValue("Deals");
    await user.click(screen.getByRole("button", { name: "Personal" }));
    await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ mode: "personal", dateRange: "week" }, expect.any(AbortSignal)));
  });

  it("when the server hides the money the chart is replaced by the existing explanation, with no markers", async () => {
    mockSummary.mockResolvedValue(summary({ moneyHidden: true, revenue: null, opportunityValue: null, revenueTrend: trend(0, null, 0, 0) }));
    await openDeals();
    expect(screen.getByText(/Quarterly amounts include deals you do not own/)).toBeInTheDocument();
    expect(document.querySelectorAll('[class*="dash-trend-dot"]')).toHaveLength(0);
  });
});
