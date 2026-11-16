/** @jest-environment node */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const root = join(__dirname, "..", "..");
const files = sourceFiles(root);

describe("Clients frontend source rules", () => {
  it("finds the screens and components", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("never reads a role: what a person may do comes from the entitlement actions and the server's answers", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect({ file, hit: /\.role\b|Role\.|["']ADMIN["']|SUPER_ADMIN|SUPERADMIN|hasPermission\(/.test(source) }).toEqual({ file, hit: false });
    }
  });

  it("uses no browser storage, no mock data and no direct fetch: every read and write goes through the typed API", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect({ file, hit: /localStorage|sessionStorage|MOCK_|\bfetch\(|axios/.test(source) }).toEqual({ file, hit: false });
    }
  });

  it("offers no delete, archive or owner change, and starts a requirement only through the Requirements component's public dialog", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect({ file, hit: /\.delete\(|archive|reassign|createRequirement|createDirect/i.test(source) }).toEqual({ file, hit: false });
    }
  });

  it("does not import another Sales CRM component's internals (only public entries)", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect({ file, hit: /from ["'](\.\.\/){3,}|@apex\/sales-crm-leads|@apex\/sales-crm-trainers/.test(source) }).toEqual({ file, hit: false });
    }
  });
});
