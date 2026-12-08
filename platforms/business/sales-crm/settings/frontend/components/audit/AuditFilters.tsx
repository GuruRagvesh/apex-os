"use client";

import { useState } from "react";
import { SearchableSelect, Select } from "@apex/shared-ui";
import type { SalesCrmAuditFilterOptions, SalesCrmAuditFilters } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";

export interface AuditFilterDraft {
  from: string;
  to: string;
  actorId: string;
  action: string;
  entityType: string;
  source: "all" | "apex" | "legacy";
}

const DAY = 86_400_000;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export function defaultAuditDraft(now = new Date()): AuditFilterDraft {
  return { from: isoDay(new Date(now.getTime() - 30 * DAY)), to: isoDay(now), actorId: "", action: "", entityType: "", source: "all" };
}

/** The query the server receives. Dates are whole UTC days; the server allows at most 366 days. */
export function toAuditQuery(draft: AuditFilterDraft): SalesCrmAuditFilters {
  return {
    from: draft.from ? `${draft.from}T00:00:00.000Z` : undefined,
    to: draft.to ? `${draft.to}T23:59:59.999Z` : undefined,
    actorId: draft.actorId || undefined,
    action: draft.action || undefined,
    entityType: draft.entityType || undefined,
    source: draft.source,
  };
}

export function rangeProblem(draft: AuditFilterDraft): string | null {
  if (!draft.from || !draft.to) return null;
  const span = Date.parse(draft.to) - Date.parse(draft.from);
  if (span < 0) return "The start date must be on or before the end date.";
  if (span > 366 * DAY) return "Choose a range of at most 366 days.";
  return null;
}

/** Server-side filters only: nothing is filtered in the browser, so scope and counts stay the server's. */
export default function AuditFilters({ options, value, onApply }: { options: SalesCrmAuditFilterOptions | null; value: AuditFilterDraft; onApply: (next: AuditFilterDraft) => void }) {
  const [draft, setDraft] = useState(value);
  const problem = rangeProblem(draft);
  const actions = (options?.actions ?? []).filter((a) => draft.source === "all" || a.source === draft.source);
  const set = (patch: Partial<AuditFilterDraft>) => setDraft({ ...draft, ...patch });
  return (
    <form className={styles["wp18-filters"]} aria-label="Filter activity" onSubmit={(event) => { event.preventDefault(); if (!problem) onApply(draft); }}>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="audit-from">From</label>
        <input id="audit-from" type="date" className={ui["ui-input"]} value={draft.from} max={draft.to || undefined} onChange={(e) => set({ from: e.target.value })} />
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="audit-to">To</label>
        <input id="audit-to" type="date" className={ui["ui-input"]} value={draft.to} min={draft.from || undefined} onChange={(e) => set({ to: e.target.value })} />
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="audit-actor">Person</label>
        <SearchableSelect id="audit-actor" className="w-full" triggerClassName={ui["ui-select"]} value={draft.actorId} onChange={(e) => set({ actorId: e.target.value })}>
          <option value="">Everyone you can see</option>
          {(options?.actors ?? []).filter((a): a is { kind: "apex"; id: string; name: string } => a.kind === "apex").map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </SearchableSelect>
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="audit-source">Source</label>
        <Select id="audit-source" className="w-full" triggerClassName={ui["ui-select"]} value={draft.source} onChange={(e) => set({ source: e.target.value as AuditFilterDraft["source"], action: "" })}>
          {(options?.sources ?? [{ key: "all", label: "All" }]).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </Select>
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="audit-action">Action</label>
        <SearchableSelect id="audit-action" className="w-full" triggerClassName={ui["ui-select"]} searchPlaceholder="Type an action…" value={draft.action} onChange={(e) => set({ action: e.target.value })}>
          <option value="">All actions</option>
          {actions.map((a) => <option key={`${a.source}:${a.action}`} value={a.action}>{a.label}{a.source === "legacy" ? " (former CRM)" : ""}</option>)}
        </SearchableSelect>
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="audit-entity">Record type</label>
        <Select id="audit-entity" className="w-full" triggerClassName={ui["ui-select"]} value={draft.entityType} onChange={(e) => set({ entityType: e.target.value })}>
          <option value="">All record types</option>
          {(options?.entityTypes ?? []).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </Select>
      </div>
      <div className={styles["wp18-filter-actions"]}>
        <button type="submit" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["wp18-touch"]}`} disabled={Boolean(problem)}>Apply filters</button>
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => { const reset = defaultAuditDraft(); setDraft(reset); onApply(reset); }}>Reset</button>
      </div>
      {problem && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]} ${styles["wp18-span-all"]}`}>{problem}</p>}
    </form>
  );
}
