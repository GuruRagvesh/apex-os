/**
 * Mutation cache sync: one changed lead is reconciled into the cached Leads lists and its detail, without downloading
 * the list again. The list keeps every visible lead (all pages) and the screen derives filters, KPI counts and order from
 * it, so the assertions below run the screen's own filter and KPI functions over the patched cache.
 */
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { clearSalesCrmLocalEchoes, salesCrmLocalEchoCovers } from "@apex/sales-crm-shared";
import {
  applyBulkLeadResult,
  belongsToLeadList,
  clearLeadCachePatches,
  insertCreatedLead,
  leadCacheSequence,
  leadDetailKey,
  leadListKey,
  overlayLeadPatches,
  patchLeadLists,
  removeArchivedLead,
  syncLeadAfterMutation,
  toLeadListRow,
} from "../lead-cache";
import { mapBackendLead } from "../lead-adapter";
import { filterAndSearchLeads, getLeadsStats } from "../lead-calculations";

const mockGetOne = jest.fn();
const mockGetAll = jest.fn();
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: { getOne: (...args: unknown[]) => mockGetOne(...args), getAll: (...args: unknown[]) => mockGetAll(...args) },
}));

const ME = "u1";
const OVERDUE_DUE = "2026-01-01T00:00:00.000Z"; // long past: overdue
const FUTURE_DUE = "2099-01-01T00:00:00.000Z";
const FULL_ACCESS = { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false };
const SHARED_ACCESS = { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true, isSharedOnly: true };

const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: `l${n}`, ownerId: ME, owner: { id: ME, name: "Omar Owner" }, company: `Company ${n}`, poc: `Contact ${n}`,
  email: `c${n}@x.test`, phone: `+91900000000${n}`, leadStage: "Cold", leadSource: "Referral", priority: "Medium",
  createdAt: "2026-11-01T10:00:00.000Z", lastActivityDate: "2026-11-02T10:00:00.000Z", updatedAt: "2026-11-02T10:00:00.000Z",
  nextFollowUpAt: null, access: FULL_ACCESS, ...over,
});
const detail = (n: number, over: Record<string, unknown> = {}) => ({
  ...row(n), activities: [], followups: [], notes: [], requirements: [], deals: [], phones: [{ type: "PRIMARY", normalizedPhone: `+91900000000${n}` }], ...over,
});

function setup(list = [row(1), row(2), row(3)], overdue: any[] | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData(leadListKey(ME, false), list);
  if (overdue) qc.setQueryData(leadListKey(ME, true), overdue);
  const invalidate = jest.spyOn(qc, "invalidateQueries");
  const listOf = (overdueOnly = false) => qc.getQueryData<any[]>(leadListKey(ME, overdueOnly)) ?? [];
  /** What the Leads screen shows for a filter selection: the same functions over the cached array. */
  const shown = (filters: Record<string, unknown> = {}, overdueOnly = false) => filterAndSearchLeads(listOf(overdueOnly).map(mapBackendLead), "", filters as any).map((l) => l.id);
  const stats = (overdueOnly = false) => getLeadsStats(listOf(overdueOnly).map(mapBackendLead));
  const listInvalidations = () => invalidate.mock.calls.filter((call) => {
    const key = (call[0] as any)?.queryKey ?? [];
    return JSON.stringify(key).startsWith('["sales-crm","leads"') && key[3] !== "summary";
  });
  return { qc, invalidate, listOf, shown, stats, listInvalidations };
}

/** Keeps a detail query "on screen" (an observer), as the lead page does. */
function watchDetail(qc: QueryClient, leadId: string, queryFn = jest.fn(async () => mapBackendLead(detail(1)))) {
  const observer = new QueryObserver(qc, { queryKey: leadDetailKey(ME, leadId), queryFn, retry: false });
  const stop = observer.subscribe(() => undefined);
  return { queryFn, stop };
}

beforeEach(() => {
  jest.clearAllMocks();
  clearLeadCachePatches();
  clearSalesCrmLocalEchoes();
});

