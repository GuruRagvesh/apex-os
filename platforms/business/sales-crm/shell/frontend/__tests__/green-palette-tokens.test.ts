/**
 * TechnoEdge Green token contract (spec: "Apex OS — Green Theme", chosen in Apex Settings → Display & theme).
 * Green re-points the brand, neutrals, shadows, radii, type and font only. Data colours (chart series, donut, pie, due, achievement and
 * report accents, heatmap, funnel, status) and the pinned stage / priority / track tokens are identical in Night Blue and Green, and
 * Night Blue light / dark keep exactly today's values.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

const CRM = join(__dirname, "..", "..", "..");
const tokensCss = readFileSync(join(__dirname, "..", "styles", "tokens.module.css"), "utf8").replace(/\r\n/g, "\n");
const block = (selector: RegExp) => tokensCss.match(selector)![1];
const base = block(/\n\.salesCrmRoot \{([\s\S]*?)\n\}/);
const dark = block(/\.salesCrmRoot\[data-salescrm-theme="dark"\] \{([\s\S]*?)\n\}/);
const green = block(/:global\(html\[data-palette="green"\]\) \.salesCrmRoot \{([\s\S]*?)\n\}/);
const decls = (css: string) => Object.fromEntries(Array.from(css.matchAll(/(--[\w-]+):\s*([^;]+);/g)).map((m) => [m[1], m[2].trim()]));
const baseDecls = decls(base);
const darkDecls = decls(dark);
const greenDecls = decls(green);

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    return statSync(path).isDirectory() ? cssFiles(path) : name.endsWith(".module.css") ? [path] : [];
  });
}
const allCss = cssFiles(CRM).map((path) => ({ path, css: readFileSync(path, "utf8").replace(/\r\n/g, "\n") }));

describe("Green leaves every data colour alone", () => {
  // Report banners (--nb-lf-head-*) and achievement accents (--nb-ach-icon/-accent) are UI chrome, so Green re-brands them;
  // the neutral achievement edge stays.
  const DATA = /^--(nb-series|nb-donut|nb-blue|nb-due|nb-pie|nb-report-accent|nb-ach-neutral|nb-alert|color-success|color-info|color-warning|color-danger|color-error|an-red|an-green|an-orange)/;

  it("Green re-brands the report banners and achievement accents on the dashboard workspace", () => {
    const sales = allCss.find(({ path }) => path.endsWith("sales-analytics.module.css"))!.css;
    const block = sales.match(/:global\(html\[data-palette="green"\]\) \.workspace \{([^}]*)\}/)![1];
    expect(decls(block)).toEqual({
      "--nb-lf-head-bg": "rgba(11, 122, 88, 0.08)",
      "--nb-lf-head-line": "rgba(11, 122, 88, 0.25)",
      "--nb-ach-icon": "#0B7A58",
      "--nb-ach-accent": "#0B7A58",
    });
  });

  it("the Green block declares no data colour", () => {
    expect(Object.keys(greenDecls).filter((name) => DATA.test(name))).toEqual([]);
  });

  it("no Green rule in any CRM stylesheet re-declares a data colour", () => {
    for (const { path, css } of allCss) {
      const greenRules = Array.from(css.matchAll(/html\[data-palette="green"\][^{]*\{([^}]*)\}/g)).map((m) => m[1]).join("\n");
      expect({ path, found: Object.keys(decls(greenRules)).filter((name) => DATA.test(name)) }).toEqual({ path, found: [] });
    }
  });

  it("every pinned --crm-* token reads a Night Blue token in Night Blue and is that token's Night Blue light value in Green", () => {
    const pinned = Object.keys(baseDecls).filter((name) => name.startsWith("--crm-") && !/^--crm-(fs|r|shadow)-/.test(name));
    expect(pinned.length).toBeGreaterThanOrEqual(20);
    for (const name of pinned) {
      const value = baseDecls[name];
      const ref = value.match(/^var\((--[\w-]+)\)$/)?.[1];
      const nightBlueLight = ref ? baseDecls[ref] : value;
      expect({ name, nightBlueLight: nightBlueLight?.toUpperCase() }).toEqual({ name, nightBlueLight: expect.stringMatching(/^#[0-9A-F]{6}$/) });
      if (name.startsWith("--crm-destructive")) continue; // the destructive button is the spec's #B91C1C in Green (asserted below)
      expect({ name, green: greenDecls[name]?.toUpperCase() }).toEqual({ name, green: nightBlueLight.toUpperCase() });
    }
  });

  it("stage Medium/blue and priority Medium stay the Night Blue blue family in Green", () => {
    expect(greenDecls["--crm-priority-medium-text"]).toBe("#2447B8");
    expect(greenDecls["--crm-stage-blue-text"]).toBe("#2447B8");
    expect(greenDecls["--crm-track"]).toBe("#EEF2FC");
  });

  it("the dark block does not touch the pinned tokens (they follow the dark brand tokens they read)", () => {
    expect(Object.keys(darkDecls).filter((name) => name.startsWith("--crm-"))).toEqual([]);
  });
});

describe("Green values follow the spec", () => {
  it.each([
    ["--nb-brand", "#0B7A58"], ["--nb-brand-hover", "#054A37"], ["--color-primary", "#0B7A58"], ["--color-primary-hover", "#054A37"],
    ["--nb-brand-soft", "rgba(11,122,88,.08)"], ["--nb-brand-soft-line", "rgba(11,122,88,.25)"], ["--nb-panel-hover", "rgba(11,122,88,.12)"],
    ["--color-text-primary", "#0C0F0E"], ["--color-text-secondary", "#565E5A"], ["--color-bg", "#F8FCFA"], ["--color-surface", "#FFFFFF"],
    ["--color-border", "#E4EAE6"], ["--nb-panel", "#000000"], ["--nb-overlay", "rgba(12,15,14,.45)"],
    ["--nb-hero-gradient", "linear-gradient(105deg, #070A09 0%, #053F30 45%, #0B7A58 80%, #3FB58C 100%)"],
    ["--crm-destructive", "#B91C1C"], ["--crm-destructive-hover", "#B91C1C"],
    ["--crm-shadow-card", "0 1px 2px rgba(5,74,55,.04), 0 8px 24px rgba(5,74,55,.05)"], ["--crm-shadow-hover", "0 8px 20px rgba(5,74,55,.10)"],
    ["--crm-shadow-pop", "0 16px 40px rgba(5,74,55,.16)"], ["--nb-radius-card", "20px"], ["--nb-radius-control", "12px"], ["--nb-radius-chip", "9999px"],
  ])("%s is %s", (name, value) => {
    expect(greenDecls[name]).toBe(value);
  });

  it("uses Hyperlegible Sans, never Inter", () => {
    expect(greenDecls["--font-sans"]).toBe("'Hyperlegible Sans', 'Atkinson Hyperlegible', system-ui, sans-serif");
    expect(greenDecls["--font-navigation"]).toBe(greenDecls["--font-sans"]);
    expect(green).not.toMatch(/Inter/);
  });

  it("every Green font-size step is on the 12/14/16/20/28/40 scale", () => {
    for (const [, value] of Object.entries(greenDecls).filter(([name]) => name.startsWith("--crm-fs-"))) {
      const px = value.endsWith("rem") ? parseFloat(value) * 16 : parseFloat(value);
      expect([12, 14, 16, 20, 28, 40]).toContain(px);
    }
  });
});

describe("Night Blue keeps today's values", () => {
  it("Green-only tokens are never declared for Night Blue, so every module falls back to its own literal", () => {
    const greenOnly = (decl: Record<string, string>) => Object.keys(decl).filter((name) => /^--crm-(fs|r|shadow)-/.test(name));
    expect(greenOnly(baseDecls)).toEqual([]);
    expect(greenOnly(darkDecls)).toEqual([]);
  });

  it("every use of a Green-only token in a module carries a Night Blue fallback", () => {
    for (const { path, css } of allCss) {
      const bare = Array.from(css.matchAll(/var\(--crm-(?:fs|r)-[\w-]+\)/g)).map((m) => m[0]);
      expect({ path, bare }).toEqual({ path, bare: [] });
    }
  });

  it("the Night Blue base and dark blocks still hold the Night Blue brand", () => {
    expect(baseDecls["--nb-brand"]).toBe("#2447B8");
    expect(baseDecls["--color-primary"]).toBe("#2447B8");
    expect(baseDecls["--font-sans"]).toBe('Inter, "Segoe UI", system-ui, Arial, sans-serif');
    expect(darkDecls["--nb-brand"]).toBe("#3D63DB");
  });
});
