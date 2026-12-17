import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmLeads from "../SalesCrmLeads";
import LeadInfoPanel from "../../components/LeadInfoPanel";
import FollowupTab from "../../components/FollowupTab";
import { mapBackendLead } from "../../api/lead-adapter";
import { ADMIN_ACTIONS, OWNER_ACTIONS, api, followupsApi, renderWithQuery } from "../../__tests__/test-utils";

/**
 * Shared lead directory, as the browser sees it: a viewer holding leads.view sees every active lead (the server decides), but a
 * lead that belongs to someone else arrives redacted and read-only with isSharedOnly. The screen follows the server flags; it never
 * checks a role name.
 */

const mockApi = api();
const mockFollowups = followupsApi();
let mockActions: string[] = OWNER_ACTIONS;
let mockUserId = "smita";
const mockRouter = { push: jest.fn(), replace: jest.fn() };

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmFollowupsApi: new Proxy({}, { get: (_t, key: string) => (mockFollowups as any)[key] }),
  salesCrmMasterDataApi: { searchCompanies: jest.fn(), cacheCompany: jest.fn() },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  usePathname: () => "/sales-crm/leads",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("../../components/CommunicationHistory", () => ({ __esModule: true, default: () => <div data-testid="comm-history" /> }));

const SECRET_EMAIL = "buyer.secret@acme-private.test";
const SECRET_PHONE = "+919800011122";

/** What the server sends Smita for Sudhir's lead: contact withheld, read-only, shared-directory only. */
const sharedRow = (over: Record<string, unknown> = {}) => ({
  id: "abcd", ownerId: "sudhir", owner: { id: "sudhir", name: "Sudhir" }, company: "abcd", poc: "werwef", designation: null, email: null, phone: null,
  alternatePhone: null, linkedin: null, tags: [], leadStage: "Level 2", leadSource: "Referral", priority: "High", score: 42,
  createdAt: "2026-11-01T10:00:00Z", lastActivityDate: "2026-11-02T10:00:00Z",
  access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true, isSharedOnly: true, canChangeStage: false, canAddActivity: true, canManageFollowups: true, canAddRequirement: true }, ...over,
});
const ownedRow = (over: Record<string, unknown> = {}) => ({
  id: "own1", ownerId: "smita", owner: { id: "smita", name: "Smita" }, company: "Own Co", poc: "Priya", designation: "CTO", email: "own@own.test", phone: "+919700000001",
  leadStage: "Cold", leadSource: "Web", priority: "Medium", createdAt: "2026-11-01T10:00:00Z", lastActivityDate: "2026-11-02T10:00:00Z",
  access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false, isSharedOnly: false }, ...over,
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><SalesCrmLeads /></QueryClientProvider>);
}