describe("owner transfer (the server answers with the canonical list row)", () => {
  it("1/7. patches the loaded row in place and leaves every other row object untouched", async () => {
    const h = setup();
    const before = h.listOf();
    await syncLeadAfterMutation(h.qc, ME, "l2", { serverRow: row(2, { ownerId: "u2", owner: { id: "u2", name: "Olga Other" }, updatedAt: "2026-11-03T00:00:00.000Z" }) });
    const after = h.listOf();
    expect(after.map((r) => r.id)).toEqual(["l1", "l2", "l3"]);
    expect(after[1]).toMatchObject({ ownerId: "u2", owner: { name: "Olga Other" } });
    expect(after[0]).toBe(before[0]);
    expect(after[2]).toBe(before[2]);
    expect(mockGetOne).not.toHaveBeenCalled();
    expect(mockGetAll).not.toHaveBeenCalled();
  });

  it("2. patches the lead-detail cache, keeping its children while the viewer's access is unchanged", async () => {
    const h = setup();
    h.qc.setQueryData(leadDetailKey(ME, "l2"), mapBackendLead(detail(2, { activities: [{ id: "a1", activityType: "Call", occurredAt: "2026-11-02T10:00:00Z" }] })));
    await syncLeadAfterMutation(h.qc, ME, "l2", { serverRow: row(2, { ownerId: "u2", owner: { id: "u2", name: "Olga Other" } }) });
    const cached: any = h.qc.getQueryData(leadDetailKey(ME, "l2"));
    expect(cached).toMatchObject({ leadOwner: "u2", leadOwnerName: "Olga Other" });
    expect(cached.activities).toHaveLength(1);
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: leadDetailKey(ME, "l2"), exact: true }); // one lead, re-read only if on screen
  });

  it("3. leaves the owner-filtered view (and the server's overdue view, which is the viewer's own leads) when it moves away", async () => {
    const overdueRow = row(1, { nextFollowUpAt: OVERDUE_DUE });
    const h = setup([overdueRow, row(2)], [overdueRow]);
    expect(h.shown({ owner: ME })).toEqual(["l2", "l1"]); // the screen's order: equal dates, then id descending
    await syncLeadAfterMutation(h.qc, ME, "l1", { serverRow: { ...overdueRow, ownerId: "u2", owner: { id: "u2", name: "Olga" } } });
    expect(h.shown({ owner: ME })).toEqual(["l2"]);
    expect(h.shown({ owner: "u2" })).toEqual(["l1"]);
    expect(h.listOf(true)).toEqual([]); // removed from the overdue list, which is owner = me on the server
  });

  it("4. never duplicates the row, in any cached list, however often it is reconciled", async () => {
    const overdueRow = row(1, { nextFollowUpAt: OVERDUE_DUE });
    const h = setup([overdueRow, row(2), { ...overdueRow }], []); // even a list that already holds a stray copy
    await syncLeadAfterMutation(h.qc, ME, "l1", { serverRow: { ...overdueRow, updatedAt: "2026-11-05T00:00:00.000Z" } });
    await syncLeadAfterMutation(h.qc, ME, "l1", { serverRow: { ...overdueRow, updatedAt: "2026-11-05T00:00:00.000Z" } });
    expect(h.listOf().filter((r) => r.id === "l1")).toHaveLength(1);
    expect(h.listOf(true).filter((r) => r.id === "l1")).toHaveLength(1); // newly matching the overdue view: added once
  });

  it("5/6. KPI cards follow from the patched list; no list key is invalidated and no page is downloaded", async () => {
    const h = setup([row(1), row(2, { leadStage: "Level 3" }), row(3, { nextFollowUpAt: FUTURE_DUE })]);
    expect(h.stats()).toEqual({ totalLeads: 3, activeLeads: 3, pendingFollowups: 1, qualifiedLeads: 1 });
    await syncLeadAfterMutation(h.qc, ME, "l1", { serverRow: row(1, { leadStage: "Closed", ownerId: "u2" }) });
    expect(h.stats()).toEqual({ totalLeads: 3, activeLeads: 2, pendingFollowups: 1, qualifiedLeads: 1 });
    expect(h.listInvalidations()).toHaveLength(0);
    expect(mockGetAll).not.toHaveBeenCalled();
  });

  it("15. a transfer that lowers the viewer's access drops the protected detail at once and keeps no old contact value in the row", async () => {
    const h = setup();
    const watched = watchDetail(h.qc, "l1", jest.fn(async () => mapBackendLead(detail(1, { access: SHARED_ACCESS, email: null, phone: null }))));
    h.qc.setQueryData(leadDetailKey(ME, "l1"), mapBackendLead(detail(1, { notes: [{ id: "n1", body: "call +919812345678" }] })));
    const reset = jest.spyOn(h.qc, "resetQueries");
    await syncLeadAfterMutation(h.qc, ME, "l1", { serverRow: row(1, { ownerId: "u2", email: null, phone: null, designation: null, access: SHARED_ACCESS }) });
    expect(reset).toHaveBeenCalledWith({ queryKey: leadDetailKey(ME, "l1"), exact: true });
    expect(h.listOf()[0]).toMatchObject({ email: null, phone: null, designation: null, access: SHARED_ACCESS });
    expect(JSON.stringify(h.listOf())).not.toContain("c1@x.test");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const shown: any = h.qc.getQueryData(leadDetailKey(ME, "l1"));
    expect(JSON.stringify(shown ?? {})).not.toContain("+919812345678"); // the earlier note is gone with the reset
    watched.stop();
  });
});

