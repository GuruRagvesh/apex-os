import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ClientList from "../screens/ClientList";
import { SALES_ACTIONS, VIEWER_ACTIONS, clientApi, makeListItem, makeListPage, renderWithQuery, serverError } from "./test-utils";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";

const mockApi = clientApi();
let mockActions: string[] = SALES_ACTIONS;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmClientsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = SALES_ACTIONS;
  mockUserId = "u1";
  mockApi.list.mockResolvedValue(makeListPage([makeListItem(), makeListItem({ id: "c2", companyName: "Beta Labs", empanelledAt: null, operatingLocations: [], owner: null })]));
});

describe("ClientList: loading, data and states", () => {
  it("shows the stat strip, the table with the owner, locations and empanelment, and links to each client", async () => {
    renderWithQuery(<ClientList />);
    expect(await screen.findByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", "/sales-crm/clients/c1");
    const strip = screen.getByRole("group", { name: "Client figures" });
    expect(strip).toHaveTextContent("Total clients");
    expect(strip).toHaveTextContent("4");
    const row = screen.getByRole("link", { name: "Acme Corp" }).closest("tr") as HTMLElement;
    expect(within(row).getByText("Omar Owner")).toBeInTheDocument();
    expect(within(row).getByText("2 requirements")).toBeInTheDocument();
    expect(within(row).getByText("+1 more")).toBeInTheDocument();
    const second = screen.getByRole("link", { name: "Beta Labs" }).closest("tr") as HTMLElement;
    expect(within(second).getByText("Unassigned")).toBeInTheDocument();
    expect(within(second).getByText("Pending first fulfilment")).toBeInTheDocument();
  });

  it("asks the server for a page with the default sort, and sends search and sort changes (page returns to 1)", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientList />);
    await screen.findByRole("link", { name: "Acme Corp" });
    expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, pageSize: 25, search: "", sortBy: "companyName", sortDirection: "asc" }), expect.anything());
    await user.type(screen.getByLabelText("Search clients"), "acme");
    await waitFor(() => expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: "acme", page: 1 }), expect.anything()));
    chooseOption(screen.getByLabelText("Sort clients"), "Newest first"); // createdAt:desc
    await waitFor(() => expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "createdAt", sortDirection: "desc" }), expect.anything()));
  });

  it("pages through the directory 25 at a time and goes back to page 1 when the search changes", async () => {
    const user = userEvent.setup();
    mockApi.list.mockImplementation(async (options: any) => makeListPage([makeListItem({ id: `c${options.page}`, companyName: `Client page ${options.page}` })], { total: 60, page: options.page }));
    renderWithQuery(<ClientList />);
    expect(await screen.findByText("Page 1 of 3 · 60 clients")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("link", { name: "Client page 2" })).toBeInTheDocument();
    expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.anything());
    await user.type(screen.getByLabelText("Search clients"), "x");
    await waitFor(() => expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: "x" }), expect.anything()));
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  });

  it("switches to the grid view with the same data", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientList />);
    await screen.findByRole("link", { name: "Acme Corp" });
    await user.click(screen.getByRole("button", { name: "Grid view" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "View profile" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows an empty state, a search-specific empty state, and the loading skeleton first", async () => {
    mockApi.list.mockResolvedValue(makeListPage([]));
    const user = userEvent.setup();
    renderWithQuery(<ClientList />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading clients");
    expect(await screen.findByText("No client accounts have been added yet.")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Client" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Empanelment" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Search clients"), "zzz");
    expect(await screen.findByText("No clients match your search.")).toBeInTheDocument();
  });

  it("an error shows the reason with a Retry that asks again; a 403 shows the forbidden panel", async () => {
    const user = userEvent.setup();
    mockApi.list.mockRejectedValueOnce(serverError(500, "boom"));
    renderWithQuery(<ClientList />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "Acme Corp" })).toBeInTheDocument();
  });

  it("a 403 from the server shows the forbidden panel, not an error with a retry", async () => {
    mockApi.list.mockRejectedValue(serverError(403, "No access", { code: "SALES_CRM_ACTION_FORBIDDEN" }));
    renderWithQuery(<ClientList />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});

describe("ClientList: what the person may do (from their entitlement, not a role)", () => {
  it("without clients.view nothing is requested and the forbidden panel is shown", () => {
    mockActions = ["crm.workspace.open"];
    renderWithQuery(<ClientList />);
    expect(screen.getByText("Clients are not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockApi.list).not.toHaveBeenCalled();
  });

  it("a viewer without clients.manage has no Add client button", async () => {
    mockActions = VIEWER_ACTIONS;
    renderWithQuery(<ClientList />);
    await screen.findByRole("link", { name: "Acme Corp" });
    expect(screen.queryByRole("button", { name: /Add client/ })).not.toBeInTheDocument();
  });

  it("a clients.manage holder opens the create dialog; a created client shows a notice with a link and the list reloads", async () => {
    const user = userEvent.setup();
    mockApi.create.mockResolvedValue({ id: "c9", companyName: "Newco" });
    renderWithQuery(<ClientList />);
    await screen.findByRole("link", { name: "Acme Corp" });
    await user.click(screen.getByRole("button", { name: /Add client/ }));
    const dialog = screen.getByRole("dialog", { name: "Create client account" });
    await user.type(within(dialog).getByLabelText(/Company name/), "Newco");
    await user.type(within(dialog).getByLabelText(/Industry/), "Retail");
    await user.type(within(dialog).getByLabelText(/Contact full name/), "Ravi Singh");
    await user.type(within(dialog).getByLabelText(/Designation/), "CTO");
    await user.type(within(dialog).getByLabelText(/Work email/), "ravi@newco.test");
    const calls = mockApi.list.mock.calls.length;
    await user.click(within(dialog).getByRole("button", { name: "Register client and contact" }));
    expect(await screen.findByText(/Newco was added/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the client" })).toHaveAttribute("href", "/sales-crm/clients/c9");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(mockApi.list.mock.calls.length).toBeGreaterThan(calls));
  });

  it("opens the locations dialog from '+N more' and closes it with Escape, returning focus", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientList />);
    const more = await screen.findByRole("button", { name: "+1 more" });
    await user.click(more);
    const dialog = screen.getByRole("dialog", { name: "Client locations" });
    expect(within(dialog).getByText("Pune")).toBeInTheDocument();
    expect(within(dialog).getByText("Head office")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });
});

describe("ClientList: account switch", () => {
  it("a different person starts with a clean list and their own query key (no rows, search or dialog carried over)", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<ClientList />);
    await screen.findByRole("link", { name: "Acme Corp" });
    await user.type(screen.getByLabelText("Search clients"), "acme");
    await user.click(screen.getByRole("button", { name: /Add client/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockUserId = "u2";
    mockApi.list.mockResolvedValue(makeListPage([makeListItem({ id: "c7", companyName: "Second Person Co" })]));
    rerenderWithQuery(<ClientList />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search clients")).toHaveValue("");
    expect(await screen.findByRole("link", { name: "Second Person Co" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Acme Corp" })).not.toBeInTheDocument();
  });
});
