import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { activeRecordCount, linkedDataText, type LinkedDataView } from "../lib/database-utils";

const PERMITTED = { leads: true, deals: true, requirements: true, clients: true, dealValue: true };
const summary = (over: Record<string, unknown> = {}) => ({ id: "c1", linkedLeadsCount: 0, linkedDealsCount: 0, linkedRequirementsCount: 0, linkedClientsCount: null, latestLinkedActivityAt: null, permittedDealValue: 0, ...over }) as never;
const view = (s: unknown, over: Partial<LinkedDataView> = {}): LinkedDataView => ({ supported: true, permitted: PERMITTED, summary: s as never, ...over });

describe("Linked Data text is built only from what the server returned", () => {
  it("shows a stable neutral value when nothing is linked (no summary, or all zero)", () => {
    expect(linkedDataText("Clients", view(undefined))).toBe("No linked records");
    expect(linkedDataText("Clients", view(summary()))).toBe("No linked records");
    expect(linkedDataText("Trainers", view(undefined))).toBe("No linked records");
  });

  it("writes one and several linked records with correct singular and plural forms", () => {
    expect(linkedDataText("Clients", view(summary({ linkedLeadsCount: 1, permittedDealValue: null })))).toBe("1 lead");
    expect(linkedDataText("Clients", view(summary({ linkedLeadsCount: 3, linkedRequirementsCount: 2, permittedDealValue: null })))).toBe("3 leads · 2 requirements");
    expect(linkedDataText("Clients", view(summary({ linkedRequirementsCount: 1, permittedDealValue: null })))).toBe("1 requirement");
  });

  it("shows the real latest date in the CRM date format", () => {
    const text = linkedDataText("Clients", view(summary({ linkedLeadsCount: 1, latestLinkedActivityAt: "2026-11-21T08:00:00.000Z", permittedDealValue: null })));
    expect(text).toBe("1 lead · Last activity 21 Nov 2026");
  });

  it("shows the deal amount only when the server sent one, in the CRM currency format", () => {
    expect(linkedDataText("Clients", view(summary({ linkedDealsCount: 2, permittedDealValue: 150000.5 })))).toBe("2 deals (₹1,50,000.5)");
    expect(linkedDataText("Clients", view(summary({ linkedDealsCount: 1, permittedDealValue: 0 })))).toBe("1 deal (₹0)"); // a real zero value
    const hidden = linkedDataText("Clients", view(summary({ linkedDealsCount: 2, permittedDealValue: null })));
    expect(hidden).toBe("2 deals");
    expect(hidden).not.toMatch(/₹|Hidden|\*|•/); // no amount, and no mask that would confirm one exists
  });

  it("leaves out a count the person may not see, and shows a dash when they may see none", () => {
    const noLeads = { ...PERMITTED, leads: false };
    expect(linkedDataText("Clients", view(summary({ linkedLeadsCount: null, linkedRequirementsCount: 1, permittedDealValue: null }), { permitted: noLeads }))).toBe("1 requirement");
    const none = { leads: false, deals: false, requirements: false, clients: false, dealValue: false };
    expect(linkedDataText("Clients", view(summary({ linkedLeadsCount: null, linkedDealsCount: null, linkedRequirementsCount: null, permittedDealValue: null }), { permitted: none }))).toBe("–");
  });

  it("trainers list requirements and clients, never leads, deals or amounts", () => {
    const text = linkedDataText("Trainers", view(summary({ linkedRequirementsCount: 2, linkedClientsCount: 1, linkedLeadsCount: 9, linkedDealsCount: 9, permittedDealValue: 5 })));
    expect(text).toBe("2 requirements · 1 client");
  });

  it("a collection with no CRM relation (vendors) is always 'No linked records'; no data yet is a dash", () => {
    expect(linkedDataText("Vendors", view(undefined, { supported: false }))).toBe("No linked records");
    expect(linkedDataText("Clients", null)).toBe("–");
  });
});

describe("tab counts use the same rule as the table", () => {
  it("counts only the records the table shows by default (archived ones are not counted)", () => {
    const rows = [{ id: "1", archived: "No" }, { id: "2", archived: "Yes" }, { id: "3" }] as never[];
    expect(activeRecordCount(rows)).toBe(2);
    expect(activeRecordCount([])).toBe(0);
    expect(activeRecordCount(undefined)).toBe(0);
  });
});

describe("no fabricated figure survives in production source", () => {
  const root = join(__dirname, "../../..");
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "__tests__" || name === ".next") return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
  const sources = walk(root).map((file) => ({ file, text: readFileSync(file, "utf8") }));

  it("has no mock linked-data function, placeholder amount, fixed date or fixed deal count", () => {
    for (const { file, text } of sources) {
      expect({ file, hit: /computeLinkedData/.test(text) }).toEqual({ file, hit: false });
      expect({ file, hit: /\$50k/.test(text) }).toEqual({ file, hit: false });
      expect({ file, hit: /Last: 2026-06-01/.test(text) }).toEqual({ file, hit: false });
      expect({ file, hit: /Mock implementations for linked data/.test(text) }).toEqual({ file, hit: false });
      expect({ file, hit: /"2 deals/.test(text) || /"1 deal"/.test(text) || /"0 deals"/.test(text) }).toEqual({ file, hit: false });
    }
  });
});
