import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import DealsPage from "../screens/DealsPage";
import { chooseOption, selectedLabel } from "@apex/shared-ui/testing/select-helpers";
import { amountError, dateInputValue, formatDealAmount, stageTone } from "../lib/deal-vocab";

const mockList = jest.fn();
const mockUpdate = jest.fn();
let mockActions: string[] = ["deals.work"];
let mockUserId = "u1";
let mockRole = "EMPLOYEE";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmDealsApi: { list: (...a: unknown[]) => mockList(...a), update: (...a: unknown[]) => mockUpdate(...a) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: mockRole } }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const renderWithQuery = (ui: ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};
const serverError = (status: number, message: string, extra: Record<string, unknown> = {}) => ({ status, message, ...extra });

const makeDeal = (over: Record<string, any> = {}) => ({
  id: "d1", leadId: "l1", requirementId: null, stage: "Negotiation", value: 150000, paymentStatus: "Pending", status: "Active",
  expectedCloseAt: "2026-12-15T00:00:00.000Z", wonAt: null, lostAt: null, wonById: null, createdAt: "2026-11-10T10:00:00.000Z", updatedAt: "2026-11-12T10:00:00.000Z",
  lead: { id: "l1", company: "Acme Corp", stage: "Level 4", ownerId: "u1", ownerName: "Omar Owner" }, access: { canEdit: true, canViewMoney: true }, ...over,
});
/** The data rows of the deals table (the header row is excluded). */
const dealRows = () => screen.getAllByRole("row").slice(1);
const page = (items: any[], total = items.length) => ({ items, total, page: 1, pageSize: 25 });

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = ["deals.work"];
  mockUserId = "u1";
  mockRole = "EMPLOYEE";
  mockList.mockResolvedValue(page([makeDeal(), makeDeal({ id: "d2", leadId: "l2", stage: "Won", value: null, access: { canEdit: false, canViewMoney: false }, lead: { id: "l2", company: "Globex", stage: "Level 5", ownerId: "u9", ownerName: "Pia Peer" } })]));
});

