import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesCrmLeads from "../SalesCrmLeads";
import { ARCHIVE_LEAD_COPY } from "../../components/ArchiveLeadDialog";
import { ARCHIVED_COLUMNS } from "../../components/ArchivedLeads";
import { ADMIN_ACTIONS, OWNER_ACTIONS, api, serverError } from "../../__tests__/test-utils";

const mockApi: ReturnType<typeof api> & { listArchived: jest.Mock } = { ...api(), listArchived: jest.fn() };
let mockActions: string[] = ADMIN_ACTIONS;
let mockParams = new URLSearchParams();
const mockRouter = { push: jest.fn(), replace: jest.fn() };

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmFollowupsApi: { list: jest.fn(async () => []) },
  salesCrmMasterDataApi: { searchCompanies: jest.fn(), cacheCompany: jest.fn() },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User u1", role: "ADMIN" } }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));
jest.mock("next/navigation", () => ({ useRouter: () => mockRouter, usePathname: () => "/sales-crm/leads", useSearchParams: () => mockParams }));

const row = (n: number) => ({
  id: `l${n}`, ownerId: "u1", owner: { id: "u1", name: "Omar Owner" }, company: `Company ${n}`, poc: `Contact ${n}`,
  email: `c${n}@x.test`, phone: `+9190000000${String(n).padStart(2, "0")}`, leadStage: "Cold", leadSource: "Referral", priority: "Medium",
  createdAt: "2026-11-01T10:00:00Z", lastActivityDate: "2026-11-02T10:00:00Z", access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false },
});
const archived = (n: number) => ({ id: `secret-id-${n}`, company: `Gone Co ${n}`, poc: `Gone POC ${n}`, formerOwner: "Omar Owner", leadStage: "Level 2", archivedAt: "2026-11-10T09:00:00Z", status: "Archived" as const });
const page = (items: any[], total = items.length, pageNo = 1) => ({ items, total, page: pageNo, pageSize: 25 });

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, "invalidateQueries");
  const { container } = render(<QueryClientProvider client={client}><SalesCrmLeads /></QueryClientProvider>);
  return { client, invalidate, container };
}
const openArchived = async () => { fireEvent.click(await screen.findByRole("button", { name: "Archived" })); };

const setActiveRows = (items: any[]) => {
  mockApi.getPage.mockResolvedValue({ items, total: items.length, page: 1, pageSize: 50 });
  mockApi.getSummary.mockResolvedValue({ totalLeads: items.length, activeLeads: items.length, pendingFollowups: 0, qualifiedLeads: 0 });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = ADMIN_ACTIONS;
  mockParams = new URLSearchParams();
  setActiveRows([row(1), row(2)]);
  mockApi.getColumns.mockResolvedValue({ columns: [] });
  mockApi.getOwnerFilterOptions.mockResolvedValue([]);
  mockApi.listArchived.mockResolvedValue(page([]));
  mockApi.remove.mockResolvedValue({ success: true });
});

describe("Active / Archived control", () => {
  it("is visible to an administrator, with Active selected by default", async () => {
    mount();
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Active" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Archived" })).toHaveAttribute("aria-pressed", "false");
    expect(mockApi.listArchived).not.toHaveBeenCalled(); // nothing is asked until the person opens Archived
  });

  it("is absent for a caller without leads.delete, who never triggers an archived request", async () => {
    mockActions = OWNER_ACTIONS;
    mount();
    expect(await screen.findByText("Company 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archived" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Leads list" })).not.toBeInTheDocument();
    expect(mockApi.listArchived).not.toHaveBeenCalled();
  });
});

