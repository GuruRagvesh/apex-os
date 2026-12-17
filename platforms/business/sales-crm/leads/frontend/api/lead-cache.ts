"use client";

// Sales CRM — Leads mutation cache sync (the one place that reconciles a changed lead into the query cache).
//
// The Leads screen keeps every visible lead in one cached array per person and overdue toggle:
//   ["sales-crm", "leads", userId, overdueOnly]  -> raw list rows, as GET /sales-crm/leads returns them, ALL pages
// and filters (owner, stage, source, date, KPI card, search), the KPI counts and the order are derived from that array in
// the browser. The lead page reads ["sales-crm", "lead", userId, leadId] (the mapped detail).
//
// Before this module, every change to one lead invalidated the whole list key, so the screen re-downloaded every page of
// every visible lead one after another (about 19 requests for 1,896 leads), and the realtime echo of the same change
// cancelled that chain and started it again. Now a change to one lead:
//   1. takes the server's canonical answer for that lead: the mutation response when it is a list row built by the same
//      read mapper (owner transfer, bulk), otherwise ONE read of that lead through GET /sales-crm/leads/:id, which applies
//      the ordinary scope flags and redaction;
//   2. replaces that row in place in every cached list of this person, removes it where it no longer belongs (archived,
//      no longer visible, left the overdue view) and adds it where it now belongs. Because filters, counts and order are
//      computed from the array, every filter combination, every KPI card and the order are then correct with no request;
//   3. writes the detail cache from the same answer, or empties it when the viewer's access to the lead changed so no
//      child the previous access level could see is kept;
//   4. tells the realtime controller that this tab already reconciled 'leads' and 'lead', so the echo does not refetch.
// Races: an older answer never replaces a newer row (the lead's updatedAt), a list fetch that was already running when the
// change happened gets the change re-applied when it lands (overlayLeadPatches), and a later read of the same lead always
// wins over an earlier one that arrives late.

import type { QueryClient } from "@tanstack/react-query";
import { classifyCrmError, expectSalesCrmLocalEcho } from "@apex/sales-crm-shared";
import type { Lead } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi } from "@apex/sales-crm-shared/api";
import { mapBackendLead } from "./lead-adapter";

export const leadListPrefix = (userId: string) => ["sales-crm", "leads", userId] as const;
export const leadListKey = (userId: string, overdueOnly: boolean) => ["sales-crm", "leads", userId, overdueOnly] as const;
export const leadDetailKey = (userId: string, leadId: string) => ["sales-crm", "lead", userId, leadId] as const;
/** The realtime resources a lead reconciliation brings up to date (["sales-crm", resource, userId, ...]). */
export const LEAD_SYNC_RESOURCES = ["leads", "lead"] as const;

type Row = Record<string, any> & { id: string };
type Page = { items: any[]; total: number; page: number; pageSize: number; [key: string]: any };
type InfiniteLeadData = { pages: Page[]; pageParams: unknown[] };

/** Children only the detail read carries. They never enter a list row. */
const DETAIL_ONLY_FIELDS = ["activities", "followups", "notes", "requirements", "deals", "phones", "duplicateWarnings"] as const;
/** The server's overdue rule: Pending and due at least five minutes ago (followup-logic.ts). */
const OVERDUE_GRACE_MS = 5 * 60_000;
const PATCH_TTL_MS = 5 * 60_000;
const PATCH_LIMIT = 500;

/** The list-level part of a server lead view (a list row or a detail), or null for anything that is not a lead. */
export function toLeadListRow(view: unknown): Row | null {
  if (!view || typeof view !== "object" || typeof (view as Row).id !== "string") return null;
  const row: Row = { ...(view as Row) };
  for (const field of DETAIL_ONLY_FIELDS) delete row[field];
  return row;
}

const versionOf = (row: unknown): number => {
  const value = Date.parse(String((row as Row | null)?.updatedAt ?? ""));
  return Number.isFinite(value) ? value : -Infinity;
};