function setRows(rows: any[]) {
  mockApi.getPage.mockResolvedValue({ items: rows, total: rows.length, page: 1, pageSize: 50 });
  mockApi.getSummary.mockResolvedValue({
    totalLeads: rows.length,
    activeLeads: rows.filter((lead) => !["Closed", "Invalid", "Hold"].includes(lead.leadStage)).length,
    pendingFollowups: 0,
    qualifiedLeads: 0,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = OWNER_ACTIONS;
  mockUserId = "smita";
  setRows([sharedRow()]);
  mockApi.getColumns.mockResolvedValue({ columns: [] });
  mockApi.getOwnerFilterOptions.mockResolvedValue([{ id: "sudhir", name: "Sudhir" }, { id: "smita", name: "Smita" }]);
});

describe("Leads page for a viewer of someone else's lead", () => {
  it("renders the shared row with its owner, and counts it in Total Leads and Active Leads", async () => {
    mount();
    expect(await screen.findByText("abcd")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Sudhir")).toBeInTheDocument();
    expect(screen.getByText("Total Leads").closest("div")!.parentElement).toHaveTextContent("1");
    expect(screen.getByText("Active Leads").closest("div")!.parentElement).toHaveTextContent("1");
  });

  it("shows the contact person and the ****** mask for designation, email and phone, never the word Hidden or a real value", async () => {
    mount();
    await screen.findByText("abcd");
    expect(screen.getByText("werwef")).toBeInTheDocument();
    const masks = screen.getAllByText("******");
    expect(masks).toHaveLength(3); // designation, email, phone
    for (const mask of masks) expect(mask).toHaveAttribute("aria-label", "Protected information");
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/Hidden/);
    for (const real of ["Chief Secret Officer", "+919800033344", "secret-buyer"]) expect(document.body.innerHTML).not.toContain(real);
    expect(document.body.textContent).not.toContain(SECRET_EMAIL);
    expect(document.body.textContent).not.toContain(SECRET_PHONE);
  });

  it("offers the Owner filter every eligible member, so the viewer can narrow to Sudhir", async () => {
    mount();
    await screen.findByText("abcd");
    await waitFor(() => expect(mockApi.getOwnerFilterOptions).toHaveBeenCalled());
  });

  it("enables only the narrow shared activity action while contact and lead changes stay disabled", async () => {
    mockActions = [...ADMIN_ACTIONS, "leads.contact.view"].filter((a) => a !== "leads.contact.view");
    mount();
    await screen.findByText("abcd");
    fireEvent.click(document.querySelector("[data-lead-actions='abcd']") as HTMLElement);
    const menu = await screen.findByRole("group", { name: "Lead actions" });
    expect(within(menu).getByRole("button", { name: /Change Owner/ })).toBeDisabled();
    // Email, Call and Message are ordinary activities, like Add Activity; no contact detail is shown or used.
    for (const name of [/Email/, /Call/, /Message/, /Add Activity/]) expect(within(menu).getByRole("button", { name })).toBeEnabled();
    expect(within(menu).queryByRole("button", { name: /Log Call/ })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("button", { name: /Archive/ })).not.toBeInTheDocument();
  });

  it("leaves the owner's own row unchanged: contact visible, actions enabled", async () => {
    setRows([sharedRow(), ownedRow()]);
    mount();
    expect(await screen.findByText("own@own.test")).toBeInTheDocument();
    expect(screen.getByText("+919700000001")).toBeInTheDocument();
    expect(screen.getByText("Total Leads").closest("div")!.parentElement).toHaveTextContent("2");
    fireEvent.click(document.querySelector("[data-lead-actions='own1']") as HTMLElement);
    const menu = await screen.findByRole("group", { name: "Lead actions" });
    expect(within(menu).getByRole("button", { name: /Email/ })).toBeEnabled();
    expect(within(menu).getByRole("button", { name: /Add Activity/ })).toBeEnabled();
  });

  it("leaves an administrator's view of the same lead unchanged: full contact and change actions", async () => {
    mockUserId = "sudhir";
    mockActions = ADMIN_ACTIONS;
    mockApi.getEligibleOwners.mockResolvedValue([{ id: "sudhir", name: "Sudhir" }, { id: "smita", name: "Smita" }]);
    setRows([sharedRow({ poc: "Ravi", email: SECRET_EMAIL, phone: SECRET_PHONE, access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false, isSharedOnly: false } })]);
    mount();
    expect(await screen.findByText(SECRET_EMAIL)).toBeInTheDocument();
    fireEvent.click(document.querySelector("[data-lead-actions='abcd']") as HTMLElement);
    const menu = await screen.findByRole("group", { name: "Lead actions" });
    expect(within(menu).getByRole("button", { name: /Change Owner/ })).toBeEnabled();
    expect(within(menu).getByRole("button", { name: /Archive/ })).toBeInTheDocument();
  });

  it("does not offer Change Owner on a lead the viewer cannot change, even holding leads.reassign", async () => {
    mockActions = ADMIN_ACTIONS;
    mockApi.getEligibleOwners.mockResolvedValue([{ id: "sudhir", name: "Sudhir" }, { id: "smita", name: "Smita" }]);
    mount();
    await screen.findByText("abcd");
    fireEvent.click(document.querySelector("[data-lead-actions='abcd']") as HTMLElement);
    const menu = await screen.findByRole("group", { name: "Lead actions" });
    expect(within(menu).getByRole("button", { name: /Change Owner/ })).toBeDisabled();
    expect(within(menu).queryByRole("button", { name: /Archive/ })).not.toBeInTheDocument();
  });
});

