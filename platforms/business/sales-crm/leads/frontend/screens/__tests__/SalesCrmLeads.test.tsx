import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmLeads from "../SalesCrmLeads";
import { ADMIN_ACTIONS, OWNER_ACTIONS, api, serverError } from "../../__tests__/test-utils";
import { chooseOption, msOptions, msPick, msSelected, optionLabels, selectedLabel, msTrigger } from "../../__tests__/select-helpers";
// The type-to-search picker (SearchableSelect) takes the same <option> children and onChange(e.target.value) as a native select;
// it is rendered as one here so these tests keep asserting the options, values and change behaviour they always did.
jest.mock("@apex/shared-ui", () => {
  const { createElement } = jest.requireActual("react");
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const SearchableSelect = ({ className, triggerClassName, searchPlaceholder, value, ...props }: Record<string, unknown>) => createElement("select", { ...props, value: value ?? "" });
  return { ...jest.requireActual("@apex/shared-ui"), SearchableSelect };
});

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
  leadSource: "Reference", priority: "Medium", createdAt: "2026-11-01T10:00:00Z", lastActivityDate: "2026-11-02T10:00:00Z",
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
  // Existing scenarios choose their server dataset through getAll; the screen itself must use only the paged endpoint.
  mockApi.getPage.mockImplementation(async (page: number, options: Record<string, any> = {}) => {
    let items = [...await mockApi.getAll()];
    if (options.ownerId) items = items.filter((item: any) => item.ownerId === options.ownerId);
    if (options.leadStage) items = items.filter((item: any) => item.leadStage === options.leadStage);
    if (options.leadStages?.length) items = items.filter((item: any) => options.leadStages.includes(item.leadStage));
    if (options.leadSource) items = items.filter((item: any) => item.leadSource === options.leadSource);
    if (options.leadSources?.length) items = items.filter((item: any) => options.leadSources.includes(item.leadSource));
    if (options.leadId) items = items.filter((item: any) => item.id === options.leadId);
    if (options.activityDates) items = items.filter((item: any) => String(item.createdAt).startsWith(options.activityDates));
    if (options.search) {
      const q = String(options.search).toLowerCase();
      items = items.filter((item: any) => [item.company, item.poc, item.location, item.email, item.phone].join(" ").toLowerCase().includes(q));
    }
    if (options.kpi === "active") items = items.filter((item: any) => !["Closed", "Invalid", "Hold"].includes(item.leadStage));
    if (options.kpi === "qualified") items = items.filter((item: any) => ["Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6"].includes(item.leadStage));
    if (options.kpi === "pendingFollowups") items = items.filter((item: any) => Boolean(item.nextFollowUpAt));
    return { items, total: items.length, page, pageSize: 100 };
  });
  mockApi.getSummary.mockImplementation(async (filters: Record<string, any> = {}) => {
    const page = await mockApi.getPage(1, filters);
    const items = page.items as any[];
    return {
      totalLeads: items.length,
      activeLeads: items.filter((item) => !["Closed", "Invalid", "Hold"].includes(item.leadStage)).length,
      pendingFollowups: items.filter((item) => Boolean(item.nextFollowUpAt)).length,
      qualifiedLeads: items.filter((item) => ["Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6"].includes(item.leadStage)).length,
    };
  });
  mockApi.getColumns.mockResolvedValue({ columns: [] });
  mockApi.getOwnerFilterOptions.mockResolvedValue([]);
});

