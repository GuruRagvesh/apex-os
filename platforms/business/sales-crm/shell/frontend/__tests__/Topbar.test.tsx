/**
 * WP-20 S6: the Sales CRM Topbar.
 *   F-U11 the import entry exists only with the evaluated action, on the right pages, and opens the existing workflows
 *   F-U12 nothing is written to the browser audit log; the mock bell, local-data badge and dead menu entries are gone
 *   F-U14 (Topbar part) the account menu and the import button work from the keyboard; focus returns to the opener
 * Also: the injected bell slot, the person's business position instead of access details, and the shell/platform boundary.
 */
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Topbar, { PAGE_ACTIONS_SLOT_ID, importActionFor, isPageOrChild, shellSearchPlaceholder, shellSearchTarget } from "../components/Topbar";
import { CRM_ROUTES } from "../lib/crm-routes";
import { SALES_CRM_SAFE_PATHS } from "@apex/sales-crm-shared/api";

const push = jest.fn();
const replace = jest.fn();
const logout = jest.fn();
const setTheme = jest.fn();
const getCurrentPosition = jest.fn();
let mockPath = "/sales-crm/leads";
let mockSearchParams = new URLSearchParams();
let mockUser: any = { id: "u1", name: "Asha Rao", email: "asha@example.test", role: "ADMIN", designation: "Account Manager", position: "Account Manager" };
let mockEntitlement: { hasWorkspaceAccess: boolean; actions: string[]; functions: string[] } | null = null;
const dialogProps: any[] = [];

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => mockPath,
  useSearchParams: () => mockSearchParams,
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: mockUser, logout }),
}));
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
  functionLabel: (id: string) => ({ SALES: "Sales", PRE_SALES: "Pre-Sales", LEADERSHIP: "Leadership" } as Record<string, string>)[id] ?? id,
  salesCrmImportExportApi: { leadImport: jest.fn(), history: jest.fn() },
  // the real safe-path list, for the parity test below
  SALES_CRM_SAFE_PATHS: jest.requireActual("../../../shared/frontend/api/sales-crm-realtime").SALES_CRM_SAFE_PATHS,
}));
jest.mock("../../../shared/frontend/components/ImportWorkflowDialog", () => ({
  __esModule: true,
  default: (props: any) => { dialogProps.push(props); return <div role="dialog" aria-label={props.title} data-testid="lead-import-dialog" />; },
}));
let mockPalette: "default" | "green" = "default";
jest.mock("../lib/theme", () => ({ useTheme: () => ({ theme: "light", palette: mockPalette, setTheme }) }));

const entitle = (actions: string[], functions: string[] = ["SALES"], hasWorkspaceAccess = true) => { mockEntitlement = { hasWorkspaceAccess, actions: ["crm.workspace.open", ...actions], functions }; };
const renderTopbar = (props: Record<string, unknown> = {}) => render(<Topbar onToggleMobile={jest.fn()} {...props} />);
const importButton = () => screen.queryByRole("button", { name: /^Import (leads|master data)$/ });
const readSource = (...parts: string[]) => readFileSync(join(__dirname, "..", ...parts), "utf8");

beforeEach(() => {
  jest.clearAllMocks();
  dialogProps.length = 0;
  mockPath = "/sales-crm/leads";
  mockSearchParams = new URLSearchParams();
  mockUser = { id: "u1", name: "Asha Rao", email: "asha@example.test", role: "ADMIN", designation: "Account Manager", position: "Account Manager" };
  mockEntitlement = null;
  mockPalette = "default";
  localStorage.clear();
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition } });
});