/**
 * Whether a server row belongs in this person's cached list. The plain list is the shared directory: every active lead
 * the server returned. The overdue list is the server's `overdueOnly` filter: owned by the viewer and with a Pending
 * follow-up due at least five minutes ago; `nextFollowUpAt` is the earliest Pending due instant, so it decides that exactly.
 */
export function belongsToLeadList(row: Row | null, userId: string, overdueOnly: boolean, now = Date.now()): boolean {
  if (!row || row.visible === false || row.deletedAt) return false;
  if (!overdueOnly) return true;
  if (row.ownerId !== userId) return false;
  const next = Date.parse(String(row.nextFollowUpAt ?? ""));
  return Number.isFinite(next) && next <= now - OVERDUE_GRACE_MS;
}

/** One row in, every copy of that id out: replaced in place, removed, or added at the front (the screen sorts). */
function applyRowToList(list: any[], leadId: string, row: Row | null, userId: string, overdueOnly: boolean, now: number): any[] {
  const index = list.findIndex((item) => item?.id === leadId);
  const member = belongsToLeadList(row, userId, overdueOnly, now);
  if (index === -1) return member ? [row, ...list] : list;
  if (member && versionOf(row) < versionOf(list[index])) return list; // an older answer never replaces a newer row
  const next: any[] = [];
  let placed = false;
  for (const item of list) {
    if (item?.id !== leadId) { next.push(item); continue; }
    if (member && !placed) { next.push(row); placed = true; } // never a duplicate
  }
  return next;
}

const isInfiniteLeadData = (value: unknown): value is InfiniteLeadData => Boolean(
  value && typeof value === "object" && Array.isArray((value as InfiniteLeadData).pages) && Array.isArray((value as InfiniteLeadData).pageParams),
);

function rowMatchesFilters(row: Row | null, userId: string, filters: Record<string, any>, now: number, listed: boolean): boolean {
  if (!belongsToLeadList(row, userId, Boolean(filters.overdueOnly), now) || !row) return false;
  // "Transferred" and "Received" depend on earlier owners, which a row does not hold: a listed lead stays and no other joins until the
  // server answers (patchLeadLists asks again).
  if (filters.transfer && !listed) return false;
  if (filters.ownerId && !filters.transfer && row.ownerId !== filters.ownerId) return false;
  if (filters.leadStage && row.leadStage !== filters.leadStage) return false;
  if (Array.isArray(filters.leadStages) && filters.leadStages.length && !filters.leadStages.includes(row.leadStage)) return false;
  if (filters.leadSource && row.leadSource !== filters.leadSource) return false;
  if (Array.isArray(filters.ownerIds) && filters.ownerIds.length && !filters.transfer && !filters.ownerIds.includes(row.ownerId)) return false;
  if (Array.isArray(filters.leadSources) && filters.leadSources.length && !filters.leadSources.includes(row.leadSource)) return false;
  if (filters.leadId && row.id !== filters.leadId) return false;
  // A row carries only its newest activity. One already in the list was matched by the server and stays; another joins when its newest
  // activity is on the chosen days.
  if (filters.activityDates && !listed) {
    const at = new Date(String(row.lastActivityDate ?? ""));
    const day = Number.isFinite(at.getTime()) ? at.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "";
    const chosen = String(filters.activityDates).split(";").some((part) => { const [from, to = from] = part.split(".."); return day >= from && day <= to; });
    if (!day || !chosen) return false;
  }
  if (filters.createdOn) {
    const created = new Date(String(row.createdAt ?? row.createdDate ?? ""));
    if (!Number.isFinite(created.getTime()) || created.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) !== filters.createdOn) return false;
  }
  if (filters.createdFrom && filters.createdTo) {
    const created = new Date(String(row.createdAt ?? row.createdDate ?? ""));
    const day = Number.isFinite(created.getTime()) ? created.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "";
    if (!day || day < filters.createdFrom || day > filters.createdTo) return false;
  }
  if (filters.search) {
    const term = String(filters.search).trim().toLowerCase();
    const text = [row.company, row.poc, row.location, row.email, row.phone, row.alternatePhone].filter(Boolean).join(" ").toLowerCase();
    if (term && !text.includes(term)) return false;
  }
  const stage = String(row.leadStage ?? "");
  if (filters.kpi === "active" && ["Closed", "Invalid", "Hold"].includes(stage)) return false;
  if (filters.kpi === "qualified" && !["Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6"].includes(stage)) return false;
  if (filters.kpi === "pendingFollowups" && !row.nextFollowUpAt) return false;
  if (filters.kpi === "noTask" && stage !== "Created") return false;
  return true;
}

