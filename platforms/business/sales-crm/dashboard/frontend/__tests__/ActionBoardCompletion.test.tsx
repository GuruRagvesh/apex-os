import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ActionBoardRow, DashboardOverviewData } from "@apex/sales-crm-shared";
import OverviewSection from "../components/sections/OverviewSection";
import { linksFor } from "../lib/dashboard-view";

/**
 * Dashboard quick completion: the preview and View all reuse the Leads screen's completion dialog (the real one, so its
 * required note and one-submission-at-a-time rule are exercised) and the same endpoint as the lead's Follow-up tab.
 */

const mockPage = jest.fn();
const mockComplete = jest.fn();
const mockSyncLead = jest.fn(async () => undefined);
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmDashboardApi: { actionBoardPage: (...a: unknown[]) => mockPage(...a) },
  salesCrmFollowupsApi: { complete: (...a: unknown[]) => mockComplete(...a) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "followups.manage"] } }),
}));
jest.mock("@apex/sales-crm-leads", () => ({
  FollowupCompleteDialog: jest.requireActual("../../../leads/frontend/components/FollowupCompleteDialog").default,
  syncLeadAfterMutation: (...args: unknown[]) => (mockSyncLead as (...values: unknown[]) => Promise<void>)(...args),
}));
jest.mock("@apex/sales-crm-requirements", () => ({ RequirementDetail: () => <div data-testid="requirement-detail" /> }));

beforeEach(() => {
  jest.clearAllMocks();
  (global as any).IntersectionObserver = class { observe() { /* none */ } disconnect() { /* none */ } };
});

const row = (id: string, over: Partial<ActionBoardRow> = {}): ActionBoardRow => ({ id, kind: "followup", title: "Callback", detail: "Ring", company: `Company ${id}`, poc: `Person ${id}`, leadId: `lead-${id}`, stage: "Level 1", status: "Pending", dueAt: "2026-11-26T05:00:00.000Z", ...over });
const data = (): DashboardOverviewData => ({
  kpis: { totalLeads: 17, activeLeads: 14, newLeads: 9, requirements: 6, overdueFollowups: 2, leadsWithNoTask: 3 },
  person: { id: "u1", isSelf: true },
  window: { from: "2026-11-01", to: "2026-11-26" },
  actionBoard: {
    timezone: "Asia/Kolkata",
    counts: { calls: 7, followups: 1, meetings: 1, requirements: 0 },
    preview: {
      calls: ["a", "b", "c", "d", "e", "f", "g"].map((id) => row(id)),
      followups: [row("fu1", { title: "Follow-up" })],
      meetings: [row("m1", { title: "Meeting", stage: "Level 3" })],
      requirements: [],
    },
  },
  newLeadsOverTime: [],
  funnel: [],
  stageTransitions: [],
} as any);

const renderBoard = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const invalidate = jest.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <OverviewSection data={data()} links={linksFor(["crm.workspace.open", "leads.view"])} groupBy="week" onGroupBy={jest.fn()} canFilter onDrill={jest.fn()}
        boardFilters={{ personId: undefined }} userId="u1" personName="Mona" canComplete />
    </QueryClientProvider>,
  );
  return { client, invalidate };
};

const completeWith = async (note: string) => {
  const dialog = await screen.findByRole("dialog", { name: /completed/i });
  await userEvent.type(within(dialog).getByLabelText(/Completion note/), note);
  return { dialog, save: within(dialog).getByRole("button", { name: "Mark Completed" }) };
};