describe("F-U11 import entry", () => {
  it.each([["/sales-crm/leads"], ["/sales-crm/leads/anything"]])("%s: lead import appears with leads.import", (path) => {
    mockPath = path;
    entitle(["leads.import"]);
    renderTopbar();
    const button = importButton();
    expect(button).toBeInTheDocument();
    expect(button).toHaveAccessibleName("Import leads");
    expect(button).toHaveTextContent("Import");
  });

  it.each([["/sales-crm"], ["/sales-crm/dashboard"], ["/sales-crm/leads"]])("%s: no button without leads.import, even for an Admin role and even with database.import", (path) => {
    mockPath = path;
    mockUser = { ...mockUser, role: "SUPER_ADMIN" };
    entitle(["leads.view", "database.import", "database.manage"]);
    renderTopbar();
    expect(importButton()).not.toBeInTheDocument();
  });

  it("the Database page: master import appears with database.import and not with leads.import alone", () => {
    mockPath = "/sales-crm/database";
    entitle(["database.import"]);
    const first = renderTopbar();
    expect(importButton()).toHaveAccessibleName("Import master data");
    first.unmount();
    entitle(["leads.import", "database.view"]);
    renderTopbar();
    expect(importButton()).not.toBeInTheDocument();
  });

  // The Dashboard carries its own Admin-only Import in its header, so the top bar offers none there (2026-11-25).
  it.each([["/sales-crm"], ["/sales-crm/dashboard"], ["/sales-crm/deals"], ["/sales-crm/clients"], ["/sales-crm/clients/abc"], ["/sales-crm/trainers"], ["/sales-crm/analytics"], ["/sales-crm/settings"], ["/sales-crm/requirements-sourcing"]])("%s: no import entry even with both actions", (path) => {
    mockPath = path;
    entitle(["leads.import", "database.import"]);
    renderTopbar();
    expect(importButton()).not.toBeInTheDocument();
  });

  it("no role gates it: a plain employee role with the action sees the button", () => {
    mockUser = { ...mockUser, role: "EMPLOYEE" };
    entitle(["leads.import"]);
    renderTopbar();
    expect(importButton()).toBeInTheDocument();
  });

  it("no button before the entitlement is known or without workspace access, and nothing is rendered then refused", () => {
    mockEntitlement = null;
    const first = renderTopbar();
    expect(importButton()).not.toBeInTheDocument();
    first.unmount();
    entitle(["leads.import"], ["SALES"], false);
    renderTopbar();
    expect(importButton()).not.toBeInTheDocument();
    expect(screen.queryByText(/do not have permission/i)).not.toBeInTheDocument();
  });

  it("clicking lead import opens the existing workflow dialog with its existing contract", () => {
    entitle(["leads.import"]);
    renderTopbar();
    expect(screen.queryByTestId("lead-import-dialog")).not.toBeInTheDocument();
    fireEvent.click(importButton() as HTMLElement);
    expect(screen.getByTestId("lead-import-dialog")).toBeInTheDocument();
    expect(dialogProps.at(-1)).toMatchObject({ id: "lead-import", title: "Import leads", requiredAction: "leads.import", accept: ".csv,text/csv" });
  });

  it("an applied import tells the Leads screen through the existing event, and closing removes the dialog", () => {
    entitle(["leads.import"]);
    const imported = jest.fn();
    window.addEventListener("salescrm:leads-imported", imported);
    renderTopbar();
    fireEvent.click(importButton() as HTMLElement);
    act(() => { dialogProps.at(-1).onApplied(); });
    expect(imported).toHaveBeenCalledTimes(1);
    act(() => { dialogProps.at(-1).onClose(); });
    expect(screen.queryByTestId("lead-import-dialog")).not.toBeInTheDocument();
    window.removeEventListener("salescrm:leads-imported", imported);
  });

  it("on the Database page the button dispatches the existing event and opens no dialog of its own", () => {
    mockPath = "/sales-crm/database";
    entitle(["database.import"]);
    const opened = jest.fn();
    window.addEventListener("salescrm:open-database-import", opened);
    renderTopbar();
    fireEvent.click(importButton() as HTMLElement);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("lead-import-dialog")).not.toBeInTheDocument();
    window.removeEventListener("salescrm:open-database-import", opened);
  });

  it("revocation while the lead import dialog is open removes the dialog and the button", () => {
    entitle(["leads.import"]);
    const { rerender } = renderTopbar();
    fireEvent.click(importButton() as HTMLElement);
    expect(screen.getByTestId("lead-import-dialog")).toBeInTheDocument();
    entitle([]); // the evaluated entitlement lost leads.import
    rerender(<Topbar onToggleMobile={jest.fn()} />);
    expect(screen.queryByTestId("lead-import-dialog")).not.toBeInTheDocument();
    expect(importButton()).not.toBeInTheDocument();
  });

  it("a dialog opened by one account is never shown to another", () => {
    entitle(["leads.import"]);
    const { rerender } = renderTopbar();
    fireEvent.click(importButton() as HTMLElement);
    mockUser = { ...mockUser, id: "u2" };
    rerender(<Topbar onToggleMobile={jest.fn()} />);
    expect(screen.queryByTestId("lead-import-dialog")).not.toBeInTheDocument();
  });

  it("the page list the shared safe-target rules use equals the shell's route list", () => {
    expect([...SALES_CRM_SAFE_PATHS].sort()).toEqual(["/sales-crm", ...CRM_ROUTES.map((route) => route.href)].sort());
  });
});