describe("other one-lead mutations read that one lead back once", () => {
  it("8. a stage change re-evaluates every filter combination and KPI card from the server's answer", async () => {
    const h = setup([row(1), row(2)], []);
    mockGetOne.mockResolvedValueOnce(detail(1, { leadStage: "Level 3", nextFollowUpAt: OVERDUE_DUE, lastActivityDate: "2026-11-04T10:00:00.000Z", updatedAt: "2026-11-04T10:00:00.000Z" }));
    await syncLeadAfterMutation(h.qc, ME, "l1");
    expect(mockGetOne).toHaveBeenCalledTimes(1);
    expect(mockGetOne).toHaveBeenCalledWith("l1");
    expect(h.shown({ stage: "Level 3" })).toEqual(["l1"]);
    expect(h.shown({ stage: "Cold" })).toEqual(["l2"]);
    expect(h.shown({ kpi: "qualified", owner: ME, source: "Referral" })).toEqual(["l1"]);
    expect(h.listOf(true).map((r) => r.id)).toEqual(["l1"]); // now overdue: joins the server-filtered overdue view
    expect(h.stats().qualifiedLeads).toBe(1);
    expect(h.listInvalidations()).toHaveLength(0);
    expect(mockGetAll).not.toHaveBeenCalled();
  });

  it("9. an activity updates that lead's detail and last-activity order only; other rows keep their objects", async () => {
    const h = setup();
    const before = h.listOf();
    mockGetOne.mockResolvedValueOnce(detail(3, { lastActivityDate: "2026-11-09T10:00:00.000Z", updatedAt: "2026-11-09T10:00:00.000Z", activities: [{ id: "a9", activityType: "Email", occurredAt: "2026-11-09T10:00:00.000Z", comment: "Sent deck" }] }));
    await syncLeadAfterMutation(h.qc, ME, "l3");
    expect((h.qc.getQueryData(leadDetailKey(ME, "l3")) as any).activities.map((a: any) => a.id)).toEqual(["a9"]);
    expect(h.shown()[0]).toBe("l3"); // newest activity first, as the screen sorts
    expect(h.listOf()[0]).toBe(before[0]);
    expect(h.listOf()[1]).toBe(before[1]);
    expect(h.listOf()[2]).not.toHaveProperty("activities"); // children never enter a list row
  });

  it("10. completing the last pending follow-up clears the next follow-up, the Pending Follow-ups count and the overdue view", async () => {
    const pending = row(1, { nextFollowUpAt: OVERDUE_DUE });
    const h = setup([pending, row(2)], [pending]);
    expect(h.stats().pendingFollowups).toBe(1);
    mockGetOne.mockResolvedValueOnce(detail(1, { nextFollowUpAt: null, followups: [{ id: "f1", status: "Completed", type: "Call" }], updatedAt: "2026-11-06T00:00:00.000Z" }));
    await syncLeadAfterMutation(h.qc, ME, "l1");
    expect(h.stats().pendingFollowups).toBe(0);
    expect(h.shown({ kpi: "pendingFollowups" })).toEqual([]);
    expect(h.listOf(true)).toEqual([]);
    expect((h.qc.getQueryData(leadDetailKey(ME, "l1")) as any).followups[0].status).toBe("Completed");
  });

  it("11. a requirement lands in that lead's detail only; the list row and other leads are not touched", async () => {
    const h = setup();
    const before = h.listOf();
    mockGetOne.mockResolvedValueOnce(detail(2, { requirements: [{ id: "r1", title: "React training", status: "New Requirement" }] }));
    await syncLeadAfterMutation(h.qc, ME, "l2");
    expect((h.qc.getQueryData(leadDetailKey(ME, "l2")) as any).requirements.map((r: any) => r.title)).toEqual(["React training"]);
    expect(h.listOf()[1]).not.toHaveProperty("requirements");
    expect(h.listOf()[0]).toBe(before[0]);
    expect(h.listOf()[2]).toBe(before[2]);
  });

  it("a lead the viewer can no longer read (404 / 403) leaves every list and its detail", async () => {
    const h = setup();
    h.qc.setQueryData(leadDetailKey(ME, "l2"), mapBackendLead(detail(2)));
    mockGetOne.mockRejectedValueOnce({ status: 404, message: "Lead not found" });
    await syncLeadAfterMutation(h.qc, ME, "l2");
    expect(h.listOf().map((r) => r.id)).toEqual(["l1", "l3"]);
    expect(h.qc.getQueryData(leadDetailKey(ME, "l2"))).toBeUndefined();
  });

  it("13. a failed read-back changes no cached row and downloads no list; the lists are only marked stale", async () => {
    const h = setup();
    const before = h.listOf();
    mockGetOne.mockRejectedValueOnce({ status: 500, message: "boom" });
    await syncLeadAfterMutation(h.qc, ME, "l1");
    expect(h.listOf()).toBe(before);
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ["sales-crm", "leads", ME], refetchType: "none" });
    expect(mockGetAll).not.toHaveBeenCalled();
  });

  it("registers the echo of the change so the realtime hint does not download the lists again", async () => {
    const h = setup();
    mockGetOne.mockResolvedValueOnce(detail(1));
    await syncLeadAfterMutation(h.qc, ME, "l1");
    expect(salesCrmLocalEchoCovers(ME, ["leads", "lead", "dashboard"])).toEqual(new Set(["leads", "lead"]));
  });
});