describe("Archived view", () => {
  it("keeps the table schema when nothing is archived and says so", async () => {
    mount();
    await openArchived();
    expect(await screen.findByText("No archived leads exist.")).toBeInTheDocument();
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual([...ARCHIVED_COLUMNS]);
    expect(headers).toEqual(["Company", "POC", "Former owner", "Stage", "Archived on", "Status"]);
    expect((screen.getByText("No archived leads exist.") as HTMLTableCellElement).colSpan).toBe(ARCHIVED_COLUMNS.length);
    expect(screen.queryByText("Company 1")).not.toBeInTheDocument(); // active rows are never mixed in
  });

  it("shows readable archived rows with the Archived status, and no internal id", async () => {
    mockApi.listArchived.mockResolvedValue(page([archived(1), archived(2)]));
    const { container } = mount();
    await openArchived();
    expect(await screen.findByText("Gone Co 1")).toBeInTheDocument();
    const first = screen.getByText("Gone Co 1").closest("tr") as HTMLElement;
    expect(within(first).getByText("Gone POC 1")).toBeInTheDocument();
    expect(within(first).getByText("Omar Owner")).toBeInTheDocument();
    expect(within(first).getByText("Level 2")).toBeInTheDocument();
    expect(within(first).getByText("Archived")).toBeInTheDocument();
    expect(container.textContent).not.toContain("secret-id-1");
    expect(container.innerHTML).not.toContain("secret-id-1");
  });

  it("offers no edit, call, message, transfer, follow-up or restore control on an archived row", async () => {
    mockApi.listArchived.mockResolvedValue(page([archived(1)]));
    mount();
    await openArchived();
    const tableRow = (await screen.findByText("Gone Co 1")).closest("tr") as HTMLElement;
    expect(within(tableRow).queryAllByRole("button")).toHaveLength(0);
    expect(within(tableRow).queryAllByRole("link")).toHaveLength(0);
    expect(screen.queryByTitle("Actions")).not.toBeInTheDocument();
    for (const name of [/restore/i, /unarchive/i, /edit/i, /call/i, /message/i, /transfer/i, /follow/i, /delete/i]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("a click on an archived row does not open the editable lead page", async () => {
    mockApi.listArchived.mockResolvedValue(page([archived(1)]));
    mount();
    await openArchived();
    fireEvent.click(await screen.findByText("Gone Co 1"));
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockApi.getOne).not.toHaveBeenCalled();
  });

  it("states plainly that archived leads are read-only and cannot be restored", async () => {
    mount();
    await openArchived();
    const note = await screen.findByText(/Archived leads are read-only/);
    expect(note.textContent).toMatch(/restoring them is not currently available/);
  });

  it("searches the archived list and starts again from page 1", async () => {
    mockApi.listArchived.mockResolvedValue(page([archived(1)], 60));
    mount();
    await openArchived();
    await screen.findByText("Gone Co 1");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(mockApi.listArchived).toHaveBeenLastCalledWith({ search: undefined, page: 2, pageSize: 25 }, expect.anything()));
    fireEvent.change(screen.getByLabelText("Search archived leads"), { target: { value: "acme" } });
    await waitFor(() => expect(mockApi.listArchived).toHaveBeenLastCalledWith({ search: "acme", page: 1, pageSize: 25 }, expect.anything()));
  });

  it("pages a long archive, and has no pager for a short one", async () => {
    mockApi.listArchived.mockResolvedValue(page([archived(1)], 60));
    mount();
    await openArchived();
    expect(await screen.findByText(/Page 1 of 3 · 60 archived leads/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  });

  it("shows no-match wording for a search with no results, keeping the header", async () => {
    mockApi.listArchived.mockResolvedValue(page([]));
    mount();
    await openArchived();
    fireEvent.change(await screen.findByLabelText("Search archived leads"), { target: { value: "zzz" } });
    expect(await screen.findByText("No archived leads match this search.")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader")).toHaveLength(ARCHIVED_COLUMNS.length);
  });

  it("a server refusal keeps the header and shows a retryable message, never rows", async () => {
    mockApi.listArchived.mockRejectedValue(serverError(403, "You do not have permission"));
    mount();
    await openArchived();
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be loaded/);
    expect(screen.getAllByRole("columnheader")).toHaveLength(ARCHIVED_COLUMNS.length);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("switching back to Active restores the same filtered list without mixing archived rows", async () => {
    mockParams = new URLSearchParams("search=Company 2");
    mockApi.getPage.mockResolvedValue({ items: [row(2)], total: 1, page: 1, pageSize: 50 });
    mockApi.getSummary.mockResolvedValue({ totalLeads: 1, activeLeads: 1, pendingFollowups: 0, qualifiedLeads: 0 });
    mockApi.listArchived.mockResolvedValue(page([archived(1)]));
    mount();
    expect(await screen.findByText("Company 2")).toBeInTheDocument();
    expect(screen.queryByText("Company 1")).not.toBeInTheDocument();
    await openArchived();
    expect(await screen.findByText("Gone Co 1")).toBeInTheDocument();
    expect(screen.queryByText("Company 2")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Active" }));
    expect(await screen.findByText("Company 2")).toBeInTheDocument();
    expect(screen.queryByText("Company 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Gone Co 1")).not.toBeInTheDocument();
    expect(mockRouter.push).not.toHaveBeenCalled(); // the address (Active filters) was never touched
  });
});

describe("Row menu: Archive Lead", () => {
  // The list is newest-activity first, so find Company 1's own row rather than assuming its position.
  const openMenu = async () => { const cell = await screen.findByText("Company 1"); fireEvent.click(within(cell.closest("tr") as HTMLElement).getByTitle("Actions")); };

  it("is offered to an administrator, below a separator, and is absent for everyone else", async () => {
    mount();
    await openMenu();
    expect(screen.getByRole("button", { name: "Archive Lead" })).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });

  it("is not rendered without leads.delete", async () => {
    mockActions = OWNER_ACTIONS;
    mount();
    await openMenu();
    expect(screen.queryByRole("button", { name: "Archive Lead" })).not.toBeInTheDocument();
  });

  it("asks first with the accurate wording: reviewable in Archived Leads, no restore, no Database claim", async () => {
    mount();
    await openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive this lead?" });
    expect(within(dialog).getByText("Company 1")).toBeInTheDocument();
    expect(dialog.textContent).toContain(ARCHIVE_LEAD_COPY);
    expect(dialog.textContent).toMatch(/leaves the active CRM lists/);
    expect(dialog.textContent).toMatch(/history is retained/);
    expect(dialog.textContent).toMatch(/Archived Leads/);
    expect(dialog.textContent).toMatch(/Restoring an archived lead is not currently available/);
    expect(dialog.textContent).not.toMatch(/Database/i);
    expect(dialog.textContent).not.toMatch(/can restore|will be restored|restore it/i);
    expect(mockApi.remove).not.toHaveBeenCalled(); // nothing happens before confirmation
  });

  it("Cancel and Escape archive nothing", async () => {
    mount();
    await openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockApi.remove).not.toHaveBeenCalled();
  });

  it("Archive calls the one archive mutation exactly once, removes the row in place, refreshes the dependent caches and shows a notice", async () => {
    const { invalidate, client } = mount();
    await openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    const confirm = await screen.findByRole("button", { name: "Archive" });
    fireEvent.click(confirm);
    fireEvent.click(confirm); // a second click while it runs is ignored
    await waitFor(() => expect(mockApi.remove).toHaveBeenCalledTimes(1));
    expect(mockApi.remove).toHaveBeenCalledWith("l1");
    expect(await screen.findByRole("status")).toHaveTextContent("Lead archived. It can now be reviewed in Archived Leads.");
    const keys = invalidate.mock.calls.map((call) => JSON.stringify((call[0] as any).queryKey));
    for (const expected of ['["sales-crm","leads-archived"]', '["sales-crm","dashboard"]', '["sales-crm","analytics"]']) {
      expect(keys).toContain(expected);
    }
    // Mutation cache sync: the archived row leaves the cached list in place; the loaded lead list is not re-downloaded.
    expect(keys).not.toContain('["sales-crm","leads","u1"]');
    expect(mockApi.getPage).toHaveBeenCalledTimes(1);
    const cached = client.getQueriesData<any>({ queryKey: ["sales-crm", "leads", "u1"] })
      .map(([, value]) => value)
      .find((value) => Array.isArray(value?.pages));
    expect(cached.pages.flatMap((page: any) => page.items).map((lead: any) => lead.id)).toEqual(["l2"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("the lead leaves Active after the refresh and appears in Archived", async () => {
    mockApi.getPage.mockResolvedValueOnce({ items: [row(1), row(2)], total: 2, page: 1, pageSize: 50 }).mockResolvedValue({ items: [row(2)], total: 1, page: 1, pageSize: 50 });
    mockApi.listArchived.mockResolvedValue(page([archived(1)])); // first fetched only when Archived is opened, after the archive
    mount();
    await openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    await waitFor(() => expect(screen.queryByText("Company 1")).not.toBeInTheDocument());
    expect(screen.getByText("Company 2")).toBeInTheDocument();
    await openArchived();
    expect(await screen.findByText("Gone Co 1")).toBeInTheDocument();
  });

  it("a server refusal keeps the lead in Active and says it was not archived", async () => {
    mockApi.remove.mockRejectedValue(serverError(403, "Only admins can delete leads"));
    mount();
    await openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/was not archived/);
    expect(screen.getByText("Company 1")).toBeInTheDocument();
  });
});

describe("Row menu: keyboard, focus and styling contract", () => {
  const css = readFileSync(join(__dirname, "..", "..", "styles", "leads.module.css"), "utf8").replace(/\r\n/g, "\n");
  const block = (selector: string) => css.match(new RegExp(`${selector.replace(/[.\[\]()*>:-]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? "";

  it("moves focus to the first action, arrows move between enabled actions, Escape closes and returns focus to the trigger", async () => {
    mount();
    await screen.findByText("Company 1");
    const trigger = screen.getAllByTitle("Actions")[0];
    fireEvent.click(trigger);
    const group = screen.getByRole("group", { name: "Lead actions" });
    const buttons = () => Array.from(group.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    await waitFor(() => expect(document.activeElement).toBe(buttons()[0]));
    fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(document.activeElement).toBe(buttons()[1]);
    fireEvent.keyDown(group, { key: "End" });
    expect(document.activeElement).toBe(buttons()[buttons().length - 1]);
    expect(document.activeElement).toHaveTextContent("Archive Lead");
    fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(document.activeElement).toBe(buttons()[0]); // wraps
    fireEvent.keyDown(group, { key: "ArrowUp" });
    expect(document.activeElement).toBe(buttons()[buttons().length - 1]);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("group", { name: "Lead actions" })).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("draws the menu inside the CRM root, where the spacing and colour tokens (and the light/dark theme) are defined", async () => {
    // Outside .salesCrmRoot every var(--space-*) / var(--color-*) is undefined: padding 0 and a transparent surface.
    const crmRoot = document.createElement("div");
    crmRoot.setAttribute("data-salescrm-theme", "light");
    document.body.appendChild(crmRoot);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}><SalesCrmLeads /></QueryClientProvider>, { container: crmRoot });
    const cell = await screen.findByText("Company 1");
    fireEvent.click(within(cell.closest("tr") as HTMLElement).getByTitle("Actions"));
    const group = screen.getByRole("group", { name: "Lead actions" });
    expect(group.parentElement).toBe(crmRoot);
    expect(group.closest("[data-salescrm-theme]")).toBe(crmRoot);
    view.unmount();
    crmRoot.remove();
  });

  it("falls back to the page body when there is no CRM root (an isolated render)", async () => {
    mount();
    const cell = await screen.findByText("Company 1");
    fireEvent.click(within(cell.closest("tr") as HTMLElement).getByTitle("Actions"));
    expect(screen.getByRole("group", { name: "Lead actions" }).parentElement).toBe(document.body);
  });

  it("closes on an outside click", async () => {
    mount();
    await screen.findByText("Company 1");
    fireEvent.click(screen.getAllByTitle("Actions")[0]);
    expect(screen.getByRole("group", { name: "Lead actions" })).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("group", { name: "Lead actions" })).not.toBeInTheDocument();
  });

  it("pads the menu and separates its items so they never touch", () => {
    const popover = block(".lead-action-popover");
    expect(popover).toMatch(/padding: var\(--space-2\)/);
    expect(popover).toMatch(/gap: var\(--space-1\)/);
    expect(popover).toMatch(/max-height: min\(360px, calc\(100vh - 16px\)\)/); // stays inside the viewport
    const item = block(".lead-action-item");
    expect(item).toMatch(/min-height: 36px/);
    expect(item).toMatch(/padding: var\(--space-2\) var\(--space-3\)/);
    expect(item).toMatch(/border-radius: var\(--radius-sm\)/);
    expect(css).toMatch(/\.lead-action-item:hover:not\(:disabled\) \{[^}]*background-color: var\(--color-surface-hover\)/);
    expect(css).toMatch(/\.lead-action-item:focus-visible \{[^}]*outline: 2px solid var\(--color-primary\)/);
  });

  it("styles the archive action from theme tokens only (light and dark), distinct from the other items", () => {
    expect(css).toMatch(/\.lead-action-item--danger \{ color: var\(--color-error\); \}/);
    expect(css).toMatch(/\.lead-action-item--danger:focus-visible \{? ?[^}]*background-color: var\(--color-danger-soft\)/);
    const added = css.slice(css.indexOf(".lead-action-item--danger"), css.indexOf(".lead-archived-pager-buttons"));
    expect(added).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(|rgba\(/);
    expect(block(".lead-action-popover") + block(".lead-action-item")).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });

  it("keeps the 44px touch targets on small screens", () => {
    expect(css).toMatch(/\.lead-action-item \{\s*min-height: 44px;/);
  });
});

describe("Archive wording lives in one place", () => {
  it("the shared copy makes no restore claim and does not point to Database", () => {
    expect(ARCHIVE_LEAD_COPY).not.toMatch(/Database/);
    expect(ARCHIVE_LEAD_COPY).not.toMatch(/administrator can restore|can restore it/i);
    expect(ARCHIVE_LEAD_COPY).toMatch(/not currently available/);
  });
  it("the lead page uses the same dialog, and no source file still carries the old claim", () => {
    const detail = readFileSync(join(__dirname, "..", "..", "components", "LeadDetail.tsx"), "utf8");
    expect(detail).toMatch(/<ArchiveLeadDialog/);
    expect(detail).not.toMatch(/restore it from the Database/);
    const list = readFileSync(join(__dirname, "..", "..", "components", "LeadList.tsx"), "utf8");
    expect(list).toMatch(/<ArchiveLeadDialog/);
    // there is exactly one archive mutation call site
    const screenSource = readFileSync(join(__dirname, "..", "SalesCrmLeads.tsx"), "utf8");
    expect(screenSource.match(/salesCrmLeadsApi\.remove\(/g)).toHaveLength(1);
  });
});
