import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import OwnershipPipeline from "../OwnershipPipeline";
import { MANAGER_ACTIONS, makeRequest, ownershipApi, renderWithQuery, serverError } from "../../__tests__/test-utils";

const mockApi = ownershipApi();
let mockActions: string[] = MANAGER_ACTIONS;
let mockUserId = "mgr1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmOwnershipApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));

const open = async () => fireEvent.click(await screen.findByRole("button", { name: /Ownership Approval Pipeline/ }));
const ADMIN_OVERRIDE = [...MANAGER_ACTIONS, "leads.sensitive.edit"];

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = MANAGER_ACTIONS;
  mockUserId = "mgr1";
  mockApi.list.mockResolvedValue([makeRequest()]);
});

describe("OwnershipPipeline: loading, empty and errors", () => {
  it("shows the pending count in the header and the requests when opened", async () => {
    renderWithQuery(<OwnershipPipeline />);
    expect(await screen.findByText("1 pending")).toBeInTheDocument();
    const header = screen.getByRole("button", { name: /Ownership Approval Pipeline/ });
    expect(header).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    expect(screen.getByText("Moving accounts")).toBeInTheDocument();
    expect(mockApi.list).toHaveBeenCalledWith(expect.objectContaining({ signal: expect.anything() }));
  });

  it("shows a loading state while the list is on its way", async () => {
    mockApi.list.mockImplementation(() => new Promise(() => undefined));
    renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(screen.getByRole("status")).toHaveTextContent("Loading ownership requests");
  });

  it("says so when there are no requests", async () => {
    mockApi.list.mockResolvedValue([]);
    renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(await screen.findByText("No ownership requests.")).toBeInTheDocument();
    expect(screen.getByText("0 pending")).toBeInTheDocument();
  });

  it("a server failure shows an error with Retry; 403 shows the forbidden panel", async () => {
    mockApi.list.mockRejectedValueOnce(serverError(500, "boom")).mockResolvedValueOnce([makeRequest()]);
    const first = renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Acme Corp")).toBeInTheDocument();
    first.unmount();

    mockApi.list.mockRejectedValueOnce(serverError(403, "Sales CRM access is required", "SALES_CRM_ACCESS_DENIED"));
    renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(await screen.findByRole("alert")).toHaveTextContent("You can't see ownership requests");
  });

  it("renders nothing and asks for nothing without leads.view", () => {
    mockActions = [];
    const { container } = renderWithQuery(<OwnershipPipeline />);
    expect(container).toBeEmptyDOMElement();
    expect(mockApi.list).not.toHaveBeenCalled();
  });
});

