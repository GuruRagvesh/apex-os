"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmLeadReportsApi, type DuplicateField, type DuplicateMember, type MergePreview } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { useLeadReportSource } from "../../lib/lead-report-source";
import { formatDate } from "../../lib/lead-reports";
import { LeadName, ReportTable } from "./ReportTable";
import styles from "../../styles/lead-reports.module.css";

export type DuplicateMode = "view" | "merge" | "delete";

/**
 * One duplicate group: its leads (Lead Name is the POC; Company is its own column; the matching value is shown only where the
 * viewer may see it). Merge: choose the lead to keep and the leads to merge into it, preview the differing values and the records
 * that move, then confirm. Delete: select one or more leads, then confirm the named leads (the CRM's archive rule). Both actions
 * are Admin / Super Admin only and checked again on the server; nothing happens without the confirmation.
 */
export default function DuplicateGroupDialog({ field, groupId, initialMode, userId, timeZone, canOpenLeads, canMerge, canDelete, onClose, onChanged }: {
  field: DuplicateField;
  groupId: string;
  initialMode: DuplicateMode;
  userId: string;
  timeZone: string;
  canOpenLeads: boolean;
  canMerge: boolean;
  canDelete: boolean;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<DuplicateMode>(initialMode);
  const [survivorId, setSurvivorId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const source = useLeadReportSource();

  const query = useQuery({
    queryKey: ["sales-crm", "lead-reports", userId, "duplicates", "group", field, groupId, source.shared ? "shared" : "own"],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => source.records("duplicates", { field }, { metric: "group", row: groupId }, signal),
  });
  const group = query.data && query.data.kind === "duplicate-group" ? query.data : null;
  const members: DuplicateMember[] = group?.records ?? [];
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const nameOf = (id: string) => members.find((m) => m.leadId === id)?.lead ?? id;
  const mergeIds = survivorId ? selected.filter((id) => id !== survivorId) : [];

  const fail = (err: unknown) => { const e = classifyCrmError(err); if (e.kind !== "cancelled") setError(e.message || "This action could not be completed."); };
  const done = (message: string) => {
    void qc.invalidateQueries({ queryKey: ["sales-crm", "lead-reports", userId] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "leads"] });
    onChanged(message);
  };

  const runPreview = async () => {
    if (!survivorId || !mergeIds.length) return;
    setBusy(true); setError("");
    try { setPreview(await salesCrmLeadReportsApi.mergePreview({ field, key: groupId, survivorId, mergeIds })); }
    catch (err) { fail(err); }
    finally { setBusy(false); }
  };
  const runMerge = async () => {
    if (!survivorId || !mergeIds.length) return;
    setBusy(true); setError("");
    try {
      const result = await salesCrmLeadReportsApi.merge({ field, key: groupId, survivorId, mergeIds });
      done(`${result.mergedIds.length} ${result.mergedIds.length === 1 ? "lead" : "leads"} merged into ${nameOf(survivorId)}.`);
    } catch (err) { fail(err); setBusy(false); }
  };
  const runDelete = async () => {
    setBusy(true); setError("");
    try {
      const result = await salesCrmLeadReportsApi.deleteLeads({ field, key: groupId, leadIds: selected });
      done(`${result.deleted.length} ${result.deleted.length === 1 ? "lead" : "leads"} deleted.`);
    } catch (err) { fail(err); setBusy(false); }
  };

  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((v) => v !== id) : [...current, id]));
  const switchMode = (next: DuplicateMode) => { setMode(next); setSelected([]); setSurvivorId(null); setPreview(null); setConfirming(false); setError(""); };

  const selectColumn = mode === "view" ? [] : [{
    key: "pick",
    label: mode === "merge" ? "Merge" : "Select",
    render: (row: DuplicateMember) => (
      <input type="checkbox" aria-label={`${mode === "merge" ? "Merge" : "Select"} ${row.lead}`} checked={selected.includes(row.leadId)} disabled={busy || confirming || (mode === "merge" && row.leadId === survivorId)}
        onChange={() => { setPreview(null); toggle(row.leadId); }} />
    ),
  }];
  const keepColumn = mode === "merge" ? [{
    key: "keep",
    label: "Keep",
    render: (row: DuplicateMember) => (
      <input type="radio" name={`keep-${groupId}`} aria-label={`Keep ${row.lead}`} checked={survivorId === row.leadId} disabled={busy}
        onChange={() => { setPreview(null); setSurvivorId(row.leadId); setSelected(members.map((m) => m.leadId).filter((id) => id !== row.leadId)); }} />
    ),
  }] : [];

  const footer = () => {
    if (mode === "merge") {
      return (
        <>
          <button type="button" className={styles.secondary} onClick={() => switchMode("view")} disabled={busy}>Back</button>
          {!preview
            ? <button type="button" className={styles.primary} disabled={busy || !survivorId || !mergeIds.length} onClick={() => void runPreview()}>Preview merge</button>
            : <button type="button" className={styles.primary} disabled={busy || Boolean(preview.blocked)} onClick={() => void runMerge()}>{busy ? "Merging…" : "Confirm merge"}</button>}
        </>
      );
    }
    if (mode === "delete") {
      return (
        <>
          <button type="button" className={styles.secondary} onClick={() => (confirming ? setConfirming(false) : switchMode("view"))} disabled={busy}>{confirming ? "Cancel" : "Back"}</button>
          {!confirming
            ? <button type="button" className={styles.danger} disabled={!selected.length} onClick={() => setConfirming(true)}>Delete</button>
            : <button type="button" className={styles.danger} disabled={busy} onClick={() => void runDelete()}>{busy ? "Deleting…" : `Delete ${selected.length} ${selected.length === 1 ? "lead" : "leads"}`}</button>}
        </>
      );
    }
    return (
      <>
        {canMerge && members.length > 1 && <button type="button" className={styles.secondary} onClick={() => switchMode("merge")}>Merge</button>}
        {canDelete && members.length > 0 && <button type="button" className={styles.secondary} onClick={() => switchMode("delete")}>Delete</button>}
        <button type="button" className={styles.secondary} onClick={onClose}>Close</button>
      </>
    );
  };

  return (
    <CrmDialog
      id="duplicate-group"
      kind={mode === "view" ? "info" : "form"}
      title={mode === "merge" ? "Merge duplicate leads" : mode === "delete" ? "Delete duplicate leads" : `${group?.fieldLabel ?? "Duplicate"}: ${group?.value ?? ""}`}
      subtitle={group ? `${group.count} leads` : "Loading…"}
      onClose={onClose}
      busy={busy}
      requiredAction={source.shared ? undefined : "dashboard.reports.view"}
      className={styles.dialog}
      footer={footer()}
    >
      {query.isPending && <p role="status" className={styles.state}>Loading leads…</p>}
      {failure && failure.kind !== "cancelled" && <p role="alert" className={styles.state}>{failure.message || "This group could not be loaded."}</p>}
      {error && <p role="alert" className={styles.errorBox}>{error}</p>}
      {group && !(mode === "delete" && confirming) && (
        <ReportTable<DuplicateMember>
          caption="Leads in this group"
          rows={members}
          rowKey={(row) => row.leadId}
          empty="No leads."
          columns={[
            ...keepColumn,
            ...selectColumn,
            { key: "lead", label: "Lead Name", render: (r) => <LeadName leadId={r.leadId} name={r.lead} canOpen={canOpenLeads} /> },
            { key: "company", label: "Company", render: (r) => r.company || "—" },
            { key: "owner", label: "Lead Owner", render: (r) => r.owner },
            { key: "stage", label: "Lead Stage", render: (r) => r.stage },
            { key: "created", label: "Created On", render: (r) => formatDate(r.createdAt, timeZone) },
            { key: "match", label: group.fieldLabel, render: (r) => r.matchingValue },
          ]}
        />
      )}
      {mode === "merge" && preview && (
        <section className={styles.preview} aria-label="Merge preview">
          <h3>Keeps {preview.survivor.lead} · {preview.survivor.company}</h3>
          {preview.blocked && <p role="alert" className={styles.errorBox}>{preview.blocked}</p>}
          <p>Moves {preview.retained.activities} activities, {preview.retained.followups} follow-ups, {preview.retained.notes} notes, {preview.retained.requirements} requirements and {preview.retained.deals} deals to the kept lead. Merged leads are archived.</p>
          {preview.conflicts.length > 0 && (
            <ReportTable
              caption="Differing values"
              rows={preview.conflicts.flatMap((conflict) => conflict.differing.map((other) => ({ ...other, field: conflict.field, kept: conflict.kept })))}
              rowKey={(row, index) => `${row.field}-${row.leadId}-${index}`}
              empty=""
              columns={[
                { key: "field", label: "Field", render: (r) => r.field },
                { key: "kept", label: "Kept value", render: (r) => r.kept || "—" },
                { key: "other", label: "Merged lead", render: (r) => r.lead },
                { key: "value", label: "Not kept", render: (r) => r.value },
              ]}
            />
          )}
        </section>
      )}
      {mode === "delete" && confirming && (
        <section className={styles.preview} aria-label="Leads to delete">
          <h3>Delete these leads?</h3>
          <ul className={styles.plainList}>{selected.map((id) => <li key={id}>{nameOf(id)} · {members.find((m) => m.leadId === id)?.company}</li>)}</ul>
        </section>
      )}
    </CrmDialog>
  );
}
