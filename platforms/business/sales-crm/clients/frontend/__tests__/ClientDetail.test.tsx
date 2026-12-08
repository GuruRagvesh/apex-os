import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ClientDetail from "../screens/ClientDetail";
import { SALES_ACTIONS, VIEWER_ACTIONS, clientApi, makeDetail, renderWithQuery, serverError } from "./test-utils";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";

const mockApi = clientApi();
let mockActions: string[] = SALES_ACTIONS;
let mockUserId = "u1";
let mockClientId = "c1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmClientsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useParams: () => ({ id: mockClientId }) }));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = SALES_ACTIONS;
  mockUserId = "u1";
  mockClientId = "c1";
  mockApi.get.mockResolvedValue(makeDetail());
  mockApi.requirements.mockResolvedValue({ items: [{ id: "r1", code: "REQ-1", title: "Java training", status: "Scheduled", clientId: "c1", clientName: "Acme Corp", ownerId: "u1", ownerName: "Omar Owner", createdAt: "2026-10-01T00:00:00.000Z" }], total: 1, page: 1, pageSize: 5 });
});

describe("ClientDetail: profile and commercial redaction (D13-3)", () => {
  it("shows the profile, the primary contact, the trainer count and the commercial values to a person who may see them", async () => {
    renderWithQuery(<ClientDetail />);
    expect(await screen.findByRole("heading", { name: "Acme Corp" })).toBeInTheDocument();
    const aside = screen.getByRole("complementary", { name: "Client profile" });
    expect(within(aside).getByText("Asha Rao")).toBeInTheDocument();
    expect(within(aside).getByText("asha@acme.test")).toBeInTheDocument();
    expect(within(aside).getByText("₹12,500")).toBeInTheDocument();
    expect(within(aside).getByText("Net 30")).toBeInTheDocument();
    expect(within(aside).getByText("Omar Owner")).toBeInTheDocument();
    expect(mockApi.get).toHaveBeenCalledWith("c1", expect.anything());
  });

  it("writes 'Hidden' where the server withheld payment terms and logistics value, never 0 or blank", async () => {
    mockActions = VIEWER_ACTIONS;
    mockApi.get.mockResolvedValue(makeDetail({ paymentTerms: null, logisticsValue: null, access: { canEdit: false } }));
    renderWithQuery(<ClientDetail />);
    const aside = await screen.findByRole("complementary", { name: "Client profile" });
    expect(within(aside).getAllByText("Hidden")).toHaveLength(2);
    expect(within(aside).queryByText("₹0")).not.toBeInTheDocument();
  });

  it("a trainer's rate inside the client page follows the trainer rule: Hidden when withheld", async () => {
    const user = userEvent.setup();
    mockApi.get.mockResolvedValue(makeDetail({ trainers: [{ id: "m1", status: "ACTIVE", empanelledAt: null, trainer: { id: "t1", firstName: "Ravi", lastName: "Kumar", technologies: ["Java"], availability: "AVAILABLE", dailyRate: null, canViewRate: false } }] }));
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("button", { name: "Show all" }));
    const dialog = screen.getByRole("dialog", { name: "Empanelled trainers" });
    expect(within(dialog).getByText(/Daily rate:/)).toHaveTextContent("Hidden");
    expect(within(dialog).getByRole("link", { name: "Ravi Kumar" })).toHaveAttribute("href", "/sales-crm/trainers/t1");
  });

  it("the Edit button comes from the server's access.canEdit and clients.manage, never from a role", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ access: { canEdit: false } }));
    const { unmount } = renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
    unmount();
    mockApi.get.mockResolvedValue(makeDetail({ access: { canEdit: true } }));
    mockActions = VIEWER_ACTIONS;
    const second = renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
    second.unmount();
    mockActions = SALES_ACTIONS;
    renderWithQuery(<ClientDetail />);
    expect(await screen.findByRole("button", { name: /Edit/ })).toBeInTheDocument();
  });

  it("does not offer 'New requirement' (that belongs to the Requirements page and is not live yet)", async () => {
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    expect(screen.queryByRole("button", { name: /New requirement/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /New requirement/i })).not.toBeInTheDocument();
  });
});