/** The change may move this lead into or out of a "Transferred" or "Received" list: it is not in the list yet, or its owner changed. */
function changesTransferList(data: unknown, leadId: string, row: Row, filters: Record<string, any>): boolean {
  if (!filters.transfer || !isInfiniteLeadData(data)) return false;
  const listed = data.pages.flatMap((page) => page.items).find((item) => item?.id === leadId);
  return !listed || listed.ownerId !== row.ownerId;
}

/** Reconciles one row across already-loaded InfiniteData pages without fetching or duplicating it. */
function applyRowToInfinite(data: InfiniteLeadData, leadId: string, row: Row | null, userId: string, filters: Record<string, any>, now: number): InfiniteLeadData {
  const existed = data.pages.some((page) => page.items.some((item) => item?.id === leadId));
  const member = rowMatchesFilters(row, userId, filters, now, existed);
  let inserted = false;
  let changed = false;
  const pages = data.pages.map((page, pageIndex) => {
    const index = page.items.findIndex((item) => item?.id === leadId);
    if (index === -1) {
      if (!existed && member && row && pageIndex === 0) {
        inserted = true;
        changed = true;
        return { ...page, items: [row, ...page.items] };
      }
      return page;
    }

    changed = true;
    if (!member || !row) return { ...page, items: page.items.filter((_, itemIndex) => itemIndex !== index) };
    inserted = true;
    const previous = page.items[index];
    if (versionOf(row) < versionOf(previous)) return page;
    const items = page.items.slice();
    items[index] = row;
    return { ...page, items };
  });
  if (!changed || pages.length === 0) return data;
  const delta = !existed && member ? 1 : existed && !member ? -1 : 0;
  const adjusted = delta === 0 ? pages : pages.map((page) => ({ ...page, total: Math.max(0, page.total + delta) }));
  return { ...data, pages: adjusted };
}

// ── Changes made while a list fetch was already running ─────────────────────────────────────────────────────────────
// A list fetch takes many requests; one that started before a change would write the old row back when it lands. Each
// reconciled row is remembered with a sequence number; the list query function re-applies the ones newer than its start.

interface Patch { seq: number; at: number; row: Row | null }
let patchesUser: string | null = null;
const patches = new Map<string, Patch>();
let sequence = 0;

/** The sequence number a list fetch records when it starts. */
export const leadCacheSequence = (): number => sequence;

/** Forgets every remembered change (account switch). Remembered rows are the signed-in person's own redacted views. */
export function clearLeadCachePatches(): void {
  patches.clear();
  patchesUser = null;
}

function remember(userId: string, leadId: string, row: Row | null, now: number) {
  if (patchesUser !== userId) clearLeadCachePatches();
  patchesUser = userId;
  sequence += 1;
  patches.delete(leadId);
  patches.set(leadId, { seq: sequence, at: now, row });
  for (const [id, patch] of patches) {
    if (patches.size <= PATCH_LIMIT && now - patch.at <= PATCH_TTL_MS) break; // insertion order: oldest first
    patches.delete(id);
  }
}

/** The list query function's last step: re-applies every change reconciled after the fetch started (`since`). */
export function overlayLeadPatches(userId: string, overdueOnly: boolean, rows: any[], since: number, now = Date.now()): any[] {
  if (!Array.isArray(rows) || patchesUser !== userId || patches.size === 0) return rows;
  let out = rows;
  for (const [leadId, patch] of patches) {
    if (patch.seq <= since) continue; // the fetch started after this change: the server's answer already has it
    out = applyRowToList(out, leadId, patch.row, userId, overdueOnly, now);
  }
  return out;
}