describe("import action path matching", () => {
  it.each([
    ["/sales-crm", null], ["/sales-crm/dashboard", null], ["/sales-crm/leads", "leads.import"], ["/sales-crm/leads/abc", "leads.import"],
    ["/sales-crm/database", "database.import"], ["/sales-crm/database/anything", "database.import"],
  ])("%s -> %s", (path, action) => { expect(importActionFor(path)).toBe(action); });

  it.each([
    ["/sales-crm/leads-evil"], ["/sales-crm/leadsX"], ["/sales-crm/leads_old"], ["/sales-crm/leads.json"], ["/sales-crm/leads%2Fx"],
    ["/sales-crm/database-copy"], ["/sales-crm/databases"], ["/sales-crm/database_backup"],
    ["/sales-crm/dashboard-old"], ["/sales-crm/dashboards"], ["/sales-crm/deals"], ["/sales-crm/clients"], ["/sales-crm/trainers"], ["/other/leads"], [""],
  ])("the look-alike or unrelated path %s has no import action", (path) => { expect(importActionFor(path)).toBeNull(); });

  it.each([["/sales-crm/leads-evil"], ["/sales-crm/database-copy"]])("the Topbar shows no import button on %s even with both actions", (path) => {
    mockPath = path;
    entitle(["leads.import", "database.import"]);
    renderTopbar();
    expect(importButton()).not.toBeInTheDocument();
  });
});

describe("page heading for every live page, list and detail", () => {
  const headingOf = () => (screen.getByRole("heading", { level: 1 }).textContent ?? "").trim();

  it.each([
    ["/sales-crm", "Sales Dashboard"], ["/sales-crm/dashboard", "Sales Dashboard"], ["/sales-crm/leads", "Leads"], ["/sales-crm/leads/abc", "Leads"],
    ["/sales-crm/requirements-sourcing", "Requirement Sourcing"], ["/sales-crm/requirements-sourcing/r1", "Requirement Sourcing"],
    ["/sales-crm/deals", "Deals"], ["/sales-crm/database", "Database"], ["/sales-crm/settings", "Settings"],
    ["/sales-crm/clients", "Clients"], ["/sales-crm/clients/c1", "Clients"],
    ["/sales-crm/trainers", "Trainers"], ["/sales-crm/trainers/t1", "Trainers"],
  ])("%s is headed %s", (path, heading) => {
    mockPath = path;
    entitle([]);
    renderTopbar();
    expect(headingOf()).toBe(heading);
  });

  it("Clients and Trainers, list and detail, never fall back to the Dashboard heading", () => {
    for (const path of ["/sales-crm/clients", "/sales-crm/clients/c1", "/sales-crm/trainers", "/sales-crm/trainers/t1"]) {
      mockPath = path;
      entitle([]);
      const view = renderTopbar();
      expect(headingOf()).not.toBe("Dashboard");
      view.unmount();
    }
  });

  it("a look-alike path does not take another page's heading", () => {
    mockPath = "/sales-crm/clients-old";
    entitle([]);
    renderTopbar();
    expect(headingOf()).not.toBe("Clients");
  });

  it("every CRM menu page has a heading and an icon entry in the source, Clients and Trainers with their own icons", () => {
    const source = readSource("components", "Topbar.tsx");
    for (const route of CRM_ROUTES) expect(source.split(`'${route.href}':`).length - 1).toBeGreaterThanOrEqual(2); // PAGE_ICONS and PAGE_LABELS
    expect(source).toContain("'/sales-crm/clients': Building2");
    expect(source).toContain("'/sales-crm/trainers': GraduationCap");
  });
});