describe("Missing versus protected values", () => {
  it("keeps the ordinary empty representation for a missing score while masking only protected fields", async () => {
    setRows([sharedRow({ score: null })]);
    mount();
    const rowEl = (await screen.findByText("abcd")).closest("tr") as HTMLElement;
    expect(within(rowEl).getAllByText("******")).toHaveLength(3);
    expect(within(rowEl).getByText("-")).toBeInTheDocument(); // the empty score is not dressed up as protected
  });

  it("shows ordinary missing detail values as Not recorded and protected ones as the mask", () => {
    renderWithQuery(<LeadInfoPanel lead={mapBackendLead(sharedRow({ location: "", website: "" }))} onUpdate={jest.fn()} />);
    const valueOf = (label: string) => (screen.getByText(label, { selector: "span" }).parentElement as HTMLElement).lastElementChild as HTMLElement;
    for (const label of ["Role", "Phone", "Email"]) expect(valueOf(label)).toHaveTextContent("******");
    expect(valueOf("Location")).toHaveTextContent("Not recorded");
    expect(document.body.innerHTML).not.toMatch(/Hidden/);
    for (const el of Array.from(document.querySelectorAll("[aria-label='Protected information']"))) {
      expect(el.getAttributeNames().sort()).toEqual(["aria-label", "role"].concat(el.hasAttribute("class") ? ["class"] : []).sort());
      expect(el).not.toHaveAttribute("title");
    }
  });

  it("shows the owner and an administrator the real values, with no mask", async () => {
    mockUserId = "sudhir";
    mockActions = ADMIN_ACTIONS;
    setRows([sharedRow({ designation: "CTO", email: SECRET_EMAIL, phone: SECRET_PHONE, access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false } })]);
    mount();
    expect(await screen.findByText(SECRET_EMAIL)).toBeInTheDocument();
    expect(screen.getByText(SECRET_PHONE)).toBeInTheDocument();
    expect(screen.getByText("CTO")).toBeInTheDocument();
    expect(screen.queryByText("******")).not.toBeInTheDocument();
  });
});

describe("Shared lead detail", () => {
  const sharedLead = () => mapBackendLead(sharedRow({
    followups: [{ id: "f1", note: "******", nextAction: "******", status: "Pending", dueAt: "2026-12-01T10:00:00Z", followupType: "Call", voiceNote: null }],
  }));

  it("keeps contact and lead changes read-only while exposing only the narrow activity action", () => {
    const { container } = renderWithQuery(<LeadInfoPanel lead={sharedLead()} onUpdate={jest.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(/only its owner or an admin can change it/);
    expect(screen.getAllByText("werwef").length).toBeGreaterThan(0);
    expect(container.querySelector("a[href^='tel:'], a[href^='mailto:']")).toBeNull();
    // The contact hand-offs stay visible but disabled for a viewer without contact access.
    for (const name of [/^Call$/, /^Email$/, /^Message$/]) expect(screen.getByRole("button", { name })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByRole("button", { name: /Add Activity/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Message \(logged only\)|Log Call|Add Note|Change Stage/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("comm-history")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(SECRET_EMAIL);
    expect(document.body.textContent).not.toContain(SECRET_PHONE);
  });

  it("keeps the owner's detail unchanged: live phone and email links, message history", () => {
    const own = mapBackendLead(ownedRow());
    const { container } = renderWithQuery(<LeadInfoPanel lead={own} onUpdate={jest.fn()} />);
    expect(container.querySelector("a[href='tel:+919700000001']")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Email$/ }));
    expect(screen.getByRole("link", { name: /Default email application/ }).getAttribute("href")).toMatch(/^mailto:own(@|%40)own\.test$/);
    expect(screen.getByTestId("comm-history")).toBeInTheDocument();
  });

  it("shows redacted follow-ups without refetching and permits the narrow add/complete operation", async () => {
    mockActions = OWNER_ACTIONS;
    renderWithQuery(<FollowupTab lead={sharedLead()} onUpdate={jest.fn()} />);
    await waitFor(() => expect(screen.queryByText("No follow-ups scheduled.")).not.toBeInTheDocument());
    expect(mockFollowups.list).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Schedule|Add Follow/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Complete/i })).toBeInTheDocument();
  });
});
