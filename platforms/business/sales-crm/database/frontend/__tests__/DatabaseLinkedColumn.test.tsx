import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SalesCrmDatabase from "../components/SalesCrmDatabase";

const mockMaster = { listAll: jest.fn(), linkedSummary: jest.fn(), update: jest.fn(), create: jest.fn(), archive: jest.fn() };
let mockActions: string[] = ["database.view"];
jest.mock("@apex/sales-crm-shared/api", () => ({
  SALES_CRM_DATABASE_CHANGED_EVENT: "salescrm:database-changed",
  salesCrmMasterDataApi: new Proxy({}, { get: (_t, key: string) => (mockMaster as any)[key] }),
  salesCrmImportExportApi: {},
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => {
  const React = jest.requireActual("react");
  return {
    ...jest.requireActual("@apex/sales-crm-shared"),
    useAuth: () => ({ user: { id: "u1", name: "User u1", role: "EMPLOYEE" } }),
    useSalesCrmShellSearch: () => React.useState(""),
  };
});
jest.mock("next/navigation", () => ({ usePathname: () => "/sales-crm/database", useRouter: () => ({ replace: jest.fn() }), useSearchParams: () => new URLSearchParams("") }));

const client = (id: string, name: string, archived = false) => ({ id, company_name: name, industry: "IT", city: "Pune", country: "India", archived: archived ? "Yes" : "No" });
const PERMITTED = { leads: true, deals: true, requirements: true, clients: true, dealValue: true };
const linked = (items: unknown[], over: Record<string, unknown> = {}) => ({ collection: "clients", supported: true, permitted: PERMITTED, items, ...over });
const item = (id: string, over: Record<string, unknown> = {}) => ({ id, linkedLeadsCount: 0, linkedDealsCount: 0, linkedRequirementsCount: 0, linkedClientsCount: null, latestLinkedActivityAt: null, permittedDealValue: 0, ...over });

const ROWS: Record<string, unknown[]> = { "clients": [client("c1", "Acme Corp"), client("c2", "Zenith Ltd"), client("c3", "Old Co", true)], trainers: [{ id: "t1", first_name: "Raj", last_name: "S", archived: "No" }], vendors: [{ id: "v1", company_name: "Vend Ltd", archived: "No" }], "service-lines": [], "leads-master": [] };

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = ["database.view"];
  mockMaster.listAll.mockImplementation(async (path: string) => ROWS[path] ?? []);
  mockMaster.linkedSummary.mockImplementation(async (path: string) => (path === "clients" ? linked([]) : path === "trainers" ? linked([], { collection: "trainers" }) : linked([], { collection: "vendors", supported: false })));
});

const rowFor = async (name: string) => { const cell = await screen.findByText(name); return cell.closest("tr") as HTMLElement; };
const linkedOf = (row: HTMLElement) => within(row).getByTestId("linked-data").textContent;

