import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SourcingQueue from "../screens/SourcingQueue";
import FulfilledRequirements from "../screens/FulfilledRequirements";
import { MANAGER_ACTIONS, SOURCER_ACTIONS, VIEWER_ACTIONS, makeDetail, makeQueueItem, makeQueuePage, renderWithQuery, requirementsApi, serverError } from "./test-utils";
import { chooseOption, getSelect, selectedLabel } from "@apex/shared-ui/testing/select-helpers";

const mockApi = requirementsApi();
const mockTrainersApi = { options: jest.fn(async () => []) };
const mockClientsApi = { options: jest.fn(async () => []), contacts: jest.fn(async () => []) };
let mockActions: string[] = SOURCER_ACTIONS;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmTrainersApi: new Proxy({}, { get: (_t, key: string) => (mockTrainersApi as any)[key] }),
  salesCrmClientsApi: new Proxy({}, { get: (_t, key: string) => (mockClientsApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = SOURCER_ACTIONS;
  mockUserId = "u1";
  mockApi.queue.mockResolvedValue(makeQueuePage());
  mockApi.listFulfilled.mockResolvedValue({ items: [makeQueueItem({ status: "Scheduled", commercialValue: "750000.00" })], total: 1, page: 1, pageSize: 25 });
});

describe("SourcingQueue", () => {
  it("opens with the familiar scoped figures and dense workflow table", async () => {
    renderWithQuery(<SourcingQueue />);
    const link = await screen.findByRole("link", { name: "AWS bootcamp" });
    expect(link).toHaveAttribute("href", "/sales-crm/requirements-sourcing/r1");
    expect(screen.getByRole("button", { name: /Unsourced Requirements Requires action 4/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Profiles Under Review Trainer evaluation 3/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Approved Profiles Ready for transfer 2/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Delayed Requirements No progress in 3 days 1/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Trainer selection" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "2 profiles" })).toHaveAttribute("href", "/sales-crm/requirements-sourcing/r1");
    expect(screen.getByRole("link", { name: "Upload PO" })).toBeInTheDocument();
    expect(screen.getByText("Under review")).toBeInTheDocument();
    expect(mockApi.queue).toHaveBeenCalledWith({ view: "all", search: "", page: 1, pageSize: 25 }, expect.anything());
  });

  it("keeps the richer card view and masks a withheld budget", async () => {
    mockApi.queue.mockResolvedValue(makeQueuePage([makeQueueItem({ requirementBudget: null })]));
    renderWithQuery(<SourcingQueue />);
    await screen.findByRole("link", { name: "AWS bootcamp" });
    await userEvent.setup().click(screen.getByRole("button", { name: "Cards" }));
    expect(screen.getByText("Selected 1")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Protected information" })).toHaveTextContent("******");
  });

  it("switches the view and searches, starting again on page 1", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SourcingQueue />);
    await screen.findByRole("link", { name: "AWS bootcamp" });
    chooseOption(screen.getByLabelText("Status"), "Needs trainers");
    await waitFor(() => expect(mockApi.queue).toHaveBeenLastCalledWith({ view: "unsourced", search: "", page: 1, pageSize: 25 }, expect.anything()));
    expect(selectedLabel(screen.getByLabelText("Status"))).toBe("Needs trainers");
    await user.type(screen.getByLabelText("Search"), "aws");
    await waitFor(() => expect(mockApi.queue).toHaveBeenLastCalledWith({ view: "unsourced", search: "aws", page: 1, pageSize: 25 }, expect.anything()));
  });

  it("uses the same delayed view from the summary card and marks delayed rows", async () => {
    const user = userEvent.setup();
    mockApi.queue.mockResolvedValue(makeQueuePage([makeQueueItem({ isDelayed: true })]));
    renderWithQuery(<SourcingQueue />);
    await screen.findByText("Delayed", { selector: "span" });
    await user.click(screen.getByRole("button", { name: /Delayed Requirements No progress in 3 days 1/ }));
    await waitFor(() => expect(mockApi.queue).toHaveBeenLastCalledWith(expect.objectContaining({ view: "delayed" }), expect.anything()));
  });

  it("paginates", async () => {
    const user = userEvent.setup();
    mockApi.queue.mockResolvedValue(makeQueuePage([makeQueueItem()], { total: 60 }));
    renderWithQuery(<SourcingQueue />);
    await screen.findByText(/Page 1 of 3/);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(mockApi.queue).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.anything()));
  });

  it("empty, error with retry, and forbidden states", async () => {
    mockApi.queue.mockResolvedValue(makeQueuePage([]));
    const first = renderWithQuery(<SourcingQueue />);
    expect(await screen.findByText("Nothing is waiting for sourcing.")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Requirement" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Decision" })).toBeInTheDocument();
    first.unmount();
    mockApi.queue.mockRejectedValueOnce(serverError(500, "Server unavailable"));
    renderWithQuery(<SourcingQueue />);
    expect(await screen.findByText("The queue could not be loaded")).toBeInTheDocument();
    mockApi.queue.mockResolvedValue(makeQueuePage());
    await userEvent.setup().click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByRole("link", { name: "AWS bootcamp" })).toBeInTheDocument();
  });

  it("without sourcing.work it shows the forbidden state and sends no request", async () => {
    mockActions = VIEWER_ACTIONS;
    renderWithQuery(<SourcingQueue />);
    expect(await screen.findByText("Sourcing is not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockApi.queue).not.toHaveBeenCalled();
  });

  it("an account switch drops the previous person's rows and reads the queue again", async () => {
    const { rerenderWithQuery } = renderWithQuery(<SourcingQueue />);
    await screen.findByRole("link", { name: "AWS bootcamp" });
    mockUserId = "u2";
    mockApi.queue.mockResolvedValue(makeQueuePage([makeQueueItem({ id: "r2", title: "Azure bootcamp" })]));
    rerenderWithQuery(<SourcingQueue />);
    expect(await screen.findByRole("link", { name: "Azure bootcamp" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "AWS bootcamp" })).not.toBeInTheDocument();
  });
});