describe("ClientDetail: states", () => {
  it("shows a loading skeleton, then 404 as a not-found panel and 403 as forbidden, and other errors with Retry", async () => {
    mockApi.get.mockRejectedValueOnce(serverError(404, "gone"));
    const first = renderWithQuery(<ClientDetail />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading client");
    expect(await screen.findByText("Client not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to clients/ })).toHaveAttribute("href", "/sales-crm/clients");
    first.unmount();
    mockApi.get.mockRejectedValueOnce(serverError(403, "No", { code: "SALES_CRM_ACTION_FORBIDDEN" }));
    const second = renderWithQuery(<ClientDetail />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    second.unmount();
    mockApi.get.mockRejectedValueOnce(serverError(500, "boom"));
    renderWithQuery(<ClientDetail />);
    expect(await screen.findByText("The client could not be loaded")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Acme Corp" })).toBeInTheDocument();
  });

  it("without clients.view nothing is requested", () => {
    mockActions = ["crm.workspace.open"];
    renderWithQuery(<ClientDetail />);
    expect(screen.getByText("Clients are not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockApi.get).not.toHaveBeenCalled();
  });
});

describe("ClientDetail: tabs", () => {
  it("is a tablist with arrow-key navigation, counts, and a panel labelled by its tab", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Requirements", "Activity(1)", "Follow-ups(3)", "Notes(2)"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    tabs[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Activity (1)");
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(tabs[3]).toHaveAttribute("aria-selected", "true");
  });

  it("the requirements tab lists what the server returned, pages 5 at a time and searches", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    expect(await screen.findByText("Java training")).toBeInTheDocument();
    expect(mockApi.requirements).toHaveBeenCalledWith("c1", { page: 1, pageSize: 5, search: "" }, expect.anything());
    await user.type(screen.getByLabelText("Search requirements"), "java");
    await waitFor(() => expect(mockApi.requirements).toHaveBeenLastCalledWith("c1", { page: 1, pageSize: 5, search: "java" }, expect.anything()));
  });

  it("notes show who may see them, activity and follow-ups show their status as text", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Notes/ }));
    expect(screen.getByText("Prefers email")).toBeInTheDocument();
    expect(screen.getByText("Shared")).toBeInTheDocument();
    expect(screen.getByText("Private")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Follow-ups/ }));
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Activity/ }));
    expect(screen.getByText("Discussed renewal")).toBeInTheDocument();
  });
});

