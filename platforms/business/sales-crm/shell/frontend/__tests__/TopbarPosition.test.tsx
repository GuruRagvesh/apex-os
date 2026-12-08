/**
 * The top-right position line shows the Apex-resolved position (`user.position`) and nothing else:
 * never the CRM membership label, CRM functions or the Apex role name.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import Topbar from "../components/Topbar";

let mockUser: any;
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => "/sales-crm/leads", useSearchParams: () => new URLSearchParams() }));
jest.mock("@apex/sales-crm-shared", () => ({ ...jest.requireActual("@apex/sales-crm-shared"), useAuth: () => ({ user: mockUser, logout: jest.fn() }) }));
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "leads.view"], functions: ["SALES", "LEADERSHIP"], roleLabel: "Sales Head" } }),
  functionLabel: (id: string) => id,
  salesCrmImportExportApi: { leadImport: jest.fn(), history: jest.fn() },
  SALES_CRM_SAFE_PATHS: [],
}));
jest.mock("../../../shared/frontend/components/ImportWorkflowDialog", () => ({ __esModule: true, default: () => null }));
jest.mock("../lib/theme", () => ({ useTheme: () => ({ theme: "dark", setTheme: jest.fn() }) }));

const css = readFileSync(join(__dirname, "..", "styles", "shell.module.css"), "utf8").replace(/\r\n/g, "\n");
const source = readFileSync(join(__dirname, "..", "components", "Topbar.tsx"), "utf8");
function rule(selector: string): string {
  const escaped = selector.replace(/[.\[\]()*>:]/g, (char) => `\\${char}`);
  const all = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  return all.length ? all[all.length - 1][1] : "";
}
const person = (over: Record<string, unknown> = {}) => ({ id: "u1", name: "Paresh Placeman", email: "p@x.test", role: "ADMIN", designation: "Chief Executive Officer", position: "Chief Executive Officer", ...over });
const pill = () => document.querySelector('[class*="topbar-user-role"]') as HTMLElement;
const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "Account menu" }));

beforeEach(() => { mockUser = person(); });

describe("the top-right position line", () => {
  it("shows the canonical Apex position exactly", () => {
    render(<Topbar onToggleMobile={jest.fn()} />);
    expect(pill()).toHaveTextContent("Chief Executive Officer");
  });

  it("ignores the CRM membership label, CRM functions and the Apex role name", () => {
    mockUser = person({ role: "SUPER_ADMIN", designation: null, position: null });
    render(<Topbar onToggleMobile={jest.fn()} />);
    expect(pill()).toHaveTextContent("Position not set"); // the entitlement carries roleLabel "Sales Head" and functions; none becomes a position
    expect(screen.queryByText(/Sales Head|Leadership|Super Admin|SUPER_ADMIN/i)).not.toBeInTheDocument();
  });

  it.each([[null], [undefined], [""], ["   "], ["\n\t"]])("reads 'Position not set' for a missing or blank position (%p)", (value) => {
    mockUser = person({ designation: value, position: value });
    render(<Topbar onToggleMobile={jest.fn()} />);
    expect(pill()).toHaveTextContent("Position not set");
    expect(pill().className).toMatch(/topbar-user-role-muted/);
  });

  it("trims surrounding whitespace and keeps the value otherwise intact", () => {
    mockUser = person({ position: "  Corporate Training Lead  " });
    render(<Topbar onToggleMobile={jest.fn()} />);
    expect(pill().textContent).toBe("Corporate Training Lead");
  });

  it("changes when the signed-in user's position changes (a refreshed auth value)", () => {
    const { rerender } = render(<Topbar onToggleMobile={jest.fn()} />);
    expect(pill()).toHaveTextContent("Chief Executive Officer");
    mockUser = person({ position: "Chief of Staff", designation: "Chief of Staff" });
    rerender(<Topbar onToggleMobile={jest.fn()} />);
    expect(pill()).toHaveTextContent("Chief of Staff");
  });

  it("keeps the profile name and the account menu unchanged", () => {
    render(<Topbar onToggleMobile={jest.fn()} />);
    expect(screen.getAllByText("Paresh Placeman").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Account menu" })).toHaveAttribute("aria-haspopup", "menu");
  });
});

describe("a long position", () => {
  const LONG = "Senior Vice President of Corporate Training, Delivery Operations and Strategic Client Partnerships";

  it("carries the full value in a tooltip on the top-right line and in the account menu", () => {
    mockUser = person({ position: LONG, designation: LONG });
    render(<Topbar onToggleMobile={jest.fn()} />);
    expect(pill()).toHaveAttribute("title", LONG);
    openMenu();
    const menuLine = screen.getAllByText(LONG).find((node) => node !== pill())!;
    expect(menuLine).toHaveAttribute("title", LONG);
  });

  it("is truncated inside its own box so it cannot overlap the notification bell, avatar or page controls", () => {
    const details = rule(".topbar-user-details");
    expect(details).toMatch(/min-width: 0/);
    expect(details).toMatch(/max-width: 220px/);
    const role = rule(".topbar-user-role");
    for (const declaration of [/max-width: 100%/, /overflow: hidden/, /text-overflow: ellipsis/, /white-space: nowrap/]) expect(role).toMatch(declaration);
    expect(rule(".topbar-user-name")).toMatch(/text-overflow: ellipsis/);
    expect(rule(".topbar-account-position")).toMatch(/overflow-wrap: anywhere/);
  });

  it("uses theme tokens only: no fixed colours, and no black background, in either theme", () => {
    for (const selector of [".topbar-user-details", ".topbar-user-role", ".topbar-user-name", ".topbar-account-position"]) {
      expect(rule(selector)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|:\s*(?:white|black)\b/);
    }
    expect(rule(".topbar-account-position")).toMatch(/color: var\(--color-text-secondary\)/);
    expect(rule(".topbar-user-name")).toMatch(/color: var\(--color-text-primary\)/);
    expect(rule(".topbar-user-role")).toMatch(/background: var\(--color-primary-soft\)/);
    expect(rule(".topbar-user-role-muted")).toMatch(/background: transparent/);
  });
});

describe("no separate CRM position", () => {
  it("the Topbar has no position input or edit control and reads only user.position", () => {
    render(<Topbar onToggleMobile={jest.fn()} />);
    openMenu();
    expect(screen.queryByRole("textbox", { name: /position|designation/i })).not.toBeInTheDocument();
    expect(source).toMatch(/user\.position/);
    expect(source).not.toMatch(/user\.designation|roleLabel|\.functions\b.*position/);
    expect(within(document.body).queryByRole("button", { name: /edit position/i })).not.toBeInTheDocument();
  });
});
