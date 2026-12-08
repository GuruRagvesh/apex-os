import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RequirementDetail from "../screens/RequirementDetail";
import { MANAGER_ACTIONS, SOURCER_ACTIONS, T0, makeDetail, makeMatch, renderWithQuery, requirementsApi, serverError } from "./test-utils";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";

const mockApi = requirementsApi();
const mockTrainersApi = { options: jest.fn(async () => []) };
const mockClientsApi = { options: jest.fn(async () => []), contacts: jest.fn(async () => []) };
let mockActions: string[] = MANAGER_ACTIONS;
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
  mockActions = MANAGER_ACTIONS;
  mockUserId = "u1";
  mockApi.get.mockResolvedValue(makeDetail());
  mockApi.matches.mockResolvedValue([]);
});

describe("RequirementDetail: facts and redaction", () => {
  it("shows the requirement, its trainers, documents, notes and activity", async () => {
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("₹5,00,000")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Trainers" })).toBeInTheDocument();
    expect(screen.getByText("Ravi Kumar")).toBeInTheDocument();
    expect(screen.getByText("Nina Rao")).toBeInTheDocument();
    expect(screen.getByText(/Client PO . version 1 . po-001/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open link" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("Client wants a hands-on format")).toBeInTheDocument();
    expect(mockApi.get).toHaveBeenCalledWith("r1", expect.anything());
  });

  it("uses protected masks where the server withheld a budget or a rate, never 0 or blank", async () => {
    mockApi.get.mockResolvedValue(makeDetail({
      requirementBudget: null, trainerBudget: null, access: { canEdit: false, canMutateBudget: false, canContribute: false, canSource: false, canDeliver: false },
      trainers: [{ id: "m1", trainerId: "t1", status: "REVIEWING", rejectionReason: null, reviewedAt: null, proposedRate: null, approvedRate: null, trainer: { id: "t1", firstName: "Ravi", lastName: "Kumar", technologies: [], availability: "AVAILABLE" } }],
    }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.getAllByRole("img", { name: "Protected information" }).length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText("₹0")).not.toBeInTheDocument();
  });

  it("buttons follow the server's access answers and the session's actions, never a role", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ access: { canEdit: false, canMutateBudget: false, canContribute: true, canSource: false, canDeliver: false } }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add note" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select trainers" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(mockApi.matches).not.toHaveBeenCalled();
  });

  it("access true from the server is still not enough without the session action", async () => {
    mockActions = ["crm.workspace.open"];
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add note" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select trainers" })).not.toBeInTheDocument();
  });
});

describe("RequirementDetail: states", () => {
  it("shows not-found for a 404 and a safe error with Retry for a failure", async () => {
    mockApi.get.mockRejectedValue(serverError(404, "Requirement not found"));
    const first = renderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(await screen.findByText("Requirement not found")).toBeInTheDocument();
    first.unmount();
    mockApi.get.mockRejectedValueOnce(serverError(500, "Something broke"));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(await screen.findByText("The requirement could not be loaded")).toBeInTheDocument();
    mockApi.get.mockResolvedValue(makeDetail());
    await userEvent.setup().click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 })).toBeInTheDocument();
  });

  it("shows the forbidden state for a 403", async () => {
    mockApi.get.mockRejectedValue(serverError(403, "Your Sales CRM access does not include this action."));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(await screen.findByText(/does not include this action/)).toBeInTheDocument();
  });
});

