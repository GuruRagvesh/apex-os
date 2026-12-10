import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import FollowupTab from "../FollowupTab";
import { ADMIN_ACTIONS, OWNER_ACTIONS, followupRow, followupsApi, makeLead, renderWithQuery, serverError } from "../../__tests__/test-utils";

const mockApi = followupsApi();
let mockActions: string[] = OWNER_ACTIONS;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmFollowupsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));

const futureDate = () => { const d = new Date(Date.now() + 3 * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ADMIN = [...ADMIN_ACTIONS];

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = OWNER_ACTIONS;
  mockUserId = "u1";
  mockApi.list.mockResolvedValue([]);
});

describe("FollowupTab: loading, empty and errors", () => {
  it("asks the server for this lead's follow-ups and shows a loading state first", async () => {
    let finish: (rows: any[]) => void = () => undefined;
    mockApi.list.mockImplementation(() => new Promise((resolve) => { finish = resolve as any; }));
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading follow-ups");
    expect(mockApi.list).toHaveBeenCalledWith("l1", expect.anything());
    finish([followupRow()]);
    expect(await screen.findByText("Ring back")).toBeInTheDocument();
  });

  it("says so when there are no follow-ups", async () => {
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByText("No follow-ups scheduled.")).toBeInTheDocument();
  });

  it("a server failure shows an error with Retry that asks again", async () => {
    mockApi.list.mockRejectedValueOnce(serverError(500, "boom")).mockResolvedValueOnce([followupRow()]);
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Ring back")).toBeInTheDocument();
  });

  it("403 is the forbidden panel and 404 the not-found panel", async () => {
    mockApi.list.mockRejectedValueOnce(serverError(403, "Sales CRM access is required", "SALES_CRM_ACCESS_DENIED"));
    const first = renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("You can't see this lead's follow-ups");
    first.unmount();
    mockApi.list.mockRejectedValueOnce(serverError(404, "Lead not found"));
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByText("Follow-ups not found")).toBeInTheDocument();
  });
});

describe("FollowupTab: what is shown for each follow-up", () => {
  it("shows type, due date and time, status as words, next action, notes, who scheduled it and when it was completed", async () => {
    mockApi.list.mockResolvedValue([
      followupRow({ id: "f1", type: "Call", nextAction: "Ring back", note: "Asked for a demo", status: "Pending" }),
      followupRow({ id: "f2", type: "Meeting", nextAction: "Review proposal", note: "", status: "Completed", completedAt: "2026-11-02T08:00:00.000Z", followupDate: "2026-11-01", dueAt: "2026-11-01T04:30:00.000Z" }),
    ]);
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByText(/Ring back/)).toBeInTheDocument();
    expect(screen.getByText(/Asked for a demo/)).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getAllByText("Scheduled by:").length).toBe(2);
    expect(screen.getByText("Completed:")).toBeInTheDocument();
  });

  it("an overdue follow-up says Overdue in words, not only in colour", async () => {
    mockApi.list.mockResolvedValue([followupRow({ id: "f9", status: "Pending", isOverdue: true, dueAt: "2026-10-01T04:30:00.000Z", followupDate: "2026-10-01" })]);
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByText("Overdue")).toBeInTheDocument();
  });

  it("shows a private voice-note player and removal control when a follow-up has a recording", async () => {
    mockApi.list.mockResolvedValue([followupRow({ voiceNote: { fileName: "voice-note.webm", mimeType: "audio/webm", sizeBytes: 1200, durationSeconds: 14 } })]);
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByRole("button", { name: "Play voice note" })).toBeInTheDocument();
    expect(screen.getByText("0:14")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
  });
});

