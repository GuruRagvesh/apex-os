/**
 * TechnoEdge Green token contract (spec: "Apex OS — Green Theme", chosen in Apex Settings → Display & theme).
 * Green re-points the brand, neutrals, shadows and radii, and since 17 Dec 2026 (owner) the data colours too: chart series, funnel, donut,
 * pie, heatmap, stage and priority badges are shades of green. Red alerts and the amber "due" scale keep their meaning. Night Blue
 * light / dark keep exactly today's values.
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

describe("Green has green data colours (owner, 17 Dec 2026)", () => {
  // Red and amber mean alert, overdue and due; no theme changes them.
  const MEANING = /^--(nb-due|nb-alert|color-danger|color-error|crm-priority-high)/;
  const isBlue = (value: string) => {
    const hex = value.match(/^#([0-9a-f]{6})$/i)?.[1];
    if (!hex) return false;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return b > r + 10 && b > g + 5;
  };
  const greenRules = (css: string) => Array.from(css.matchAll(/html\[data-palette="green"\][^{]*\{([^}]*)\}/g)).map((m) => m[1]).join("\n");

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

  it("every blue data colour in Night Blue has a Green value that is not blue", () => {
    const data = Object.keys(baseDecls).filter((name) => /^--(nb-series|nb-funnel|crm-)/.test(name) && !/^--crm-(fs|r|shadow)-/.test(name) && !MEANING.test(name));
    expect(data.length).toBeGreaterThanOrEqual(30);
    for (const name of data) expect({ name, set: Boolean(greenDecls[name]) && !isBlue(greenDecls[name]) }).toEqual({ name, set: true });
    const sales = allCss.find(({ path }) => path.endsWith("sales-analytics.module.css"))!.css;
    const scales = decls(Array.from(sales.matchAll(/\n\.workspace \{([^}]*)\}/g)).map((m) => m[1]).join("\n"));
    const greenScales = decls(greenRules(sales));
    for (const name of Object.keys(scales).filter((key) => isBlue(scales[key]))) {
      expect({ name, set: Boolean(greenScales[name]) && !isBlue(greenScales[name]) }).toEqual({ name, set: true });
    }
  });

  it("Green changes no red or amber scale, and keeps red for high priority", () => {
    for (const { path, css } of allCss) {
      const found = Object.entries(decls(greenRules(css))).filter(([name, value]) => MEANING.test(name) && value !== (baseDecls[baseDecls[name]?.match(/^var\((--[\w-]+)\)$/)?.[1] ?? ""] ?? baseDecls[name]));
      expect({ path, found }).toEqual({ path, found: [] });
    }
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

});

describe("Type follows DESIGN.md in every theme (owner, 17 Dec 2026)", () => {
  const SCALE = [12, 14, 16, 20, 28, 40];
  const px = (value: string) => (value.endsWith("rem") ? parseFloat(value) * 16 : parseFloat(value));

  it("uses Hyperlegible Sans, never Inter, and no theme changes it", () => {
    expect(baseDecls["--font-sans"]).toBe("'Hyperlegible Sans', 'Atkinson Hyperlegible', system-ui, sans-serif");
    expect(baseDecls["--font-navigation"]).toBe(baseDecls["--font-sans"]);
    for (const decl of [greenDecls, darkDecls]) expect(Object.keys(decl).filter((name) => /^--(font-|text-|crm-fs-)/.test(name))).toEqual([]);
  });

  it("every size token is on the 12/14/16/20/28/40 scale", () => {
    const sizes = Object.entries(baseDecls).filter(([name]) => /^--(text-|crm-fs-)/.test(name));
    expect(sizes.length).toBeGreaterThan(12);
    for (const [name, value] of sizes) expect({ name, ok: SCALE.includes(px(value)) }).toEqual({ name, ok: true });
  });

  it("no CRM stylesheet writes a size of its own outside the scale", () => {
    for (const { path, css } of allCss) {
      const odd = Array.from(css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/font-size:\s*([0-9.]+(?:px|rem))/g)).map((m) => m[1]).filter((value) => !SCALE.includes(px(value)));
      expect({ path, odd }).toEqual({ path, odd: [] });
    }
  });
});

describe("Night Blue keeps today's values", () => {
  it("Green-only tokens are never declared for Night Blue, so every module falls back to its own literal", () => {
    const greenOnly = (decl: Record<string, string>) => Object.keys(decl).filter((name) => /^--crm-(r|shadow)-/.test(name));
    expect(greenOnly(baseDecls)).toEqual([]);
    expect(greenOnly(darkDecls)).toEqual([]);
  });

  it("every use of a Green-only token in a module carries a Night Blue fallback", () => {
    for (const { path, css } of allCss) {
      const bare = Array.from(css.matchAll(/var\(--crm-r-[\w-]+\)/g)).map((m) => m[0]);
      expect({ path, bare }).toEqual({ path, bare: [] });
    }
  });

  it("the Night Blue base and dark blocks still hold the Night Blue brand", () => {
    expect(baseDecls["--nb-brand"]).toBe("#2447B8");
    expect(baseDecls["--color-primary"]).toBe("#2447B8");
    expect(darkDecls["--nb-brand"]).toBe("#3D63DB");
  });
});