describe("familiar Leads header actions", () => {
  const addLead = () => screen.queryByRole("button", { name: "Add lead" });
  const addLinkedInLead = () => screen.queryByRole("button", { name: "Add LinkedIn lead" });
  it.each([
    ["/sales-crm/leads", "/sales-crm/leads", true], ["/sales-crm/leads/abc", "/sales-crm/leads", true], ["/sales-crm/leads/a/b", "/sales-crm/leads", true],
    ["/sales-crm/leads-evil", "/sales-crm/leads", false], ["/sales-crm/leadsX", "/sales-crm/leads", false], ["/sales-crm/leads_old", "/sales-crm/leads", false],
    ["/sales-crm/leads.json", "/sales-crm/leads", false], ["/sales-crm/leads%2Fx", "/sales-crm/leads", false], ["/sales-crm/lead", "/sales-crm/leads", false],
    ["/sales-crm/leads", "/sales-crm/leads/", false], ["/x/sales-crm/leads", "/sales-crm/leads", false], ["", "/sales-crm/leads", false],
  ])("isPageOrChild(%p, %p) is %p", (path, base, expected) => { expect(isPageOrChild(path, base)).toBe(expected); });


  it.each([["/sales-crm/leads"], ["/sales-crm/leads/abc"], ["/sales-crm/leads/abc/def"]])("shows Add Lead on %s", (path) => {
    mockPath = path;
    entitle(["leads.create"]);
    renderTopbar();
    expect(addLead()).toBeInTheDocument();
    expect(addLinkedInLead()).toBeInTheDocument();
  });

  it.each([
    ["/sales-crm/leads-evil"], ["/sales-crm/leadsX"], ["/sales-crm/leads_old"], ["/sales-crm/leads.json"], ["/sales-crm/leads%2Fx"],
    ["/sales-crm"], ["/sales-crm/dashboard"], ["/sales-crm/deals"], ["/sales-crm/clients"], ["/sales-crm/database"], ["/other/leads"],
  ])("shows no Add Lead on %s", (path) => {
    mockPath = path;
    entitle(["leads.create", "leads.import", "database.import"]);
    renderTopbar();
    expect(addLead()).not.toBeInTheDocument();
    expect(addLinkedInLead()).not.toBeInTheDocument();
  });

  it("the two create actions open their existing secure forms", () => {
    mockPath = "/sales-crm/leads";
    entitle(["leads.create"]);
    renderTopbar();
    fireEvent.click(addLead() as HTMLElement);
    expect(push).toHaveBeenCalledWith("/sales-crm/leads?action=add");
    fireEvent.click(addLinkedInLead() as HTMLElement);
    expect(push).toHaveBeenCalledWith("/sales-crm/leads?action=add-linkedin");
  });

  it("gates import and both create entries by their evaluated actions", () => {
    mockPath = "/sales-crm/leads";
    entitle(["leads.import"]);
    const importOnly = renderTopbar();
    expect(importButton()).toBeInTheDocument();
    expect(addLead()).not.toBeInTheDocument();
    expect(addLinkedInLead()).not.toBeInTheDocument();
    importOnly.unmount();

    entitle(["leads.create"]);
    renderTopbar();
    expect(importButton()).not.toBeInTheDocument();
    expect(addLead()).toBeInTheDocument();
    expect(addLinkedInLead()).toBeInTheDocument();
  });

  it("the source matches the Leads route only through the shared exact-or-child helper", () => {
    const source = readSource("components", "Topbar.tsx");
    expect(source).toMatch(/const onLeadsPage = isPageOrChild\(pathname, '\/sales-crm\/leads'\)/);
    expect(source).toMatch(/const showAddLead = onLeadsPage && canCreateLeads/);
    expect(source).not.toMatch(/onLeadsPage = pathname\.startsWith/);
    expect(source).toMatch(/isPageOrChild\(pathname, '\/sales-crm\/leads'\)\) return 'leads\.import'/);
  });
});

describe("F-U12 browser-only behaviour is gone", () => {
  it("writes nothing to the browser audit log or any storage during interactions", () => {
    entitle(["leads.import"]);
    localStorage.setItem("salescrm_audit_logs", JSON.stringify([{ id: "keep" }]));
    const before = JSON.stringify({ ...localStorage });
    const setItem = jest.spyOn(Storage.prototype, "setItem");
    renderTopbar();
    fireEvent.click(importButton() as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /My Dashboards/ }));
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Settings/ }));
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /My Profile/ }));
    fireEvent.change(screen.getByPlaceholderText(/Search/), { target: { value: "acme" } });
    fireEvent.submit(screen.getByPlaceholderText(/Search/).closest("form") as HTMLFormElement);
    expect(setItem).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    expect(localStorage.getItem("salescrm_audit_logs")).toBe(JSON.stringify([{ id: "keep" }]));
    setItem.mockRestore();
  });

  it("the source neither imports nor calls logAction, and holds no mock bell, local-data badge or location storage", () => {
    const source = readSource("components", "Topbar.tsx");
    expect(source).not.toMatch(/logAction/);
    expect(source).not.toMatch(/salescrm_audit_logs|localStorage|sessionStorage/);
    expect(source).not.toMatch(/Mock notifications|New lead assigned|Maintenance at 10 PM|Mark all read|markNotificationsRead/);
    expect(source).not.toMatch(/Phase 1|Local data|showsLocalData|user-location-store/);
    expect(source).not.toMatch(/ROLE_LABELS/);
  });

  it("renders no mock bell rows, local-data badge or permission-refusal modal", () => {
    mockPath = "/sales-crm/analytics";
    entitle([]);
    renderTopbar();
    for (const text of [/Phase 1/, /Local data/, /New lead assigned/, /Maintenance at 10 PM/, /do not have permission/i]) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Notifications/ })).not.toBeInTheDocument(); // no bell of its own
  });
});