describe("12. archive, create and bulk", () => {
  it("archive removes only that row from every Active list and drops its detail; no list download", () => {
    const overdueRow = row(1, { nextFollowUpAt: OVERDUE_DUE });
    const h = setup([overdueRow, row(2)], [overdueRow]);
    h.qc.setQueryData(leadDetailKey(ME, "l1"), mapBackendLead(detail(1)));
    removeArchivedLead(h.qc, ME, "l1");
    expect(h.listOf().map((r) => r.id)).toEqual(["l2"]);
    expect(h.listOf(true)).toEqual([]);
    expect(h.stats().totalLeads).toBe(1);
    expect(h.qc.getQueryData(leadDetailKey(ME, "l1"))).toBeUndefined();
    expect(h.listInvalidations()).toHaveLength(0);
  });

  it("archive from the lead page marks its on-screen detail stale instead of re-reading an archived lead", () => {
    const h = setup();
    const watched = watchDetail(h.qc, "l1");
    h.qc.setQueryData(leadDetailKey(ME, "l1"), mapBackendLead(detail(1)));
    watched.queryFn.mockClear();
    removeArchivedLead(h.qc, ME, "l1");
    expect(h.invalidate).toHaveBeenCalledWith({ queryKey: leadDetailKey(ME, "l1"), exact: true, refetchType: "none" });
    expect(watched.queryFn).not.toHaveBeenCalled();
    watched.stop();
  });

  it("create adds the new lead once (the screen orders it) and seeds its detail; duplicate warnings stay out of the row", () => {
    const h = setup();
    insertCreatedLead(h.qc, ME, { ...detail(9, { lastActivityDate: "2026-11-10T00:00:00.000Z" }), duplicateWarnings: [{ type: "EMAIL", count: 1 }] });
    insertCreatedLead(h.qc, ME, detail(9, { lastActivityDate: "2026-11-10T00:00:00.000Z" }));
    expect(h.listOf().filter((r) => r.id === "l9")).toHaveLength(1);
    expect(h.listOf().find((r) => r.id === "l9")).not.toHaveProperty("duplicateWarnings");
    expect(h.shown()[0]).toBe("l9");
    expect(h.stats().totalLeads).toBe(4);
    expect(h.qc.getQueryData(leadDetailKey(ME, "l9"))).toMatchObject({ id: "l9", company: "Company 9" });
  });

  it("bulk applies the changed rows the server returned; an older server answering counts only refreshes the list once", () => {
    const h = setup();
    applyBulkLeadResult(h.qc, ME, { updated: 2, skipped: 0, items: [row(1, { ownerId: "u2" }), row(3, { ownerId: "u2" })] }, ["l1", "l3"]);
    expect(h.shown({ owner: "u2" })).toEqual(["l3", "l1"]);
    expect(h.listInvalidations()).toHaveLength(0);
    applyBulkLeadResult(h.qc, ME, { updated: 1, skipped: 0 }, ["l2"]);
    expect(h.listInvalidations()).toHaveLength(1);
  });
});

