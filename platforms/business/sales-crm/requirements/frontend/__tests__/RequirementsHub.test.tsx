import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RequirementsHub from "../screens/RequirementsHub";
import RequirementDetailPage from "../screens/RequirementDetailPage";
import { MANAGER_ACTIONS, SOURCER_ACTIONS, VIEWER_ACTIONS, makeDetail, makeQueueItem, makeQueuePage, renderWithQuery, requirementsApi, serverError } from "./test-utils";

const mockApi = requirementsApi();
let mockActions: string[] = MANAGER_ACTIONS;
let mockUserId = "u1";
let mockQuery = "";
let mockId: string | undefined = "r1";
const replace = jest.fn();
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmClientsApi: { options: jest.fn(async () => []), contacts: jest.fn(async () => []) },
  salesCrmTrainersApi: { options: jest.fn(async () => []) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/sales-crm/requirements-sourcing",
  useSearchParams: () => new URLSearchParams(mockQuery),
  useParams: () => (mockId === undefined ? {} : { id: mockId }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = MANAGER_ACTIONS;
  mockUserId = "u1";
  mockQuery = "";
  mockId = "r1";
  mockApi.queue.mockResolvedValue(makeQueuePage());
  mockApi.listFulfilled.mockResolvedValue({ items: [makeQueueItem({ id: "r7", title: "Fulfilled batch", status: "Scheduled" })], total: 1, page: 1, pageSize: 25 });
  mockApi.get.mockResolvedValue(makeDetail());
});

describe("Requirements and Sourcing page (the real package, not the planned pane)", () => {
  it("shows the sourcing queue by default and both views to a person who has both rights", async () => {
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByRole("link", { name: "AWS bootcamp" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Requirements & Sourcing" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sourcing queue" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Fulfilled" })).toHaveAttribute("aria-pressed", "false");
    const summary = screen.getByLabelText("Sourcing summary");
    const controls = screen.getByLabelText("Sourcing queue controls");
    const table = screen.getByRole("table");
    expect(summary.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(controls.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/Not built yet|planned|preview/i)).not.toBeInTheDocument();
    expect(mockApi.listFulfilled).not.toHaveBeenCalled();
  });

  it("?view=fulfilled shows the fulfilled list, and the toggle moves between the views through the address", async () => {
    mockQuery = "view=fulfilled";
    const user = userEvent.setup();
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByRole("link", { name: "Fulfilled batch" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fulfilled" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Sourcing queue" }));
    expect(replace).toHaveBeenCalledWith("/sales-crm/requirements-sourcing");
    await user.click(screen.getByRole("button", { name: "Fulfilled" }));
    expect(replace).toHaveBeenCalledWith("/sales-crm/requirements-sourcing?view=fulfilled");
  });

  it("a sourcer without a fulfilled right sees only the queue; a ?view=fulfilled link falls back to it and asks the server for nothing else", async () => {
    mockActions = SOURCER_ACTIONS;
    mockQuery = "view=fulfilled";
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByRole("link", { name: "AWS bootcamp" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fulfilled" })).not.toBeInTheDocument();
    expect(mockApi.listFulfilled).not.toHaveBeenCalled();
  });

  it("a delivery person (no sourcing.work) lands on the fulfilled list, and ?view=sourcing cannot reach the queue", async () => {
    mockActions = ["crm.workspace.open", "delivery.work"];
    mockQuery = "view=sourcing";
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByRole("link", { name: "Fulfilled batch" })).toBeInTheDocument();
    expect(mockApi.queue).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Sourcing queue" })).not.toBeInTheDocument();
  });

  it("a person with neither right gets the forbidden state and no request is sent", async () => {
    mockActions = VIEWER_ACTIONS;
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByText("Requirements are not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockApi.queue).not.toHaveBeenCalled();
    expect(mockApi.listFulfilled).not.toHaveBeenCalled();
  });

  it("a server refusal or failure shows its own state, with Retry for a failure", async () => {
    mockApi.queue.mockRejectedValueOnce(serverError(403, "Your Sales CRM access does not include this action."));
    const first = renderWithQuery(<RequirementsHub />);
    expect(await screen.findByText(/does not include this action/)).toBeInTheDocument();
    first.unmount();
    mockApi.queue.mockRejectedValueOnce(serverError(500, "boom"));
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByText("The queue could not be loaded")).toBeInTheDocument();
    mockApi.queue.mockResolvedValue(makeQueuePage());
    await userEvent.setup().click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByRole("link", { name: "AWS bootcamp" })).toBeInTheDocument();
  });

  it("an empty queue and an empty fulfilled list are told apart from failures", async () => {
    mockApi.queue.mockResolvedValue(makeQueuePage([]));
    const first = renderWithQuery(<RequirementsHub />);
    expect(await screen.findByText("Nothing is waiting for sourcing.")).toBeInTheDocument();
    first.unmount();
    mockQuery = "view=fulfilled";
    mockApi.listFulfilled.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByText("No requirements have been fulfilled yet.")).toBeInTheDocument();
  });

  it("an account switch drops the previous person's rows and asks again", async () => {
    const { rerenderWithQuery } = renderWithQuery(<RequirementsHub />);
    await screen.findByRole("link", { name: "AWS bootcamp" });
    mockUserId = "u2";
    mockActions = SOURCER_ACTIONS;
    mockApi.queue.mockResolvedValue(makeQueuePage([makeQueueItem({ id: "r2", title: "Azure bootcamp" })]));
    rerenderWithQuery(<RequirementsHub />);
    expect(await screen.findByRole("link", { name: "Azure bootcamp" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "AWS bootcamp" })).not.toBeInTheDocument();
  });

  it("the queue links each requirement to its page under the same route", async () => {
    renderWithQuery(<RequirementsHub />);
    expect(await screen.findByRole("link", { name: "AWS bootcamp" })).toHaveAttribute("href", "/sales-crm/requirements-sourcing/r1");
  });
});

describe("Requirement page route", () => {
  it("reads the id from the address and loads that requirement", async () => {
    mockId = "r1";
    renderWithQuery(<RequirementDetailPage />);
    expect(await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 })).toBeInTheDocument();
    expect(mockApi.get).toHaveBeenCalledWith("r1", expect.anything());
  });

  it("an inaccessible id (404) and a forbidden one (403) fail safely and distinctly; a missing id never calls the server", async () => {
    mockApi.get.mockRejectedValueOnce(serverError(404, "Requirement not found"));
    const notFound = renderWithQuery(<RequirementDetailPage />);
    expect(await screen.findByText("Requirement not found")).toBeInTheDocument();
    notFound.unmount();
    mockApi.get.mockRejectedValueOnce(serverError(403, "Your Sales CRM access does not include this action."));
    const forbidden = renderWithQuery(<RequirementDetailPage />);
    expect(await screen.findByText(/does not include this action/)).toBeInTheDocument();
    forbidden.unmount();
    mockApi.get.mockClear();
    mockId = undefined;
    renderWithQuery(<RequirementDetailPage />);
    expect(await screen.findByText("Requirement not found")).toBeInTheDocument();
    await waitFor(() => expect(mockApi.get).not.toHaveBeenCalled());
  });
});