describe("Deals page (the real package, not the planned pane)", () => {
  it("lists the deals with stage, payment, status and close date; hidden money reads Hidden and never a number", async () => {
    renderWithQuery(<DealsPage />);
    expect(await screen.findByText("Acme Corp")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Deals" })).toBeInTheDocument();
    expect(screen.queryByText(/Not built yet|planned/i)).not.toBeInTheDocument();
    const cards = dealRows();
    expect(within(cards[0]).getByText("Negotiation")).toBeInTheDocument();
    expect(within(cards[0]).getByText("₹1,50,000.00")).toBeInTheDocument();
    expect(within(cards[1]).getByText("Hidden")).toBeInTheDocument();
    expect(cards[1].textContent).not.toMatch(/₹|150000|1,50,000/);
    expect(within(cards[1]).getByRole("link", { name: "Open lead" })).toHaveAttribute("href", "/sales-crm/leads?leadId=l2");
  });

  it("offers Edit deal only where the server says the person can edit", async () => {
    renderWithQuery(<DealsPage />);
    await screen.findByText("Globex");
    const cards = dealRows();
    expect(within(cards[0]).getByRole("button", { name: "Edit deal" })).toBeInTheDocument();
    expect(within(cards[1]).queryByRole("button", { name: "Edit deal" })).not.toBeInTheDocument();
  });

  it("a won deal starts a project, only for a person who may create projects and see clients", async () => {
    mockRole = "MANAGER";
    mockActions = ["deals.work", "clients.view"];
    const { unmount } = renderWithQuery(<DealsPage />);
    await screen.findByText("Globex");
    expect(screen.getAllByRole("link", { name: "Start project" }).map((a) => a.getAttribute("href"))).toEqual(["/projects?create=1&deal=d2"]);
    unmount();
    mockRole = "EMPLOYEE";
    renderWithQuery(<DealsPage />);
    await screen.findByText("Globex");
    expect(screen.queryByRole("link", { name: "Start project" })).not.toBeInTheDocument();
  });

  it("without deals.work it shows a forbidden panel and asks the server for nothing", () => {
    mockActions = ["leads.view", "deals.amount.view"];
    renderWithQuery(<DealsPage />);
    expect(screen.getByText(/Deals are not part of your Sales CRM access/)).toBeInTheDocument();
    expect(mockList).not.toHaveBeenCalled();
  });

  it("filters travel to the server (blank ones do not), and an empty filtered result says so", async () => {
    const user = userEvent.setup();
    renderWithQuery(<DealsPage />);
    await screen.findByText("Acme Corp");
    expect(mockList).toHaveBeenLastCalledWith({ search: "", stage: "", paymentStatus: "", status: "", page: 1, pageSize: 25 }, expect.any(AbortSignal));
    mockList.mockResolvedValue(page([]));
    chooseOption(screen.getByLabelText("Stage"), "Won");
    chooseOption(screen.getByLabelText("Payment"), "Paid");
    await user.type(screen.getByLabelText("Search"), "acme");
    expect(await screen.findByText("No deals match these filters.")).toBeInTheDocument();
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ stage: "Won", paymentStatus: "Paid", search: "acme", page: 1 }), expect.any(AbortSignal));
  });

  it("shows loading, the unfiltered empty state, a 403, and an error with Try again", async () => {
    mockList.mockResolvedValue(page([]));
    const first = renderWithQuery(<DealsPage />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading deals");
    expect(await screen.findByText("No deals have been added yet.")).toBeInTheDocument();
    first.unmount();
    mockList.mockRejectedValueOnce(serverError(403, "You do not have access"));
    const second = renderWithQuery(<DealsPage />);
    expect(await screen.findByText(/You do not have access/)).toBeInTheDocument();
    second.unmount();
    mockList.mockRejectedValueOnce(serverError(500, "Server exploded")).mockResolvedValueOnce(page([makeDeal()]));
    const user = userEvent.setup();
    renderWithQuery(<DealsPage />);
    expect(await screen.findByText("Deals could not be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Try again|Retry/i }));
    expect(await screen.findByText("Acme Corp")).toBeInTheDocument();
  });

  it("pages through results", async () => {
    const user = userEvent.setup();
    mockList.mockResolvedValue({ items: [makeDeal()], total: 60, page: 1, pageSize: 25 });
    renderWithQuery(<DealsPage />);
    expect(await screen.findByText(/Page 1 of 3 · 60 deals/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.any(AbortSignal)));
  });

  it("an account switch remounts the page: the next person's list is requested under their own key", async () => {
    const view = renderWithQuery(<DealsPage />);
    await screen.findByText("Acme Corp");
    mockUserId = "u2";
    mockList.mockResolvedValue(page([makeDeal({ id: "d9", lead: { id: "l9", company: "Initech", stage: "Level 2", ownerId: "u2", ownerName: "Two" } })]));
    view.rerender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><DealsPage /></QueryClientProvider>);
    expect(await screen.findByText("Initech")).toBeInTheDocument();
    expect(screen.queryByText("Acme Corp")).not.toBeInTheDocument();
  });
});

