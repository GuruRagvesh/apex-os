import { EMPTY_LEAD_SELECTION, parseLeadFilters, sameLeadSelection, writeLeadFilters } from "../lead-filter-url";

describe("lead filter address helpers", () => {
  it("round-trips every dimension", () => {
    const selection = { filters: { owner: "u1", stage: "Cold", stages: undefined, source: "Referral", alert: "", activityDates: "2026-11-01..2026-11-10", transfer: "received" as const, kpi: "pendingFollowups" as const }, overdueOnly: true };
    const params = writeLeadFilters(new URLSearchParams(), selection);
    expect(parseLeadFilters(params)).toEqual({ ...selection, filters: { ...selection.filters } });
  });
  it("reads activity days (one day, a range or several) and drops anything else", () => {
    for (const value of ["2026-11-01", "2026-11-01..2026-11-10", "2026-11-01..2026-11-10;2026-11-15"]) {
      const selection = parseLeadFilters(new URLSearchParams({ activity: value }));
      expect(selection.filters.activityDates).toBe(value);
      expect(writeLeadFilters(new URLSearchParams(), selection).get("activity")).toBe(value);
    }
    expect(parseLeadFilters(new URLSearchParams("activity=yesterday")).filters.activityDates).toBeUndefined();
  });
  it("an address saved with one created day keeps filtering by the created day", () => {
    const { filters } = parseLeadFilters(new URLSearchParams("created=2026-11-01"));
    expect(filters).toMatchObject({ createdFrom: "2026-11-01", createdTo: "2026-11-01" });
    expect(filters.activityDates).toBeUndefined();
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
  it("reads the team Dashboard drill-through keys only when well formed, and writes them back", () => {
    const params = new URLSearchParams("inScope=1&createdFrom=2026-12-01&createdTo=2026-12-07&overdueFollowups=1&kpi=active");
    const selection = parseLeadFilters(params);
    expect(selection.filters).toMatchObject({ inScope: true, createdFrom: "2026-12-01", createdTo: "2026-12-07", overdueFollowups: true, kpi: "active" });
    expect(Object.fromEntries(writeLeadFilters(new URLSearchParams(), selection))).toEqual({ inScope: "1", createdFrom: "2026-12-01", createdTo: "2026-12-07", overdueFollowups: "1", kpi: "active" });
    const bad = parseLeadFilters(new URLSearchParams("inScope=yes&createdFrom=2026-12-07&createdTo=2026-12-01&overdueFollowups=true"));
    expect(bad.filters.inScope).toBeUndefined();
    expect(bad.filters.createdFrom).toBeUndefined();
    expect(bad.filters.overdueFollowups).toBeUndefined();
    expect(parseLeadFilters(new URLSearchParams("createdFrom=2026-12-01")).filters.createdFrom).toBeUndefined();
  });
});