describe("Database: Linked Data column", () => {
  it("shows a neutral 'No linked records' for clients with nothing linked, and never the old fabricated text", async () => {
    render(<SalesCrmDatabase />);
    const row = await rowFor("Acme Corp");
    await waitFor(() => expect(linkedOf(row)).toBe("No linked records"));
    expect(document.body.textContent).not.toMatch(/\$50k|2026-06-01|2 deals/);
    expect(await screen.findByText("Zenith Ltd")).toBeInTheDocument();
  });

  it("shows the server's real counts, real latest date and real amount for each client", async () => {
    mockMaster.linkedSummary.mockImplementation(async (path: string) => (path === "clients"
      ? linked([item("c1", { linkedLeadsCount: 2, linkedDealsCount: 1, linkedRequirementsCount: 3, permittedDealValue: 120000, latestLinkedActivityAt: "2026-11-21T08:00:00.000Z" }), item("c2", { linkedLeadsCount: 1, permittedDealValue: null })])
      : linked([], { collection: path, supported: path !== "vendors" })));
    render(<SalesCrmDatabase />);
    await waitFor(async () => expect(linkedOf(await rowFor("Acme Corp"))).toBe("2 leads · 1 deal (₹1,20,000) · 3 requirements · Last activity 21 Nov 2026"));
    expect(linkedOf(await rowFor("Zenith Ltd"))).toBe("1 lead");
  });

  it("shows no amount at all when the server sent none, and asks only for the three collections that have the column", async () => {
    mockMaster.linkedSummary.mockImplementation(async (path: string) => (path === "clients" ? linked([item("c1", { linkedDealsCount: 2, permittedDealValue: null })], { permitted: { ...PERMITTED, dealValue: false } }) : linked([], { collection: path, supported: path !== "vendors" })));
    render(<SalesCrmDatabase />);
    await waitFor(async () => expect(linkedOf(await rowFor("Acme Corp"))).toBe("2 deals"));
    expect(document.body.textContent).not.toMatch(/₹/);
    expect(mockMaster.linkedSummary.mock.calls.map(([path]) => path).sort()).toEqual(["clients", "trainers", "vendors"]);
  });

  it("a failed linked-data request leaves the table in place with a dash and the reason on hover", async () => {
    mockMaster.linkedSummary.mockRejectedValue(new Error("boom"));
    render(<SalesCrmDatabase />);
    const row = await rowFor("Acme Corp");
    await waitFor(() => expect(within(row).getByTestId("linked-data")).toHaveAttribute("title", "Linked data could not be loaded"));
    expect(linkedOf(row)).toBe("–");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument(); // the master data itself loaded fine
  });

  it("trainers show their real requirement and client counts; vendors, which have no relation, show 'No linked records'", async () => {
    mockMaster.linkedSummary.mockImplementation(async (path: string) => (path === "trainers"
      ? linked([item("t1", { linkedRequirementsCount: 2, linkedClientsCount: 1 })], { collection: "trainers" })
      : path === "vendors" ? linked([], { collection: "vendors", supported: false }) : linked([])));
    const user = userEvent.setup();
    render(<SalesCrmDatabase />);
    await screen.findByText("Acme Corp");
    await user.click(screen.getByRole("button", { name: /Trainers/ }));
    await waitFor(async () => expect(linkedOf(await rowFor("Raj"))).toBe("2 requirements · 1 client"));
    await user.click(screen.getByRole("button", { name: /Vendors/ }));
    await waitFor(async () => expect(linkedOf(await rowFor("Vend Ltd"))).toBe("No linked records"));
  });

  it("an archived client does not count as an active row and is reached through the Archived view", async () => {
    mockMaster.linkedSummary.mockImplementation(async (path: string) => (path === "clients" ? linked([item("c3", { linkedLeadsCount: 1 })]) : linked([], { collection: path, supported: path !== "vendors" })));
    const user = userEvent.setup();
    render(<SalesCrmDatabase />);
    await screen.findByText("Acme Corp");
    expect(screen.queryByText("Old Co")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Archived" }));
    await waitFor(async () => expect(linkedOf(await rowFor("Old Co"))).toBe("1 lead"));
  });
});

describe("Database: tab counts equal the table", () => {
  const badge = (name: RegExp) => within(screen.getByRole("button", { name })).getAllByText(/^\d+$/).pop()!.textContent;

  it("each tab badge equals the number of rows its table shows by default (archived records are not counted)", async () => {
    const user = userEvent.setup();
    render(<SalesCrmDatabase />);
    await screen.findByText("Acme Corp");
    expect(badge(/^CL/)).toBe("2"); // 3 records, 1 archived
    const heading = screen.getByRole("heading", { level: 2, name: /Clients/ }) ?? screen.getByText("Clients");
    expect(heading.textContent).toContain("2");
    expect(document.querySelectorAll("tbody tr").length).toBe(2);
    await user.click(screen.getByRole("button", { name: /Trainers/ }));
    await screen.findByText("Raj");
    expect(badge(/^TR/)).toBe("1");
    expect(document.querySelectorAll("tbody tr").length).toBe(1);
  });
});

describe("Database: empty tables keep their headers", () => {
  it("shows every column header, including Linked Data, with 'No records found.' when there are no clients", async () => {
    mockMaster.listAll.mockResolvedValue([]);
    render(<SalesCrmDatabase />);
    expect(await screen.findByText("No records found.")).toBeInTheDocument();
    const headers = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(headers).toEqual(["Company Name", "Industry", "City", "Country", "Linked Data", "Actions"]);
  });
});
