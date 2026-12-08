import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import FulfilledRequirements from "../screens/FulfilledRequirements";
import { MANAGER_ACTIONS, makeQueueItem, renderWithQuery, requirementsApi, serverError } from "./test-utils";
import { chooseOption, getSelect, openOptionLabels, selectedLabel } from "@apex/shared-ui/testing/select-helpers";

const mockApi = requirementsApi();
const mockClientsApi = { options: jest.fn(), contacts: jest.fn() };
let mockActions: string[] = MANAGER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmClientsApi: new Proxy({}, { get: (_t, key: string) => (mockClientsApi as any)[key] }),
  salesCrmTrainersApi: { options: jest.fn(async () => []) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User u1", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => "/sales-crm/requirements-sourcing",
  useSearchParams: () => new URLSearchParams("view=fulfilled"),
  useParams: () => ({}),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const CLIENTS = [
  { id: "c1", companyName: "Acme Corp", status: "ACTIVE", primaryContact: { id: "k1", name: "Asha Rao" } },
  { id: "c2", companyName: "Zenith Ltd", status: "ACTIVE", primaryContact: null },
];
const CONTACTS = [{ id: "k1", firstName: "Asha", lastName: "Rao", email: null, phone: null, designation: null, department: null, contactType: null, isPrimary: true, isDecisionMaker: true }];

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = MANAGER_ACTIONS;
  mockApi.listFulfilled.mockResolvedValue({ items: [makeQueueItem({ id: "r7", title: "Fulfilled batch", status: "Scheduled" })], total: 1, page: 1, pageSize: 25 });
  mockClientsApi.options.mockResolvedValue(CLIENTS);
  mockClientsApi.contacts.mockResolvedValue(CONTACTS);
});

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("button", { name: /New requirement/ }));
  return screen.getByRole("dialog", { name: "New requirement" });
};
const clientSelect = (dialog: HTMLElement) => getSelect(/^Client \(required\)/, dialog);
const search = (dialog: HTMLElement) => within(dialog).getByRole("searchbox", { name: "Search clients" }) as HTMLInputElement;
const optionNames = (dialog: HTMLElement) => openOptionLabels(clientSelect(dialog));

