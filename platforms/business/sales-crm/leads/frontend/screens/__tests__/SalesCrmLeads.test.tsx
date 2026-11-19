import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmLeads from "../SalesCrmLeads";
import { ADMIN_ACTIONS, OWNER_ACTIONS, api, makeRequest, ownershipApi, serverError } from "../../__tests__/test-utils";

const mockApi = api();
const mockOwnership = ownershipApi();
let mockActions: string[] = OWNER_ACTIONS;
let mockUserId = "u1";
let mockParams = new URLSearchParams();
const mockRouter = { push: jest.fn(), replace: jest.fn() };

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmOwnershipApi: new Proxy({}, { get: (_t, key: string) => (mockOwnership as any)[key] }),
  salesCrmFollowupsApi: { list: jest.fn(async () => []) },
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
  useSearchParams: () => mockParams,
}));

const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: `l${n}`, ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, company: `Company ${n}`, poc: `Contact ${n}`,
  email: `c${n}@x.test`, phone: `+9190000000${String(n).padStart(2, "0")}`, leadStage: n % 2 ? "Cold" : "Level 3",
  leadSource: "Referral", priority: "Medium", createdAt: "2026-11-01T10:00:00Z", lastActivityDate: "2026-11-02T10:00:00Z",
  access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false }, ...over,
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = () => <QueryClientProvider client={client}><SalesCrmLeads /></QueryClientProvider>;
  const view = render(ui());
  return { ...view, client, rerenderScreen: () => view.rerender(ui()) };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = OWNER_ACTIONS;
  mockUserId = "u1";
  mockParams = new URLSearchParams();
  mockApi.getAll.mockResolvedValue([row(1), row(2), row(3)]);
  mockApi.getColumns.mockResolvedValue({ columns: [] });
  mockOwnership.list.mockResolvedValue([]);
});

describe("Leads screen: loading and states", () => {
  it("loads the visible leads, shows them with the KPI counts, and never touches sample data", async () => {
    mount();
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
    expect(screen.getByText("Company 3")).toBeInTheDocument();
    expect(screen.getByText("Total Leads").closest("div")!.parentElement).toHaveTextContent("3");
    expect(mockApi.getAll).toHaveBeenCalledWith(expect.objectContaining({ overdueOnly: false }));
  });

  it("shows page 1 while later pages are still loading, with the progress", async () => {
    let finish: (rows: unknown[]) => void = () => undefined;
    mockApi.getAll.mockImplementation((options: any) => new Promise((resolve) => {
      options.onPage?.([row(1), row(2)], 2, 5);
      finish = resolve as (rows: unknown[]) => void;
    }));
    mount();
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading more leads… 2 of 5");
    finish([row(1), row(2), row(3), row(4), row(5)]);
    expect(await screen.findByText("Company 5")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/Loading more leads/)).not.toBeInTheDocument());
  });

  it("shows the forbidden panel and makes no request without leads.view", () => {
    mockActions = ["crm.workspace.open"];
    mount();
    expect(screen.getByRole("alert")).toHaveTextContent("You don't have access to Leads");
    expect(mockApi.getAll).not.toHaveBeenCalled();
  });

  it("a 403 from the server shows the forbidden panel, a server failure shows an error with Retry", async () => {
    mockApi.getAll.mockRejectedValueOnce(serverError(403, "Sales CRM access is required", "SALES_CRM_ACCESS_DENIED"));
    const first = mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Sales CRM access is required");
    first.unmount();

    mockApi.getAll.mockRejectedValueOnce(serverError(500, "boom")).mockResolvedValueOnce([row(1)]);
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
  });

  it("keeps the empty guidance without duplicating the Topbar create actions", async () => {
    mockApi.getAll.mockResolvedValue([]);
    mount();
    expect(await screen.findByText(/No leads yet\. Use Add Lead/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Lead" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add LinkedIn Lead" })).not.toBeInTheDocument();
  });

  it("hides Add Lead without leads.create and refuses the add form it is asked for", async () => {
    mockActions = ["leads.view"];
    mount();
    await screen.findByText("Company 1");
    expect(screen.queryByRole("button", { name: "Add Lead" })).not.toBeInTheDocument();
    mockParams = new URLSearchParams("action=add");
    mount();
    expect(await screen.findByText("You can't create leads")).toBeInTheDocument();
  });

  it("clicking a KPI card filters the list to it", async () => {
    mount();
    await screen.findByText("Company 1");
    fireEvent.click(screen.getByRole("button", { name: /Qualified Leads/ }));
    expect(mockRouter.replace).toHaveBeenCalledWith("/sales-crm/leads?kpi=qualified");
  });

  it("offers selection and bulk actions only with leads.bulk", async () => {
    mount();
    await screen.findByText("Company 1");
    expect(screen.queryByTitle("Select all")).not.toBeInTheDocument();
    mockActions = ADMIN_ACTIONS;
    mount();
    const list = await screen.findAllByTitle("Select all");
    expect(list.length).toBeGreaterThan(0);
  });
});