describe("FollowupTab: adding", () => {
  it("offers Add Follow-up from the narrow server capability without requiring the broad action", async () => {
    const { rerenderWithQuery } = renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByRole("button", { name: /Add Follow-up/i })).toBeInTheDocument();
    mockActions = ["leads.view"];
    rerenderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByRole("button", { name: /Add Follow-up/i })).toBeInTheDocument();
    mockActions = OWNER_ACTIONS;
    rerenderWithQuery(<FollowupTab lead={makeLead({ access: { canViewContact: true, canEdit: false, isFormerOwner: true, isReadOnly: true, canManageFollowups: false } })} onUpdate={jest.fn()} />);
    expect(screen.queryByRole("button", { name: /Add Follow-up/i })).not.toBeInTheDocument();
  });

  it("offers an optional voice-note recorder in the add dialog", async () => {
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add Follow-up/i }));
    expect(screen.getByRole("button", { name: "Record voice note" })).toBeInTheDocument();
    expect(screen.getByText(/maximum 5 minutes/i)).toBeInTheDocument();
  });

  it("validates the date and time, then posts the follow-up with one request id and reloads the list and the lead", async () => {
    const onUpdate = jest.fn();
    const lead = makeLead();
    renderWithQuery(<FollowupTab lead={lead} onUpdate={onUpdate} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add Follow-up/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    expect(screen.getByText("Date is required")).toBeInTheDocument();
    expect(screen.getByText("Time is required")).toBeInTheDocument();
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: "2020-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    expect(screen.getByText("Date must be in the future")).toBeInTheDocument();

    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: futureDate() } });
    fireEvent.change(document.querySelector('input[type="time"]')!, { target: { value: "10:30" } });
    fireEvent.change(screen.getByPlaceholderText("Next Action"), { target: { value: "Call to confirm" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));

    await waitFor(() => expect(mockApi.create).toHaveBeenCalledTimes(1));
    expect(mockApi.create).toHaveBeenCalledWith("l1", expect.objectContaining({ followupDate: futureDate(), followupTime: "10:30", type: "Email", nextAction: "Call to confirm", creationRequestId: expect.any(String) }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
    await waitFor(() => expect(mockApi.list.mock.calls.length).toBeGreaterThanOrEqual(2)); // the list was reloaded
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Follow-up added.");
  });

  it("keeps the form open with the server's reason when the follow-up is refused, and retries with the same request id", async () => {
    mockApi.create.mockRejectedValueOnce(serverError(400, "Follow-up date and time must be in the future")).mockResolvedValueOnce({});
    const onUpdate = jest.fn();
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={onUpdate} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add Follow-up/i }));
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: futureDate() } });
    fireEvent.change(document.querySelector('input[type="time"]')!, { target: { value: "10:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    expect(await screen.findByText("Follow-up date and time must be in the future")).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    await waitFor(() => expect(mockApi.create).toHaveBeenCalledTimes(2));
    const ids = mockApi.create.mock.calls.map((call: any[]) => call[1].creationRequestId);
    expect(ids[0]).toBe(ids[1]);
  });
});

describe("FollowupTab: completing", () => {
  beforeEach(() => { mockApi.list.mockResolvedValue([followupRow()]); });

  it("requires a completion note, then posts it and reloads", async () => {
    const onUpdate = jest.fn();
    const lead = makeLead();
    renderWithQuery(<FollowupTab lead={lead} onUpdate={onUpdate} />);
    fireEvent.click(await screen.findByRole("button", { name: /Complete/ }));
    const dialog = screen.getByRole("dialog", { name: /completed/i });
    const save = within(dialog).getByRole("button", { name: "Mark Completed" });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Completion note/), { target: { value: "  All done  " } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(mockApi.complete).toHaveBeenCalledWith("l1", "f1", "All done", undefined));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("a follow-up that was completed meanwhile (409) shows the reason, keeps the dialog and reloads the list", async () => {
    mockApi.complete.mockRejectedValueOnce(serverError(409, "The follow-up was completed by someone else. Reload and check its outcome."));
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Complete/ }));
    fireEvent.change(screen.getByLabelText(/Completion note/), { target: { value: "done" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark Completed" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("completed by someone else");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(mockApi.list.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it("shows no Complete button on a completed follow-up or without the narrow capability", async () => {
    mockApi.list.mockResolvedValue([followupRow({ status: "Completed", completedAt: "2026-11-02T08:00:00.000Z" })]);
    const { rerenderWithQuery } = renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    await screen.findByText("Ring back");
    expect(screen.queryByRole("button", { name: /Complete/ })).not.toBeInTheDocument();
    mockApi.list.mockResolvedValue([followupRow()]);
    mockActions = ["leads.view"];
    rerenderWithQuery(<FollowupTab lead={makeLead({ id: "l2", access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true, canManageFollowups: false } })} onUpdate={jest.fn()} />);
    await screen.findByText("Ring back");
    expect(screen.queryByRole("button", { name: /Complete/ })).not.toBeInTheDocument();
  });
});

