import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ClientDetail from "../screens/ClientDetail";
import { SALES_ACTIONS, clientApi, makeDetail, renderWithQuery, serverError } from "./test-utils";
import { getSelect, selectedLabel } from "@apex/shared-ui/testing/select-helpers";

const mockApi = clientApi();
const mockRequirementsApi = { createDirect: jest.fn() };
let mockActions: string[] = [...SALES_ACTIONS, "requirements.manage"];
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmClientsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmRequirementsApi: new Proxy({}, { get: (_t, key: string) => (mockRequirementsApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useParams: () => ({ id: "c1" }) }));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const CONTACTS = [
  { id: "k2", firstName: "Bela", lastName: "Mehta", email: null, phone: null, designation: null, department: null, contactType: null, isPrimary: false, isDecisionMaker: false },
  { id: "k1", firstName: "Asha", lastName: "Rao", email: "asha@acme.test", phone: null, designation: "Head of L&D", department: null, contactType: null, isPrimary: true, isDecisionMaker: true },
];
const CREATED = { id: "r9", title: "Kafka basics" } as any;

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = [...SALES_ACTIONS, "requirements.manage"];
  mockUserId = "u1";
  mockApi.get.mockResolvedValue(makeDetail());
  mockApi.contacts.mockResolvedValue(CONTACTS as never);
  mockApi.requirements.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 5 });
  mockRequirementsApi.createDirect.mockResolvedValue(CREATED);
});

const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("button", { name: /New requirement/ }));
  return screen.getByRole("dialog", { name: "New requirement" });
};

const fillRequiredDetails = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) => {
  await user.type(within(dialog).getByLabelText(/^Training category/), "Technical");
  await user.type(within(dialog).getByLabelText(/^Technologies \/ tools/), "Kafka");
  await user.type(within(dialog).getByLabelText(/^Delivery mode/), "Online");
};

describe("Client page: New requirement", () => {
  it("is offered only with requirements.manage", async () => {
    mockActions = SALES_ACTIONS;
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    expect(screen.queryByRole("button", { name: /New requirement/ })).not.toBeInTheDocument();
  });

  it("opens with this client fixed (shown, not chosen) and its primary contact preselected", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    const dialog = await openDialog(user);
    const client = within(dialog).getByLabelText(/^Client \(required\)/) as HTMLInputElement;
    expect(client).toHaveValue("Acme Corp");
    expect(client).toHaveAttribute("readonly");
    await waitFor(() => expect(selectedLabel(getSelect(/Client contact/, dialog))).toBe("Asha Rao")); // k1, the primary contact
    expect(mockApi.contacts).toHaveBeenCalledWith("c1", expect.anything());
    expect(mockApi.options).not.toHaveBeenCalled(); // no client list is needed
  });

  it("creates through the canonical route with the client, the contact and one creation key, then closes, links to the requirement and refreshes the client and its requirements", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    const dialog = await openDialog(user);
    await waitFor(() => expect(selectedLabel(getSelect(/Client contact/, dialog))).toBe("Asha Rao")); // k1, the primary contact
    await user.type(within(dialog).getByLabelText(/^Title/), "Kafka basics");
    await fillRequiredDetails(user, dialog);
    const getsBefore = mockApi.get.mock.calls.length;
    const listBefore = mockApi.requirements.mock.calls.length;
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    await waitFor(() => expect(mockRequirementsApi.createDirect).toHaveBeenCalledTimes(1));
    expect(mockRequirementsApi.createDirect.mock.calls[0][0]).toMatchObject({ title: "Kafka basics", clientId: "c1", pocId: "k1" });
    expect(mockRequirementsApi.createDirect.mock.calls[0][0].creationRequestId).toMatch(/^req-/);
    expect(await screen.findByText(/Kafka basics was created/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the requirement" })).toHaveAttribute("href", "/sales-crm/requirements-sourcing/r9");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(mockApi.get.mock.calls.length).toBeGreaterThan(getsBefore));
    await waitFor(() => expect(mockApi.requirements.mock.calls.length).toBeGreaterThan(listBefore));
  });

  it("a double click is one request; a retry after a failure reuses the same creation key", async () => {
    const user = userEvent.setup();
    let finish: (value: unknown) => void = () => undefined;
    mockRequirementsApi.createDirect.mockRejectedValueOnce(serverError(500, "boom")).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderWithQuery(<ClientDetail />);
    const dialog = await openDialog(user);
    await waitFor(() => expect(selectedLabel(getSelect(/Client contact/, dialog))).toBe("Asha Rao")); // k1, the primary contact
    await user.type(within(dialog).getByLabelText(/^Title/), "Kafka basics");
    await fillRequiredDetails(user, dialog);
    const submit = () => within(dialog).getByRole("button", { name: /Create requirement|Saving…/ });
    await user.click(submit());
    expect(await within(dialog).findByText("The server had a problem. Please try again.")).toBeInTheDocument();
    await user.dblClick(submit());
    await waitFor(() => expect(mockRequirementsApi.createDirect).toHaveBeenCalledTimes(2));
    expect(mockRequirementsApi.createDirect.mock.calls[1][0].creationRequestId).toBe(mockRequirementsApi.createDirect.mock.calls[0][0].creationRequestId);
    finish(CREATED);
    expect(await screen.findByText(/Kafka basics was created/)).toBeInTheDocument();
    expect(mockRequirementsApi.createDirect).toHaveBeenCalledTimes(2);
  });

  it("validation and server conflicts are shown clearly, and a 403 or 409 keeps the dialog and the typed text", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    expect(within(dialog).getByText("Give the requirement a title")).toBeInTheDocument();
    expect(mockRequirementsApi.createDirect).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText(/^Title/), "Kafka basics");
    await fillRequiredDetails(user, dialog);
    mockRequirementsApi.createDirect.mockRejectedValueOnce(serverError(409, "This creation key was already used for a different request.", { code: "SALES_CRM_IDEMPOTENCY_CONFLICT" }));
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    expect(await within(dialog).findByText(/already used for a different request/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Title/)).toHaveValue("Kafka basics");
    mockRequirementsApi.createDirect.mockRejectedValueOnce(serverError(403, "Your Sales CRM access does not include this action.", { code: "SALES_CRM_ACTION_REQUIRED" }));
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    expect(await within(dialog).findByText(/does not include this action/)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "New requirement" })).toBeInTheDocument();
  });

  it("losing requirements.manage while the dialog is open closes it; an account switch drops it", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<ClientDetail />);
    await openDialog(user);
    mockActions = SALES_ACTIONS;
    rerenderWithQuery(<ClientDetail />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /New requirement/ })).not.toBeInTheDocument();
    mockActions = [...SALES_ACTIONS, "requirements.manage"];
    rerenderWithQuery(<ClientDetail />);
    await openDialog(user);
    mockUserId = "u2";
    rerenderWithQuery(<ClientDetail />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("focus enters the dialog, Escape keeps it open, × closes it, and focus returns to the button", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    const opener = await screen.findByRole("button", { name: /New requirement/ });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "New requirement" });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    // A form dialog keeps what was typed: Escape does nothing, only × or Cancel close it.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
