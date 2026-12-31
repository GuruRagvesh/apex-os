import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { chooseOption, optionLabels } from "@apex/shared-ui/testing/select-helpers";
import JourneyPage from "../screens/JourneyPage";

const mockList = jest.fn();
const mockDetail = jest.fn();
let mockActions: string[] = ["leads.view"];
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmJourneyApi: { list: (...a: unknown[]) => mockList(...a), detail: (...a: unknown[]) => mockDetail(...a) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({ ...jest.requireActual("@apex/sales-crm-shared"), useAuth: () => ({ user: { id: "u1", name: "User One", role: "EMPLOYEE" } }) }));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const STAGES = ["LEAD", "FOLLOW_UP", "REQUIREMENT", "PROPOSAL", "OUTCOME", "DELIVERY", "PAID"];
/** The first `dates.length` stages are reached; a null date was never recorded. */
const row = (id: string, dates: Array<[string | null, number | null]>, over: Record<string, unknown> = {}) => ({
  kind: "lead", id, leadId: id, company: `Client ${id}`, title: null, owner: { id: "u1", name: "Omar Owner" }, partial: false, project: null, stuck: false, ended: false,
  current: STAGES[dates.length - 1],
  stages: STAGES.map((stage, i) => ({ stage, reached: i < dates.length, enteredAt: dates[i]?.[0] ?? null, days: dates[i]?.[1] ?? null, label: null })), ...over,
});
const board = (items: any[], over = {}) => ({ items, total: items.length, page: 1, pageSize: 25, stuck: items.filter((r) => r.stuck).length, limits: { follow_up: 3, proposal: 7 }, showsPayment: true, truncated: false, ...over });
const slow = row("slow", [["2026-12-01T06:30:00.000Z", 2], ["2026-12-03T06:30:00.000Z", 27]], { stuck: true });
const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><JourneyPage /></QueryClientProvider>);
const cells = async (name: string) => within((await screen.findByRole("button", { name })).closest("tr")!).getAllByRole("cell").map((c) => c.textContent);

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = ["leads.view"];
  mockList.mockResolvedValue(board([slow]));
});

describe("client journey board", () => {
  it("shows the day each stage began and the days in it; a stage not reached is a dash, never 0", async () => {
    open();
    expect((await cells("Client slow")).slice(0, 8)).toEqual(["Client slowOwner: Omar Owner", "1 Dec 20262 days", "3 Dec 202627 daysStuck", "—", "—", "—", "—", "—"]);
  });

  it("says one day, Today for a stage just begun, and Same day for one passed at once", async () => {
    mockList.mockResolvedValue(board([row("a", [["2026-12-29T06:30:00.000Z", 1], ["2026-12-30T06:30:00.000Z", 0], ["2026-12-30T07:30:00.000Z", 0]])]));
    open();
    expect((await cells("Client a")).slice(1, 4)).toEqual(["29 Dec 20261 day", "30 Dec 2026Same day", "30 Dec 2026Today"]);
  });

  it("names how it ended, and a reached stage without a date still counts as reached", async () => {
    const paid = row("a", [["2026-12-01T06:30:00.000Z", 1], [null, null], [null, null], ["2026-12-02T06:30:00.000Z", 3], ["2026-12-05T06:30:00.000Z", 4], [null, null], [null, null]]);
    paid.stages[4].label = "Won" as any;
    paid.stages[5].reached = false;
    mockList.mockResolvedValue(board([paid]));
    open();
    expect((await cells("Client a")).slice(4)).toEqual(["2 Dec 20263 days", "Won5 Dec 20264 days", "—", "Paid—"]);
  });

  it("filters by what is stuck and by stage, and says what stuck means", async () => {
    open();
    expect(await screen.findByText(/Follow-up over 3 days, Proposal over 7 days/)).toBeInTheDocument();
    chooseOption("Show", "Stuck (1)");
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ show: "stuck", page: 1 }), expect.anything()));
    chooseOption("Stage", "Proposal");
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ show: "stuck", stage: "PROPOSAL" }), expect.anything()));
  });

  it("has no Paid column or filter for a person who may not see payments", async () => {
    mockList.mockResolvedValue(board([{ ...slow, stages: slow.stages.filter((s) => s.stage !== "PAID") }], { showsPayment: false }));
    open();
    expect(await cells("Client slow")).toHaveLength(7);
    expect(screen.queryByRole("columnheader", { name: "Paid" })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Delivery" })).toBeInTheDocument();
    expect(optionLabels("Stage")).toEqual(["All stages", "Lead", "Follow-up", "Requirement", "Proposal", "Won/Lost", "Delivery"]);
  });

  it("says when not every client could be checked", async () => {
    mockList.mockResolvedValue(board([slow], { truncated: true }));
    open();
    expect(await screen.findByText(/most recently changed/)).toBeInTheDocument();
  });

  it("shows an empty board, a failure with a retry, and nothing to a person without Leads", async () => {
    mockList.mockResolvedValueOnce(board([]));
    const first = open();
    expect(await screen.findByText("No clients match this view.")).toBeInTheDocument();
    first.unmount();
    mockList.mockRejectedValue({ status: 500, message: "The server had a problem" });
    const second = open();
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
    second.unmount();
    mockActions = [];
    mockList.mockClear();
    open();
    expect(screen.queryByRole("table")).toBeNull();
    expect(mockList).not.toHaveBeenCalled();
  });
});

describe("one client", () => {
  const detail = (over = {}) => ({
    ...slow, truncated: false,
    nextStep: { text: "Send the outline", dueAt: "2026-12-29T06:30:00.000Z", overdue: true, owner: { id: "u1", name: "Omar Owner" } },
    timeline: [
      { kind: "activity", title: "STATUS_CHANGED", at: "2026-12-05T06:30:00.000Z", note: "Asked for dates", by: { id: "u1", name: "Omar Owner" } },
      { kind: "stage", title: "LEAD", at: "2026-12-01T06:30:00.000Z", note: null, by: null },
    ], ...over,
  });
  const openRow = async () => { open(); fireEvent.click(await screen.findByRole("button", { name: "Client slow" })); return within(await screen.findByRole("dialog")); };

  it("opens one timeline with the next step and its owner at the top", async () => {
    mockDetail.mockResolvedValue(detail());
    const dialog = await openRow();
    expect((await dialog.findByRole("region", { name: "Next step" })).textContent).toMatch(/Send the outline.*Overdue.*29 Dec 2026.*Omar Owner/);
    expect(mockDetail).toHaveBeenCalledWith("lead", "slow", expect.anything());
    expect(dialog.getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringMatching(/Status changed.*Omar Owner.*Asked for dates/), expect.stringMatching(/Lead/)]);
    expect(dialog.getByRole("link", { name: "Open lead" })).toHaveAttribute("href", "/sales-crm/leads?leadId=slow");
    expect(dialog.queryByRole("link", { name: "Open project" })).toBeNull();
  });

  it("says No next step when there is none", async () => {
    mockDetail.mockResolvedValue(detail({ nextStep: null }));
    const dialog = await openRow();
    expect((await dialog.findByRole("region", { name: "Next step" })).textContent).toContain("No next step");
  });

  it("says when part of it belongs to a lead the person cannot open", async () => {
    mockDetail.mockResolvedValue(detail({ partial: true, nextStep: null }));
    const dialog = await openRow();
    expect(await dialog.findByText(/belongs to a lead you cannot open/)).toBeInTheDocument();
    expect(dialog.queryByText("No next step")).toBeNull();
    expect(dialog.queryByRole("link", { name: "Open lead" })).toBeNull();
  });
});
