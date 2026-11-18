import { fireEvent, screen, waitFor } from "@testing-library/react";
import LeadList from "../LeadList";
import LeadInfoPanel from "../LeadInfoPanel";
import { OWNER_ACTIONS, api, makeLead, ownershipApi, renderWithQuery as render } from "../../__tests__/test-utils";

// WP-19 entry points: one "Message" action in the lead list and one in the lead panel, shown only with
// leads.activity.create; the existing call and activity actions keep working.
const mockApi = api();
const mockOwnership = ownershipApi();
const mockComms = {
  context: jest.fn(async () => ({ mode: "LOG_ONLY", statusLabel: "Logged only — not sent", canDispatch: true, channels: [], destinations: { email: [] }, teamsRecipientsAllowed: true })),
  templates: jest.fn(async () => ({ templates: [] })),
  preview: jest.fn(),
  dispatch: jest.fn(),
  history: jest.fn(async () => ({ items: [], nextCursor: null })),
  detail: jest.fn(),
};
let mockActions: string[] = OWNER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  ...jest.requireActual("@apex/sales-crm-shared/api"),
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmOwnershipApi: new Proxy({}, { get: (_t, key: string) => (mockOwnership as any)[key] }),
  salesCrmCommunicationsApi: new Proxy({}, { get: (_t, key: string) => (mockComms as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions }, userId: "u1" }),
}));
jest.mock("@apex/shared-auth", () => ({ api: {}, unwrap: (v: unknown) => v }));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Omar Owner", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

beforeEach(() => { jest.clearAllMocks(); mockActions = OWNER_ACTIONS; });

const renderList = (lead = makeLead()) =>
  render(
    <LeadList
      leads={[lead]}
      columns={[{ id: "company", label: "Company", visible: true }, { id: "action", label: "Action", visible: true }]}
      onSelectLead={jest.fn()}
      onUpdateLead={jest.fn()}
      canBulkManage={false}
      selectedIds={[]}
      onToggleSelect={jest.fn()}
      onToggleSelectAll={jest.fn()}
      onQuickAddActivity={jest.fn()}
    />,
  );

describe("LeadList: Message action", () => {
  it("appears with leads.activity.create and opens the log-only composer", async () => {
    renderList();
    fireEvent.click(screen.getByTitle("Actions"));
    fireEvent.click(screen.getByRole("button", { name: "Message" }));
    expect(await screen.findByRole("dialog", { name: "Message Acme Corp" })).toBeInTheDocument();
    expect(mockComms.context).toHaveBeenCalledWith("l1", undefined, expect.any(AbortSignal));
    // The existing actions are still there.
    fireEvent.click(screen.getByTitle("Actions"));
    expect(screen.getByRole("button", { name: "Log Call" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Email" })).toBeInTheDocument();
  });

  it("is absent without leads.activity.create", () => {
    mockActions = ["leads.view"];
    renderList();
    fireEvent.click(screen.getByTitle("Actions"));
    expect(screen.queryByRole("button", { name: "Message" })).not.toBeInTheDocument();
  });

  it("is disabled with a reason on a lead the person cannot write (the server stays the authority)", () => {
    renderList(makeLead({ access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true } }));
    fireEvent.click(screen.getByTitle("Actions"));
    expect(screen.getByRole("button", { name: "Message" })).toBeDisabled();
  });
});

describe("LeadInfoPanel: Message action and history", () => {
  it("offers Message (logged only) in the More menu and shows the message history section", async () => {
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByText("Messages (logged only — not sent)")).toBeInTheDocument();
    await waitFor(() => expect(mockComms.history).toHaveBeenCalledWith("l1", { limit: 20 }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    fireEvent.click(screen.getByRole("button", { name: /Message \(logged only\)/ }));
    expect(await screen.findByRole("dialog", { name: "Message Acme Corp" })).toBeInTheDocument();
  });

  it("has no Message action without leads.activity.create", () => {
    mockActions = ["leads.view", "leads.update"];
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.queryByRole("button", { name: /Message \(logged only\)/ })).not.toBeInTheDocument();
    // The existing Log Call stays tied to its own rule (it needs the same action, so it is hidden too).
    expect(screen.queryByRole("button", { name: /Log Call/ })).not.toBeInTheDocument();
  });

  it("existing phone and email links outside the composer are unchanged", () => {
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByRole("link", { name: /Phone/ })).toHaveAttribute("href", "tel:+919000000001");
    expect(screen.getByRole("link", { name: /Email/ })).toHaveAttribute("href", "mailto:asha@acme.test");
  });
});