// ── Cache writes ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Replaces, removes or adds one lead in every cached list of this person (`row` null: it is gone). No request. */
export function patchLeadLists(qc: QueryClient, userId: string, leadId: string, row: Row | null, now = Date.now()): void {
  if (!userId || !leadId) return;
  remember(userId, leadId, row, now);
  for (const query of qc.getQueryCache().findAll({ queryKey: leadListPrefix(userId) })) {
    const data = query.state.data;
    const filters = query.queryKey[4] && typeof query.queryKey[4] === "object" ? query.queryKey[4] as Record<string, any> : {};
    const next = isInfiniteLeadData(data)
      ? applyRowToInfinite(data, leadId, row, userId, filters, now)
      : Array.isArray(data) ? applyRowToList(data, leadId, row, userId, query.queryKey[3] === true, now) : data;
    if (next !== data) qc.setQueryData(query.queryKey, next);
    if (row && changesTransferList(data, leadId, row, filters)) void qc.invalidateQueries({ queryKey: query.queryKey, exact: true }, { cancelRefetch: false });
  }
  // Counts are small aggregate reads, not list downloads; every lead mutation can change one or more cards.
  void qc.invalidateQueries({ queryKey: ["sales-crm", "leads", userId, "summary"] }, { cancelRefetch: false });
}

const accessSignature = (lead: Lead | undefined) => JSON.stringify(lead?.access ?? null);

/**
 * The detail cache from a list row (owner transfer, bulk). The row has no children, so they are kept only while the
 * viewer's access is unchanged, and the detail is then re-read once in the background (only if it is on screen). When the
 * access changed (for example the viewer just handed the lead away) the cached detail is emptied at once: no activity text,
 * phone list, requirement or deal that the previous access level could see survives.
 */
function applyRowToDetail(qc: QueryClient, userId: string, row: Row): void {
  const key = leadDetailKey(userId, row.id);
  const current = qc.getQueryData<Lead>(key);
  if (!current) return;
  if (row.visible === false) { removeLeadFromCaches(qc, userId, row.id); return; }
  const fromRow = mapBackendLead(row);
  if (accessSignature(current) !== accessSignature(fromRow)) {
    void qc.resetQueries({ queryKey: key, exact: true }).catch(() => undefined);
    return;
  }
  qc.setQueryData<Lead>(key, { ...fromRow, activities: current.activities, followups: current.followups, notes: current.notes, requirements: current.requirements, deals: current.deals });
  void qc.invalidateQueries({ queryKey: key, exact: true });
}

/**
 * Removes one lead from every cached list and from its detail cache (archived, or no longer visible to this person).
 * A detail nobody shows is dropped. A detail on screen is either emptied and asked again (`onScreen: "reset"`: the
 * server's not-found / forbidden answer replaces it, nothing previously visible stays) or only marked stale (`"keep"`:
 * the screen is leaving it, as after Archive, and a re-read would just fetch an archived lead).
 */
export function removeLeadFromCaches(qc: QueryClient, userId: string, leadId: string, onScreen: "reset" | "keep" = "reset"): void {
  patchLeadLists(qc, userId, leadId, null);
  const key = leadDetailKey(userId, leadId);
  const detail = qc.getQueryCache().find({ queryKey: key, exact: true });
  if (!detail) return;
  if (detail.getObserversCount() === 0) { qc.removeQueries({ queryKey: key, exact: true }); return; }
  if (onScreen === "keep") void qc.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" });
  else void qc.resetQueries({ queryKey: key, exact: true }).catch(() => undefined);
}

/** Applies server list rows (owner transfer, bulk) to the lists and the detail caches. */
export function applyServerLeadRows(qc: QueryClient, userId: string, views: readonly unknown[]): number {
  let applied = 0;
  for (const view of views) {
    const row = toLeadListRow(view);
    if (!row) continue;
    patchLeadLists(qc, userId, row.id, row.visible === false ? null : row);
    applyRowToDetail(qc, userId, row);
    applied += 1;
  }
  return applied;
}

// ── Mutation entry points ────────────────────────────────────────────────────────────────────────────────────────────

const detailTickets = new Map<string, number>();
const detailWritten = new Map<string, number>();

