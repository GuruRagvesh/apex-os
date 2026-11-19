/**
 * @jest-environment node
 *
 * WP-20 S7: the responsive and focus rules, read from the style sheets themselves. These pin the rules; the browser spec
 * (e2e/tests/sales-crm-shell.spec.ts) measures the rendered sizes.
 */
import { readFileSync } from "fs";
import { join } from "path";

const root = join(__dirname, "..", "..", "..");
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");
const shell = read("shell", "frontend", "styles", "shell.module.css");
const dialog = read("shared", "frontend", "styles", "crm-dialog.module.css");
const primitives = read("shared", "frontend", "styles", "primitives.module.css");
const confirm = read("shared", "frontend", "styles", "confirm-modal.module.css");

/** Every `@media (query) { ... }` block, with its body (braces matched). */
function mediaBlocks(css: string): Array<{ query: string; body: string }> {
  const blocks: Array<{ query: string; body: string }> = [];
  const pattern = /@media\s*([^{]+)\{/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(css))) {
    let depth = 1; let i = pattern.lastIndex;
    while (i < css.length && depth > 0) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; i++; }
    blocks.push({ query: match[1].trim(), body: css.slice(pattern.lastIndex, i - 1) });
  }
  return blocks;
}
const inQuery = (css: string, query: string) => mediaBlocks(css).filter((b) => b.query === query).map((b) => b.body).join("\n");
const compact = (text: string) => text.replace(/\s+/g, " ").trim();

describe("A1 shared dialog controls: 44px up to 1023px", () => {
  it("the 44px rule lives in max-width: 1023px", () => {
    const block = compact(inQuery(dialog, "(max-width: 1023px)"));
    expect(block).toContain(".crm-dialog-close { min-width: 44px; min-height: 44px; }");
    expect(block).toMatch(/\.crm-dialog button \{ min-width: 44px; \}/);
    expect(block).toMatch(/\.crm-dialog select,[^}]*\.crm-dialog textarea \{ min-height: 44px; \}/);
  });

  it("no 44px control rule is left at the old 768px breakpoint", () => {
    expect(compact(inQuery(dialog, "(max-width: 768px)"))).not.toMatch(/44px/);
  });

  it("the 1023px boundary is exact: the query is max-width 1023px, never 1024px", () => {
    expect(mediaBlocks(dialog).some((b) => /max-width:\s*1024px/.test(b.query))).toBe(false);
    expect(mediaBlocks(shell).some((b) => /max-width:\s*1024px/.test(b.query))).toBe(false);
  });

  it("checkboxes and radios are not stretched to 44px, but keep a usable 24px target", () => {
    const block = compact(inQuery(dialog, "(max-width: 1023px)"));
    expect(block).toMatch(/input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)/);
    expect(block).toMatch(/input\[type="checkbox"\],[^}]*input\[type="radio"\] \{ min-width: 24px; min-height: 24px; \}/);
  });

  it("the dialog keeps its keyboard focus ring and the full-screen layout below 640px", () => {
    expect(compact(dialog)).toContain(".crm-dialog :focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }");
    expect(compact(inQuery(dialog, "(max-width: 639px)"))).toMatch(/height: 100vh/);
  });
});

describe("A2 modal footers", () => {
  it("every modal footer button is at least 44 x 44px below 1024px", () => {
    expect(compact(inQuery(primitives, "(max-width: 1023px)"))).toMatch(/\.ui-modal-footer \.ui-btn \{ min-height: 44px; min-width: 44px; \}/);
  });

  it("the confirmation dialog stays narrower than the shared frame", () => {
    expect(compact(confirm)).toContain("max-width: 480px !important");
  });
});

describe("A3 Topbar and Sidebar controls", () => {
  const block = compact(inQuery(shell, "(max-width: 1023px)"));

  it("the icon-control size variable is 36px by default and 44px below 1024px", () => {
    expect(compact(shell)).toMatch(/\.shell \{[^}]*--control-size: 36px;/);
    expect(block).toMatch(/\.shell \{ --control-size: 44px; \}/);
  });

  it("the Topbar's own icon buttons use the variable", () => {
    expect(compact(shell)).toMatch(/\.topbar-theme-toggle \{[^}]*width: var\(--control-size\); height: var\(--control-size\);/);
  });

  it("hamburger and theme toggle are 44 x 44, actions, account button and menu items are at least 44, below 1024px", () => {
    expect(block).toMatch(/\.topbar-hamburger,\s*\.topbar-theme-toggle \{ width: 44px; height: 44px; flex: 0 0 44px; \}/);
    expect(block).toMatch(/\.topbar-actions button,\s*\.topbar-user-info,\s*\.topbar-menu-item \{ min-width: 44px; min-height: 44px; \}/);
    expect(block).toMatch(/\.topbar-search input \{ min-height: 44px; \}/);
  });

  it("sidebar links and the collapse toggle are at least 44px below 1024px", () => {
    expect(block).toMatch(/\.sidebar-nav-item,\s*\.sidebar-toggle \{ min-height: 44px; \}/);
    expect(block).toMatch(/\.sidebar-toggle \{ min-width: 44px; \}/);
  });

  it("the old 768px block no longer carries the 44px control rules", () => {
    for (const body of mediaBlocks(shell).filter((b) => b.query === "(max-width: 768px)").map((b) => compact(b.body))) {
      expect(body).not.toMatch(/\.topbar-hamburger,\s*\.topbar-theme-toggle \{ width: 44px/);
    }
  });

  it("the narrowest Topbar hides its duplicate page title, while all action shortcuts remain", () => {
    const phone = compact(inQuery(shell, "(max-width: 480px)"));
    expect(phone).toMatch(/\.topbar-left \{ display: none; \}/);
    expect(phone).toMatch(/\.topbar-page-icon \{ display: none; \}/);
    expect(phone).not.toMatch(/topbar-import|topbar-actions/);
  });
});

describe("A4 and A5 the closed mobile drawer", () => {
  it("is out of the tab order and the accessibility tree (visibility hidden), and visible with no delay when open", () => {
    const block = compact(inQuery(shell, "(max-width: 768px)"));
    expect(block).toMatch(/\.sidebar \{ visibility: hidden; transition: transform var\(--transition-base\), visibility 0s linear 250ms; \}/);
    expect(block).toMatch(/\.shell\.shell--mobile-open \.sidebar \{ visibility: visible; transition-delay: 0s; \}/);
  });
});

describe("A4 focus entry: nothing inside the drawer animates visibility", () => {
  it("the nav links and collapse button do not use `transition: all` on phones", () => {
    const block = compact(inQuery(shell, "(max-width: 768px)"));
    expect(block).toMatch(/\.sidebar-nav-item,\s*\.sidebar-toggle \{ transition: background-color var\(--transition-fast\), color var\(--transition-fast\), border-color var\(--transition-fast\); \}/);
  });
});

describe("A13 focus visibility", () => {
  it("every Topbar and Sidebar control gets a 2px outline on keyboard focus, matching the dialogs", () => {
    expect(compact(shell)).toMatch(/\.topbar :focus-visible,\s*\.sidebar :focus-visible \{ outline: 2px solid var\(--color-primary\); outline-offset: 2px; \}/);
  });
});