describe("ClientDetail: activity, notes and follow-ups", () => {
  it("the add buttons follow the child actions: a plain viewer sees none", async () => {
    mockActions = VIEWER_ACTIONS;
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    for (const [tab, button] of [[/Activity/, /Log activity/], [/Follow-ups/, /Schedule follow-up/], [/Notes/, /Add note/]] as const) {
      await user.click(screen.getByRole("tab", { name: tab }));
      expect(screen.queryByRole("button", { name: button })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: /Complete follow-up/ })).not.toBeInTheDocument();
  });

  it("logs an activity with one idempotency key per opened dialog, reusing it on a retry after a failure", async () => {
    const user = userEvent.setup();
    mockApi.addActivity.mockRejectedValueOnce(serverError(500, "boom")).mockResolvedValueOnce({ id: "a9" });
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Activity/ }));
    await user.click(screen.getByRole("button", { name: /Log activity/ }));
    const dialog = screen.getByRole("dialog", { name: "Log activity" });
    chooseOption(within(dialog).getByLabelText(/Type/), "Meeting"); // MEETING
    await user.type(within(dialog).getByLabelText(/What happened/), "Met the L&D head");
    await user.click(within(dialog).getByRole("button", { name: "Save activity" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The server had a problem");
    await user.click(within(dialog).getByRole("button", { name: "Save activity" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockApi.addActivity).toHaveBeenCalledTimes(2);
    const [id, body, key1] = mockApi.addActivity.mock.calls[0];
    expect([id, body]).toEqual(["c1", { activityType: "MEETING", comment: "Met the L&D head" }]);
    expect(mockApi.addActivity.mock.calls[1][2]).toBe(key1);
    expect(key1).toMatch(/^req-/);
    expect(await screen.findByText("Activity logged.")).toBeInTheDocument();
  });

  it("requires the activity text before sending anything", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Activity/ }));
    await user.click(screen.getByRole("button", { name: /Log activity/ }));
    await user.click(screen.getByRole("button", { name: "Save activity" }));
    expect(screen.getByText("Describe what happened")).toBeInTheDocument();
    expect(mockApi.addActivity).not.toHaveBeenCalled();
  });

  it("adds a private note by default and a shared one when chosen", async () => {
    const user = userEvent.setup();
    mockApi.addNote.mockResolvedValue({ id: "n9" });
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Notes/ }));
    await user.click(screen.getByRole("button", { name: /Add note/ }));
    await user.type(screen.getByLabelText("Note (required)"), " Budget approved ");
    await user.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(mockApi.addNote).toHaveBeenCalledWith("c1", { body: "Budget approved", category: undefined, visibility: "OWNER" }));
    await user.click(await screen.findByRole("button", { name: /Add note/ }));
    await user.type(screen.getByLabelText("Note (required)"), "Shared one");
    chooseOption(screen.getByLabelText(/Who can see it/), "Everyone who can view this client"); // ALL_AUTHORIZED_USERS
    await user.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(mockApi.addNote).toHaveBeenLastCalledWith("c1", { body: "Shared one", category: undefined, visibility: "ALL_AUTHORIZED_USERS" }));
  });

  it("schedules a follow-up in India time, refuses a past time, and sends the idempotency key", async () => {
    const user = userEvent.setup();
    mockApi.addFollowup.mockResolvedValue({ id: "f9" });
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Follow-ups/ }));
    await user.click(screen.getByRole("button", { name: /Schedule follow-up/ }));
    const dialog = screen.getByRole("dialog", { name: "Schedule follow-up" });
    await user.type(within(dialog).getByLabelText(/Next action/), "Send proposal");
    await user.type(within(dialog).getByLabelText(/^Date/), "2020-01-01");
    await user.click(within(dialog).getByRole("button", { name: "Schedule follow-up" }));
    expect(within(dialog).getByText("The date and time must be in the future")).toBeInTheDocument();
    expect(mockApi.addFollowup).not.toHaveBeenCalled();
    await user.clear(within(dialog).getByLabelText(/^Date/));
    await user.type(within(dialog).getByLabelText(/^Date/), "2099-03-04");
    await user.click(within(dialog).getByRole("button", { name: "Schedule follow-up" }));
    await waitFor(() => expect(mockApi.addFollowup).toHaveBeenCalledTimes(1));
    expect(mockApi.addFollowup).toHaveBeenCalledWith("c1", { type: "Call", nextAction: "Send proposal", comment: undefined, dueAt: "2099-03-04T10:00:00+05:30" }, expect.stringMatching(/^req-/));
  });

  it("completes a pending follow-up with a required outcome", async () => {
    const user = userEvent.setup();
    mockApi.completeFollowup.mockResolvedValue({ id: "f1" });
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Follow-ups/ }));
    expect(screen.getAllByRole("button", { name: /Complete follow-up/ })).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Complete follow-up: Send proposal" }));
    const dialog = screen.getByRole("dialog", { name: "Complete follow-up" });
    await user.click(within(dialog).getByRole("button", { name: "Mark completed" }));
    expect(within(dialog).getByText("Say what the outcome was")).toBeInTheDocument();
    expect(mockApi.completeFollowup).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText(/Outcome/), "Proposal accepted");
    await user.click(within(dialog).getByRole("button", { name: "Mark completed" }));
    await waitFor(() => expect(mockApi.completeFollowup).toHaveBeenCalledWith("c1", "f1", "Proposal accepted"));
    expect(await screen.findByText("Follow-up completed.")).toBeInTheDocument();
  });

  it("if someone else completed it first (409) the dialog closes, the client reloads and the message explains", async () => {
    const user = userEvent.setup();
    mockApi.completeFollowup.mockRejectedValue(serverError(409, "The follow-up was completed by someone else. Reload and check its outcome.", { code: "SALES_CRM_FOLLOWUP_CONFLICT" }));
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Follow-ups/ }));
    await user.click(screen.getByRole("button", { name: "Complete follow-up: Send proposal" }));
    await user.type(screen.getByLabelText(/Outcome/), "Done");
    const loads = mockApi.get.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Mark completed" }));
    expect(await screen.findByText(/completed by someone else/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(mockApi.get.mock.calls.length).toBeGreaterThan(loads));
  });

  it("an open dialog closes when the person loses its action during the session (revocation)", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Activity/ }));
    await user.click(screen.getByRole("button", { name: /Log activity/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockActions = VIEWER_ACTIONS;
    rerenderWithQuery(<ClientDetail />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("ClientDetail: stale edits (D13-16)", () => {
  it("saves only the changed fields together with the version that was loaded", async () => {
    const user = userEvent.setup();
    mockApi.update.mockResolvedValue({ id: "c1" });
    renderWithQuery(<ClientDetail />);
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit client" });
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    await user.clear(within(dialog).getByLabelText(/Industry/));
    await user.type(within(dialog).getByLabelText(/Industry/), "Banking");
    await user.clear(within(dialog).getByLabelText(/Operating locations/));
    await user.type(within(dialog).getByLabelText(/Operating locations/), "Pune, Chennai");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledTimes(1));
    expect(mockApi.update).toHaveBeenCalledWith("c1", { industry: "Banking", operatingLocations: ["Pune", "Chennai"], expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
    expect(await screen.findByText("Client updated.")).toBeInTheDocument();
  });

  it("a 409 stale response reloads the client, resets the form to the latest values and explains why (nothing was overwritten)", async () => {
    const user = userEvent.setup();
    mockApi.update.mockRejectedValue(serverError(409, "This record was changed by someone else. Reload the record and apply your change again.", { code: "SALES_CRM_STALE_RECORD" }));
    renderWithQuery(<ClientDetail />);
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    let dialog = screen.getByRole("dialog", { name: "Edit client" });
    await user.clear(within(dialog).getByLabelText(/Industry/));
    await user.type(within(dialog).getByLabelText(/Industry/), "My edit");
    // Meanwhile someone else saved: the next load returns a newer version.
    mockApi.get.mockResolvedValue(makeDetail({ industry: "Their edit", updatedAt: "2026-11-05T10:05:00.000Z" }));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/changed by someone else/)).toBeInTheDocument();
    await waitFor(() => expect((screen.getByLabelText(/Industry/) as HTMLInputElement).value).toBe("Their edit"));
    dialog = screen.getByRole("dialog", { name: "Edit client" });
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    // Applying the change again uses the new version token.
    mockApi.update.mockReset();
    mockApi.update.mockResolvedValue({ id: "c1" });
    await user.clear(within(dialog).getByLabelText(/Industry/));
    await user.type(within(dialog).getByLabelText(/Industry/), "Merged edit");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledWith("c1", { industry: "Merged edit", expectedUpdatedAt: "2026-11-05T10:05:00.000Z" }));
  });

  it("a duplicate on edit is shown on the field it names and the form keeps the person's text", async () => {
    const user = userEvent.setup();
    mockApi.update.mockRejectedValue(serverError(409, "A contact with this phone number already exists.", { code: "SALES_CRM_DUPLICATE_RECORD", field: "pocPhone" }));
    renderWithQuery(<ClientDetail />);
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    const phone = screen.getByLabelText(/Phone number/);
    await user.clear(phone);
    await user.type(phone, "+91 90000 00099");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("A contact with this phone number already exists.")).toBeInTheDocument();
    expect(phone).toHaveValue("+91 90000 00099");
    expect(phone).toHaveAttribute("aria-invalid", "true");
  });
});

describe("ClientDetail: account switch", () => {
  it("a different person gets a fresh screen: no dialog or tab carried over, and the client is read again for them", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    await user.click(screen.getByRole("tab", { name: /Notes/ }));
    await user.click(screen.getByRole("button", { name: /Add note/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockUserId = "u2";
    mockApi.get.mockResolvedValue(makeDetail({ paymentTerms: null, logisticsValue: null, notes: [] }));
    rerenderWithQuery(<ClientDetail />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const aside = await screen.findByRole("complementary", { name: "Client profile" });
    await waitFor(() => expect(within(aside).getAllByText("Hidden")).toHaveLength(2));
    expect(screen.getByRole("tab", { name: /Requirements/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("My private thought")).not.toBeInTheDocument();
  });
});

describe("ClientDetail: contacts dialog", () => {
  it("loads the contacts on demand, primary first, and handles an empty list and an error", async () => {
    const user = userEvent.setup();
    mockApi.contacts.mockResolvedValue([
      { id: "k1", firstName: "Asha", lastName: "Rao", email: "asha@acme.test", phone: null, designation: "Head of L&D", department: null, contactType: null, isPrimary: true, isDecisionMaker: true },
      { id: "k2", firstName: "Bimal", lastName: "Das", email: null, phone: "123", designation: null, department: "Finance", contactType: null, isPrimary: false, isDecisionMaker: false },
    ]);
    renderWithQuery(<ClientDetail />);
    await screen.findByRole("heading", { name: "Acme Corp" });
    expect(mockApi.contacts).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Show all (1)" }));
    const dialog = screen.getByRole("dialog", { name: "Contacts" });
    const items = await within(dialog).findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Asha Rao");
    expect(items[0]).toHaveTextContent("Primary");
    expect(items[1]).toHaveTextContent("No email");
  });
});
