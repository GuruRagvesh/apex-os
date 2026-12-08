import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TrainerDetail from "../screens/TrainerDetail";
import { SOURCING_ACTIONS, VIEWER_ACTIONS, makeDetail, renderWithQuery, serverError, trainerApi } from "./test-utils";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";

const mockApi = trainerApi();
let mockActions: string[] = SOURCING_ACTIONS;
let mockUserId = "u1";
let mockTrainerId = "t1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmTrainersApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useParams: () => ({ id: mockTrainerId }) }));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = SOURCING_ACTIONS;
  mockUserId = "u1";
  mockTrainerId = "t1";
  mockApi.get.mockResolvedValue(makeDetail());
  mockApi.requirements.mockResolvedValue({ items: [{ id: "r1", code: "REQ-9", title: "Spring Boot batch", status: "Scheduled", clientId: "c1", clientName: "Acme Corp", ownerId: "u1", ownerName: "Omar Owner", createdAt: "2026-10-01T00:00:00.000Z", mappingStatus: "APPROVED" }], total: 1, page: 1, pageSize: 5 });
});

describe("TrainerDetail: profile and rate redaction (D13-3)", () => {
  it("shows the profile, rating, rate, tag blocks and empanelled clients to a person who may see them", async () => {
    renderWithQuery(<TrainerDetail />);
    expect(await screen.findByRole("heading", { name: "Ravi Kumar" })).toBeInTheDocument();
    const aside = screen.getByRole("complementary", { name: "Trainer profile" });
    expect(within(aside).getByText("ravi@trainers.test")).toBeInTheDocument();
    expect(within(aside).getByText("₹15,000")).toBeInTheDocument();
    expect(within(aside).getByText("4.0 / 5 (2 reviews)")).toBeInTheDocument();
    expect(within(aside).getByText("8+ years · 5+ years training")).toBeInTheDocument();
    expect(within(aside).getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", "/sales-crm/clients/c1");
    expect(mockApi.get).toHaveBeenCalledWith("t1", expect.anything());
  });

  it("uses a protected mask where the server withheld the rate, never 0 or blank", async () => {
    mockActions = VIEWER_ACTIONS;
    mockApi.get.mockResolvedValue(makeDetail({ dailyRate: null, canViewRate: false, access: { canEdit: false } }));
    renderWithQuery(<TrainerDetail />);
    const aside = await screen.findByRole("complementary", { name: "Trainer profile" });
    expect(within(aside).getByRole("img", { name: "Protected information" })).toHaveTextContent("******");
    expect(within(aside).queryByText("₹0")).not.toBeInTheDocument();
  });

  it("shows only the first tags of a long list and opens the full list in a dialog", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerDetail />);
    const aside = await screen.findByRole("complementary", { name: "Trainer profile" });
    expect(within(aside).getByText("+2")).toBeInTheDocument();
    expect(within(aside).queryByText("Rust")).not.toBeInTheDocument();
    await user.click(within(aside).getByRole("button", { name: "Show all (8)" }));
    const dialog = screen.getByRole("dialog", { name: "Technologies" });
    expect(within(dialog).getByText("Rust")).toBeInTheDocument();
    expect(within(dialog).getByText("Python")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("the Edit button comes from the server's access.canEdit and trainers.manage, never from a role", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ access: { canEdit: false } }));
    const first = renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
    first.unmount();
    mockApi.get.mockResolvedValue(makeDetail());
    mockActions = VIEWER_ACTIONS;
    const second = renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
    second.unmount();
    mockActions = SOURCING_ACTIONS;
    renderWithQuery(<TrainerDetail />);
    expect(await screen.findByRole("button", { name: /Edit/ })).toBeInTheDocument();
  });
});