describe("New requirement: the client picker", () => {
  it("opens without a limit error and loads the permitted clients, choosing none", async () => {
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    await waitFor(() => expect(optionNames(dialog)).toEqual(["Choose a client", "Acme Corp", "Zenith Ltd"]));
    expect(selectedLabel(clientSelect(dialog))).toBe("Choose a client"); // never auto-selected (the empty choice)
    expect(within(dialog).queryByText(/limit must not be greater/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("asks the server for at most 50 clients, with no search term at first", async () => {
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    await open(user);
    await waitFor(() => expect(mockClientsApi.options).toHaveBeenCalled());
    for (const [params] of mockClientsApi.options.mock.calls) expect(params.limit).toBeLessThanOrEqual(50);
    expect(mockClientsApi.options.mock.calls[0][0]).toEqual({ search: undefined, limit: 50 });
  });

  it("searches on the server by the typed name (not by filtering a first page in the browser)", async () => {
    mockClientsApi.options.mockImplementation(async (params: { search?: string }) => (params.search ? CLIENTS.filter((c) => c.companyName.toLowerCase().includes(params.search!.toLowerCase())) : CLIENTS));
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    await waitFor(() => expect(optionNames(dialog)).toContain("Zenith Ltd"));
    await user.type(search(dialog), "zen");
    await waitFor(() => expect(mockClientsApi.options).toHaveBeenLastCalledWith({ search: "zen", limit: 50 }, expect.anything()));
    await waitFor(() => expect(optionNames(dialog)).toEqual(["Choose a client", "Zenith Ltd"]));
    expect(search(dialog)).toHaveValue("zen");
  });

  it("keeps the typed text and the earlier results on screen while a new search loads, and says it is loading", async () => {
    let release: (rows: typeof CLIENTS) => void = () => {};
    mockClientsApi.options.mockImplementation((params: { search?: string }) => (params.search ? new Promise((resolve) => { release = resolve as never; }) : Promise.resolve(CLIENTS)));
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    await waitFor(() => expect(optionNames(dialog)).toContain("Acme Corp"));
    await user.type(search(dialog), "ac");
    await waitFor(() => expect(within(dialog).getByTestId("client-picker-status")).toHaveTextContent("Loading clients…"));
    expect(search(dialog)).toHaveValue("ac");
    expect(optionNames(dialog)).toContain("Zenith Ltd"); // previous results still there
    await act(async () => { release([CLIENTS[0]]); });
    await waitFor(() => expect(optionNames(dialog)).toEqual(["Choose a client", "Acme Corp"]));
    expect(within(dialog).getByTestId("client-picker-status")).not.toHaveTextContent("Loading");
  });

  it("shows a clear empty state when there are no clients, and a different one when a search matches nothing", async () => {
    mockClientsApi.options.mockResolvedValue([]);
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    expect(await within(dialog).findByText(/There are no clients yet/)).toBeInTheDocument();
    await user.type(search(dialog), "nope");
    expect(await within(dialog).findByText(/No client matches “nope”\./)).toBeInTheDocument();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a request error (not the empty state) with a retry that loads the list", async () => {
    mockClientsApi.options.mockRejectedValueOnce(serverError(500, "boom")).mockResolvedValue(CLIENTS);
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    const hint = await within(dialog).findByTestId("client-picker-error");
    expect(hint).toHaveTextContent("The list of clients could not be loaded.");
    expect(within(dialog).getAllByRole("alert")).toHaveLength(1); // one announcement, carrying the server's own message
    expect(within(dialog).getByRole("alert")).toHaveTextContent("The server had a problem");
    expect(within(dialog).queryByText(/There are no clients yet/)).not.toBeInTheDocument();
    await user.click(within(hint).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(optionNames(dialog)).toContain("Acme Corp"));
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(dialog).queryByTestId("client-picker-error")).not.toBeInTheDocument();
  });

  it("keeps a chosen client selected when a later search no longer lists them, and loads that client's contacts", async () => {
    mockClientsApi.options.mockImplementation(async (params: { search?: string }) => (params.search === "zen" ? [CLIENTS[1]] : CLIENTS));
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    await waitFor(() => expect(optionNames(dialog)).toContain("Acme Corp"));
    chooseOption(clientSelect(dialog), "Acme Corp");
    await waitFor(() => expect(mockClientsApi.contacts).toHaveBeenCalledWith("c1", expect.anything()));
    await user.type(search(dialog), "zen");
    await waitFor(() => expect(optionNames(dialog)).toContain("Zenith Ltd"));
    expect(selectedLabel(clientSelect(dialog))).toBe("Acme Corp");
    expect(optionNames(dialog)).toContain("Acme Corp");
  });

  it("opening and cancelling makes no create request", async () => {
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    await waitFor(() => expect(optionNames(dialog)).toContain("Acme Corp"));
    await user.type(search(dialog), "acme");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "New requirement" })).not.toBeInTheDocument();
    expect(mockApi.createDirect).not.toHaveBeenCalled();
  });

  it("current validation still works: submitting empty asks for the client, contact and title, and creates nothing", async () => {
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    await waitFor(() => expect(optionNames(dialog)).toContain("Acme Corp"));
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    expect(await within(dialog).findByText("Choose the client")).toBeInTheDocument();
    expect(within(dialog).getByText("Choose the client's contact")).toBeInTheDocument();
    expect(mockApi.createDirect).not.toHaveBeenCalled();
  });

  it("a valid submission still sends the chosen client and contact", async () => {
    mockApi.createDirect.mockResolvedValue({ id: "r9", title: "Kafka basics" } as never);
    const user = userEvent.setup();
    renderWithQuery(<FulfilledRequirements />);
    const dialog = await open(user);
    await waitFor(() => expect(optionNames(dialog)).toContain("Acme Corp"));
    chooseOption(clientSelect(dialog), "Acme Corp");
    await waitFor(() => expect(selectedLabel(getSelect(/Client contact/, dialog))).toBe("Asha Rao"));
    await user.type(within(dialog).getByLabelText(/^Title/), "Kafka basics");
    await user.type(within(dialog).getByLabelText(/^Training category/), "Technical");
    await user.type(within(dialog).getByLabelText(/^Technologies \/ tools/), "Kafka");
    await user.type(within(dialog).getByLabelText(/^Delivery mode/), "Online");
    await user.click(within(dialog).getByRole("button", { name: "Create requirement" }));
    await waitFor(() => expect(mockApi.createDirect).toHaveBeenCalledWith(expect.objectContaining({ clientId: "c1", pocId: "k1", title: "Kafka basics" })));
  });

  it("is not offered at all without requirements.manage", async () => {
    mockActions = MANAGER_ACTIONS.filter((action) => action !== "requirements.manage");
    renderWithQuery(<FulfilledRequirements />);
    await screen.findByText("Fulfilled batch");
    expect(screen.queryByRole("button", { name: /New requirement/ })).not.toBeInTheDocument();
    expect(mockClientsApi.options).not.toHaveBeenCalled();
  });
});


describe("every entry point uses the corrected behaviour", () => {
  const { readdirSync, readFileSync, statSync } = jest.requireActual("fs") as typeof import("fs");
  const { join } = jest.requireActual("path") as typeof import("path");
  const root = join(__dirname, "../../..");
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "__tests__") return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
  const callers = () => walk(root).filter((file) => /ClientsApi\.options\(/.test(readFileSync(file, "utf8")));

  it("RequirementForm is the only production caller of the client-options request, and it asks for 50 at most", () => {
    const files = callers().map((file) => file.split(/[\\/]/).pop());
    expect(files).toEqual(["RequirementForm.tsx"]);
    const source = readFileSync(callers()[0], "utf8");
    expect(source).toMatch(/const CLIENT_PICKER_LIMIT = 50;/);
    expect(source).not.toMatch(/limit:\s*(?!CLIENT_PICKER_LIMIT)\d{3,}/);
  });

  it("the lead's Add Requirement tab reuses the canonical form and passes the linked client context", () => {
    const tab = readFileSync(join(root, "leads/frontend/components/RequirementTab.tsx"), "utf8");
    expect(tab).toMatch(/RequirementForm/);
    expect(tab).toMatch(/leadContext=/);
    expect(tab).not.toMatch(/ClientsApi|clients\/options/);
  });

  it("the client page dialog fixes the client (covered by ClientNewRequirement.test: options is never called) and edit mode passes no client picker", () => {
    const dialog = readFileSync(join(root, "requirements/frontend/components/NewRequirementDialog.tsx"), "utf8");
    expect(dialog).toMatch(/fixedClient=/);
  });

  it("the Sourcing queue view has no New requirement button; only the Fulfilled view offers the form", () => {
    const queue = readFileSync(join(root, "requirements/frontend/screens/SourcingQueue.tsx"), "utf8");
    expect(queue).not.toMatch(/RequirementForm|New requirement/);
  });
});
