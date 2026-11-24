/**
 * Sales CRM role display. The label always comes from the canonical Apex role through one mapping; a membership roleLabel
 * is administrative metadata on the backend and is never an input here.
 *
 * Rendered wording is covered behaviourally in role-labels-rendered.test.tsx. The source scan at the bottom is only a narrow
 * architectural guard and scans CRM application source, never tests, fixtures, generated files or itself.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join, resolve } from "path";
import { mapApexRoleToCrmRole } from "../api/auth-adapter";
import { ROLE_LABELS } from "../../shared/constants/constants";

describe("Sales CRM role labels", () => {
  it.each([
    ["SUPER_ADMIN", "SUPER ADMIN"],
    ["ADMIN", "ADMIN"],
    ["MANAGER", "MANAGER"],
    ["TEAM_LEAD", "TL"],
    ["EMPLOYEE", "EMPLOYEE"],
  ])("%s is shown as %s", (apexRole, label) => {
    expect(ROLE_LABELS[mapApexRoleToCrmRole(apexRole)]).toBe(label);
  });

  it("an intern or an unknown or missing role fails closed to the lowest label", () => {
    expect(ROLE_LABELS[mapApexRoleToCrmRole("INTERN")]).toBe("EMPLOYEE");
    expect(ROLE_LABELS[mapApexRoleToCrmRole("SOMETHING_ELSE")]).toBe("EMPLOYEE");
    expect(ROLE_LABELS[mapApexRoleToCrmRole(undefined)]).toBe("EMPLOYEE");
  });
});

// ── narrow architectural guard ────────────────────────────────────────────────

const ROOT = resolve(__dirname, "../../../../../..");
const CRM = join(ROOT, "platforms", "business", "sales-crm");

/** Application source only. This file lives in __tests__, so it is never scanned, and neither is any other test, fixture or mock. */
const SKIPPED_DIRS = new Set(["node_modules", ".next", "__tests__", "__fixtures__", "__mocks__", "fixtures", "mocks", "generated", "__generated__", "dist", "coverage"]);

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}

/** Code only: a comment may mention a term (to explain why it is never used) without reading it. */
const code = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("Sales CRM role wording stays central and CRM-only", () => {
  const crmFiles = sources(CRM);

  it("scans application source only", () => {
    expect(crmFiles.some((f) => f.includes("__tests__"))).toBe(false);
    expect(crmFiles.some((f) => f.endsWith("role-labels.test.ts"))).toBe(false);
    expect(crmFiles.length).toBeGreaterThan(50);
  });

  it("no CRM component renders a role option with hard-coded wording", () => {
    const offenders = crmFiles.filter((f) => /<option[^>]*>\s*(Superadmin|Super Admin|Team Leader|Team Lead|Administrator)\s*<\/option>/.test(code(f)));
    expect(offenders).toEqual([]);
  });

  it("no CRM frontend code reads membership.roleLabel, for display or for authority (the backend keeps it as administrative metadata)", () => {
    const offenders = crmFiles.filter((f) => /\broleLabel\b/.test(code(f)));
    expect(offenders).toEqual([]);
  });

  it("nothing outside the CRM platform imports the CRM ROLE_LABELS, so no other Apex page changes wording", () => {
    const others = [...sources(join(ROOT, "frontend")), ...sources(join(ROOT, "platforms"))].filter((f) => !f.startsWith(CRM));
    const offenders = others.filter((f) => /ROLE_LABELS[^\n]*sales-crm|sales-crm[^\n]*ROLE_LABELS/.test(code(f)));
    expect(offenders).toEqual([]);
  });

  it("the topbar identity does not use ROLE_LABELS (it shows the business position)", () => {
    expect(code(join(CRM, "shell", "frontend", "components", "Topbar.tsx"))).not.toMatch(/ROLE_LABELS/);
  });

  it("the components that render a role choice still import the canonical mapping (they are valid and must stay)", () => {
    for (const file of [
      join("analytics", "frontend", "components", "ProfileModal.tsx"),
      join("settings", "frontend", "components", "RolePermissions.tsx"),
      join("settings", "frontend", "components", "UserManagement.tsx"),
      join("settings", "frontend", "components", "UserFormModal.tsx"),
    ]) expect(code(join(CRM, file))).toMatch(/\bROLE_LABELS\b/);
  });
});