describe("14. stale answers never overwrite newer ones", () => {
  it("an older row (updatedAt) does not replace a newer cached row", () => {
    const h = setup([row(1, { leadStage: "Level 2", updatedAt: "2026-11-05T00:00:00.000Z" })]);
    patchLeadLists(h.qc, ME, "l1", row(1, { leadStage: "Cold", updatedAt: "2026-11-01T00:00:00.000Z" }));
    expect(h.listOf()[0].leadStage).toBe("Level 2");
  });

  it("a list download that started before the change gets the change re-applied when it lands", () => {
    const h = setup();
    const since = leadCacheSequence(); // the download starts
    patchLeadLists(h.qc, ME, "l2", row(2, { ownerId: "u2", updatedAt: "2026-11-04T00:00:00.000Z" })); // the change lands meanwhile
    removeArchivedLead(h.qc, ME, "l3");
    const landed = overlayLeadPatches(ME, false, [row(1), row(2), row(3)], since); // pages read before the change
    expect(landed.map((r) => [r.id, r.ownerId])).toEqual([["l1", ME], ["l2", "u2"]]);
    // A download that started after the change is the server's newer truth: nothing is re-applied.
    expect(overlayLeadPatches(ME, false, [row(1), row(2), row(3)], leadCacheSequence())).toHaveLength(3);
  });

  it("two read-backs of one lead that answer out of order keep the later read", async () => {
    const h = setup();
    let first: (value: unknown) => void = () => undefined;
    mockGetOne.mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }));
    mockGetOne.mockResolvedValueOnce(detail(1, { leadStage: "Level 2", updatedAt: "2026-11-07T00:00:00.000Z" }));
    const a = syncLeadAfterMutation(h.qc, ME, "l1");
    await Promise.resolve(); await Promise.resolve();
    await syncLeadAfterMutation(h.qc, ME, "l1");
    first(detail(1, { leadStage: "Level 1", updatedAt: "2026-11-06T00:00:00.000Z" }));
    await a;
    expect((h.qc.getQueryData(leadDetailKey(ME, "l1")) as any).leadStage).toBe("Level 2");
    expect(h.listOf()[0].leadStage).toBe("Level 2");
  });
});

describe("16. one person's reconciled rows never reach the next", () => {
  it("remembered changes belong to one account: another account's download gets none of them", () => {
    const h = setup();
    const since = leadCacheSequence();
    patchLeadLists(h.qc, ME, "l1", row(1, { email: "secret@owner.test" }));
    expect(JSON.stringify(overlayLeadPatches("u2", false, [row(5)], since))).not.toContain("secret@owner.test");
    clearLeadCachePatches();
    expect(overlayLeadPatches(ME, false, [row(5)], since).map((r) => r.id)).toEqual(["l5"]);
  });

  it("only touches the signed-in person's keys", async () => {
    const h = setup();
    h.qc.setQueryData(["sales-crm", "leads", "u2", false], [row(1, { email: "theirs@x.test" })]);
    await syncLeadAfterMutation(h.qc, ME, "l1", { serverRow: row(1, { email: null, access: SHARED_ACCESS }) });
    expect((h.qc.getQueryData(["sales-crm", "leads", "u2", false]) as any[])[0].email).toBe("theirs@x.test");
  });
});

