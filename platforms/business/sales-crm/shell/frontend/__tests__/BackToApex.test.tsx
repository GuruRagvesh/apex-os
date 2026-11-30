/**
 * "Back to Apex": the first control of the Sales CRM sidebar, to the canonical Apex dashboard.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Sidebar, { BACK_TO_APEX_HREF } from "../components/Sidebar";
import { CRM_ROUTES, canOpenRoute } from "../lib/crm-routes";

jest.mock("next/navigation", () => ({ usePathname: () => "/sales-crm/leads", useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next/link", () => ({ __esModule: true, default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a> }));
jest.mock("@apex/sales-crm-shared", () => ({ APP_NAME: "Sales CRM" }));

const css = readFileSync(join(__dirname, "..", "styles", "shell.module.css"), "utf8").replace(/\r\n/g, "\n");
const source = readFileSync(join(__dirname, "..", "components", "Sidebar.tsx"), "utf8");
function rule(selector: string): string {
  const escaped = selector.replace(/[.\[\]()*>:]/g, (char) => `\\${char}`);
  const all = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  return all.length ? all[all.length - 1][1] : "";
}

const ENTITLEMENT = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view", "deals.work", "clients.view", "analytics.view"] };
const mount = (collapsed = false, entitlement: any = ENTITLEMENT, onToggle = jest.fn()) => {
  render(<Sidebar collapsed={collapsed} onToggleCollapse={onToggle} entitlement={entitlement} />);
  return { aside: screen.getByRole("complementary", { name: "Sales CRM navigation" }), onToggle };
};

describe("Back to Apex: placement and destination", () => {
  it("is the first element of the sidebar, before the Sales CRM branding", () => {
    const { aside } = mount();
    const first = aside.firstElementChild as HTMLElement;
    expect(first.tagName).toBe("A");
    expect(first).toHaveAccessibleName("Back to Apex");
    const logo = within(aside).getByText("Sales CRM");
    expect(first.compareDocumentPosition(logo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(aside.querySelector('[class*="sidebar-logo"]')!.previousElementSibling).toBe(first);
  });

  it("goes to exactly /dashboard through a router link, in the same tab, with no history or window tricks", () => {
    mount();
    const link = screen.getByRole("link", { name: "Back to Apex" });
    expect(BACK_TO_APEX_HREF).toBe("/dashboard");
    expect(link).toHaveAttribute("href", "/dashboard");
    expect(link).not.toHaveAttribute("target");
    expect(source).toMatch(/import Link from 'next\/link'/);
    expect(source).not.toMatch(/history\.back|router\.back|window\.open|window\.location|localStorage|sessionStorage|removeItem|clear\(\)/);
  });
});

describe("Back to Apex: expanded and collapsed", () => {
  it("expanded: a left-arrow icon and the visible text 'Back to Apex'", () => {
    mount(false);
    const link = screen.getByRole("link", { name: "Back to Apex" });
    expect(link).toHaveTextContent("Back to Apex");
    const icon = link.querySelector("svg");
    expect(icon).toBeInTheDocument();
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon!.getAttribute("class")).toMatch(/arrow-left/);
    expect(link).not.toHaveAttribute("title"); // the text is visible, so no redundant tooltip
  });

  it("collapsed: icon only, the accessible name and tooltip stay 'Back to Apex'", () => {
    mount(true);
    const link = screen.getByRole("link", { name: "Back to Apex" });
    expect(link).toHaveAttribute("aria-label", "Back to Apex");
    expect(link).toHaveAttribute("title", "Back to Apex");
    expect(link.querySelector("svg")).toBeInTheDocument();
    expect(rule(".shell--collapsed .sidebar-back-label")).toMatch(/display: none/); // the label is hidden visually; the aria-label still names the link
  });

  it("keeps the logo and the collapse control, and the collapse control still works", async () => {
    const { aside, onToggle } = mount(false);
    expect(within(aside).getByText("S")).toBeInTheDocument();
    const toggle = within(aside).getByRole("button", { name: "Collapse sidebar" });
    await userEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("Back to Apex: keyboard and styling", () => {
  it("is the first tab stop and can be focused with the keyboard", async () => {
    mount();
    await userEvent.tab();
    expect(screen.getByRole("link", { name: "Back to Apex" })).toHaveFocus();
  });

  it("has a 44px minimum target, a visible focus style and uses only theme tokens", () => {
    const base = rule(".sidebar-back");
    expect(base).toMatch(/min-height: 44px/);
    expect(base).toMatch(/min-width: 44px/);
    expect(rule(".sidebar-back:focus-visible")).toMatch(/outline: 2px solid var\(--color-primary\)/);
    for (const selector of [".sidebar-back", ".sidebar-back:hover", ".sidebar-back:focus-visible", ".sidebar-back-icon", ".sidebar-back-label"]) {
      expect(rule(selector)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|:\s*(?:white|black)\b/);
    }
    expect(base).toMatch(/color: var\(--color-text-secondary\)/);
    expect(base).toMatch(/border-bottom: 1px solid var\(--color-border\)/);
  });

  it("adds no layout shift or horizontal overflow: it is a fixed-height flex row inside the overflow-hidden sidebar", () => {
    expect(rule(".sidebar-back")).toMatch(/flex-shrink: 0/);
    expect(css.match(/\n\.sidebar \{([^}]*)\}/)![1]).toMatch(/overflow: hidden/);
    expect(rule(".sidebar-back-label")).toMatch(/white-space: nowrap/);
  });
});

describe("Back to Apex: module gating is unchanged", () => {
  it("shows exactly the modules the entitlement allows, and the control never appears inside the module list", () => {
    const { aside } = mount(false);
    const nav = within(aside).getByRole("navigation", { name: "Sales CRM pages" });
    // Pipeline starts collapsed; open it so its Clients child is counted with the other permitted modules.
    const pipeline = within(nav).queryByRole("button", { name: "Pipeline" });
    if (pipeline) fireEvent.click(pipeline);
    const shown = within(nav).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(shown).toEqual(CRM_ROUTES.filter((route) => canOpenRoute(route, ENTITLEMENT)).map((route) => route.href));
    expect(shown).not.toContain("/dashboard");
    expect(within(nav).queryByRole("link", { name: "Back to Apex" })).not.toBeInTheDocument();
  });

  it("is shown for every signed-in CRM person, and the gated modules stay hidden for a person with fewer actions", () => {
    const { aside } = mount(false, { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view"] });
    expect(screen.getByRole("link", { name: "Back to Apex" })).toBeInTheDocument();
    const nav = within(aside).getByRole("navigation", { name: "Sales CRM pages" });
    expect(within(nav).queryByRole("link", { name: "Deals" })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: "Analytics" })).not.toBeInTheDocument();
  });
});
