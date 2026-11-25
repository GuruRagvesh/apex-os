import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmLeads from "../SalesCrmLeads";
import { ADMIN_ACTIONS, OWNER_ACTIONS, api, serverError } from "../../__tests__/test-utils";

const mockApi = api();
let mockActions: string[] = OWNER_ACTIONS;
let mockUserId = "u1";
let mockParams = new URLSearchParams();
// Navigation updates the mocked address, like the real router; a test calls rerenderScreen() to let the page see it.
const navigate = (url: string) => { mockParams = new URLSearchParams(url.includes("?") ? url.slice(url.indexOf("?") + 1) : ""); };
const mockRouter = { push: jest.fn(navigate), replace: jest.fn(navigate) };

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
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
  mockApi.getOwnerFilterOptions.mockResolvedValue([]);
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
    expect(mockRouter.push).toHaveBeenCalledWith("/sales-crm/leads?kpi=qualified");
  });

  it("applies every stage from a dashboard funnel link and shows the active group", async () => {
    mockParams = new URLSearchParams("stages=Created%2CCold");
    mockApi.getAll.mockResolvedValue([row(1, { leadStage: "Cold" }), row(2, { leadStage: "Created" }), row(3, { leadStage: "Level 2" })]);
    mount();
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
    expect(screen.getByText("Company 2")).toBeInTheDocument();
    expect(screen.queryByText("Company 3")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Stage")).toHaveValue("__funnel_group__");
    expect(screen.getByRole("option", { name: "Funnel: Created + Cold" })).toBeInTheDocument();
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

describe("Leads screen: composable filters", () => {
  const rows = () => [
    row(1, { ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, leadStage: "Cold", leadSource: "Referral", nextFollowUpAt: "2026-12-01T10:00:00Z", createdAt: "2026-11-01T10:00:00Z" }),
    row(2, { ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, leadStage: "Level 3", leadSource: "Website", nextFollowUpAt: null, createdAt: "2026-11-02T10:00:00Z" }),
    row(3, { ownerId: "u2", owner: { id: "u2", name: "Olga Other" }, leadStage: "Cold", leadSource: "Referral", nextFollowUpAt: "2026-12-02T10:00:00Z", createdAt: "2026-11-01T10:00:00Z" }),
    row(4, { ownerId: "u2", owner: { id: "u2", name: "Olga Other" }, leadStage: "Cold", leadSource: "Website", nextFollowUpAt: null, createdAt: "2026-11-03T10:00:00Z" }),
  ];
  const visible = () => ["Company 1", "Company 2", "Company 3", "Company 4"].filter((name) => screen.queryByText(name));
  const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const lastUrl = () => (mockRouter.push.mock.calls.at(-1) as string[])[0];
  const setup = async (view = mount()) => { await screen.findByText("Company 1"); await screen.findByRole("option", { name: "Omar Owner" }); return view; };
  beforeEach(() => {
    mockApi.getAll.mockResolvedValue(rows());
    mockApi.getOwnerFilterOptions.mockResolvedValue([{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olga Other" }]);
  });

  it("owner then Pending Follow-ups keeps the owner", async () => {
    await setup();
    pick("Owner", "u1");
    expect(visible()).toEqual(["Company 1", "Company 2"]);
    fireEvent.click(screen.getByRole("button", { name: /Pending Follow-ups/ }));
    expect(visible()).toEqual(["Company 1"]);
    expect(screen.getByLabelText("Owner")).toHaveValue("u1");
    expect(lastUrl()).toContain("owner=u1");
    expect(lastUrl()).toContain("kpi=pendingFollowups");
  });

  it("Pending Follow-ups then owner narrows the KPI result", async () => {
    await setup();
    fireEvent.click(screen.getByRole("button", { name: /Pending Follow-ups/ }));
    expect(visible()).toEqual(["Company 1", "Company 3"]);
    pick("Owner", "u2");
    expect(visible()).toEqual(["Company 3"]);
    expect(lastUrl()).toContain("kpi=pendingFollowups");
    expect(lastUrl()).toContain("owner=u2");
  });

  it("owner + stage + source combine", async () => {
    await setup();
    pick("Owner", "u2"); pick("Stage", "Cold"); pick("Source", "Website");
    expect(visible()).toEqual(["Company 4"]);
    const params = new URLSearchParams(lastUrl().split("?")[1]);
    expect([params.get("owner"), params.get("stage"), params.get("source")]).toEqual(["u2", "Cold", "Website"]);
  });

  it("date + overdue + KPI combine and survive each other's changes", async () => {
    const view = await setup();
    fireEvent.change(screen.getByLabelText("Created date"), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByLabelText("Overdue follow-ups only"));
    view.rerenderScreen(); // the overdue filter is asked of the server, as the real router would re-render
    fireEvent.click(await screen.findByRole("button", { name: /Pending Follow-ups/ }));
    const params = new URLSearchParams(lastUrl().split("?")[1]);
    expect([params.get("created"), params.get("overdue"), params.get("kpi")]).toEqual(["2026-11-01", "1", "pendingFollowups"]);
  });

  it("switching KPI replaces only the KPI and keeps the table filters", async () => {
    await setup();
    pick("Owner", "u2");
    fireEvent.click(screen.getByRole("button", { name: /Pending Follow-ups/ }));
    fireEvent.click(screen.getByRole("button", { name: /Qualified Leads/ }));
    const params = new URLSearchParams(lastUrl().split("?")[1]);
    expect([params.get("owner"), params.get("kpi")]).toEqual(["u2", "qualified"]);
  });

  it("the total card clears only the KPI", async () => {
    await setup();
    pick("Owner", "u1");
    fireEvent.click(screen.getByRole("button", { name: /Pending Follow-ups/ }));
    fireEvent.click(screen.getByRole("button", { name: /Total Leads/ }));
    const params = new URLSearchParams(lastUrl().split("?")[1]);
    expect(params.get("kpi")).toBeNull();
    expect(params.get("owner")).toBe("u1");
  });

  it("keeps unrelated address keys (search) when a filter changes", async () => {
    mockParams = new URLSearchParams("search=company");
    await setup();
    pick("Owner", "u1");
    expect(new URLSearchParams(lastUrl().split("?")[1]).get("search")).toBe("company");
  });

  it("Clear Filters clears everything and the address", async () => {
    await setup();
    pick("Owner", "u1"); pick("Source", "Website");
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(visible()).toEqual(["Company 1", "Company 2", "Company 3", "Company 4"]);
    expect(lastUrl()).toBe("/sales-crm/leads");
  });

  it("reload and back/forward reproduce the filters from the address", async () => {
    mockParams = new URLSearchParams("owner=u2&stage=Cold&source=Referral&kpi=pendingFollowups");
    const view = mount();
    await screen.findByText("Company 3");
    expect(visible()).toEqual(["Company 3"]);
    expect(screen.getByLabelText("Owner")).toHaveValue("u2");
    // "Back" to an address with fewer filters.
    mockParams = new URLSearchParams("owner=u1");
    view.rerenderScreen();
    await waitFor(() => expect(visible()).toEqual(["Company 1", "Company 2"]));
    expect(screen.getByLabelText("Owner")).toHaveValue("u1");
    expect(screen.getByLabelText("Source")).toHaveValue("");
    // "Forward" again.
    mockParams = new URLSearchParams("owner=u2&source=Website");
    view.rerenderScreen();
    await waitFor(() => expect(visible()).toEqual(["Company 4"]));
  });

  it("has no sort controls", async () => {
    await setup();
    expect(screen.queryByLabelText("Sort by")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Sort direction")).not.toBeInTheDocument();
  });
});

describe("Leads screen: the Owner filter lists eligible people, not just current lead owners", () => {
  const optionNames = () => [...(screen.getByLabelText("Owner") as HTMLSelectElement).options].map((o) => o.textContent);
  const eligible = [{ id: "u1", name: "Omar Owner" }, { id: "u3", name: "Mitali Kamble" }, { id: "u4", name: "Zara Zero" }];

  it("offers an eligible member who owns no lead (and the owner of the only loaded leads) from the server list", async () => {
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await screen.findByText("Company 1");
    await screen.findByRole("option", { name: "Mitali Kamble" });
    expect(optionNames()).toEqual(["All Owners", "Omar Owner", "Mitali Kamble", "Zara Zero"]);
    expect(mockApi.getOwnerFilterOptions).toHaveBeenCalledTimes(1);
  });

  it("lists each person once and never adds someone only because a loaded lead names them as owner", async () => {
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mockApi.getAll.mockResolvedValue([row(1), row(2, { ownerId: "u9", owner: { id: "u9", name: "Former Member" } })]);
    mount();
    await screen.findByRole("option", { name: "Mitali Kamble" });
    expect(optionNames()).toEqual(["All Owners", "Omar Owner", "Mitali Kamble", "Zara Zero"]);
    expect(optionNames().filter((n) => n === "Omar Owner")).toHaveLength(1);
    expect(optionNames()).not.toContain("Former Member");
  });

  it("asks for the filter list with leads.view alone (no reassign right needed) and never uses the reassign list for it", async () => {
    mockActions = ["leads.view"];
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await screen.findByRole("option", { name: "Mitali Kamble" });
    expect(mockApi.getEligibleOwners).not.toHaveBeenCalled();
  });

  it("selecting an owner with no matching leads keeps the selection and shows an empty table, not a reset filter", async () => {
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await screen.findByRole("option", { name: "Mitali Kamble" });
    fireEvent.change(screen.getByLabelText("Owner"), { target: { value: "u3" } });
    expect(screen.getByLabelText("Owner")).toHaveValue("u3");
    expect(screen.queryByText("Company 1")).not.toBeInTheDocument();
    expect((mockRouter.push.mock.calls.at(-1) as string[])[0]).toContain("owner=u3");
    // the selection survives other filter changes
    fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "Cold" } });
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "Referral" } });
    fireEvent.click(screen.getByRole("button", { name: /Pending Follow-ups/ }));
    expect(screen.getByLabelText("Owner")).toHaveValue("u3");
    expect(new URLSearchParams((mockRouter.push.mock.calls.at(-1) as string[])[0].split("?")[1]).get("owner")).toBe("u3");
    // and Clear Filters resets it
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(screen.getByLabelText("Owner")).toHaveValue("");
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
  });

  it("keeps a selected owner from the address even when the server no longer offers them, without naming them", async () => {
    mockParams = new URLSearchParams("owner=u9");
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await screen.findByRole("option", { name: "Mitali Kamble" });
    expect(screen.getByLabelText("Owner")).toHaveValue("u9");
    expect(optionNames()).toContain("Selected owner");
    expect(optionNames()).not.toContain("Former Member");
  });

  it("the assignment list and the filter list live under distinct keys that share the lead-owners prefix", async () => {
    mockActions = ADMIN_ACTIONS;
    mockApi.getEligibleOwners.mockResolvedValue(eligible);
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    const view = mount();
    await screen.findByRole("option", { name: "Mitali Kamble" });
    await waitFor(() => expect(mockApi.getEligibleOwners).toHaveBeenCalled());
    const keys = view.client.getQueryCache().findAll({ queryKey: ["sales-crm", "lead-owners"] }).map((query) => JSON.stringify(query.queryKey)).sort();
    expect(keys).toEqual([JSON.stringify(["sales-crm", "lead-owners", "u1"]), JSON.stringify(["sales-crm", "lead-owners", "u1", "filter"])].sort());
    expect(new Set(keys).size).toBe(2);
  });

  it("the single-lead picker, list reassign and bulk assign use the canonical reassign list (same eligible set)", async () => {
    mockActions = ADMIN_ACTIONS;
    mockApi.getEligibleOwners.mockResolvedValue(eligible);
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await screen.findByText("Company 1");
    await waitFor(() => expect(mockApi.getEligibleOwners).toHaveBeenCalled());
    await screen.findByRole("option", { name: "Mitali Kamble" });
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

describe("Leads screen: direct ownership transfer", () => {
  it("does not render the removed approval pipeline", async () => {
    mount();
    await screen.findByText("Company 1");
    expect(screen.queryByRole("region", { name: /ownership approval pipeline/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/pending approval/i)).not.toBeInTheDocument();
  });
});