describe("the injected bell slot and the account label", () => {
  it("renders the supplied bell exactly once in the Topbar, and nothing when none is supplied", () => {
    entitle([]);
    const { unmount } = renderTopbar({ notificationBell: <button data-testid="injected-bell" aria-label="Notifications, 2 unread" /> });
    expect(screen.getAllByTestId("injected-bell")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Notifications/ })).toHaveLength(1);
    unmount();
    renderTopbar();
    expect(screen.queryByRole("button", { name: /^Notifications/ })).not.toBeInTheDocument();
  });

  it("shows the person's position and never exposes CRM functions or the access role", () => {
    entitle([], ["SALES", "PRE_SALES"]);
    mockUser = { ...mockUser, role: "SUPER_ADMIN", designation: "Regional Sales Head", position: "Regional Sales Head" };
    renderTopbar();
    expect(screen.getByText("Regional Sales Head")).toBeInTheDocument();
    expect(screen.queryByText("Sales, Pre-Sales")).not.toBeInTheDocument();
    expect(screen.queryByText(/Super Admin|Administrator|Employee/i)).not.toBeInTheDocument();
  });

  it("shows the CRM display name together with the business position, and neither the Apex name nor the access role", () => {
    entitle([], ["SALES"]);
    // useAuth already resolves the CRM name server-side projection (see crm-display-name.test.tsx); the topbar just renders it.
    mockUser = { ...mockUser, name: "Sudhir Admin", role: "SUPER_ADMIN", designation: "Founder", position: "Founder" };
    renderTopbar();
    expect(screen.getAllByText("Sudhir Admin").length).toBeGreaterThan(0);
    expect(screen.getByText("Founder")).toBeInTheDocument();
    expect(screen.queryByText(/Sudhir SuperAdmin/)).not.toBeInTheDocument();
    expect(screen.queryByText(/SUPER ADMIN|Super Admin/)).not.toBeInTheDocument();
  });

  it("uses an honest position fallback and still hides functions when designation is absent", () => {
    entitle([], ["SALES", "PRE_SALES", "LEADERSHIP"]);
    mockUser = { ...mockUser, designation: null, position: null };
    renderTopbar();
    expect(screen.getByText("Position not set")).toBeInTheDocument();
    expect(screen.queryByText(/Sales|Pre-Sales|Leadership/)).not.toBeInTheDocument();
  });

  it("the shell package opens no socket and imports nothing from frontend/", () => {
    for (const file of ["components/Topbar.tsx", "components/SalesCrmShell.tsx", "components/Sidebar.tsx"]) {
      const source = readSource(...file.split("/"));
      expect(source).not.toMatch(/socket\.io-client|useSocket/);
      // import lines only (comments may mention frontend/): nothing from the app layer
      expect(source).not.toMatch(/^import [^\n]* from ['"](@\/|(\.\.\/)+frontend\/)/m);
    }
  });
});