describe("membership rules", () => {
  it("the overdue view is the viewer's own leads with a pending follow-up due five minutes ago or more", () => {
    const now = Date.parse("2026-11-26T10:00:00.000Z");
    expect(belongsToLeadList(row(1, { nextFollowUpAt: "2026-11-26T09:54:00.000Z" }) as any, ME, true, now)).toBe(true);
    expect(belongsToLeadList(row(1, { nextFollowUpAt: "2026-11-26T09:58:00.000Z" }) as any, ME, true, now)).toBe(false);
    expect(belongsToLeadList(row(1, { nextFollowUpAt: "2026-11-26T09:00:00.000Z", ownerId: "u2" }) as any, ME, true, now)).toBe(false);
    expect(belongsToLeadList(row(1, { nextFollowUpAt: null }) as any, ME, true, now)).toBe(false);
    expect(belongsToLeadList(row(1, { deletedAt: "2026-11-26T09:00:00.000Z" }) as any, ME, false, now)).toBe(false);
    expect(belongsToLeadList(row(1, { visible: false }) as any, ME, false, now)).toBe(false);
  });

  it("a list row never carries detail-only children (phones, notes, activities ...)", () => {
    expect(Object.keys(toLeadListRow(detail(1)) ?? {})).not.toEqual(expect.arrayContaining(["phones"]));
    expect(toLeadListRow(detail(1))).not.toHaveProperty("notes");
    expect(toLeadListRow(null)).toBeNull();
  });
});

describe("13. a list filtered by activity dates", () => {
  const KEY = [...leadListKey(ME, false), { activityDates: "2026-12-01..2026-12-05" }];
  const ids = (qc: QueryClient) => (qc.getQueryData(KEY) as any).pages[0].items.map((item: any) => item.id);
  it("keeps a listed lead after newer work on it, and adds another only when its newest activity is on the chosen days", () => {
    const qc = new QueryClient();
    qc.setQueryData(KEY, { pages: [{ items: [row(1)], total: 1, page: 1, pageSize: 50 }], pageParams: [1] });
    const at = (n: number, day: string) => row(n, { lastActivityDate: `${day}T10:00:00.000Z`, updatedAt: "2026-12-17T10:00:00.000Z" });
    patchLeadLists(qc, ME, "l1", at(1, "2026-12-17"));
    patchLeadLists(qc, ME, "l2", at(2, "2026-12-16"));
    patchLeadLists(qc, ME, "l3", at(3, "2026-12-05"));
    expect(ids(qc).sort()).toEqual(["l1", "l3"]);
  });
});

describe("14. the Transferred and Received lists", () => {
  it("an owner change or an unlisted lead is asked of the server, never guessed; any other change is patched in place", () => {
    const qc = new QueryClient();
    const key = [...leadListKey(ME, false), { transfer: "transferred", ownerId: "u3" }];
    qc.setQueryData(key, { pages: [{ items: [row(1, { ownerId: "u2" })], total: 1, page: 1, pageSize: 50 }], pageParams: [1] });
    const items = () => (qc.getQueryData(key) as any).pages[0].items;
    const stale = () => qc.getQueryState(key)!.isInvalidated;
    const at = "2026-12-17T10:00:00.000Z";
    patchLeadLists(qc, ME, "l1", row(1, { ownerId: "u2", leadStage: "Level 3", updatedAt: at }));
    expect(items().map((item: any) => [item.id, item.leadStage])).toEqual([["l1", "Level 3"]]); // u3 is who had it before, not its owner
    expect(stale()).toBe(false);
    patchLeadLists(qc, ME, "l2", row(2, { updatedAt: at }));
    expect(items()).toHaveLength(1);
    expect(stale()).toBe(true);
    qc.setQueryData(key, qc.getQueryData(key)); // the server answered
    expect(stale()).toBe(false);
    patchLeadLists(qc, ME, "l1", row(1, { ownerId: "u3", updatedAt: at }));
    expect(stale()).toBe(true);
  });
});