describe("Leads screen: one person's data never reaches the next (account switch)", () => {
  it("asks again for the new person and shows only their leads", async () => {
    mockApi.getAll.mockImplementation(async () => (mockUserId === "u1" ? [row(1, { company: "Alpha Corp" })] : [row(2, { company: "Beta Corp", ownerId: "u2" })]));
    const view = mount();
    expect(await screen.findByText("Alpha Corp")).toBeInTheDocument();
    mockUserId = "u2";
    view.rerenderScreen();
    expect(await screen.findByText("Beta Corp")).toBeInTheDocument();
    expect(screen.queryByText("Alpha Corp")).not.toBeInTheDocument();
    expect(mockApi.getAll).toHaveBeenCalledTimes(2);
  });

  it("drops a selection made by the previous person", async () => {
    mockActions = ADMIN_ACTIONS;
    const view = mount();
    await screen.findByText("Company 1");
    fireEvent.click(screen.getAllByTitle(/Select Company 1/)[0]);
    expect(screen.getByText("1 Selected")).toBeInTheDocument();
    mockUserId = "u2";
    view.rerenderScreen();
    await waitFor(() => expect(screen.queryByText("1 Selected")).not.toBeInTheDocument());
  });
});

describe("Leads screen: a lead opened by its address", () => {
  beforeEach(() => { mockParams = new URLSearchParams("leadId=l9"); });

  it("a lead that does not exist or is hidden is the same not-found panel", async () => {
    mockApi.getOne.mockRejectedValueOnce(serverError(404, "Lead not found"));
    mount();
    expect(await screen.findByText("Lead not found")).toBeInTheDocument();
    expect(screen.getByText("This lead doesn't exist or you can't see it.")).toBeInTheDocument();
  });

  it("a forbidden lead shows the forbidden panel with a way back", async () => {
    mockApi.getOne.mockRejectedValueOnce(serverError(403, "You do not have permission to view this lead"));
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("permission to view this lead");
    fireEvent.click(screen.getByRole("button", { name: "Back to leads" }));
    expect(mockRouter.push).toHaveBeenCalled();
  });

  it("shows the lead the server returned", async () => {
    mockApi.getOne.mockResolvedValueOnce(row(9, { company: "Nine Corp", activities: [], followups: [], notes: [], requirements: [], deals: [] }));
    mount();
    expect(await screen.findByText("Nine Corp")).toBeInTheDocument();
  });
});

describe("Leads screen: the ownership approval pipeline (WP-11b)", () => {
  it("is mounted above the figures and list, and asks the server for the requests this person may see", async () => {
    mockOwnership.list.mockResolvedValue([makeRequest()]);
    mount();
    await screen.findByText("Company 1");
    expect(await screen.findByText("1 pending")).toBeInTheDocument();
    const pipeline = screen.getByRole("region", { name: "Ownership approval pipeline" });
    const totalLeads = screen.getByText("Total Leads");
    expect(pipeline.compareDocumentPosition(totalLeads) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mockOwnership.list).toHaveBeenCalled();
  });

  it("opens the lead a request is about", async () => {
    mockOwnership.list.mockResolvedValue([makeRequest()]);
    mount();
    await screen.findByText("Company 1");
    fireEvent.click(await screen.findByRole("button", { name: /Ownership Approval Pipeline/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Acme Corp" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/sales-crm/leads?leadId=l1");
  });

  it("is not shown, and asks for nothing, to someone who cannot view leads", () => {
    mockActions = ["crm.workspace.open"];
    mount();
    expect(screen.queryByRole("region", { name: "Ownership approval pipeline" })).not.toBeInTheDocument();
    expect(mockOwnership.list).not.toHaveBeenCalled();
  });
});
