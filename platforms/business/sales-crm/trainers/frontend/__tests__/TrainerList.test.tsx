import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TrainerList from "../screens/TrainerList";
import { SOURCING_ACTIONS, VIEWER_ACTIONS, makeListItem, makeListPage, renderWithQuery, serverError, trainerApi } from "./test-utils";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";

const mockApi = trainerApi();
let mockActions: string[] = SOURCING_ACTIONS;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmTrainersApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = SOURCING_ACTIONS;
  mockUserId = "u1";
  mockApi.list.mockResolvedValue(makeListPage([makeListItem(), makeListItem({ id: "t2", firstName: "Meera", lastName: "Nair", dailyRate: null, canViewRate: false, averageRating: null, reviewCount: 0, availability: "ON_LEAVE", technologies: ["Python"], experienceYears: null, location: null })]));
});

describe("TrainerList: data, redaction and states", () => {
  it("shows the stat strip and a card per trainer with rating, experience, tags, availability, and the rate or protected mask", async () => {
    renderWithQuery(<TrainerList />);
    expect(await screen.findByRole("link", { name: "Ravi Kumar" })).toHaveAttribute("href", "/sales-crm/trainers/t1");
    expect(screen.getByRole("group", { name: "Trainer figures" })).toHaveTextContent("Empanelled trainers");
    expect(screen.getByRole("group", { name: "Trainer figures" })).toHaveTextContent("4.3 / 5");
    const first = screen.getByRole("link", { name: "Ravi Kumar" }).closest("article") as HTMLElement;
    expect(within(first).getByText("4.3 / 5 (3 reviews)")).toBeInTheDocument();
    expect(within(first).getByText("8+ years")).toBeInTheDocument();
    expect(within(first).getByText("Java")).toBeInTheDocument();
    expect(within(first).getByText("+1")).toBeInTheDocument();
    expect(within(first).getByText("Available")).toBeInTheDocument();
    expect(within(first).getByText("₹15,000")).toBeInTheDocument();
    const second = screen.getByRole("link", { name: "Meera Nair" }).closest("article") as HTMLElement;
    expect(within(second).getByRole("img", { name: "Protected information" })).toHaveTextContent("******");
    expect(within(second).getByText("No ratings yet")).toBeInTheDocument();
    expect(within(second).getByText("Experience not recorded")).toBeInTheDocument();
    expect(within(second).getByText("On leave")).toBeInTheDocument();
    expect(within(second).queryByText("₹0")).not.toBeInTheDocument();
  });

  it("keeps search, availability, sort and directory view controls together and sends the supported filters", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerList />);
    await screen.findByRole("link", { name: "Ravi Kumar" });
    expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, pageSize: 25, search: "", availability: undefined, sortBy: "name", sortDirection: "asc" }), expect.anything());
    expect(mockApi.list).toHaveBeenLastCalledWith(expect.not.objectContaining({ technology: expect.anything() }), expect.anything());
    expect(screen.queryByLabelText("Technology")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Trainer directory" })).not.toBeInTheDocument();
    const toolbar = screen.getByRole("region", { name: "Trainer directory" }).querySelector("header") as HTMLElement;
    expect(within(toolbar).getByLabelText("Search")).toBeInTheDocument();
    expect(within(toolbar).getByLabelText("Availability")).toBeInTheDocument();
    expect(within(toolbar).getByLabelText("Sort by")).toBeInTheDocument();
    expect(within(toolbar).getByRole("group", { name: "Trainer directory view" })).toBeInTheDocument();
    chooseOption(screen.getByLabelText("Availability"), "On leave"); // ON_LEAVE
    await waitFor(() => expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ availability: "ON_LEAVE", page: 1 }), expect.anything()));
    await user.type(screen.getByLabelText("Search"), "meera");
    await waitFor(() => expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: "meera" }), expect.anything()));
    chooseOption(screen.getByLabelText("Sort by"), "Most experienced"); // experienceYears:desc
    await waitFor(() => expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "experienceYears", sortDirection: "desc" }), expect.anything()));
  });

  it("pages 25 at a time and goes back to page 1 when a filter changes", async () => {
    const user = userEvent.setup();
    mockApi.list.mockImplementation(async (options: any) => makeListPage([makeListItem({ id: `t${options.page}`, firstName: `Page${options.page}`, lastName: "Trainer" })], { total: 60, page: options.page }));
    renderWithQuery(<TrainerList />);
    expect(await screen.findByText("Page 1 of 3 · 60 trainers")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("link", { name: "Page2 Trainer" })).toBeInTheDocument();
    expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.anything());
    chooseOption(screen.getByLabelText("Availability"), "Available"); // AVAILABLE
    await waitFor(() => expect(mockApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, availability: "AVAILABLE" }), expect.anything()));
  });

  it("switches between the grid and the list layout with the same data", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerList />);
    await screen.findByRole("link", { name: "Ravi Kumar" });
    expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "List view" }));
    expect(screen.getByRole("button", { name: "List view" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Technologies" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Daily rate" })).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("empty, filtered-empty, loading, error with retry, and forbidden states", async () => {
    mockApi.list.mockResolvedValue(makeListPage([]));
    const user = userEvent.setup();
    const first = renderWithQuery(<TrainerList />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading trainers");
    expect(await screen.findByText("No trainers have been added yet.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "List view" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Trainer" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Action" })).toBeInTheDocument();
    chooseOption(screen.getByLabelText("Availability"), "On leave"); // ON_LEAVE
    expect(await screen.findByText("No trainers match these filters.")).toBeInTheDocument();
    first.unmount();

    mockApi.list.mockReset();
    mockApi.list.mockRejectedValueOnce(serverError(500, "boom")).mockResolvedValue(makeListPage());
    const second = renderWithQuery(<TrainerList />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "Ravi Kumar" })).toBeInTheDocument();
    second.unmount();

    mockApi.list.mockReset();
    mockApi.list.mockRejectedValue(serverError(403, "No", { code: "SALES_CRM_ACTION_FORBIDDEN" }));
    renderWithQuery(<TrainerList />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});

describe("TrainerList: what the person may do", () => {
  it("without trainers.view nothing is requested", () => {
    mockActions = ["crm.workspace.open"];
    renderWithQuery(<TrainerList />);
    expect(screen.getByText("Trainers are not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockApi.list).not.toHaveBeenCalled();
  });

  it("a viewer without trainers.manage has no Add trainer button", async () => {
    mockActions = VIEWER_ACTIONS;
    renderWithQuery(<TrainerList />);
    await screen.findByRole("link", { name: "Ravi Kumar" });
    expect(screen.queryByRole("button", { name: /Add trainer/ })).not.toBeInTheDocument();
  });

  it("a trainers.manage holder creates a trainer: the notice links to the profile and the list reloads", async () => {
    const user = userEvent.setup();
    mockApi.create.mockResolvedValue({ id: "t9", firstName: "New", lastName: "Trainer" });
    renderWithQuery(<TrainerList />);
    await screen.findByRole("link", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("button", { name: /Add trainer/ }));
    const dialog = screen.getByRole("dialog", { name: "Add trainer" });
    await user.type(within(dialog).getByLabelText(/Full name/), "New Trainer");
    await user.type(within(dialog).getByLabelText(/^Email/), "new@trainers.test");
    await user.type(within(dialog).getByLabelText(/^Technologies/), "Go, Rust, Go");
    await user.type(within(dialog).getByLabelText(/Experience \(years\)/), "6");
    await user.type(within(dialog).getByLabelText(/Daily rate/), "9000");
    const loads = mockApi.list.mock.calls.length;
    await user.click(within(dialog).getByRole("button", { name: "Register trainer" }));
    await waitFor(() => expect(mockApi.create).toHaveBeenCalledTimes(1));
    expect(mockApi.create).toHaveBeenCalledWith(expect.objectContaining({ fullName: "New Trainer", email: "new@trainers.test", technologies: ["Go", "Rust"], experienceYears: 6, dailyRate: 9000, availability: "AVAILABLE", phone: undefined }));
    expect(await screen.findByText(/New Trainer was added/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the profile" })).toHaveAttribute("href", "/sales-crm/trainers/t9");
    await waitFor(() => expect(mockApi.list.mock.calls.length).toBeGreaterThan(loads));
  });

  it("the create form validates, names the field a duplicate clashed on, and keeps the text", async () => {
    const user = userEvent.setup();
    mockApi.create.mockRejectedValue(serverError(409, "A trainer with this e-mail address already exists.", { code: "SALES_CRM_DUPLICATE_RECORD", field: "email" }));
    renderWithQuery(<TrainerList />);
    await screen.findByRole("link", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("button", { name: /Add trainer/ }));
    const dialog = screen.getByRole("dialog", { name: "Add trainer" });
    await user.click(within(dialog).getByRole("button", { name: "Register trainer" }));
    expect(within(dialog).getByText("Full name is required")).toBeInTheDocument();
    expect(within(dialog).getByText("Add at least one technology")).toBeInTheDocument();
    expect(mockApi.create).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText(/Full name/), "Dup Trainer");
    await user.type(within(dialog).getByLabelText(/^Email/), "ravi@trainers.test");
    await user.type(within(dialog).getByLabelText(/^Technologies/), "Java");
    await user.click(within(dialog).getByRole("button", { name: "Register trainer" }));
    const email = await within(dialog).findByLabelText(/^Email/);
    await waitFor(() => expect(email).toHaveAttribute("aria-invalid", "true"));
    expect(email).toHaveAccessibleDescription("A trainer with this e-mail address already exists.");
    expect(email).toHaveValue("ravi@trainers.test");
  });
});

describe("TrainerList: account switch", () => {
  it("a different person starts with a clean directory (no rows, filters or dialog carried over)", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<TrainerList />);
    await screen.findByRole("link", { name: "Ravi Kumar" });
    await user.type(screen.getByLabelText("Search"), "ravi");
    await user.click(screen.getByRole("button", { name: /Add trainer/ }));
    mockUserId = "u2";
    mockApi.list.mockResolvedValue(makeListPage([makeListItem({ id: "t7", firstName: "Second", lastName: "Person", dailyRate: null })]));
    rerenderWithQuery(<TrainerList />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search")).toHaveValue("");
    expect(await screen.findByRole("link", { name: "Second Person" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ravi Kumar" })).not.toBeInTheDocument();
  });
});