describe("RequirementDetail: stale edits (D12-12)", () => {
  it("saves only the changed fields together with the version that was loaded", async () => {
    const user = userEvent.setup();
    mockApi.update.mockResolvedValue(makeDetail());
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = screen.getByRole("dialog", { name: "Edit requirement" });
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    chooseOption(within(dialog).getByLabelText(/^Priority/), "Low");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledTimes(1));
    expect(mockApi.update).toHaveBeenCalledWith("r1", { priority: "Low", expectedUpdatedAt: T0 });
    expect(await screen.findByText("Requirement updated.")).toBeInTheDocument();
  });

  it("a 409 stale response warns, reloads, resets the draft to the latest values, and a second save uses the new version", async () => {
    const user = userEvent.setup();
    mockApi.update.mockRejectedValue(serverError(409, "This record was changed by someone else. Reload the record and apply your change again.", { code: "SALES_CRM_STALE_RECORD" }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    let dialog = screen.getByRole("dialog", { name: "Edit requirement" });
    await user.clear(within(dialog).getByLabelText(/^Location/));
    await user.type(within(dialog).getByLabelText(/^Location/), "My city");
    mockApi.get.mockResolvedValue(makeDetail({ location: "Their city", updatedAt: "2026-11-05T10:05:00.000Z" }));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/changed by someone else/)).toBeInTheDocument();
    await waitFor(() => expect((screen.getByLabelText(/^Location/) as HTMLInputElement).value).toBe("Their city"));
    dialog = screen.getByRole("dialog", { name: "Edit requirement" });
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    mockApi.update.mockReset();
    mockApi.update.mockResolvedValue(makeDetail());
    await user.clear(within(dialog).getByLabelText(/^Location/));
    await user.type(within(dialog).getByLabelText(/^Location/), "Merged city");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledWith("r1", { location: "Merged city", expectedUpdatedAt: "2026-11-05T10:05:00.000Z" }));
  });

  it("budget inputs appear only when the server says this person may change budgets, and a hidden budget is never sent", async () => {
    const user = userEvent.setup();
    mockApi.get.mockResolvedValue(makeDetail({ requirementBudget: null, trainerBudget: null, access: { canEdit: true, canMutateBudget: false, canContribute: true, canSource: true, canDeliver: false } }));
    mockApi.update.mockResolvedValue(makeDetail());
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = screen.getByRole("dialog", { name: "Edit requirement" });
    expect(within(dialog).queryByLabelText(/Requirement budget/)).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/^Title/), " v2");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledWith("r1", { title: "AWS bootcamp v2", expectedUpdatedAt: T0 }));
  });
});