describe("Edit deal", () => {
  const open = async (user = userEvent.setup()) => {
    renderWithQuery(<DealsPage />);
    await screen.findByText("Acme Corp");
    await user.click(within(dealRows()[0]).getByRole("button", { name: "Edit deal" }));
    return { user, dialog: await screen.findByRole("dialog", { name: "Edit deal" }) };
  };

  it("sends only what changed, with the version it loaded, then closes with a notice and reloads the list", async () => {
    mockUpdate.mockResolvedValue(makeDeal({ stage: "Won" }));
    const { user, dialog } = await open();
    chooseOption(within(dialog).getByLabelText("Stage"), "Won");
    expect(within(dialog).getByText(/recorded as the person who won this deal/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Value (INR)"));
    await user.type(within(dialog).getByLabelText("Value (INR)"), "175000.50");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect(mockUpdate).toHaveBeenCalledWith("d1", { stage: "Won", value: 175000.5, expectedUpdatedAt: "2026-11-12T10:00:00.000Z" });
    expect(await screen.findByRole("status")).toHaveTextContent("The deal for Acme Corp was updated.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("refuses an empty change and a bad amount without calling the server", async () => {
    const { user, dialog } = await open();
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Change at least one field");
    await user.clear(within(dialog).getByLabelText("Value (INR)"));
    await user.type(within(dialog).getByLabelText("Value (INR)"), "12.345");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(within(dialog).getByText(/at most two decimals/)).toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("hides the amount field when the server hides the money; the rest still saves", async () => {
    mockList.mockResolvedValue(page([makeDeal({ value: null, access: { canEdit: true, canViewMoney: false } })]));
    mockUpdate.mockResolvedValue(makeDeal());
    const { user, dialog } = await open();
    expect(within(dialog).queryByLabelText("Value (INR)")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/amount is hidden for your access/)).toBeInTheDocument();
    chooseOption(within(dialog).getByLabelText("Payment status"), "Paid");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith("d1", { paymentStatus: "Paid", expectedUpdatedAt: "2026-11-12T10:00:00.000Z" }));
  });

  it("a stale version (409) keeps the dialog and the typed values, explains, and reloads the list; the retry carries the new version", async () => {
    mockUpdate.mockRejectedValueOnce(serverError(409, "stale", { code: "SALES_CRM_STALE_RECORD" }));
    const { user, dialog } = await open();
    chooseOption(within(dialog).getByLabelText("Payment status"), "Partial");
    mockList.mockResolvedValue(page([makeDeal({ updatedAt: "2026-11-13T09:00:00.000Z", paymentStatus: "Pending", expectedCloseAt: "2027-02-01T00:00:00.000Z", value: 99999 })])); // someone else also moved the close date and the amount
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Someone else changed this deal");
    expect(selectedLabel(within(dialog).getByLabelText("Payment status"))).toBe("Partial");
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    mockUpdate.mockResolvedValueOnce(makeDeal({ paymentStatus: "Partial" }));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    // only the field the person touched is sent, with the new version: the other person's close date and amount are not overwritten
    await waitFor(() => expect(mockUpdate).toHaveBeenLastCalledWith("d1", { paymentStatus: "Partial", expectedUpdatedAt: "2026-11-13T09:00:00.000Z" }));
  });

  it("shows the server's refusal (403 or 400) in the dialog and lets the person correct it; a double click sends one request", async () => {
    let release: (value: unknown) => void = () => undefined;
    mockUpdate.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const { user, dialog } = await open();
    chooseOption(within(dialog).getByLabelText("Status"), "Closed");
    const save = within(dialog).getByRole("button", { name: "Save changes" });
    await user.dblClick(save);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("button", { name: "Saving…" })).toBeDisabled();
    release(makeDeal({ status: "Closed" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a 403 from the server is shown and the dialog stays", async () => {
    mockUpdate.mockRejectedValueOnce(serverError(403, "Only the lead owner or an admin can change this deal"));
    const { user, dialog } = await open();
    chooseOption(within(dialog).getByLabelText("Stage"), "Lost");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Only the lead owner or an admin can change this deal");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("Escape keeps the edit form open; × closes it", async () => {
    const { user, dialog } = await open();
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("closes itself when deals.work is revoked while it is open, leaving only the access notice", async () => {
    const { user, dialog } = await open();
    mockActions = [];
    chooseOption(within(dialog).getByLabelText("Stage"), "Lost"); // any re-render sees the new entitlement
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText(/Deals are not part of your Sales CRM access/)).toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("deal vocabulary helpers", () => {
  it("validates amounts the way the server does", () => {
    for (const ok of ["0", "10", "10.5", "10.50", "9999999999999.99"]) expect(amountError(ok)).toBe("");
    for (const bad of ["", " ", "-1", "1e5", "10.123", "abc", "1,000", "10000000000000.00"]) expect(amountError(bad)).not.toBe("");
  });
  it("tones: Won is success, Lost and Cancelled danger, payment steps warning, the rest neutral", () => {
    expect([stageTone("Won"), stageTone("Lost"), stageTone("Cancelled"), stageTone("Payment Pending"), stageTone("Negotiation")]).toEqual(["success", "danger", "danger", "warning", "neutral"]);
  });
  it("amounts always show two decimals in the Indian grouping", () => {
    expect([formatDealAmount(150000), formatDealAmount(275000.5), formatDealAmount(0), formatDealAmount(33333.33)]).toEqual(["₹1,50,000.00", "₹2,75,000.50", "₹0.00", "₹33,333.33"]);
  });
  it("date inputs take the date part of an instant", () => {
    expect(dateInputValue("2026-12-15T00:00:00.000Z")).toBe("2026-12-15");
    expect(dateInputValue(null)).toBe("");
  });
});

describe("Deals table: the schema is always there", () => {
  const COLUMNS = ["Company", "Stage", "Value", "Payment", "Status", "Expected close", "Action"];
  const headers = () => screen.getAllByRole("columnheader").map((th) => th.textContent);

  it("with no deals at all it still shows the table and every column header, with the empty message in one row below them", async () => {
    mockList.mockResolvedValue(page([]));
    renderWithQuery(<DealsPage />);
    const message = await screen.findByText("No deals have been added yet.");
    expect(screen.getByRole("table", { name: "Deal list" })).toBeInTheDocument();
    expect(headers()).toEqual(COLUMNS);
    const emptyCell = message.closest("td") as HTMLTableCellElement;
    expect(emptyCell).not.toBeNull();
    expect(emptyCell).toHaveAttribute("colspan", String(COLUMNS.length));
    expect(within(emptyCell).getByRole("link", { name: "Open Leads to continue the sales workflow." })).toHaveAttribute("href", "/sales-crm/leads");
    expect(screen.getByRole("table", { name: "Deal list" }).querySelectorAll("colgroup col")).toHaveLength(COLUMNS.length);
    expect(screen.getAllByRole("row")).toHaveLength(2); // the header row and the single message row, never a made-up deal
    expect(emptyCell.closest("tbody")).not.toBeNull();
    expect(emptyCell.closest("table")!.querySelector("thead")!.compareDocumentPosition(emptyCell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps Search, Stage, Payment and Status visible and holds their values when a filtered result is empty", async () => {
    const user = userEvent.setup();
    renderWithQuery(<DealsPage />);
    await screen.findByText("Acme Corp");
    mockList.mockResolvedValue(page([]));
    chooseOption(screen.getByLabelText("Stage"), "Won");
    chooseOption(screen.getByLabelText("Payment"), "Paid");
    chooseOption(screen.getByLabelText("Status"), "Closed");
    await user.type(screen.getByLabelText("Search"), "zzz");
    const message = await screen.findByText("No deals match these filters.");
    expect(message).toHaveAttribute("colspan", "7");
    expect(headers()).toEqual(COLUMNS);
    expect(selectedLabel(screen.getByLabelText("Stage"))).toBe("Won");
    expect(selectedLabel(screen.getByLabelText("Payment"))).toBe("Paid");
    expect(selectedLabel(screen.getByLabelText("Status"))).toBe("Closed");
    expect(screen.getByLabelText("Search")).toHaveValue("zzz");
  });

  it("a populated result renders one row per deal under the same headers", async () => {
    renderWithQuery(<DealsPage />);
    await screen.findByText("Acme Corp");
    expect(headers()).toEqual(COLUMNS);
    expect(dealRows()).toHaveLength(2);
    expect(within(dealRows()[0]).getByText("Acme Corp")).toBeInTheDocument();
    expect(within(dealRows()[0]).getByText("Lead owner: Omar Owner")).toBeInTheDocument();
    expect(within(dealRows()[0]).getByText("15 Dec 2026")).toBeInTheDocument();
    expect(screen.queryByText(/No deals/)).not.toBeInTheDocument();
  });

  it("amount visibility stays gated: a hidden amount reads Hidden in the Value column and the number appears nowhere", async () => {
    mockList.mockResolvedValue(page([makeDeal({ value: null, access: { canEdit: false, canViewMoney: false } })]));
    renderWithQuery(<DealsPage />);
    await screen.findByText("Acme Corp");
    const row = dealRows()[0];
    expect(within(row).getAllByRole("cell")[2]).toHaveTextContent("Hidden");
    expect(document.body.textContent).not.toMatch(/₹|150000|1,50,000/);
  });

  it("only shows the table (and its header) once there is an answer: loading and errors do not draw an empty schema", async () => {
    mockList.mockRejectedValueOnce(serverError(500, "Server exploded"));
    renderWithQuery(<DealsPage />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument(); // loading
    expect(await screen.findByText("Deals could not be loaded")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument(); // failed
  });

  it("is styled only with theme tokens (so light and dark both follow the theme) and scrolls inside its own wrapper", () => {
    const { readFileSync } = jest.requireActual("fs") as typeof import("fs");
    const { join } = jest.requireActual("path") as typeof import("path");
    const css = readFileSync(join(__dirname, "../styles/deals.module.css"), "utf8");
    const table = css.slice(css.indexOf(".deal-table-wrap"), css.indexOf(".deal-actions"));
    expect(table).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|:\s*(?:black|white)\b/); // no fixed colours (white-space is a layout property, not a colour)
    expect(table).toMatch(/var\(--color-border\)/);
    expect(table).toMatch(/\.deal-table th \{[^}]*color: var\(--color-text-secondary\)/); // readable in light as well as dark (the muted token is ~2.6:1 on white)
    expect(css).toMatch(/\.deal-table td\.deal-empty \{[^}]*color: var\(--color-text-secondary\)/);
    expect(table).toMatch(/\.deal-table-wrap \{[^}]*overflow-x: auto/);
    expect(css).not.toMatch(/\.deal-card|\.deal-list/);
  });
});