describe("FulfilledRequirements", () => {
  it("lists fulfilled requirements for delivery.work, with no New requirement button without requirements.manage", async () => {
    mockActions = ["crm.workspace.open", "delivery.work"];
    renderWithQuery(<FulfilledRequirements />);
    expect(await screen.findByRole("link", { name: "AWS bootcamp" })).toBeInTheDocument();
    expect(screen.getByText("₹7,50,000")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /New requirement/ })).not.toBeInTheDocument();
  });

  it("keeps search and fulfilled actions together in the banner above the list", async () => {
    mockActions = MANAGER_ACTIONS;
    renderWithQuery(<FulfilledRequirements headerActions={<div role="group" aria-label="Requirements view"><button>Sourcing queue</button><button>Fulfilled</button></div>} />);
    const panel = screen.getByLabelText("Fulfilled requirements");
    expect(await within(panel).findByRole("link", { name: "AWS bootcamp" })).toBeInTheDocument();
    const banner = screen.getByRole("region", { name: "Fulfilled requirements filters" });
    expect(within(banner).getByLabelText("Search")).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: "Sourcing queue" })).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: "Fulfilled" })).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: /New requirement/ })).toBeInTheDocument();
  });

  it("is forbidden without delivery.work or requirements.manage", async () => {
    mockActions = SOURCER_ACTIONS;
    renderWithQuery(<FulfilledRequirements />);
    expect(await screen.findByText("Fulfilled requirements are not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockApi.listFulfilled).not.toHaveBeenCalled();
  });

  it("creates directly: client and contact are required, and a retried save carries one creation key", async () => {
    const user = userEvent.setup();
    mockActions = MANAGER_ACTIONS;
    mockClientsApi.options.mockResolvedValue([{ id: "c1", companyName: "Acme Corp", status: "Active", primaryContact: null }] as never);
    mockClientsApi.contacts.mockResolvedValue([{ id: "p1", firstName: "Priya", lastName: "Shah", email: null, phone: null, designation: null, department: null, contactType: null }] as never);
    mockApi.createDirect.mockRejectedValueOnce(serverError(500, "Temporary failure")).mockResolvedValue(makeDetail({ id: "r9", title: "Kafka basics" }));
    renderWithQuery(<FulfilledRequirements />);
    await user.click(await screen.findByRole("button", { name: /New requirement/ }));
    const dialog = screen.getByRole("dialog", { name: "New requirement" });
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    expect(within(dialog).getByText("Choose the client")).toBeInTheDocument();
    expect(within(dialog).getByText("Give the requirement a title")).toBeInTheDocument();
    expect(mockApi.createDirect).not.toHaveBeenCalled();
    await waitFor(() => chooseOption(within(dialog).getByLabelText(/^Client \(required\)/), "Acme Corp"));
    await waitFor(() => chooseOption(getSelect(/Client contact/, dialog), "Priya Shah"));
    await user.type(within(dialog).getByLabelText(/^Title/), "Kafka basics");
    await user.type(within(dialog).getByLabelText(/^Training category/), "Technical");
    await user.type(within(dialog).getByLabelText(/^Technologies \/ tools/), "Kafka");
    await user.type(within(dialog).getByLabelText(/^Delivery mode/), "Online");
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    expect(await within(dialog).findByText("The server had a problem. Please try again.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    await waitFor(() => expect(mockApi.createDirect).toHaveBeenCalledTimes(2));
    const [first, second] = mockApi.createDirect.mock.calls.map((call) => call[0]);
    expect(first).toMatchObject({ title: "Kafka basics", clientId: "c1", pocId: "p1" });
    expect(first.creationRequestId).toMatch(/^req-/);
    expect(second.creationRequestId).toBe(first.creationRequestId);
    expect(await screen.findByText(/Kafka basics was created/)).toBeInTheDocument();
  });
});
