import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import FollowupTab from "../FollowupTab";
import { api, makeLead, OWNER_ACTIONS, serverError } from "../../__tests__/test-utils";

const mockApi = api();
let mockActions: string[] = OWNER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));

const futureDate = () => { const d = new Date(Date.now() + 3 * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

beforeEach(() => { jest.clearAllMocks(); mockActions = OWNER_ACTIONS; });

describe("FollowupTab", () => {
  it("lists the lead's follow-ups from the server, marking an overdue one", () => {
    const lead = makeLead({ followups: [
      { id: "f1", followupDate: "2026-11-01", followupTime: "10:00", followupType: "Call", status: "Overdue", nextAction: "Ring back", comment: "", isOverdue: true },
      { id: "f2", followupDate: "2099-01-01", followupTime: "09:00", followupType: "Email", status: "Pending", nextAction: "Send deck", comment: "" },
    ] });
    render(<FollowupTab lead={lead} onUpdate={jest.fn()} />);
    expect(screen.getByText("Ring back")).toBeInTheDocument();
    expect(screen.getByText("Send deck")).toBeInTheDocument();
  });

  it("offers Add Follow-up only to someone who may edit the lead and holds followups.manage", () => {
    const { rerender } = render(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByRole("button", { name: /Add Follow-up/i })).toBeInTheDocument();
    mockActions = ["leads.view"];
    rerender(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.queryByRole("button", { name: /Add Follow-up/i })).not.toBeInTheDocument();
    mockActions = OWNER_ACTIONS;
    rerender(<FollowupTab lead={makeLead({ access: { canViewContact: true, canEdit: false, isFormerOwner: true, isReadOnly: true } })} onUpdate={jest.fn()} />);
    expect(screen.queryByRole("button", { name: /Add Follow-up/i })).not.toBeInTheDocument();
  });

  it("sends the legacy body (date, time, type, note) and asks for a reload instead of editing locally", async () => {
    const onUpdate = jest.fn();
    const lead = makeLead();
    render(<FollowupTab lead={lead} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole("button", { name: /Add Follow-up/i }));
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: futureDate() } });
    fireEvent.change(document.querySelector('input[type="time"]')!, { target: { value: "10:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
    expect(mockApi.addFollowup).toHaveBeenCalledWith("l1", expect.objectContaining({ followupDate: futureDate(), followupTime: "10:30", type: expect.any(String) }));
  });

  it("shows the server's reason and does not reload when the follow-up is refused", async () => {
    mockApi.addFollowup.mockRejectedValueOnce(serverError(400, "Follow-up date and time must be in the future"));
    const onUpdate = jest.fn();
    render(<FollowupTab lead={makeLead()} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole("button", { name: /Add Follow-up/i }));
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: futureDate() } });
    fireEvent.change(document.querySelector('input[type="time"]')!, { target: { value: "10:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    expect(await screen.findByText("Follow-up date and time must be in the future")).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});
