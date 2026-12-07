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

const files = sourceFiles(join(__dirname, "..", ".."));

describe("Requirements frontend source rules", () => {
  it("finds the screens, dialogs and helpers", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  it("never reads a role: what a person may do comes from the entitlement actions and the server's access answers", () => {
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

  it("has no storage SDK or Cloudinary contact: files go through the typed API only", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect({ file, hit: /cloudinary|cdn\.|api\.cloudinary|signed[-_ ]?url/i.test(source) }).toEqual({ file, hit: false });
    }
  });

  it("keeps the file machinery in its own places: the picker only in PoUploadModal, object URLs only in download-file, no multipart assembly in screens", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const name = file.split(/[\\/]/).pop();
      expect({ file, picker: /type="file"/.test(source) }).toEqual({ file, picker: name === "PoUploadModal.tsx" });
      expect({ file, objectUrl: /createObjectURL/.test(source) }).toEqual({ file, objectUrl: name === "download-file.ts" });
      expect({ file, formData: /FormData/.test(source) }).toEqual({ file, formData: false });
    }
  });

  it("never builds a storage address, folder or key: those are the server's", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect({ file, hit: /storageKey|apex\/sales-crm\/(requirements|trainers|imports)|publicId|public_id|folder:/.test(source) }).toEqual({ file, hit: false });
    }
  });

  it("does not import another Sales CRM component's internals and mounts no route or stage-capture control", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect({ file, hit: /from ["'](\.\.\/){3,}|@apex\/sales-crm-leads|@apex\/sales-crm-clients|@apex\/sales-crm-trainers/.test(source) }).toEqual({ file, hit: false });
      expect({ file, hit: /stageDetails|requirementTitle|PlannedPane/.test(source) }).toEqual({ file, hit: false });
    }
  });

  it("an edit always sends the version it loaded (expectedUpdatedAt)", () => {
    const view = readFileSync(join(__dirname, "..", "lib", "requirement-view.ts"), "utf8");
    expect(view).toMatch(/expectedUpdatedAt/);
  });
});
