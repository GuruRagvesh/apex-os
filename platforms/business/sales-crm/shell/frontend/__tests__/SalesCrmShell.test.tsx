/**
 * WP-20 S7: the shell's mobile navigation drawer and its accessibility semantics.
 * Since 14 Dec 2026 the CRM opens inside the main Apex screen (layout "embedded", the default); these drawer tests now
 * mount the kept, switched-off "standalone" layout explicitly. The embedded layout has its own tests at the end.
 *   - the menu button has state (aria-expanded) and controls the sidebar (aria-controls = its id)
 *   - opening moves focus to the first navigation link, Tab stays inside the drawer, Escape closes it and returns focus
 *   - the overlay is aria-hidden and closes the drawer; the sidebar and nav are labelled; the current page is marked
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SalesCrmShell from "../components/SalesCrmShell";

let mockPath = "/sales-crm/leads";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => mockPath,
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("next/link", () => ({ __esModule: true, default: ({ children, href, onClick, ...rest }: any) => <a href={href} onClick={(e) => { e.preventDefault(); onClick?.(e); }} {...rest}>{children}</a> }));
jest.mock("@apex/sales-crm-shared", () => ({ APP_NAME: "Sales CRM", useAuth: () => ({ user: { id: "u1", name: "Asha Rao", email: "a@x.test", role: "EMPLOYEE" }, logout: jest.fn() }) }));
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view", "deals.work", "clients.view"], functions: ["SALES"] } }),
  functionLabel: (id: string) => id,
  salesCrmImportExportApi: { leadImport: jest.fn(), history: jest.fn() },
}));
jest.mock("../../../shared/frontend/components/ImportWorkflowDialog", () => ({ __esModule: true, default: () => null }));

const ENTITLEMENT = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view", "deals.work", "clients.view"] };
const mount = (entitlement = ENTITLEMENT) => render(<SalesCrmShell layout="standalone" entitlement={entitlement}><div>page</div></SalesCrmShell>);
const mountEmbedded = () => render(<SalesCrmShell entitlement={ENTITLEMENT} notificationBell={<button type="button">Bell</button>}><div>page</div></SalesCrmShell>);
const hamburger = () => screen.getByRole("button", { name: "Toggle menu" });
const sidebar = () => document.getElementById("sales-crm-sidebar") as HTMLElement;
const sidebarFocusables = () => Array.from(sidebar().querySelectorAll<HTMLElement>("a[href], button:not([disabled])"));

beforeEach(() => { mockPath = "/sales-crm/leads"; localStorage.clear(); });

describe("semantics", () => {
  it("the sidebar has the id the menu button controls, and landmark labels", () => {
    mount();
    expect(sidebar()).toBeInTheDocument();
    expect(sidebar().tagName).toBe("ASIDE");
    expect(sidebar()).toHaveAttribute("aria-label", "Sales CRM navigation");
    expect(within(sidebar()).getByRole("navigation", { name: "Sales CRM pages" })).toBeInTheDocument();
  });

  it("marks only the current page with aria-current", () => {
    mount();
    const current = within(sidebar()).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.textContent?.trim())).toEqual(["Leads"]);
  });

  it("Pipeline starts collapsed: aria-expanded is false and Clients is not rendered", () => {
    mount();
    const pipeline = within(sidebar()).getByRole("button", { name: "Pipeline" });
    expect(pipeline).toHaveAttribute("aria-expanded", "false");
    expect(pipeline).toHaveAttribute("aria-controls", "sales-crm-pipeline-children");
    expect(within(sidebar()).queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
    expect(document.getElementById("sales-crm-pipeline-children")).toBeNull();
  });

  it("clicking Pipeline expands it with the canonical Clients child, and clicking again collapses it", () => {
    mount();
    const pipeline = within(sidebar()).getByRole("button", { name: "Pipeline" });
    const chevron = () => pipeline.querySelector(".lucide-chevron-down") as SVGElement;
    const closedChevron = chevron().getAttribute("class");
    fireEvent.click(pipeline);
    expect(pipeline).toHaveAttribute("aria-expanded", "true");
    expect(within(sidebar()).getByRole("link", { name: "Clients" })).toHaveAttribute("href", "/sales-crm/clients");
    expect(chevron().getAttribute("class")).not.toBe(closedChevron); // the chevron rotates open
    fireEvent.click(pipeline);
    expect(pipeline).toHaveAttribute("aria-expanded", "false");
    expect(within(sidebar()).queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
    expect(chevron().getAttribute("class")).toBe(closedChevron);
  });

  it("stays collapsed on a refresh of the Clients page; once opened, Clients keeps its active-page marking", () => {
    mockPath = "/sales-crm/clients";
    mount();
    const pipeline = within(sidebar()).getByRole("button", { name: "Pipeline" });
    expect(pipeline).toHaveAttribute("aria-expanded", "false");
    expect(within(sidebar()).queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
    fireEvent.click(pipeline);
    expect(within(sidebar()).getByRole("link", { name: "Clients" })).toHaveAttribute("aria-current", "page");
  });

  it("keyboard activation (Enter and Space on the native button) toggles Pipeline", async () => {
    const user = userEvent.setup();
    mount();
    const pipeline = within(sidebar()).getByRole("button", { name: "Pipeline" });
    pipeline.focus();
    await user.keyboard("{Enter}");
    expect(pipeline).toHaveAttribute("aria-expanded", "true");
    expect(within(sidebar()).getByRole("link", { name: "Clients" })).toBeInTheDocument();
    await user.keyboard(" ");
    expect(pipeline).toHaveAttribute("aria-expanded", "false");
    expect(within(sidebar()).queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
  });

  it("starts collapsed in the collapsed (icon-only) sidebar and in the mobile drawer too", () => {
    localStorage.setItem("salescrm-sidebar-collapsed", "true");
    mount();
    expect(within(sidebar()).getByRole("button", { name: "Pipeline" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(hamburger());
    expect(within(sidebar()).getByRole("button", { name: "Pipeline" })).toHaveAttribute("aria-expanded", "false");
    expect(within(sidebar()).queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
  });

  it("does not reveal Pipeline or Clients without clients.view", () => {
    mount({ hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view"] });
    expect(within(sidebar()).queryByRole("button", { name: "Pipeline" })).not.toBeInTheDocument();
    expect(within(sidebar()).queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
  });

  it("reports the live Apex workspace accurately in the footer", () => {
    mount();
    const footer = within(sidebar()).getByText("Sales CRM · All workspace pages live on Apex OS");
    expect(footer).toBeInTheDocument();
    expect(footer).toHaveAttribute("title", "Sales CRM · All workspace pages live on Apex OS");
    expect(sidebar()).not.toHaveTextContent(/pending migration/i);
  });

  it("the menu button reports its state and controls the sidebar", () => {
    mount();
    expect(hamburger()).toHaveAttribute("aria-expanded", "false");
    expect(hamburger()).toHaveAttribute("aria-controls", "sales-crm-sidebar");
    expect(document.getElementById(hamburger().getAttribute("aria-controls") as string)).toBe(sidebar());
    fireEvent.click(hamburger());
    expect(hamburger()).toHaveAttribute("aria-expanded", "true");
  });

  it("the overlay is aria-hidden, never a focusable control", () => {
    const { container } = mount();
    const overlay = container.querySelector('[class*="sidebar-overlay"]') as HTMLElement;
    expect(overlay).toBeInTheDocument();
    expect(overlay).toHaveAttribute("aria-hidden", "true");
    expect(overlay.tabIndex).toBeLessThan(0);
    expect(overlay.getAttribute("role")).toBeNull();
  });
});

describe("opening and closing the drawer", () => {
  it("focus moves to the first navigation link on open", () => {
    mount();
    fireEvent.click(hamburger());
    // The drawer opens on its first NAVIGATION link; "Back to Apex" sits above the navigation and is not where focus lands.
    const nav = within(sidebar()).getByRole("navigation", { name: "Sales CRM pages" });
    const firstLink = within(nav).getAllByRole("link")[0];
    expect(firstLink).toHaveFocus();
    expect(firstLink.textContent).toMatch(/Dashboard/);
    expect(within(sidebar()).getByRole("link", { name: "Back to Apex" })).not.toHaveFocus();
  });

  it("Escape closes it and returns focus to the menu button", () => {
    mount();
    hamburger().focus();
    fireEvent.click(hamburger());
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(hamburger()).toHaveAttribute("aria-expanded", "false");
    expect(hamburger()).toHaveFocus();
  });

  it("the overlay closes it", () => {
    const { container } = mount();
    fireEvent.click(hamburger());
    fireEvent.click(container.querySelector('[class*="sidebar-overlay"]') as HTMLElement);
    expect(hamburger()).toHaveAttribute("aria-expanded", "false");
  });

  it("choosing a page closes it", () => {
    mount();
    fireEvent.click(hamburger());
    fireEvent.click(within(sidebar()).getByRole("link", { name: /Deals/ }));
    expect(hamburger()).toHaveAttribute("aria-expanded", "false");
  });

  it("the menu button toggles it closed again", () => {
    mount();
    fireEvent.click(hamburger());
    fireEvent.click(hamburger());
    expect(hamburger()).toHaveAttribute("aria-expanded", "false");
  });

  it("Escape does nothing while the drawer is closed, and the key listener is removed on close", () => {
    const add = jest.spyOn(document, "addEventListener");
    const remove = jest.spyOn(document, "removeEventListener");
    mount();
    const keydownAdds = () => add.mock.calls.filter(([type]) => type === "keydown").length;
    const before = keydownAdds();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(hamburger()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(hamburger());
    expect(keydownAdds()).toBe(before + 1);
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(remove.mock.calls.some(([type]) => type === "keydown")).toBe(true);
    add.mockRestore(); remove.mockRestore();
  });
});

describe("focus trap while the drawer is open", () => {
  it("Tab from the last control wraps to the first; Shift+Tab from the first wraps to the last", () => {
    mount();
    fireEvent.click(hamburger());
    const nodes = sidebarFocusables();
    expect(nodes.length).toBeGreaterThan(2);
    nodes[nodes.length - 1].focus();
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(document.activeElement).toBe(nodes[0]);
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(nodes[nodes.length - 1]);
  });

  it("Tab from outside the drawer (the page behind the overlay) is brought back inside", () => {
    mount();
    fireEvent.click(hamburger());
    hamburger().focus();
    fireEvent.keyDown(hamburger(), { key: "Tab" });
    expect(sidebar().contains(document.activeElement)).toBe(true);
  });

  it("Tab inside the drawer between controls is left to the browser", () => {
    mount();
    fireEvent.click(hamburger());
    const nodes = sidebarFocusables();
    nodes[1].focus();
    const notPrevented = fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(notPrevented).toBe(true);
  });
});

describe("embedded in the main Apex screen (the default, owner 14 Dec 2026)", () => {
  it("has no CRM sidebar, no Back to Apex, no menu button, no second bell and no account menu", () => {
    mountEmbedded();
    expect(document.getElementById("sales-crm-sidebar")).toBeNull();
    expect(screen.queryByRole("link", { name: "Back to Apex" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Toggle menu" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bell" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Account menu" })).not.toBeInTheDocument();
  });

  it.each([
    ["/sales-crm", "Sales Dashboard"], ["/sales-crm/dashboard", "Sales Dashboard"], ["/sales-crm/leads", "Leads"], ["/sales-crm/journey", "Client journey"], ["/sales-crm/deals", "Deals"],
    ["/sales-crm/clients", "Clients"], ["/sales-crm/trainers", "Trainers"], ["/sales-crm/database", "Database"], ["/sales-crm/settings", "Settings"],
  ])("%s has no bar, search, theme button or Quick Add of its own; its name stays for screen readers (owner, 17 Dec 2026)", (path, name) => {
    mockPath = path;
    mountEmbedded();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /dark theme|light theme|Quick Add/ })).toBeNull();
    expect(screen.getByRole("heading", { name })).toHaveClass("sr-only");
    expect(screen.getByText("page")).toBeInTheDocument();
    expect(document.querySelector('[data-salescrm-layout="embedded"]')).toHaveClass("apex-green-section");
  });

  it("stays light for someone who saved the dark CRM theme, as there is no button to switch back", () => {
    window.localStorage.setItem("salescrm-theme", "dark");
    mountEmbedded();
    expect(document.querySelector('[data-salescrm-layout="embedded"]')).toHaveAttribute("data-salescrm-theme", "light");
    expect(window.localStorage.getItem("salescrm-theme")).toBe("dark");
    window.localStorage.removeItem("salescrm-theme");
  });

  it("adds no second main landmark (the Apex screen has one) and keeps the CRM theme tokens", () => {
    const { container } = mountEmbedded();
    expect(container.querySelector("main")).toBeNull();
    expect(container.querySelector('[data-salescrm-layout="embedded"]')).toHaveAttribute("data-salescrm-theme");
  });
});