describe("F-U14 account menu", () => {
  const open = () => { const button = screen.getByRole("button", { name: "Account menu" }); fireEvent.click(button); return button; };

  it("has menu semantics: a labelled button that controls a menu of menuitems", () => {
    entitle([]);
    renderTopbar();
    const button = screen.getByRole("button", { name: "Account menu" });
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("menu", { name: "Account" });
    expect(menu).toHaveAttribute("id", button.getAttribute("aria-controls"));
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent?.trim())).toEqual(["My Profile", "Refresh Location", "My Dashboards", "Settings", "Log out"]);
  });

  it("opening focuses the first item; ArrowDown/ArrowUp move and wrap; Home and End jump", () => {
    entitle([]);
    renderTopbar();
    open();
    const items = screen.getAllByRole("menuitem");
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0], { key: "ArrowDown" }); expect(items[1]).toHaveFocus();
    fireEvent.keyDown(items[1], { key: "ArrowDown" }); expect(items[2]).toHaveFocus();
    fireEvent.keyDown(items[2], { key: "End" }); expect(items[4]).toHaveFocus();
    fireEvent.keyDown(items[4], { key: "ArrowDown" }); expect(items[0]).toHaveFocus(); // wraps
    fireEvent.keyDown(items[0], { key: "ArrowUp" }); expect(items[4]).toHaveFocus(); // wraps back
    fireEvent.keyDown(items[4], { key: "Home" }); expect(items[0]).toHaveFocus();
  });

  it("ArrowDown on the closed button opens it on the first item and ArrowUp on the last", () => {
    entitle([]);
    renderTopbar();
    const button = screen.getByRole("button", { name: "Account menu" });
    button.focus();
    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(screen.getAllByRole("menuitem")[0]).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(button).toHaveFocus();
    fireEvent.keyDown(button, { key: "ArrowUp" });
    expect(screen.getAllByRole("menuitem")[4]).toHaveFocus();
  });

  it("refreshes the current device location without persisting coordinates", async () => {
    getCurrentPosition.mockImplementationOnce((success: PositionCallback) => success({
      coords: { latitude: 18.5204, longitude: 73.8567, accuracy: 12.4 },
      timestamp: Date.now(),
    } as GeolocationPosition));
    const refreshed = jest.fn();
    window.addEventListener("salescrm:location-refreshed", refreshed);
    const setItem = jest.spyOn(Storage.prototype, "setItem");
    entitle([]);
    renderTopbar();
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Refresh Location" }));
    expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 });
    expect(await screen.findByRole("status")).toHaveTextContent("Location refreshed · accuracy 12 m");
    expect((refreshed.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ latitude: 18.5204, longitude: 73.8567, accuracy: 12.4 });
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
    window.removeEventListener("salescrm:location-refreshed", refreshed);
  });

  it("reports a denied location permission and keeps the account menu usable", async () => {
    getCurrentPosition.mockImplementationOnce((_success: PositionCallback, failure: PositionErrorCallback) => failure({ code: 1 } as GeolocationPositionError));
    entitle([]);
    renderTopbar();
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Refresh Location" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Location permission was denied.");
    expect(screen.getByRole("menuitem", { name: "Refresh Location" })).toBeEnabled();
  });

  it("Escape closes the menu and returns focus to its button", () => {
    entitle([]);
    renderTopbar();
    const button = open();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("a press outside closes it, and Tab closes it without trapping focus", () => {
    entitle([]);
    renderTopbar();
    open();
    fireEvent.mouseDown(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    open();
    fireEvent.keyDown(screen.getAllByRole("menuitem")[0], { key: "Tab" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("clicking the button again closes it", () => {
    entitle([]);
    renderTopbar();
    const button = open();
    fireEvent.click(button);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("My Profile goes to /profile and closes the menu; the other items keep their destinations", () => {
    entitle([]);
    renderTopbar();
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: /My Profile/ }));
    expect(push).toHaveBeenLastCalledWith("/profile");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    open(); fireEvent.click(screen.getByRole("menuitem", { name: /Settings/ }));
    expect(push).toHaveBeenLastCalledWith("/sales-crm/settings");
    open(); fireEvent.click(screen.getByRole("menuitem", { name: /My Dashboards/ }));
    expect(push).toHaveBeenLastCalledWith("/sales-crm/dashboard");
    open(); fireEvent.click(screen.getByRole("menuitem", { name: /Log out/ }));
    expect(logout).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/login");
  });

  it("My Dashboards on the dashboard refreshes it through the existing local event instead of navigating", () => {
    mockPath = "/sales-crm/dashboard";
    entitle([]);
    const refresh = jest.fn();
    window.addEventListener("salescrm:refresh-dashboard", refresh);
    renderTopbar();
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: /My Dashboards/ }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    window.removeEventListener("salescrm:refresh-dashboard", refresh);
  });

  it("the import button is a native button: focusable and operable with the keyboard", async () => {
    entitle(["leads.import"]);
    renderTopbar();
    const button = importButton() as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    button.focus();
    expect(button).toHaveFocus();
    // A native button turns Enter/Space into a click; fireEvent.click is what the browser dispatches.
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId("lead-import-dialog")).toBeInTheDocument());
  });
});

describe("S7 Topbar accessibility", () => {
  it("the menu button reports the drawer state and names the drawer it controls", () => {
    entitle([]);
    const { rerender } = renderTopbar({ mobileOpen: false, sidebarId: "sales-crm-sidebar" });
    const button = screen.getByRole("button", { name: "Toggle menu" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", "sales-crm-sidebar");
    rerender(<Topbar onToggleMobile={jest.fn()} mobileOpen sidebarId="sales-crm-sidebar" />);
    expect(screen.getByRole("button", { name: "Toggle menu" })).toHaveAttribute("aria-expanded", "true");
  });

  it("the menu button is a real button of type button", () => {
    entitle([]);
    renderTopbar();
    expect(screen.getByRole("button", { name: "Toggle menu" })).toHaveAttribute("type", "button");
  });

  it.each([
    ["/sales-crm/leads", "Search leads, companies, contacts"],
    ["/sales-crm/dashboard", "Search leads, deals, companies"],
    ["/sales-crm/database", "Search database records"],
    ["/sales-crm/clients", "Search clients"],
    ["/sales-crm/trainers", "Search trainers and skills"],
    ["/sales-crm/deals", "Search deals, companies"],
    ["/sales-crm/requirements-sourcing", "Search requirements"],
  ])("the search field on %s has an accessible name (%s)", (path, name) => {
    mockPath = path;
    entitle([]);
    renderTopbar();
    expect(screen.getByRole("searchbox", { name })).toBeInTheDocument();
  });

  it.each([["/sales-crm/analytics"], ["/sales-crm/settings"], ["/sales-crm/clients/c1"], ["/sales-crm/trainers/t1"], ["/sales-crm/leads/l1"]])("%s renders no decorative search field", (path) => {
    mockPath = path;
    entitle([]);
    renderTopbar();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("submits a same-page search to both the URL and the real page filter", () => {
    mockPath = "/sales-crm/clients";
    mockSearchParams = new URLSearchParams("sort=name");
    entitle([]);
    const seen = jest.fn();
    window.addEventListener("salescrm:shell-search", seen);
    renderTopbar();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search clients" }), { target: { value: "  Acme Corp  " } });
    fireEvent.submit(screen.getByRole("searchbox", { name: "Search clients" }).closest("form") as HTMLFormElement);
    expect(push).toHaveBeenCalledWith("/sales-crm/clients?sort=name&search=Acme+Corp");
    expect((seen.mock.calls[0][0] as CustomEvent).detail).toEqual({ pathname: "/sales-crm/clients", query: "Acme Corp" });
    window.removeEventListener("salescrm:shell-search", seen);
  });

  it("the Dashboard search opens the canonical Leads result page", () => {
    mockPath = "/sales-crm/dashboard";
    entitle([]);
    renderTopbar();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search leads, deals, companies" }), { target: { value: "zen" } });
    fireEvent.submit(screen.getByRole("searchbox", { name: "Search leads, deals, companies" }).closest("form") as HTMLFormElement);
    expect(push).toHaveBeenCalledWith("/sales-crm/leads?search=zen");
  });

  it.each([
    ["/sales-crm", "/sales-crm/leads", "Search leads, deals, companies..."],
    ["/sales-crm/clients", "/sales-crm/clients", "Search clients..."],
    ["/sales-crm/settings", null, null],
    ["/sales-crm/clients/c1", null, null],
  ])("has an honest search contract for %s", (path, target, placeholder) => {
    expect(shellSearchTarget(path)).toBe(target);
    expect(shellSearchPlaceholder(path)).toBe(placeholder);
  });

  it("the account menu items carry the touch-target class, and the import icon is hidden from assistive technology", () => {
    mockPath = "/sales-crm/leads";
    entitle(["leads.import"]);
    renderTopbar();
    expect(importButton()?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    for (const item of screen.getAllByRole("menuitem")) expect(item.className).toMatch(/topbar-menu-item/);
  });
});

describe("Quick Add in the top bar (moved from the Dashboard header, 2026-11-30)", () => {
  const renderWithQueries = (props: Record<string, unknown> = {}) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return render(<QueryClientProvider client={client}><Topbar onToggleMobile={jest.fn()} {...props} /></QueryClientProvider>);
  };
  const quickAdd = () => screen.queryByRole("button", { name: "Quick Add" });

  it.each([["/sales-crm"], ["/sales-crm/dashboard"], ["/sales-crm/settings"], ["/sales-crm/database"]])("%s: every authorized CRM user gets it, immediately before the theme and notification controls", (path) => {
    mockPath = path;
    entitle([]);
    renderWithQueries({ notificationBell: <button type="button">Notifications</button> });
    const button = quickAdd();
    expect(button).toBeInTheDocument();
    const theme = screen.getByRole("button", { name: "Switch to dark theme" });
    expect(button?.nextElementSibling).toBe(theme);
    expect(theme.nextElementSibling).toBe(screen.getByRole("button", { name: "Notifications" }));
    expect(button?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it.each([["/sales-crm/leads"], ["/sales-crm/leads/lead-1"]])("%s: not on the Leads page, which already has Add Lead and Add LinkedIn Lead (2026-12-02)", (path) => {
    mockPath = path;
    entitle(["leads.create"]);
    renderWithQueries();
    expect(quickAdd()).toBeNull();
  });

  it("is not offered without Sales CRM workspace access", () => {
    mockPath = "/sales-crm/dashboard";
    mockEntitlement = { hasWorkspaceAccess: false, actions: ["crm.workspace.open"], functions: [] };
    renderWithQueries();
    expect(quickAdd()).toBeNull();
  });

  it("opens the existing Quick Add popup; Escape keeps it, × closes it and focus returns to the button", async () => {
    mockPath = "/sales-crm/dashboard";
    entitle(["leads.create"]);
    renderWithQueries();
    const button = quickAdd() as HTMLButtonElement;
    button.focus();
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: /Quick Add/ });
    expect(within(dialog).getByRole("button", { name: /Continue to Add Lead/ })).toBeEnabled();
    // Quick Add holds a choice and a lead pick (a small form): Escape keeps it, × closes it.
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: /Quick Add/ })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Quick Add/ })).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it("there is one Quick Add implementation: the shared popup; the Dashboard no longer carries its own", () => {
    expect(readSource("components", "Topbar.tsx")).toMatch(/from '@apex\/sales-crm-shared\/components\/QuickAdd'/);
    expect(existsSync(join(__dirname, "..", "..", "..", "dashboard", "frontend", "components", "QuickAdd.tsx"))).toBe(false);
    expect(readFileSync(join(__dirname, "..", "..", "..", "dashboard", "frontend", "components", "SalesCrmDashboard.tsx"), "utf8")).not.toMatch(/import QuickAdd|<QuickAdd/);
  });

  it("keeps a 44px touch target below 1024px", () => {
    const css = readSource("styles", "shell.module.css").replace(/\s+/g, " ");
    expect(css).toMatch(/\.topbar-quick-add \{ min-width: 44px; min-height: 44px; \}/);
  });
});

describe("TechnoEdge Green (chosen in Apex Settings) has no dark version", () => {
  const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "Account menu" }));

  it("Night Blue: the toggle and the account-menu Dark button work as before", () => {
    renderTopbar();
    fireEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
    openMenu();
    const dark = screen.getByRole("button", { name: "Dark" });
    expect(dark).toBeEnabled();
    expect(screen.queryByText(/Green is set in Apex Settings/)).not.toBeInTheDocument();
  });

  it("Green: the toggle does nothing and says why; the menu's Dark is disabled with a visible reason and a link to settings", () => {
    mockPalette = "green";
    renderTopbar();
    const toggle = screen.getByRole("button", { name: "Switch to dark theme" });
    expect(toggle).toHaveAttribute("aria-disabled", "true");
    expect(toggle).toHaveAccessibleDescription("Green is set in Apex Settings and has no dark version");
    fireEvent.click(toggle);
    expect(setTheme).not.toHaveBeenCalled();
    openMenu();
    const dark = screen.getByRole("button", { name: "Dark" });
    expect(dark).toBeDisabled();
    expect(dark).toHaveAccessibleDescription(/Green is set in Apex Settings and has no dark version/);
    expect(screen.getByRole("button", { name: "Light" })).toBeEnabled();
    const link = screen.getByRole("link", { name: "Open Display & theme" });
    expect(link).toHaveAttribute("href", "/settings?tab=appearance");
    fireEvent.click(link);
    expect(push).toHaveBeenCalledWith("/settings?tab=appearance");
  });
});