/**
 * After any successful change to ONE lead (edit, transfer, stage change, activity, call, note, follow-up, requirement).
 * With `serverRow` (a list row from the same read mapper, e.g. the transfer response) no request is made. Otherwise the
 * lead is read once through GET /sales-crm/leads/:id. Never refetches a list.
 */
export async function syncLeadAfterMutation(qc: QueryClient, userId: string, leadId: string, options: { serverRow?: unknown } = {}): Promise<void> {
  if (!userId || !leadId) return;
  expectSalesCrmLocalEcho(userId, LEAD_SYNC_RESOURCES);
  const row = toLeadListRow(options.serverRow);
  if (row && row.id === leadId) {
    applyServerLeadRows(qc, userId, [row]);
    return;
  }

  const key = leadDetailKey(userId, leadId);
  const id = JSON.stringify(key);
  const ticket = (detailTickets.get(id) ?? 0) + 1;
  detailTickets.set(id, ticket);
  // A read of this lead that started before the change must not land after this one.
  await qc.cancelQueries({ queryKey: key, exact: true }).catch(() => undefined);
  let detail: any;
  try {
    detail = await salesCrmLeadsApi.getOne(leadId);
  } catch (err) {
    const kind = classifyCrmError(err).kind;
    if (kind === "not-found" || kind === "forbidden") { removeLeadFromCaches(qc, userId, leadId); return; }
    // The lead could not be read back: re-read the detail normally and mark the lists stale (no list download now).
    void qc.invalidateQueries({ queryKey: key, exact: true });
    void qc.invalidateQueries({ queryKey: leadListPrefix(userId), refetchType: "none" });
    return;
  }
  if ((detailWritten.get(id) ?? 0) > ticket) return; // a later read of this lead already landed
  detailWritten.set(id, ticket);
  if (!detail || typeof detail !== "object" || detail.id !== leadId) return;
  qc.setQueryData<Lead>(key, mapBackendLead(detail));
  patchLeadLists(qc, userId, leadId, toLeadListRow(detail));
}

/** A lead the person just created (POST answer, a detail view): added to the lists and the detail cache, no request. */
export function insertCreatedLead(qc: QueryClient, userId: string, created: unknown): void {
  if (!userId) return;
  const row = toLeadListRow(created);
  if (!row) { void qc.invalidateQueries({ queryKey: leadListPrefix(userId) }); return; }
  expectSalesCrmLocalEcho(userId, LEAD_SYNC_RESOURCES);
  patchLeadLists(qc, userId, row.id, row);
  qc.setQueryData<Lead>(leadDetailKey(userId, row.id), mapBackendLead(created));
}

/** An archived lead: out of every Active list and its detail dropped; no list download. */
export function removeArchivedLead(qc: QueryClient, userId: string, leadId: string): void {
  if (!userId || !leadId) return;
  expectSalesCrmLocalEcho(userId, LEAD_SYNC_RESOURCES);
  removeLeadFromCaches(qc, userId, leadId, "keep");
}

/**
 * Bulk owner / stage change. The server answers with the changed rows (same read mapper); each is reconciled in place. An
 * older server that answers only counts falls back to one list refresh.
 */
export function applyBulkLeadResult(qc: QueryClient, userId: string, result: unknown, leadIds: readonly string[]): void {
  if (!userId) return;
  const items = (result as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) {
    void qc.invalidateQueries({ queryKey: leadListPrefix(userId) });
    for (const id of leadIds) void qc.invalidateQueries({ queryKey: leadDetailKey(userId, id), exact: true });
    return;
  }
  expectSalesCrmLocalEcho(userId, LEAD_SYNC_RESOURCES);
  applyServerLeadRows(qc, userId, items);
}

/**
 * An import added an unknown set of leads, so the lists are read again, once: a read already running (started by the
 * realtime hint after the import committed) is kept rather than cancelled and restarted.
 */
export function refreshLeadListsAfterImport(qc: QueryClient, userId: string): void {
  if (!userId) return;
  expectSalesCrmLocalEcho(userId, ["leads"]);
  void qc.invalidateQueries({ queryKey: leadListPrefix(userId) }, { cancelRefetch: false });
}