describe("FollowupTab: edit, reschedule and delete are for the function the server gives to administrators", () => {
  beforeEach(() => { mockApi.list.mockResolvedValue([followupRow()]); });

  it("an owner without leads.sensitive.edit sees no Edit or Delete", async () => {
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    await screen.findByText("Ring back");
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  });

  it("reschedules: sends only what changed, as a zoned instant, and refuses a past time before asking the server", async () => {
    mockActions = ADMIN;
    const onUpdate = jest.fn();
    const lead = makeLead();
    renderWithQuery(<FollowupTab lead={lead} onUpdate={onUpdate} />);
    fireEvent.click(await screen.findByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog", { name: /Edit follow-up/ });
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled(); // nothing changed yet
    fireEvent.change(within(dialog).getByLabelText(/Follow-up date/), { target: { value: "2020-01-01" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(within(dialog).getByText("The new date and time must be in the future")).toBeInTheDocument();
    expect(mockApi.update).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Follow-up date/), { target: { value: "2099-02-03" } });
    fireEvent.change(within(dialog).getByLabelText(/Follow-up time/), { target: { value: "15:45" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledWith("l1", "f1", { dueAt: "2099-02-03T15:45:00+05:30" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
  });

  it("edits the action and note without touching the date", async () => {
    mockActions = ADMIN;
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Edit/ }));
    fireEvent.change(screen.getByLabelText(/Next action/), { target: { value: "Send the quote" } });
    fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: "Needs sign-off" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledWith("l1", "f1", { nextAction: "Send the quote", note: "Needs sign-off" }));
  });

  it("a refused edit (403) keeps the dialog open with the server's reason", async () => {
    mockActions = ADMIN;
    mockApi.update.mockRejectedValueOnce(serverError(403, "Only an admin can edit follow-ups"));
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Edit/ }));
    fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Only an admin can edit follow-ups")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("delete asks for confirmation first, then removes the follow-up and reloads", async () => {
    mockActions = ADMIN;
    const onUpdate = jest.fn();
    const lead = makeLead();
    renderWithQuery(<FollowupTab lead={lead} onUpdate={onUpdate} />);
    fireEvent.click(await screen.findByRole("button", { name: /Delete/ }));
    expect(mockApi.remove).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: /Delete this follow-up/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete follow-up" }));
    await waitFor(() => expect(mockApi.remove).toHaveBeenCalledWith("l1", "f1"));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
    expect(screen.getByRole("status")).toHaveTextContent("Follow-up deleted.");
  });

  it("cancelling the delete confirmation deletes nothing", async () => {
    mockActions = ADMIN;
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Delete/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mockApi.remove).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("FollowupTab: dialogs, focus, account switch and revocation", () => {
  beforeEach(() => { mockApi.list.mockResolvedValue([followupRow()]); });

  it("moves focus into the dialog, Escape keeps it open, × closes it, and focus returns to the button that opened it", async () => {
    const user = userEvent.setup();
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    const opener = await screen.findByRole("button", { name: /Complete/ });
    await user.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    // A form dialog keeps what was typed: Escape does nothing, only × or Cancel close it.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("Tab stays inside the dialog", async () => {
    const user = userEvent.setup();
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    await user.click(await screen.findByRole("button", { name: /Complete/ }));
    const dialog = screen.getByRole("dialog");
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it("Escape does nothing while a save is running", async () => {
    let finish: () => void = () => undefined;
    mockApi.complete.mockImplementation(() => new Promise<any>((resolve) => { finish = () => resolve({}); }));
    const user = userEvent.setup();
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    await user.click(await screen.findByRole("button", { name: /Complete/ }));
    await user.type(screen.getByLabelText(/Completion note/), "done");
    await user.click(screen.getByRole("button", { name: "Mark Completed" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    finish();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a different person starts with the list reloaded and no open dialog or draft", async () => {
    mockApi.list.mockImplementation(async () => (mockUserId === "u1" ? [followupRow({ nextAction: "First person's action" })] : [followupRow({ id: "f7", nextAction: "Second person's action" })]));
    const { rerenderWithQuery } = renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Complete/ }));
    fireEvent.change(screen.getByLabelText(/Completion note/), { target: { value: "half-written note" } });
    mockUserId = "u2";
    rerenderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByText("Second person's action")).toBeInTheDocument();
    expect(screen.queryByText("First person's action")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("half-written note")).not.toBeInTheDocument();
  });

  it("losing followups.manage while the dialog is open closes it (mid-session revocation)", async () => {
    const { rerenderWithQuery } = renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Complete/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockActions = ["leads.view"];
    rerenderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
