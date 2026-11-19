/**
 * WP-20 S7: the shell's mobile navigation drawer and its accessibility semantics.
 *   - the menu button has state (aria-expanded) and controls the sidebar (aria-controls = its id)
 *   - opening moves focus to the first navigation link, Tab stays inside the drawer, Escape closes it and returns focus
 *   - the overlay is aria-hidden and closes the drawer; the sidebar and nav are labelled; the current page is marked
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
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
const mount = () => render(<SalesCrmShell entitlement={ENTITLEMENT}><div>page</div></SalesCrmShell>);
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
    const firstLink = within(sidebar()).getAllByRole("link")[0];
    expect(firstLink).toHaveFocus();
    expect(firstLink.textContent).toMatch(/Dashboard/);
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