describe("OwnershipPipeline: what each request shows", () => {
  it("shows requester, current and proposed owner, approver and department, state and timestamps", async () => {
    renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(await screen.findByText(/Requested by Omar Owner/)).toBeInTheDocument();
    expect(screen.getByText("Omar Owner")).toBeInTheDocument();
    expect(screen.getByText("Tara Target")).toBeInTheDocument();
    expect(screen.getByText("Pending", { selector: "span" })).toBeInTheDocument(); // the state is written, not only coloured
    expect(screen.getByText(/Sales: Maya Manager · Pending/)).toBeInTheDocument();
  });

  it("a rejected request shows who rejected it and their comment", async () => {
    mockApi.list.mockResolvedValue([makeRequest({
      status: "REJECTED", completedAt: "2026-11-04T12:00:00.000Z",
      approvals: [{ id: "ap1", approverId: "mgr9", approver: { id: "mgr9", name: "Mira Manager" }, departmentId: "d1", department: { id: "d1", name: "Sales" }, decision: "REJECTED", comment: "Territory conflict", decidedAt: "2026-11-04T12:00:00.000Z" }],
    })]);
    renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(await screen.findByText(/Mira Manager/, { selector: "span" })).toHaveTextContent("Rejected");
    expect(screen.getByRole("list", { name: "Decision comments" })).toHaveTextContent("Mira Manager: Territory conflict");
    expect(screen.queryByRole("button", { name: /Approve transfer/ })).not.toBeInTheDocument(); // closed: no decision buttons
  });

  it("an archived lead is not offered as a link", async () => {
    mockApi.list.mockResolvedValue([makeRequest({ leadArchived: true })]);
    renderWithQuery(<OwnershipPipeline onOpenLead={jest.fn()} />);
    await open();
    expect(await screen.findByText(/\(archived\)/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Acme Corp" })).not.toBeInTheDocument();
  });

  it("the company is a link that opens the lead", async () => {
    const onOpenLead = jest.fn();
    renderWithQuery(<OwnershipPipeline onOpenLead={onOpenLead} />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Acme Corp" }));
    expect(onOpenLead).toHaveBeenCalledWith("l1");
  });
});

describe("OwnershipPipeline: approving and rejecting", () => {
  it("an assigned approver approves with a comment; the list and the leads are reloaded and the owner change is announced", async () => {
    const onLeadsChanged = jest.fn();
    mockApi.approve.mockResolvedValue(makeRequest({ status: "APPROVED" }));
    const { client } = renderWithQuery(<OwnershipPipeline onLeadsChanged={onLeadsChanged} />);
    const invalidate = jest.spyOn(client, "invalidateQueries");
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of Acme Corp/ }));
    const dialog = screen.getByRole("dialog", { name: /Approve ownership transfer/ });
    fireEvent.change(within(dialog).getByLabelText(/Comment/), { target: { value: "  Looks right  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve transfer" }));
    await waitFor(() => expect(mockApi.approve).toHaveBeenCalledWith("r1", "Looks right"));
    await waitFor(() => expect(onLeadsChanged).toHaveBeenCalled());
    const keys = invalidate.mock.calls.map((call) => JSON.stringify((call[0] as any).queryKey));
    expect(keys).toEqual(expect.arrayContaining([
      JSON.stringify(["sales-crm", "ownership-requests", "mgr1"]),
      JSON.stringify(["sales-crm", "lead", "mgr1"]),
      JSON.stringify(["sales-crm", "leads", "mgr1"]),
    ]));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("The lead has a new owner");
  });

  it("a partial approval says other approvals are still pending", async () => {
    mockApi.approve.mockResolvedValue(makeRequest({ status: "PENDING" }));
    renderWithQuery(<OwnershipPipeline />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of/ }));
    fireEvent.click(screen.getByRole("button", { name: "Approve transfer" }));
    expect(await screen.findByText(/Other approvals are still pending/)).toBeInTheDocument();
  });

  it("rejecting needs the explicit Reject transfer confirmation and sends no comment when it is blank", async () => {
    mockApi.reject.mockResolvedValue(makeRequest({ status: "REJECTED" }));
    renderWithQuery(<OwnershipPipeline />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Reject transfer of Acme Corp/ }));
    expect(mockApi.reject).not.toHaveBeenCalled(); // the first click only opens the confirmation
    fireEvent.click(screen.getByRole("button", { name: "Reject transfer" }));
    await waitFor(() => expect(mockApi.reject).toHaveBeenCalledWith("r1", undefined));
    expect(await screen.findByText("Transfer rejected.")).toBeInTheDocument();
  });

  it("cancelling the dialog decides nothing", async () => {
    renderWithQuery(<OwnershipPipeline />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mockApi.approve).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("OwnershipPipeline: separation of duties (the server enforces it; the screen reflects it)", () => {
  it.each([
    ["the requester", { requestedById: "mgr1", requestedBy: { id: "mgr1", name: "Maya" } }],
    ["the current owner", { fromOwnerId: "mgr1", fromOwner: { id: "mgr1", name: "Maya" } }],
    ["the proposed owner", { toOwnerId: "mgr1", toOwner: { id: "mgr1", name: "Maya" } }],
  ])("%s gets no Approve or Reject, even as the assigned approver, and is told why", async (_who, over) => {
    mockApi.list.mockResolvedValue([makeRequest(over as any)]);
    renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(await screen.findByRole("note")).toHaveTextContent("someone else must decide");
    expect(screen.queryByRole("button", { name: /Approve transfer/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reject transfer/ })).not.toBeInTheDocument();
  });

  it("an administrator who is the proposed owner gets no controls either (no self-override)", async () => {
    mockActions = ADMIN_OVERRIDE;
    mockApi.list.mockResolvedValue([makeRequest({ toOwnerId: "mgr1", toOwner: { id: "mgr1", name: "Admin" } })]);
    renderWithQuery(<OwnershipPipeline />);
    await open();
    await screen.findByRole("note");
    expect(screen.queryByRole("button", { name: /Approve transfer/ })).not.toBeInTheDocument();
  });

  it("an unrelated administrator may use the override, and the dialog says so", async () => {
    mockActions = ADMIN_OVERRIDE;
    mockUserId = "admin1";
    mockApi.approve.mockResolvedValue(makeRequest({ status: "APPROVED" }));
    renderWithQuery(<OwnershipPipeline />);
    await open();
    expect(await screen.findByText(/override/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Approve transfer of/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent("recorded as an administrator override");
    fireEvent.click(screen.getByRole("button", { name: "Approve transfer" }));
    await waitFor(() => expect(mockApi.approve).toHaveBeenCalledWith("r1", undefined));
  });

  it("a manager who is not assigned this request and cannot override sees no controls", async () => {
    mockUserId = "mgr7";
    renderWithQuery(<OwnershipPipeline />);
    await open();
    await screen.findByText("Acme Corp");
    expect(screen.queryByRole("button", { name: /Approve transfer/ })).not.toBeInTheDocument();
  });

  it("without leads.owner.approve there are no controls", async () => {
    mockActions = ["leads.view"];
    renderWithQuery(<OwnershipPipeline />);
    await open();
    await screen.findByText("Acme Corp");
    expect(screen.queryByRole("button", { name: /Approve transfer/ })).not.toBeInTheDocument();
  });

  it("a self-approval that reached the server (403) shows its message in the dialog", async () => {
    mockApi.approve.mockRejectedValueOnce(serverError(403, "You cannot approve or reject an ownership transfer you requested, currently own or would receive", "SALES_CRM_OWNERSHIP_SELF_APPROVAL"));
    renderWithQuery(<OwnershipPipeline />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of/ }));
    fireEvent.click(screen.getByRole("button", { name: "Approve transfer" }));
    expect(await screen.findByText(/you requested, currently own or would receive/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("OwnershipPipeline: stale decisions", () => {
  it.each([
    ["409 stale (the lead owner changed)", serverError(409, "The lead owner changed since this request was made", "SALES_CRM_OWNERSHIP_STALE")],
    ["409 lost a race", serverError(409, "The ownership request was decided by someone else. Reload and check its outcome.", "SALES_CRM_OWNERSHIP_REQUEST_CONFLICT")],
    ["400 no longer pending", serverError(400, "Ownership request is no longer pending")],
    ["404 no longer visible", serverError(404, "Ownership request not found")],
  ])("%s: tells the person, reloads the list and the leads", async (_name, failure) => {
    mockApi.approve.mockRejectedValueOnce(failure);
    const onLeadsChanged = jest.fn();
    renderWithQuery(<OwnershipPipeline onLeadsChanged={onLeadsChanged} />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of/ }));
    fireEvent.click(screen.getByRole("button", { name: "Approve transfer" }));
    await waitFor(() => expect(onLeadsChanged).toHaveBeenCalled());
    await waitFor(() => expect(mockApi.list.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("a validation failure that is not a stale state does not reload", async () => {
    mockApi.approve.mockRejectedValueOnce(serverError(400, "Comment is too long"));
    const onLeadsChanged = jest.fn();
    renderWithQuery(<OwnershipPipeline onLeadsChanged={onLeadsChanged} />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of/ }));
    fireEvent.click(screen.getByRole("button", { name: "Approve transfer" }));
    expect(await screen.findByText("Comment is too long")).toBeInTheDocument();
    expect(onLeadsChanged).not.toHaveBeenCalled();
  });
});

describe("OwnershipPipeline: account switch, revocation, focus", () => {
  it("a different person gets a fresh list with the pipeline closed and no dialog or notice", async () => {
    mockApi.list.mockImplementation(async () => (mockUserId === "mgr1" ? [makeRequest()] : [makeRequest({ id: "r2", lead: { id: "l2", company: "Zeta Ltd" } })]));
    const { rerenderWithQuery } = renderWithQuery(<OwnershipPipeline />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockUserId = "mgr2";
    rerenderWithQuery(<OwnershipPipeline />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ownership Approval Pipeline/ })).toHaveAttribute("aria-expanded", "false");
    await open();
    expect(await screen.findByText("Zeta Ltd")).toBeInTheDocument();
    expect(screen.queryByText("Acme Corp")).not.toBeInTheDocument();
  });

  it("losing leads.owner.approve while the dialog is open closes it (mid-session revocation)", async () => {
    const { rerenderWithQuery } = renderWithQuery(<OwnershipPipeline />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Approve transfer of/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockActions = ["leads.view"];
    rerenderWithQuery(<OwnershipPipeline />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("focus enters the decision dialog, Escape closes it and focus returns to the button that opened it", async () => {
    const user = userEvent.setup();
    renderWithQuery(<OwnershipPipeline />);
    await user.click(await screen.findByRole("button", { name: /Ownership Approval Pipeline/ }));
    const approve = await screen.findByRole("button", { name: /Approve transfer of/ });
    await user.click(approve);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(approve).toHaveFocus();
  });

  it("the decision dialog is the full-screen-on-phones dialog shape (labelled, modal, close button named)", async () => {
    renderWithQuery(<OwnershipPipeline />);
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /Reject transfer of/ }));
    const dialog = screen.getByRole("dialog", { name: "Reject ownership transfer" });
    expect(dialog.className).toMatch(/crm-dialog/); // below 640px this class fills the screen (crm-dialog.module.css)
    expect(within(dialog).getByRole("button", { name: "Close dialog" })).toBeInTheDocument();
  });
});
