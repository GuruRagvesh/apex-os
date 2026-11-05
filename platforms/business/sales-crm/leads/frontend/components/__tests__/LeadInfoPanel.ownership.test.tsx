import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LeadInfoPanel from "../LeadInfoPanel";
import { ADMIN_ACTIONS, MANAGER_ACTIONS, REQUESTER_ACTIONS, api, makeLead, makeRequest, ownershipApi, renderWithQuery, serverError } from "../../__tests__/test-utils";

const mockApi = api();
const mockOwnership = ownershipApi();
let mockActions: string[] = REQUESTER_ACTIONS;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmOwnershipApi: new Proxy({}, { get: (_t, key: string) => (mockOwnership as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const owners = [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Tara Target" }, { id: "u3", name: "Tina Third" }];
const dialogOf = () => screen.getByRole("dialog", { name: "Request ownership transfer" });

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = REQUESTER_ACTIONS;
  mockUserId = "u1";
  mockOwnership.list.mockResolvedValue([]);
});

describe("LeadInfoPanel: requesting an ownership transfer (WP-11b)", () => {
  it("the current owner with leads.reassign is offered Request transfer, and it is not the direct owner picker", async () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    expect(await screen.findByRole("button", { name: "Request transfer" })).toBeInTheDocument();
    fireEvent.doubleClick(document.querySelector('[class*="lead-profile-card"]')!);
    expect(screen.queryByLabelText("Lead owner")).not.toBeInTheDocument(); // direct reassignment stays with the manager-level functions
  });

  it.each([
    ["someone who is not the current owner", () => { mockUserId = "u9"; }],
    ["someone without leads.reassign", () => { mockActions = ["leads.view", "leads.update"]; }],
  ])("%s is not offered it", (_name, arrange) => {
    arrange();
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    expect(screen.queryByRole("button", { name: "Request transfer" })).not.toBeInTheDocument();
  });

  it("a former owner (read-only) is not offered it", () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead({ access: { canViewContact: true, canEdit: false, isFormerOwner: true, isReadOnly: true } })} onUpdate={jest.fn()} assignableUsers={owners} />);
    expect(screen.queryByRole("button", { name: "Request transfer" })).not.toBeInTheDocument();
  });

  it("a manager-level owner keeps the existing direct owner change and is not pushed into the workflow", async () => {
    mockActions = ADMIN_ACTIONS;
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    expect(screen.queryByRole("button", { name: "Request transfer" })).not.toBeInTheDocument();
    fireEvent.doubleClick(document.querySelector('[class*="lead-profile-card"]')!);
    expect(screen.getByLabelText("Lead owner")).toBeInTheDocument();
  });

  it("a manager (not the owner) is offered neither the request nor the picker unless the function allows direct change", async () => {
    mockUserId = "mgr1";
    mockActions = MANAGER_ACTIONS;
    renderWithQuery(<LeadInfoPanel lead={makeLead({ access: { canViewContact: true, canEdit: false, isFormerOwner: false, isReadOnly: true } })} onUpdate={jest.fn()} assignableUsers={owners} />);
    expect(screen.queryByRole("button", { name: "Request transfer" })).not.toBeInTheDocument();
  });

  it("asks for the pending requests of this lead only and shows that one is waiting instead of the button", async () => {
    mockOwnership.list.mockResolvedValue([makeRequest()]);
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    expect(await screen.findByText(/Transfer to Tara Target is waiting for approval/)).toBeInTheDocument();
    expect(mockOwnership.list).toHaveBeenCalledWith(expect.objectContaining({ leadId: "l1" }));
    expect(screen.queryByRole("button", { name: "Request transfer" })).not.toBeInTheDocument();
  });

  it("the dialog lists eligible people except the current owner, and requires a person and a reason", async () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    fireEvent.click(await screen.findByRole("button", { name: "Request transfer" }));
    const dialog = dialogOf();
    const options = within(within(dialog).getByLabelText(/Proposed new owner/)).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Select a person", "Tara Target", "Tina Third"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(within(dialog).getByText("Choose who should receive this lead")).toBeInTheDocument();
    expect(within(dialog).getByText("A reason is required")).toBeInTheDocument();
    expect(mockOwnership.createRequest).not.toHaveBeenCalled();
  });

  it("creates the request, closes, tells the person, and reloads the lead and the request lists", async () => {
    mockOwnership.createRequest.mockResolvedValue(makeRequest());
    const onUpdate = jest.fn();
    const lead = makeLead();
    const { client } = renderWithQuery(<LeadInfoPanel lead={lead} onUpdate={onUpdate} assignableUsers={owners} />);
    const invalidate = jest.spyOn(client, "invalidateQueries");
    fireEvent.click(await screen.findByRole("button", { name: "Request transfer" }));
    const dialog = dialogOf();
    fireEvent.change(within(dialog).getByLabelText(/Proposed new owner/), { target: { value: "u2" } });
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "  Moving accounts  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(mockOwnership.createRequest).toHaveBeenCalledWith("l1", { newOwnerId: "u2", reason: "Moving accounts" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Transfer request sent for approval.")).toBeInTheDocument();
    expect(invalidate.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey))).toContain(JSON.stringify(["sales-crm", "ownership-requests", "u1"]));
  });

  it("no eligible approver: the server's clear 400 is shown and nothing else happens", async () => {
    mockOwnership.createRequest.mockRejectedValueOnce(serverError(400, "No eligible approver was found for the Sales department", "SALES_CRM_NO_ELIGIBLE_APPROVER"));
    const onUpdate = jest.fn();
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={onUpdate} assignableUsers={owners} />);
    fireEvent.click(await screen.findByRole("button", { name: "Request transfer" }));
    fireEvent.change(screen.getByLabelText(/Proposed new owner/), { target: { value: "u2" } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No eligible approver was found");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ["400 the proposed owner is not eligible", serverError(400, "New owner must be an active user with Sales CRM access to view and update leads", "SALES_CRM_OWNER_NOT_ELIGIBLE"), false],
    ["403 not the current owner", serverError(403, "Only the current owner can request an ownership transfer"), false],
    ["404 the lead is no longer visible", serverError(404, "Lead not found"), true],
    ["409 a request is already pending", serverError(409, "A pending ownership transfer already exists for this lead", "SALES_CRM_OWNERSHIP_REQUEST_PENDING"), true],
    ["409 the owner changed", serverError(409, "The lead owner changed. Reload the lead and try again.", "SALES_CRM_OWNERSHIP_STALE"), true],
  ])("%s: shows the reason; a 404 or 409 also reloads the lead", async (_name, failure, reloads) => {
    mockOwnership.createRequest.mockRejectedValueOnce(failure);
    const onUpdate = jest.fn();
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={onUpdate} assignableUsers={owners} />);
    fireEvent.click(await screen.findByRole("button", { name: "Request transfer" }));
    fireEvent.change(screen.getByLabelText(/Proposed new owner/), { target: { value: "u2" } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    if (reloads) await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    else expect(onUpdate).not.toHaveBeenCalled();
  });

  it("explains when nobody else is eligible", async () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={[{ id: "u1", name: "Omar Owner" }]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Request transfer" }));
    expect(screen.getByText("No one else is eligible to own leads right now.")).toBeInTheDocument();
  });

  it("Escape closes the dialog, focus returns to Request transfer, and a different person starts with no dialog", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    const opener = await screen.findByRole("button", { name: "Request transfer" });
    await user.click(opener);
    expect(dialogOf().contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    await user.click(opener);
    await user.type(screen.getByLabelText(/Reason/), "half-written");
    mockUserId = "u9";
    rerenderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("half-written")).not.toBeInTheDocument();
  });

  it("losing leads.reassign while the dialog is open closes it (mid-session revocation)", async () => {
    const { rerenderWithQuery } = renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    fireEvent.click(await screen.findByRole("button", { name: "Request transfer" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockActions = ["leads.view", "leads.update"];
    rerenderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