describe("TrainerDetail: states", () => {
  it("loading, 404 as not found, 403 as forbidden, other errors with Retry, and no request without trainers.view", async () => {
    mockApi.get.mockRejectedValueOnce(serverError(404, "gone"));
    const first = renderWithQuery(<TrainerDetail />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading trainer");
    expect(await screen.findByText("Trainer not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to trainers/ })).toHaveAttribute("href", "/sales-crm/trainers");
    first.unmount();
    mockApi.get.mockRejectedValueOnce(serverError(403, "No", { code: "SALES_CRM_ACTION_FORBIDDEN" }));
    const second = renderWithQuery(<TrainerDetail />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    second.unmount();
    mockApi.get.mockRejectedValueOnce(serverError(500, "boom"));
    const third = renderWithQuery(<TrainerDetail />);
    expect(await screen.findByText("The trainer could not be loaded")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Ravi Kumar" })).toBeInTheDocument();
    third.unmount();
    jest.clearAllMocks();
    mockActions = ["crm.workspace.open"];
    renderWithQuery(<TrainerDetail />);
    expect(screen.getByText("Trainers are not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockApi.get).not.toHaveBeenCalled();
  });
});

describe("TrainerDetail: tabs", () => {
  it("is a tablist with arrow-key navigation and counts", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Activity(1)", "Requirements", "Feedback(2)", "Documents(1)"]);
    tabs[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(tabs[3]).toHaveAttribute("aria-selected", "true");
  });

  it("the requirements tab lists what the server returned with the trainer's status on each, and searches", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("tab", { name: /Requirements/ }));
    expect(await screen.findByText("Spring Boot batch")).toBeInTheDocument();
    expect(screen.getByText(/Trainer status on this requirement: APPROVED/)).toBeInTheDocument();
    expect(mockApi.requirements).toHaveBeenCalledWith("t1", { page: 1, pageSize: 5, search: "" }, expect.anything());
    await user.type(screen.getByLabelText("Search requirements"), "spring");
    await waitFor(() => expect(mockApi.requirements).toHaveBeenLastCalledWith("t1", { page: 1, pageSize: 5, search: "spring" }, expect.anything()));
  });

  it("feedback shows the average, each rating as text and who gave it; documents are links that open safely in a new tab", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("tab", { name: /Feedback/ }));
    expect(screen.getByText("5 out of 5")).toBeInTheDocument();
    expect(screen.getByText("Great delivery")).toBeInTheDocument();
    expect(screen.getByText(/By Dana Delivery · Linked to a requirement/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Documents/ }));
    const link = screen.getByRole("link", { name: /ravi-cv.pdf/ });
    expect(link).toHaveAttribute("href", "https://files.test/ravi-cv");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByText("Resume · version 2")).toBeInTheDocument();
    expect(screen.getByText(/Identity and contract documents are shown only to people who manage trainers/)).toBeInTheDocument();
  });
});

describe("TrainerDetail: activity, feedback and document links", () => {
  it("the add buttons follow the actions: a plain viewer sees none; document links need the server's edit right", async () => {
    mockActions = VIEWER_ACTIONS;
    const user = userEvent.setup();
    const first = renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    for (const [tab, button] of [[/Activity/, /Log activity/], [/Feedback/, /Add feedback/], [/Documents/, /Add document link/]] as const) {
      await user.click(screen.getByRole("tab", { name: tab }));
      expect(screen.queryByRole("button", { name: button })).not.toBeInTheDocument();
    }
    first.unmount();
    mockActions = SOURCING_ACTIONS;
    mockApi.get.mockResolvedValue(makeDetail({ access: { canEdit: false } }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("tab", { name: /Documents/ }));
    expect(screen.queryByRole("button", { name: /Add document link/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Feedback/ }));
    expect(screen.getByRole("button", { name: /Add feedback/ })).toBeInTheDocument();
  });

  it("logs an activity with one idempotency key per opened dialog, reusing it after a failure", async () => {
    const user = userEvent.setup();
    mockApi.addActivity.mockRejectedValueOnce(serverError(500, "boom")).mockResolvedValueOnce({ id: "a9" });
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("button", { name: /Log activity/ }));
    const dialog = screen.getByRole("dialog", { name: "Log activity" });
    await user.click(within(dialog).getByRole("button", { name: "Save activity" }));
    expect(within(dialog).getByText("Say what kind of activity it was")).toBeInTheDocument();
    expect(within(dialog).getByText("Describe what happened")).toBeInTheDocument();
    expect(mockApi.addActivity).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText(/Activity type/), "Interview");
    await user.type(within(dialog).getByLabelText(/What happened/), "Panel round");
    await user.click(within(dialog).getByRole("button", { name: "Save activity" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The server had a problem");
    await user.click(within(dialog).getByRole("button", { name: "Save activity" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [id, body, key1] = mockApi.addActivity.mock.calls[0];
    expect([id, body]).toEqual(["t1", { activityType: "Interview", comment: "Panel round" }]);
    expect(mockApi.addActivity.mock.calls[1][2]).toBe(key1);
    expect(key1).toMatch(/^req-/);
    expect(await screen.findByText("Activity logged.")).toBeInTheDocument();
  });

  it("feedback needs a rating, is sent once, and refreshes the trainer", async () => {
    const user = userEvent.setup();
    let resolve: (value: unknown) => void = () => undefined;
    mockApi.addFeedback.mockImplementation(() => new Promise((res) => { resolve = res; }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("tab", { name: /Feedback/ }));
    await user.click(screen.getByRole("button", { name: /Add feedback/ }));
    const dialog = screen.getByRole("dialog", { name: "Add feedback" });
    expect(within(dialog).getByRole("group", { name: "Rating (required)" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save feedback" }));
    expect(within(dialog).getByText("Choose a rating from 1 to 5")).toBeInTheDocument();
    expect(mockApi.addFeedback).not.toHaveBeenCalled();
    await user.click(within(dialog).getByLabelText("4 stars"));
    await user.type(within(dialog).getByLabelText(/Comment/), "  Solid  ");
    const loads = mockApi.get.mock.calls.length;
    await user.click(within(dialog).getByRole("button", { name: "Save feedback" }));
    await user.click(within(dialog).getByRole("button", { name: "Saving…" }));
    expect(mockApi.addFeedback).toHaveBeenCalledTimes(1);
    expect(mockApi.addFeedback).toHaveBeenCalledWith("t1", { rating: 4, comment: "Solid" });
    resolve({ id: "fb9" });
    expect(await screen.findByText("Feedback added.")).toBeInTheDocument();
    await waitFor(() => expect(mockApi.get.mock.calls.length).toBeGreaterThan(loads));
  });

  it("a feedback failure is shown in the dialog and the person keeps the rating they chose", async () => {
    const user = userEvent.setup();
    mockApi.addFeedback.mockRejectedValue(serverError(403, "You cannot rate this trainer", { code: "SALES_CRM_ACTION_FORBIDDEN" }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("tab", { name: /Feedback/ }));
    await user.click(screen.getByRole("button", { name: /Add feedback/ }));
    await user.click(screen.getByLabelText("2 stars"));
    await user.click(screen.getByRole("button", { name: "Save feedback" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You cannot rate this trainer");
    expect(screen.getByLabelText("2 stars")).toBeChecked();
  });

  it("registers a document link: validates the address, then sends category, name and link", async () => {
    const user = userEvent.setup();
    mockApi.addDocumentLink.mockResolvedValue({ id: "d9" });
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("tab", { name: /Documents/ }));
    await user.click(screen.getByRole("button", { name: /Add document link/ }));
    const dialog = screen.getByRole("dialog", { name: "Add document link" });
    chooseOption(within(dialog).getByLabelText(/Category/), "Certificate"); // CERTIFICATE
    await user.type(within(dialog).getByLabelText(/Document name/), "AWS cert");
    await user.type(within(dialog).getByLabelText(/Web address/), "ftp://files.test/aws");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));
    expect(within(dialog).getByText(/Enter a full web address/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/Web address/));
    await user.type(within(dialog).getByLabelText(/Web address/), "https://user:pw@files.test/aws");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));
    expect(within(dialog).getByText("The address must not contain a user name or password")).toBeInTheDocument();
    expect(mockApi.addDocumentLink).not.toHaveBeenCalled();
    await user.clear(within(dialog).getByLabelText(/Web address/));
    await user.type(within(dialog).getByLabelText(/Web address/), "https://files.test/aws");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));
    await waitFor(() => expect(mockApi.addDocumentLink).toHaveBeenCalledWith("t1", { category: "CERTIFICATE", fileName: "AWS cert", url: "https://files.test/aws" }));
    expect(await screen.findByText("Document link added.")).toBeInTheDocument();
  });

  it("an open dialog closes when the person loses its action during the session (revocation)", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("button", { name: /Log activity/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockActions = VIEWER_ACTIONS;
    rerenderWithQuery(<TrainerDetail />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("TrainerDetail: stale edits (D13-16)", () => {
  it("saves only the changed fields together with the version that was loaded", async () => {
    const user = userEvent.setup();
    mockApi.update.mockResolvedValue({ id: "t1" });
    renderWithQuery(<TrainerDetail />);
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit trainer" });
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    chooseOption(within(dialog).getByLabelText(/Availability/), "On leave"); // ON_LEAVE
    await user.clear(within(dialog).getByLabelText(/^Technologies/));
    await user.type(within(dialog).getByLabelText(/^Technologies/), "Java, Go");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledTimes(1));
    expect(mockApi.update).toHaveBeenCalledWith("t1", { availability: "ON_LEAVE", technologies: ["Java", "Go"], expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
    expect(await screen.findByText("Trainer updated.")).toBeInTheDocument();
  });

  it("a 409 stale response reloads the trainer, resets the form to the latest values and explains why; saving again uses the new version", async () => {
    const user = userEvent.setup();
    mockApi.update.mockRejectedValue(serverError(409, "This record was changed by someone else. Reload the record and apply your change again.", { code: "SALES_CRM_STALE_RECORD" }));
    renderWithQuery(<TrainerDetail />);
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    let dialog = screen.getByRole("dialog", { name: "Edit trainer" });
    await user.clear(within(dialog).getByLabelText(/^Location/));
    await user.type(within(dialog).getByLabelText(/^Location/), "My city");
    mockApi.get.mockResolvedValue(makeDetail({ location: "Their city", updatedAt: "2026-11-05T10:05:00.000Z" }));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/changed by someone else/)).toBeInTheDocument();
    await waitFor(() => expect((screen.getByLabelText(/^Location/) as HTMLInputElement).value).toBe("Their city"));
    dialog = screen.getByRole("dialog", { name: "Edit trainer" });
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    mockApi.update.mockReset();
    mockApi.update.mockResolvedValue({ id: "t1" });
    await user.clear(within(dialog).getByLabelText(/^Location/));
    await user.type(within(dialog).getByLabelText(/^Location/), "Merged city");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledWith("t1", { location: "Merged city", expectedUpdatedAt: "2026-11-05T10:05:00.000Z" }));
  });

  it("a duplicate phone on edit is shown on that field and the text is kept", async () => {
    const user = userEvent.setup();
    mockApi.update.mockRejectedValue(serverError(409, "A trainer with this phone number already exists.", { code: "SALES_CRM_DUPLICATE_RECORD", field: "phone" }));
    renderWithQuery(<TrainerDetail />);
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    const phone = screen.getByLabelText(/Phone number/);
    await user.clear(phone);
    await user.type(phone, "+91 90000 00099");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("A trainer with this phone number already exists.")).toBeInTheDocument();
    expect(phone).toHaveValue("+91 90000 00099");
    expect(phone).toHaveAttribute("aria-invalid", "true");
  });
});

describe("TrainerDetail: account switch", () => {
  it("a different person gets a fresh screen: no dialog or tab carried over, and the trainer is read again for them (rate hidden)", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(screen.getByRole("tab", { name: /Feedback/ }));
    await user.click(screen.getByRole("button", { name: /Add feedback/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockUserId = "u2";
    mockApi.get.mockResolvedValue(makeDetail({ dailyRate: null, canViewRate: false }));
    rerenderWithQuery(<TrainerDetail />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const aside = await screen.findByRole("complementary", { name: "Trainer profile" });
    await waitFor(() => expect(within(aside).getByRole("img", { name: "Protected information" })).toHaveTextContent("******"));
    expect(screen.getByRole("tab", { name: /Activity/ })).toHaveAttribute("aria-selected", "true");
  });
});