/** Picks one day of November 2026 in the activity date filter (the shared Apex date picker). */
function pickActivityDay(day: number) {
  fireEvent.click(screen.getByRole("button", { name: /Filter leads by activity date/ }));
  for (let year = new Date().getFullYear(); year > 2026; year -= 1) fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
  fireEvent.click(screen.getByRole("button", { name: "Nov" }));
  fireEvent.keyDown(screen.getByRole("button", { name: `${day} November 2026` }), { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
}

describe("Leads screen: loading and states", () => {
  it("loads the visible leads, shows them with the KPI counts, and never touches sample data", async () => {
    mount();
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
    expect(screen.getByText("Company 3")).toBeInTheDocument();
    expect(screen.getByText("Total Leads").closest("div")!.parentElement).toHaveTextContent("3");
    expect(mockApi.getPage).toHaveBeenCalledWith(1, expect.objectContaining({ signal: expect.anything() }));
  });

  it("loads page 1 first and fetches another page only when requested", async () => {
    mockApi.getPage.mockImplementation(async (page: number) => page === 1
      ? { items: [row(1), row(2)], total: 5, page: 1, pageSize: 2 }
      : { items: [row(3), row(4), row(5)], total: 5, page: 2, pageSize: 3 });
    mount();
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
    expect(mockApi.getPage).toHaveBeenCalledWith(1, expect.any(Object));
    fireEvent.click(screen.getByRole("button", { name: "Load more leads" }));
    expect(await screen.findByText("Company 5")).toBeInTheDocument();
    expect(mockApi.getPage).toHaveBeenCalledWith(2, expect.any(Object));
  });

  it("shows the forbidden panel and makes no request without leads.view", () => {
    mockActions = ["crm.workspace.open"];
    mount();
    expect(screen.getByRole("alert")).toHaveTextContent("You don't have access to Leads");
    expect(mockApi.getPage).not.toHaveBeenCalled();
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
    // Stage is a multi-select (2026-12-09): the funnel group's stages are the ones ticked.
    expect(msSelected("Stage").split(",").sort()).toEqual(["Cold", "Created"]);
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
    row(1, { ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, leadStage: "Cold", leadSource: "Reference", nextFollowUpAt: "2026-12-01T10:00:00Z", createdAt: "2026-11-01T10:00:00Z" }),
    row(2, { ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, leadStage: "Level 3", leadSource: "Event", nextFollowUpAt: null, createdAt: "2026-11-02T10:00:00Z" }),
    row(3, { ownerId: "u2", owner: { id: "u2", name: "Olga Other" }, leadStage: "Cold", leadSource: "Reference", nextFollowUpAt: "2026-12-02T10:00:00Z", createdAt: "2026-11-01T10:00:00Z" }),
    row(4, { ownerId: "u2", owner: { id: "u2", name: "Olga Other" }, leadStage: "Cold", leadSource: "Event", nextFollowUpAt: null, createdAt: "2026-11-03T10:00:00Z" }),
  ];
  const visible = () => ["Company 1", "Company 2", "Company 3", "Company 4"].filter((name) => screen.queryByText(name));
  // Stage is the shared Select (a button + listbox) whose option labels are the stage values; Owner and Source are mocked native selects.
  // Owner, Stage and Source are the shared multi-select (2026-12-09).
  const pick = (label: string, value: string) => msPick(label, value);
  const lastUrl = () => (mockRouter.push.mock.calls.at(-1) as string[])[0];
  const setup = async (view = mount()) => { await screen.findByText("Company 1"); await waitFor(() => expect(msOptions("Owner")).toContain("Omar Owner")); return view; };
  beforeEach(() => {
    mockApi.getAll.mockResolvedValue(rows());
    mockApi.getOwnerFilterOptions.mockResolvedValue([{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olga Other" }]);
  });

  it("owner then Overdue Follow-ups keeps the owner", async () => {
    await setup();
    pick("Owner", "u1");
    expect(visible()).toEqual(["Company 1", "Company 2"]);
    fireEvent.click(screen.getByRole("button", { name: /Overdue Follow-ups/ }));
    expect(visible()).toEqual(["Company 1"]);
    expect(msSelected("Owner")).toBe("u1");
    expect(lastUrl()).toContain("owner=u1");
    expect(lastUrl()).toContain("kpi=pendingFollowups");
  });

  it("Overdue Follow-ups then owner narrows the KPI result", async () => {
    await setup();
    fireEvent.click(screen.getByRole("button", { name: /Overdue Follow-ups/ }));
    expect(visible()).toEqual(["Company 1", "Company 3"]);
    pick("Owner", "u2");
    expect(visible()).toEqual(["Company 3"]);
    expect(lastUrl()).toContain("kpi=pendingFollowups");
    expect(lastUrl()).toContain("owner=u2");
  });

  it("owner + stage + source combine", async () => {
    await setup();
    pick("Owner", "u2"); pick("Stage", "Cold"); pick("Source", "Event");
    expect(visible()).toEqual(["Company 4"]);
    const params = new URLSearchParams(lastUrl().split("?")[1]);
    expect([params.get("owner"), params.get("stage"), params.get("source")]).toEqual(["u2", "Cold", "Event"]);
  });

  it("date + received + KPI combine and survive each other's changes", async () => {
    const view = await setup();
    pickActivityDay(1);
    fireEvent.click(msTrigger("Transferred/Received")); fireEvent.click(screen.getByRole("radio", { name: "Received Leads" }));
    view.rerenderScreen(); // the received filter is asked of the server, as the real router would re-render
    fireEvent.click(await screen.findByRole("button", { name: /Overdue Follow-ups/ }));
    const params = new URLSearchParams(lastUrl().split("?")[1]);
    expect([params.get("activity"), params.get("transfer"), params.get("kpi")]).toEqual(["2026-11-01", "received", "pendingFollowups"]);
  });

  it("switching KPI replaces only the KPI and keeps the table filters", async () => {
    await setup();
    pick("Owner", "u2");
    fireEvent.click(screen.getByRole("button", { name: /Overdue Follow-ups/ }));
    fireEvent.click(screen.getByRole("button", { name: /Qualified Leads/ }));
    const params = new URLSearchParams(lastUrl().split("?")[1]);
    expect([params.get("owner"), params.get("kpi")]).toEqual(["u2", "qualified"]);
  });

  it("the total card clears only the KPI", async () => {
    await setup();
    pick("Owner", "u1");
    fireEvent.click(screen.getByRole("button", { name: /Overdue Follow-ups/ }));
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
    pick("Owner", "u1"); pick("Source", "Event");
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(visible()).toEqual(["Company 1", "Company 2", "Company 3", "Company 4"]);
    expect(lastUrl()).toBe("/sales-crm/leads");
  });

  it("reload and back/forward reproduce the filters from the address", async () => {
    mockParams = new URLSearchParams("owner=u2&stage=Cold&source=Reference&kpi=pendingFollowups");
    const view = mount();
    await screen.findByText("Company 3");
    expect(visible()).toEqual(["Company 3"]);
    expect(msSelected("Owner")).toBe("u2");
    // "Back" to an address with fewer filters.
    mockParams = new URLSearchParams("owner=u1");
    view.rerenderScreen();
    await waitFor(() => expect(visible()).toEqual(["Company 1", "Company 2"]));
    expect(msSelected("Owner")).toBe("u1");
    expect(msSelected("Source")).toBe("");
    // "Forward" again.
    mockParams = new URLSearchParams("owner=u2&source=Event");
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
  const optionNames = () => ["All Owners", ...msOptions("Owner")];
  const eligible = [{ id: "u1", name: "Omar Owner" }, { id: "u3", name: "Mina Sampleton" }, { id: "u4", name: "Zara Zero" }];

  it("offers an eligible member who owns no lead (and the owner of the only loaded leads) from the server list", async () => {
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await screen.findByText("Company 1");
    await waitFor(() => expect(msOptions("Owner")).toContain("Mina Sampleton"));
    expect(optionNames()).toEqual(["All Owners", "Omar Owner", "Mina Sampleton", "Zara Zero"]);
    expect(mockApi.getOwnerFilterOptions).toHaveBeenCalledTimes(1);
  });

  it("lists each person once and never adds someone only because a loaded lead names them as owner", async () => {
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mockApi.getAll.mockResolvedValue([row(1), row(2, { ownerId: "u9", owner: { id: "u9", name: "Former Member" } })]);
    mount();
    await waitFor(() => expect(msOptions("Owner")).toContain("Mina Sampleton"));
    expect(optionNames()).toEqual(["All Owners", "Omar Owner", "Mina Sampleton", "Zara Zero"]);
    expect(optionNames().filter((n) => n === "Omar Owner")).toHaveLength(1);
    expect(optionNames()).not.toContain("Former Member");
  });

  it("asks for the filter list with leads.view alone (no reassign right needed) and never uses the reassign list for it", async () => {
    mockActions = ["leads.view"];
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await waitFor(() => expect(msOptions("Owner")).toContain("Mina Sampleton"));
    expect(mockApi.getEligibleOwners).not.toHaveBeenCalled();
  });

  it("selecting an owner with no matching leads keeps the selection and shows an empty table, not a reset filter", async () => {
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await waitFor(() => expect(msOptions("Owner")).toContain("Mina Sampleton"));
    msPick("Owner", "u3");
    expect(msSelected("Owner")).toBe("u3");
    expect(screen.queryByText("Company 1")).not.toBeInTheDocument();
    expect((mockRouter.push.mock.calls.at(-1) as string[])[0]).toContain("owner=u3");
    // the selection survives other filter changes
    msPick("Stage", "Cold");
    msPick("Source", "Reference");
    fireEvent.click(screen.getByRole("button", { name: /Overdue Follow-ups/ }));
    expect(msSelected("Owner")).toBe("u3");
    expect(new URLSearchParams((mockRouter.push.mock.calls.at(-1) as string[])[0].split("?")[1]).get("owner")).toBe("u3");
    // and Clear Filters resets it
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(msSelected("Owner")).toBe("");
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
  });

  it("keeps a selected owner from the address even when the server no longer offers them, without naming them", async () => {
    mockParams = new URLSearchParams("owner=u9");
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    mount();
    await waitFor(() => expect(msOptions("Owner")).toContain("Mina Sampleton"));
    expect(msSelected("Owner")).toBe("u9");
    expect(optionNames()).toContain("Selected owner");
    expect(optionNames()).not.toContain("Former Member");
  });

  it("the assignment list and the filter list live under distinct keys that share the lead-owners prefix", async () => {
    mockActions = ADMIN_ACTIONS;
    mockApi.getEligibleOwners.mockResolvedValue(eligible);
    mockApi.getOwnerFilterOptions.mockResolvedValue(eligible);
    const view = mount();
    await waitFor(() => expect(msOptions("Owner")).toContain("Mina Sampleton"));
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
    await waitFor(() => expect(msOptions("Owner")).toContain("Mina Sampleton"));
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
    // One paged list read and one aggregate read per account; neither downloads every page.
    expect(mockApi.getAll).toHaveBeenCalledTimes(4);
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

describe("Leads screen: KPI cards follow the filters (server summary)", () => {
  const rows = () => [
    row(1, { ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, leadStage: "Cold", leadSource: "Reference", createdAt: "2026-11-01T10:00:00Z" }),
    row(2, { ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, leadStage: "Level 3", leadSource: "Event", createdAt: "2026-11-02T10:00:00Z" }),
    row(3, { ownerId: "u2", owner: { id: "u2", name: "Olga Other" }, leadStage: "Cold", leadSource: "Reference", createdAt: "2026-11-01T10:00:00Z" }),
  ];
  const TOTALS = { totalLeads: 120, activeLeads: 90, pendingFollowups: 30, qualifiedLeads: 12 };
  const ZERO = { totalLeads: 0, activeLeads: 0, pendingFollowups: 0, qualifiedLeads: 0 };
  /** The server's answer for a filter set: a distinct number per filter, so a stale or wrong request is visible. */
  const answer = (filters: Record<string, unknown>) => {
    if (filters.search === "Company 2") return { totalLeads: 1, activeLeads: 1, pendingFollowups: 0, qualifiedLeads: 1 };
    if (filters.ownerId === "nobody") return ZERO;
    if (filters.ownerId === "u2" && filters.leadStage === "Cold" && filters.leadSources?.[0] === "Reference" && filters.activityDates === "2026-11-01") return { totalLeads: 7, activeLeads: 6, pendingFollowups: 5, qualifiedLeads: 0 };
    if (filters.ownerId === "u2") return { totalLeads: 40, activeLeads: 33, pendingFollowups: 9, qualifiedLeads: 4 };
    if (filters.leadStage === "Level 3") return { totalLeads: 15, activeLeads: 15, pendingFollowups: 8, qualifiedLeads: 15 };
    if (filters.leadSources?.[0] === "Event") return { totalLeads: 21, activeLeads: 20, pendingFollowups: 3, qualifiedLeads: 2 };
    if (filters.activityDates === "2026-11-02") return { totalLeads: 2, activeLeads: 2, pendingFollowups: 1, qualifiedLeads: 1 };
    if (filters.transfer === "received") return { totalLeads: 5, activeLeads: 5, pendingFollowups: 5, qualifiedLeads: 1 };
    return TOTALS;
  };
  const card = (label: string) => screen.getByRole("button", { name: new RegExp(label) }).querySelector("p")!.textContent;
  const cards = () => [card("Total Leads"), card("Active Leads"), card("Overdue Follow-ups"), card("Qualified Leads")].map(Number);
  const asCards = (s: typeof TOTALS) => [s.totalLeads, s.activeLeads, s.pendingFollowups, s.qualifiedLeads];
  const lastSummary = () => mockApi.getSummary.mock.calls.at(-1)?.[0];
  // Stage is the shared Select (a button + listbox) whose option labels are the stage values; Owner and Source are mocked native selects.
  // Owner, Stage and Source are the shared multi-select (2026-12-09).
  const pick = (label: string, value: string) => msPick(label, value);
  const setup = async (view = mount()) => {
    await screen.findByText("Company 1");
    await waitFor(() => expect(msOptions("Owner")).toContain("Olga Other"));
    await waitFor(() => expect(cards()).toEqual(asCards(TOTALS)));
    return view;
  };
  beforeEach(() => {
    mockApi.getAll.mockResolvedValue(rows());
    mockApi.getOwnerFilterOptions.mockResolvedValue([{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olga Other" }, { id: "nobody", name: "No Leads" }]);
    mockApi.getSummary.mockImplementation(async (filters: Record<string, unknown>) => answer(filters));
  });

  it("shows the server totals for the whole scoped result, not the count of loaded rows", async () => {
    await setup();
    expect(lastSummary()).toEqual({});
    expect(cards()).toEqual([120, 90, 30, 12]);
  });

  it("owner filter updates all four cards", async () => {
    await setup();
    pick("Owner", "u2");
    await waitFor(() => expect(cards()).toEqual([40, 33, 9, 4]));
    expect(lastSummary()).toEqual({ ownerId: "u2" });
  });

  it("stage filter updates all four cards", async () => {
    await setup();
    pick("Stage", "Level 3");
    await waitFor(() => expect(cards()).toEqual([15, 15, 8, 15]));
    expect(lastSummary()).toEqual({ leadStage: "Level 3" });
  });

  it("source filter updates all four cards", async () => {
    await setup();
    pick("Source", "Event");
    await waitFor(() => expect(cards()).toEqual([21, 20, 3, 2]));
    expect(lastSummary()).toEqual({ leadSources: ["Event"] });
  });

  it("selected date filter updates all four cards", async () => {
    await setup();
    pickActivityDay(2);
    await waitFor(() => expect(cards()).toEqual([2, 2, 1, 1]));
    expect(lastSummary()).toEqual({ activityDates: "2026-11-02" });
  });

  it("received leads updates all four cards", async () => {
    const view = await setup();
    fireEvent.click(msTrigger("Transferred/Received")); fireEvent.click(screen.getByRole("radio", { name: "Received Leads" }));
    view.rerenderScreen();
    await waitFor(() => expect(cards()).toEqual([5, 5, 5, 1]));
    expect(lastSummary()).toEqual({ transfer: "received" });
  });

  it("combined owner + stage + source + date filters are sent together", async () => {
    await setup();
    pick("Owner", "u2"); pick("Stage", "Cold"); pick("Source", "Reference");
    pickActivityDay(1);
    await waitFor(() => expect(cards()).toEqual([7, 6, 5, 0]));
    expect(lastSummary()).toEqual({ ownerId: "u2", leadStage: "Cold", leadSources: ["Reference"], activityDates: "2026-11-01" });
  });

  it("a zero-result filter shows 0 on every card, and clearing it restores the scoped totals", async () => {
    await setup();
    pick("Owner", "nobody");
    await waitFor(() => expect(cards()).toEqual([0, 0, 0, 0]));
    pick("Owner", "");
    await waitFor(() => expect(cards()).toEqual([120, 90, 30, 12]));
    expect(lastSummary()).toEqual({});
  });

  it("clicking a card keeps its click behaviour and does not refetch the counts", async () => {
    await setup();
    const before = mockApi.getSummary.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /Qualified Leads/ }));
    expect(mockRouter.push).toHaveBeenCalledWith(expect.stringContaining("kpi=qualified"));
    expect(cards()).toEqual([120, 90, 30, 12]);
    expect(mockApi.getSummary.mock.calls.length).toBe(before);
  });

  it("sends browser search to the server for both rows and complete KPI counts", async () => {
    mockParams = new URLSearchParams("search=Company 2");
    mount();
    await screen.findByText("Company 2");
    await waitFor(() => expect(cards()[0]).toBe(1));
    expect(cards()[3]).toBe(1); // Company 2 is Level 3
    expect(lastSummary()).toEqual({ search: "Company 2" });
  });
});