describe("Leads buttons in the Apex top bar (owner, 17 Dec 2026)", () => {
  const show = () => render(<QueryClientProvider client={new QueryClient()}><Topbar embedded onToggleMobile={jest.fn()} /></QueryClientProvider>);
  const withSlot = () => { const slot = document.createElement("div"); slot.id = PAGE_ACTIONS_SLOT_ID; document.body.appendChild(slot); return slot; };
  afterEach(() => document.getElementById(PAGE_ACTIONS_SLOT_ID)?.remove());
  const names = (root: HTMLElement) => within(root).queryAllByRole("button").map((b) => b.getAttribute("aria-label"));

  it("puts Import, Add LinkedIn Lead and Add Lead there, in that order, only for the actions held", () => {
    mockPath = "/sales-crm/leads";
    const slot = withSlot();
    entitle(["leads.import", "leads.create"]);
    const { unmount } = show();
    expect(names(slot)).toEqual(["Import leads", "Add LinkedIn lead", "Add lead"]);
    fireEvent.click(within(slot).getByRole("button", { name: "Add lead" }));
    expect(push).toHaveBeenCalledWith("/sales-crm/leads?action=add");
    unmount();
    entitle(["leads.view"]);
    show();
    expect(names(slot)).toEqual([]);
  });

  it("keeps them on the page when there is no such bar", () => {
    mockPath = "/sales-crm/leads";
    entitle(["leads.create"]);
    const { container } = show();
    expect(names(container)).toEqual(["Add LinkedIn lead", "Add lead"]);
  });

  it("the slot's name matches the Apex top bar's element", () => {
    const apex = readFileSync(join(__dirname, "..", "..", "..", "..", "..", "..", "frontend", "components", "layout", "topbar.tsx"), "utf8");
    expect(apex).toContain(`id="${PAGE_ACTIONS_SLOT_ID}"`);
  });
});
