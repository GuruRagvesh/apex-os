import { DEFAULT_LEAD_SORT, filterAndSearchLeads, getLeadsStats, matchesLeadKpiFilter } from "../lead-calculations";
import { makeLead } from "../../__tests__/test-utils";

const fu = (status: "Pending" | "Completed" | "Overdue") => ({ id: "f", followupDate: "2026-11-05", followupTime: "10:00", followupType: "Call", status, nextAction: "x", comment: "" });

describe("lead calculations (client side, over the loaded and already redacted set)", () => {
  const leads = [
    makeLead({ id: "a", company: "Alpha", leadStage: "Cold", leadOwner: "u1", leadOwnerName: "Omar", leadSource: "Referral", lastActivityDate: "2026-11-03T00:00:00Z", createdDate: "2026-11-01T00:00:00Z", leadScore: 10 }),
    makeLead({ id: "b", company: "Beta", leadStage: "Level 3(A)", leadOwner: "u2", leadOwnerName: "Tara", leadSource: "Website", lastActivityDate: "2026-11-04T00:00:00Z", createdDate: "2026-11-02T00:00:00Z", leadScore: 90, followups: [fu("Pending")] }),
    makeLead({ id: "c", company: "Gamma", leadStage: "Closed", leadOwner: "u1", leadOwnerName: "Omar", lastActivityDate: undefined, createdDate: "2026-10-01T00:00:00Z", nextFollowUpAt: "2026-11-09T05:00:00Z" }),
    makeLead({ id: "d", company: "Delta", leadStage: "Level 4(B)", leadOwner: "u2", leadOwnerName: "Tara", email: "", phone: "", lastActivityDate: "2026-11-02T00:00:00Z", createdDate: "2026-11-03T00:00:00Z" }),
  ];

  it("counts total, active, pending follow-ups and qualified, counting Level 3(A) and 4(B) as qualified", () => {
    expect(getLeadsStats(leads)).toEqual({ totalLeads: 4, activeLeads: 3, pendingFollowups: 2, qualifiedLeads: 2 });
  });

  it("a lead with only a nextFollowUpAt (the list payload) counts as having a pending follow-up", () => {
    expect(matchesLeadKpiFilter(leads[2], "pendingFollowups")).toBe(true);
    expect(matchesLeadKpiFilter(leads[0], "pendingFollowups")).toBe(false);
  });

  it("filters by owner, stage, source and KPI", () => {
    expect(filterAndSearchLeads(leads, "", { owner: "u1" }).map((l) => l.id).sort()).toEqual(["a", "c"]);
    expect(filterAndSearchLeads(leads, "", { stage: "Level 3(A)" }).map((l) => l.id)).toEqual(["b"]);
    expect(filterAndSearchLeads(leads, "", { source: "Website" }).map((l) => l.id)).toEqual(["b"]);
    expect(filterAndSearchLeads(leads, "", { kpi: "qualified" }).map((l) => l.id).sort()).toEqual(["b", "d"]);
  });

  it("filters a dashboard funnel group by every exact stage in that group", () => {
    expect(filterAndSearchLeads(leads, "", { stages: ["Cold", "Level 3(A)"] }).map((lead) => lead.id)).toEqual(["b", "a"]);
  });

  it("searches company, POC and owner id over what is loaded: hidden contact data cannot be matched", () => {
    expect(filterAndSearchLeads(leads, "alpha", {}).map((l) => l.id)).toEqual(["a"]);
    expect(filterAndSearchLeads(leads, "asha@acme.test", {}).map((l) => l.id).sort()).toEqual(["a", "b", "c"]);
    expect(filterAndSearchLeads(leads, "+919000000001", {}).map((l) => l.id)).not.toContain("d");
  });

  it("sorts by last activity (newest first, never-active last) by default, and by score or created date on request", () => {
    expect(filterAndSearchLeads(leads, "", {}, DEFAULT_LEAD_SORT).map((l) => l.id)).toEqual(["b", "a", "d", "c"]);
    expect(filterAndSearchLeads(leads, "", {}, { field: "leadScore", direction: "desc" })[0].id).toBe("b");
    expect(filterAndSearchLeads(leads, "", {}, { field: "createdDate", direction: "asc" })[0].id).toBe("c");
  });

  it("is stable when two leads tie", () => {
    const tie = [makeLead({ id: "x", lastActivityDate: "2026-11-01T00:00:00Z", createdDate: "2026-11-01T00:00:00Z" }), makeLead({ id: "y", lastActivityDate: "2026-11-01T00:00:00Z", createdDate: "2026-11-01T00:00:00Z" })];
    const once = filterAndSearchLeads(tie, "", {}, DEFAULT_LEAD_SORT).map((l) => l.id);
    expect(filterAndSearchLeads([...tie].reverse(), "", {}, DEFAULT_LEAD_SORT).map((l) => l.id)).toEqual(once);
  });

  it("has no owner-option helper derived from the loaded leads: the Owner filter is fed by the server", async () => {
    const calculationsModule = await import("../lead-calculations");
    expect((calculationsModule as Record<string, unknown>).ownerOptionsFromLeads).toBeUndefined();
  });
});
