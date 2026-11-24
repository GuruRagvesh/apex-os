import { EMPTY_LEAD_SELECTION, parseLeadFilters, sameLeadSelection, writeLeadFilters } from "../lead-filter-url";

describe("lead filter address helpers", () => {
  it("round-trips every dimension", () => {
    const selection = { filters: { owner: "u1", stage: "Cold", stages: undefined, source: "Referral", alert: "", dateFrom: "2026-11-01", kpi: "pendingFollowups" as const }, overdueOnly: true };
    const params = writeLeadFilters(new URLSearchParams(), selection);
    expect(parseLeadFilters(params)).toEqual({ ...selection, filters: { ...selection.filters } });
  });
  it("a funnel group wins over a single stage and round-trips", () => {
    const params = writeLeadFilters(new URLSearchParams(), { filters: { stage: "Cold", stages: ["Created", "Cold"] }, overdueOnly: false });
    expect(params.get("stages")).toBe("Created,Cold");
    expect(params.get("stage")).toBeNull();
    expect(parseLeadFilters(params).filters.stages).toEqual(["Created", "Cold"]);
  });
  it("keeps unrelated keys, never mutates its input, and drops empty values", () => {
    const current = new URLSearchParams("search=abc&leadId=l1&owner=old&kpi=active");
    const before = current.toString();
    const next = writeLeadFilters(current, { filters: { owner: "", kpi: undefined }, overdueOnly: false });
    expect(current.toString()).toBe(before);
    expect(next.toString()).toBe("search=abc&leadId=l1");
  });
  it("ignores an unknown KPI value and compares selections by content", () => {
    expect(parseLeadFilters(new URLSearchParams("kpi=bogus")).filters.kpi).toBeUndefined();
    expect(sameLeadSelection(parseLeadFilters(new URLSearchParams("owner=u1")), { filters: { owner: "u1" }, overdueOnly: false })).toBe(true);
    expect(sameLeadSelection(EMPTY_LEAD_SELECTION, parseLeadFilters(new URLSearchParams("overdue=1")))).toBe(false);
  });
});