describe("RequirementDetail: sourcing and approval (D12-9)", () => {
  it("approving quotes back the approval the reviewer saw (expectedApprovedMappingId)", async () => {
    const user = userEvent.setup();
    mockApi.review.mockResolvedValue({ id: "m1" });
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    await user.click(screen.getByRole("button", { name: "Approve" }));
    const dialog = screen.getByRole("dialog", { name: "Approve trainer" });
    expect(within(dialog).getByText(/Another trainer is approved today/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(mockApi.review).toHaveBeenCalledWith("r1", "m1", { status: "APPROVED", approvedRate: 15000, expectedApprovedMappingId: "m2" }));
    expect(await screen.findByText("Trainer approved.")).toBeInTheDocument();
  });

  it("a competing approval (409) is shown in the dialog, which stays open", async () => {
    const user = userEvent.setup();
    mockApi.review.mockRejectedValue(serverError(409, "Another trainer was approved meanwhile. Reload and review again.", { code: "SALES_CRM_APPROVAL_CONFLICT" }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    await user.click(screen.getByRole("button", { name: "Approve" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Approve" }));
    expect(await screen.findByText(/approved meanwhile/)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Approve trainer" })).toBeInTheDocument();
  });

  it("rejecting needs a reason", async () => {
    const user = userEvent.setup();
    mockApi.review.mockResolvedValue({ id: "m1" });
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    await user.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("dialog", { name: "Reject trainer" });
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(within(dialog).getByText("Say why the trainer is rejected")).toBeInTheDocument();
    expect(mockApi.review).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText(/Reason/), "Not available");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(mockApi.review).toHaveBeenCalledWith("r1", "m1", { status: "REJECTED", rejectionReason: "Not available" }));
  });

  it("shows the stored matches with the server's score and hidden rates, selects one, and recalculates", async () => {
    const user = userEvent.setup();
    mockApi.matches.mockResolvedValue([makeMatch(), makeMatch({ rank: 2, matchScore: 90000, trainer: { id: "t8", firstName: "Zed", lastName: "Roy", technologies: ["AWS"], availability: "AVAILABLE", location: null, dailyRate: null } })]);
    mockApi.selectTrainer.mockResolvedValue({ id: "m9" });
    const recalculated = [makeMatch({ rank: 1, matchScore: 120000 })];
    mockApi.recalculate.mockImplementation(async () => { mockApi.matches.mockResolvedValue(recalculated); return recalculated; });
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const section = await screen.findByRole("region", { name: "Trainer matches" });
    expect(await within(section).findByText(/#1 Maya Iyer/)).toBeInTheDocument();
    expect(within(section).getByRole("img", { name: "Protected information" })).toHaveTextContent("******");
    await user.click(within(section).getAllByRole("button", { name: "Select" })[0]);
    await waitFor(() => expect(mockApi.selectTrainer).toHaveBeenCalledWith("r1", { trainerId: "t9" }));
    await user.click(within(section).getByRole("button", { name: "Recalculate" }));
    await waitFor(() => expect(mockApi.recalculate).toHaveBeenCalledWith("r1"));
    expect(await within(section).findByLabelText("Score 120000")).toBeInTheDocument();
  });
});

describe("RequirementDetail: documents are links only", () => {
  it("rejects a bad web address before any request and registers a valid link", async () => {
    const user = userEvent.setup();
    mockApi.addDocumentLink.mockResolvedValue({ id: "d2" });
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Add link" }));
    const dialog = screen.getByRole("dialog", { name: "Add document link" });
    await user.type(within(dialog).getByLabelText(/Document name/), "Trainer PO");
    await user.type(within(dialog).getByLabelText(/Web address/), "ftp://files.test/po");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));
    expect(within(dialog).getByText(/starting with http/)).toBeInTheDocument();
    expect(mockApi.addDocumentLink).not.toHaveBeenCalled();
    await user.clear(within(dialog).getByLabelText(/Web address/));
    await user.type(within(dialog).getByLabelText(/Web address/), "https://user:pw@files.test/po");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));
    expect(within(dialog).getByText(/must not contain a user name/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/Web address/));
    await user.type(within(dialog).getByLabelText(/Web address/), "https://files.test/po");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));
    await waitFor(() => expect(mockApi.addDocumentLink).toHaveBeenCalledWith("r1", { category: "CLIENT_PO", fileName: "Trainer PO", url: "https://files.test/po" }));
  });
});

describe("RequirementDetail: notes, activities, dialogs, account switch and revocation", () => {
  it("adds a note owner-only by default and an activity", async () => {
    const user = userEvent.setup();
    mockApi.addNote.mockResolvedValue({ id: "n2" });
    mockApi.addActivity.mockResolvedValue({ id: "a2" });
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Add note" }));
    await user.type(screen.getByRole("textbox", { name: /^Note/ }), "Call back Monday");
    await user.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(mockApi.addNote).toHaveBeenCalledWith("r1", { body: "Call back Monday", visibility: "OWNER" }));
    await user.click(await screen.findByRole("button", { name: "Log activity" }));
    await user.type(screen.getByLabelText(/What happened/), "Spoke to the client");
    await user.click(screen.getByRole("button", { name: "Save activity" }));
    await waitFor(() => expect(mockApi.addActivity).toHaveBeenCalledWith("r1", { activityType: "CALL", comment: "Spoke to the client" }));
  });

  it("a dialog traps focus, stays open on Escape, closes with × and returns focus to the button that opened it", async () => {
    const user = userEvent.setup();
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const opener = await screen.findByRole("button", { name: "Add note" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Add note" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    // A form dialog keeps what was typed: Escape does nothing, only × or Cancel close it.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("a different person gets a fresh screen: no dialog carried over, and the requirement is read again for them", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Add note" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockUserId = "u2";
    mockApi.get.mockResolvedValue(makeDetail({ requirementBudget: null }));
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("img", { name: "Protected information" }).length).toBeGreaterThan(0));
    expect(mockApi.get).toHaveBeenCalledTimes(2);
  });

  it("losing a function while its dialog is open closes the dialog", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Select trainers" }));
    expect(screen.getByRole("dialog", { name: "Select trainers" })).toBeInTheDocument();
    mockActions = ["crm.workspace.open", "requirements.manage"];
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Select trainers" })).not.toBeInTheDocument();
  });

  it("an edit dialog closes when requirements.manage is revoked", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    mockActions = SOURCER_ACTIONS;
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