describe("Dashboard quick completion", () => {
  it("preview: opens the shared dialog, posts to the follow-up endpoint, marks the Planned Call done and refreshes counts and the lead", async () => {
    mockComplete.mockResolvedValue({});
    const { invalidate } = renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Mark done: Callback for Person a" }));
    const { save } = await completeWith("Spoke to them");
    await userEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /completed/i })).toBeNull());
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledWith("lead-a", "a", "Spoke to them");
    // Owner 2026-12-11: a done Planned Call stays on the list with "✓ Done" and no Mark done; the count is unchanged.
    expect(screen.getAllByRole("tab")[0]).toHaveTextContent("7Planned Calls");
    const done = within(screen.getByRole("tabpanel")).getByRole("link", { name: "Person a" }).closest("li")!;
    expect(within(done).getByText("✓ Done")).toBeInTheDocument();
    expect(within(done).queryByRole("button", { name: /Mark done/ })).toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sales-crm", "dashboard", "u1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sales-crm", "followups", "u1", "lead-a"] });
    expect(mockSyncLead).toHaveBeenCalledWith(expect.any(QueryClient), "u1", "lead-a");
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ["sales-crm", "leads", "u1"] });
  });

  it("a Level 3 meeting is completed from the Meetings tab the same way", async () => {
    mockComplete.mockResolvedValue({});
    renderBoard();
    await userEvent.click(screen.getByRole("tab", { name: /Meetings Scheduled/ }));
    await userEvent.click(screen.getByRole("button", { name: "Mark done: Meeting for Person m1" }));
    await userEvent.click((await completeWith("Met them")).save);
    await waitFor(() => expect(screen.getAllByRole("tab")[2]).toHaveTextContent("0Meetings Scheduled"));
    expect(mockComplete).toHaveBeenCalledWith("lead-m1", "m1", "Met them");
  });

  it("prevents a double submission while the request is in flight", async () => {
    let finish: () => void = () => undefined;
    mockComplete.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Mark done: Callback for Person a" }));
    const { dialog, save } = await completeWith("Spoke to them");
    await userEvent.click(save);
    expect(within(dialog).getByRole("button", { name: "Saving…" })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Saving…" }));
    expect(mockComplete).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /completed/i })).toBeNull());
  });

  it("a server failure keeps the dialog open with the reason and leaves the item in place", async () => {
    mockComplete.mockRejectedValueOnce({ status: 500, message: "Boom" });
    renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Mark done: Callback for Person a" }));
    const { dialog, save } = await completeWith("x");
    await userEvent.click(save);
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
    expect(screen.getAllByRole("tab")[0]).toHaveTextContent("7Planned Calls");
    expect(within(screen.getByRole("tabpanel")).getByRole("link", { name: "Person a" })).toBeInTheDocument();
  });

  it("an item completed elsewhere (409) is dropped with a notice and the board refreshes", async () => {
    mockComplete.mockRejectedValueOnce({ status: 409, message: "Follow-up was already completed by another request", code: "SALES_CRM_FOLLOWUP_CONFLICT" });
    const { invalidate } = renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Mark done: Callback for Person a" }));
    await userEvent.click((await completeWith("x")).save);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /completed/i })).toBeNull());
    expect(screen.getByText(/already completed or removed elsewhere/)).toBeInTheDocument();
    expect(screen.getAllByRole("tab")[0]).toHaveTextContent("6Planned Calls");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sales-crm", "dashboard", "u1"] });
  });

  it("View all: the same dialog and endpoint; the completed Planned Call shows ✓ Done", async () => {
    mockPage.mockResolvedValue({ category: "calls", total: 7, items: ["a", "b", "c", "d", "e", "f", "g"].map((id) => row(id)), nextCursor: null, hasMore: false, snapshotAt: "x" });
    mockComplete.mockResolvedValue({});
    renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "View all 7" }));
    const list = await screen.findByRole("dialog", { name: /Planned Calls/ });
    await userEvent.click(await within(list).findByRole("button", { name: "Mark done: Callback for Person g" }));
    await userEvent.click((await completeWith("Done from the list")).save);
    expect(mockComplete).toHaveBeenCalledWith("lead-g", "g", "Done from the list");
    await waitFor(() => expect(within(within(screen.getByRole("dialog", { name: /Planned Calls/ })).getByRole("link", { name: "Person g" }).closest("li")!).getByText("✓ Done")).toBeInTheDocument());
    expect(within(screen.getByRole("dialog", { name: /Planned Calls/ })).getByRole("button", { name: "Mark done: Callback for Person f" })).toBeInTheDocument();
  });
});
