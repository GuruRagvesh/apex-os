/** @jest-environment node */
import { readFileSync } from "fs";
import { join } from "path";

// The rendering of these screens is covered in the package's own tests (RequirementsHub, RequirementDetail), which run with the
// repository's React. These checks pin what the route files themselves must be: thin adapters over the package's public entry.
const root = join(__dirname, "..", "app", "(workspaces)", "sales-crm");
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");

describe("Requirements routes are thin adapters over the real package", () => {
  it("/sales-crm/requirements-sourcing mounts the hub from the package's public entry, not a planned pane", () => {
    const source = read("requirements-sourcing", "page.tsx");
    expect(source).toContain("import { RequirementsHub } from '@apex/sales-crm-requirements';");
    expect(source).toContain("<RequirementsHub />");
    expect(source).not.toMatch(/PlannedPane|Not built yet/);
  });

  it("/sales-crm/requirements-sourcing/:id mounts the requirement page from the package's public entry", () => {
    const source = read("requirements-sourcing", "[id]", "page.tsx");
    expect(source).toContain("import { RequirementDetailPage } from '@apex/sales-crm-requirements';");
    expect(source).toContain("<RequirementDetailPage />");
  });

  it("the route files hold no logic and reach nothing but the public entry", () => {
    for (const source of [read("requirements-sourcing", "page.tsx"), read("requirements-sourcing", "[id]", "page.tsx")]) {
      expect(source).not.toMatch(/useState|useEffect|fetch\(|localStorage|salesCrm\w+Api|\.\.\/\.\.\//);
      expect(source.split("\n").length).toBeLessThan(14);
    }
  });

  it("the other Sales CRM routes still mount their own packages (no regression of Clients, Trainers or Pipeline)", () => {
    expect(read("clients", "page.tsx")).toContain("@apex/sales-crm-clients");
    expect(read("trainers", "page.tsx")).toContain("@apex/sales-crm-trainers");
    expect(read("pipeline", "page.tsx")).toContain("PipelineRedirect");
    expect(read("deals", "page.tsx")).toContain("@apex/sales-crm-deals");
    expect(read("deals", "page.tsx")).not.toContain("PlannedPane");
  });
});
