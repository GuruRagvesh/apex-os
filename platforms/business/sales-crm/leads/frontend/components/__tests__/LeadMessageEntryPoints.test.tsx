import { fireEvent, screen, waitFor } from "@testing-library/react";
import LeadList from "../LeadList";
import LeadInfoPanel from "../LeadInfoPanel";
import { OWNER_ACTIONS, api, makeLead, renderWithQuery as render } from "../../__tests__/test-utils";

// The lead list's Email, Call and Message record an activity (owner, 17 Dec 2026). The lead panel keeps its own "Message (logged only)",
// shown only with leads.activity.create.
const mockApi = api();
const mockComms = {
  context: jest.fn(async () => ({ mode: "LOG_ONLY", statusLabel: "Logged only — not sent", canDispatch: true, channels: [], destinations: { email: [] }, teamsRecipientsAllowed: true })),
  templates: jest.fn(async () => ({ templates: [] })),
  preview: jest.fn(),
  dispatch: jest.fn(),
  history: jest.fn(async () => ({ items: [], nextCursor: null })),
  detail: jest.fn(),
};
let mockActions: string[] = OWNER_ACTIONS;
let mockSearch = "";
const mockQuickAdd = jest.fn();
jest.mock("@apex/sales-crm-shared/api", () => ({
  ...jest.requireActual("@apex/sales-crm-shared/api"),
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmCommunicationsApi: new Proxy({}, { get: (_t, key: string) => (mockComms as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions }, userId: "u1" }),
}));
jest.mock("@apex/shared-auth", () => ({ api: {}, unwrap: (v: unknown) => v }));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Omar Owner", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mockSearch) }));

beforeEach(() => { jest.clearAllMocks(); mockActions = OWNER_ACTIONS; mockSearch = ""; });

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
      onQuickAddActivity={mockQuickAdd}
    />,
  );

describe("LeadList: the row menu's activity actions", () => {
  it.each([["Email", "email"], ["Call", "call"], ["Message", "message"], ["Add Activity", undefined]])("%s opens Add Activity on the lead with its type", (name, shortcut) => {
    renderList();
    fireEvent.click(screen.getByTitle("Actions"));
    fireEvent.click(screen.getByRole("button", { name }));
    expect(mockQuickAdd).toHaveBeenCalledWith("l1", shortcut);
    expect(screen.queryByRole("group", { name: "Lead actions" })).not.toBeInTheDocument();
  });

  it("has no Log Call: Call records the call", () => {
    renderList();
    fireEvent.click(screen.getByTitle("Actions"));
    expect(screen.queryByRole("button", { name: "Log Call" })).not.toBeInTheDocument();
  });

  it("follows the Add Activity access of the lead", () => {
    renderList(makeLead({ access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true, canAddActivity: false } as any }));
    fireEvent.click(screen.getByTitle("Actions"));
    for (const name of ["Email", "Call", "Message", "Add Activity"]) expect(screen.getByRole("button", { name })).toBeDisabled();
  });
});

describe("LeadInfoPanel: the type asked for in the address", () => {
  it.each([["email", "Email"], ["call", "Call"], ["message", "SMS / WhatsApp"], ["nonsense", "Call"]])("type=%s opens Add Activity on %s", (type, chosen) => {
    mockSearch = `action=add-activity&type=${type}`;
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Activity" })).toBeInTheDocument();
    expect(document.getElementById("activityType")).toHaveTextContent(chosen);
  });

  it("Add Activity opened afterwards starts at its normal first type", () => {
    mockSearch = "action=add-activity&type=email";
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    fireEvent.click(screen.getByRole("button", { name: /Add Activity/ }));
    expect(document.getElementById("activityType")).toHaveTextContent("Call");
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

  it("Call is a direct tel: link and Email opens the compose chooser (Gmail, Outlook, default app)", () => {
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByRole("link", { name: /Call/ })).toHaveAttribute("href", "tel:+919000000001");
    fireEvent.click(screen.getByRole("button", { name: /^Email$/ }));
    expect(screen.getByRole("link", { name: /Default email application/ }).getAttribute("href")).toMatch(/^mailto:asha(@|%40)acme\.test$/);
  });
});
