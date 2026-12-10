"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { classifyCrmError, type RequirementDocument, type RequirementNote, type RequirementActivity, type RequirementTrainerMapping } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi, salesCrmTrainersApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import OccurredAtPicker, { useOccurredAt } from "@apex/sales-crm-shared/components/OccurredAtPicker";
import { blankToUndefined, isWebAddress } from "@apex/sales-crm-shared/lib/crm-format";
import RequirementField from "./RequirementField";
import { DOCUMENT_CATEGORIES, MANUAL_ACTIVITY_TYPES } from "../lib/requirement-view";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface FooterProps { onClose: () => void; saving: boolean; onSubmit: () => void; label: string; disabled?: boolean }

function DialogFooter({ onClose, saving, onSubmit, label, disabled }: FooterProps) {
  return (
    <>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={onSubmit} disabled={saving || disabled}>{saving ? "Saving…" : label}</button>
    </>
  );
}

/** Runs a save and turns a failure into text; the dialog stays open so nothing typed is lost. */
function useSaver() {
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");
  const run = async (work: () => Promise<void>) => {
    if (saving) return;
    setSaving(true);
    setServerError("");
    try {
      await work();
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
    }
  };
  return { saving, serverError, run };
}

const errorNotice = (message: string) => message ? <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{message}</div> : null;

// ── notes and activities (requirements.manage, or a contributor) ───────────────

export function RequirementNoteDialog({ requirementId, onClose, onSaved }: { requirementId: string; onClose: () => void; onSaved: (note: RequirementNote) => void }) {
  const [body, setBody] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState("");
  const { saving, serverError, run } = useSaver();
  const submit = () => {
    if (!body.trim()) { setError("Write the note"); return; }
    setError("");
    void run(async () => onSaved(await salesCrmRequirementsApi.addNote(requirementId, { body: body.trim(), visibility: shared ? "ALL_AUTHORIZED_USERS" : "OWNER" })));
  };
  return (
    <CrmDialog id="requirement-note" title="Add note" subtitle="By default only the requirement owner sees a note" onClose={onClose} busy={saving} footer={<DialogFooter onClose={onClose} saving={saving} onSubmit={submit} label="Save note" />}>
      {errorNotice(serverError)}
      <RequirementField id="requirement-note-body" label="Note" required error={error}>
        {(field) => <textarea {...field} data-autofocus className={ui["ui-textarea"]} rows={4} maxLength={10000} value={body} onChange={(e) => { setBody(e.target.value); setError(""); }} disabled={saving} />}
      </RequirementField>
      <label className={styles["req-rating-option"]}>
        <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} disabled={saving} />
        <span>Visible to everyone who can open this requirement</span>
      </label>
    </CrmDialog>
  );
}

export function RequirementActivityDialog({ requirementId, onClose, onSaved }: { requirementId: string; onClose: () => void; onSaved: (activity: RequirementActivity) => void }) {
  const [activityType, setActivityType] = useState("CALL");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const { saving, serverError, run } = useSaver();
  // Date & time: opens on now, may be moved to any later date and time (never an earlier one; the server checks too).
  const occurred = useOccurredAt();
  const submit = () => {
    if (!comment.trim()) { setError("Describe what happened"); return; }
    setError("");
    const when = occurred.resolve();
    if (!when.ok) return;
    void run(async () => onSaved(await salesCrmRequirementsApi.addActivity(requirementId, { activityType, comment: comment.trim(), occurredAt: when.occurredAt })));
  };
  return (
    <CrmDialog id="requirement-activity" title="Log activity" onClose={onClose} busy={saving} footer={<DialogFooter onClose={onClose} saving={saving} onSubmit={submit} label="Save activity" />}>
      {errorNotice(serverError)}
      <RequirementField id="requirement-activity-type" label="Type" required>
        {(field) => (
          <Select id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} data-autofocus className="w-full" triggerClassName={ui["ui-select"]} value={activityType} onChange={(e) => setActivityType(e.target.value)} disabled={saving}>
            {MANUAL_ACTIVITY_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </Select>
        )}
      </RequirementField>
      <OccurredAtPicker id="requirement-activity-occurred-at" state={occurred} disabled={saving} />
      <RequirementField id="requirement-activity-comment" label="What happened" required error={error}>
        {(field) => <textarea {...field} className={ui["ui-textarea"]} rows={4} maxLength={10000} value={comment} onChange={(e) => { setComment(e.target.value); setError(""); }} disabled={saving} />}
      </RequirementField>
    </CrmDialog>
  );
}

// ── documents: links only (sourcing.work) ───────────────────────────────────────

export function RequirementDocumentLinkDialog({ requirementId, onClose, onSaved }: { requirementId: string; onClose: () => void; onSaved: (document: RequirementDocument) => void }) {
  const [category, setCategory] = useState("CLIENT_PO");
  const [fileName, setFileName] = useState("");
  const [url, setUrl] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { saving, serverError, run } = useSaver();
  const submit = () => {
    const found: Record<string, string> = {};
    if (!fileName.trim()) found.fileName = "Give the document a name";
    if (!url.trim()) found.url = "The web address is required";
    else if (!isWebAddress(url)) found.url = "Enter a full web address starting with http:// or https://";
    else if (/^https?:\/\/[^/\s]*@/i.test(url.trim())) found.url = "The address must not contain a user name or password";
    setErrors(found);
    if (Object.keys(found).length) return;
    void run(async () => onSaved(await salesCrmRequirementsApi.addDocumentLink(requirementId, { category, fileName: fileName.trim(), url: url.trim() })));
  };
  return (
    <CrmDialog id="requirement-document-link" title="Add document link" subtitle="Keeps a link to a document stored elsewhere" onClose={onClose} busy={saving} requiredAction="sourcing.work" footer={<DialogFooter onClose={onClose} saving={saving} onSubmit={submit} label="Add link" />}>
      {errorNotice(serverError)}
      <RequirementField id="requirement-doc-category" label="Category" required>
        {(field) => (
          <Select id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} data-autofocus className="w-full" triggerClassName={ui["ui-select"]} value={category} onChange={(e) => setCategory(e.target.value)} disabled={saving}>
            {DOCUMENT_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </Select>
        )}
      </RequirementField>
      <RequirementField id="requirement-doc-name" label="Document name" required error={errors.fileName}>
        {(field) => <input {...field} type="text" maxLength={255} value={fileName} onChange={(e) => { setFileName(e.target.value); setErrors((c) => ({ ...c, fileName: "" })); }} disabled={saving} />}
      </RequirementField>
      <RequirementField id="requirement-doc-url" label="Web address" required error={errors.url} hint="Starts with https://">
        {(field) => <input {...field} type="url" maxLength={1000} value={url} onChange={(e) => { setUrl(e.target.value); setErrors((c) => ({ ...c, url: "" })); }} disabled={saving} />}
      </RequirementField>
    </CrmDialog>
  );
}

// ── trainer selection (sourcing.work) ───────────────────────────────────────────

export function SelectTrainersDialog({ requirementId, alreadyMapped, onClose, onSaved }: { requirementId: string; alreadyMapped: readonly string[]; onClose: () => void; onSaved: (result: { count: number; skipped: number }) => void }) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const { saving, serverError, run } = useSaver();
  const options = useQuery({ queryKey: ["sales-crm", "requirement-trainer-options", search], retry: false, refetchOnWindowFocus: false, queryFn: ({ signal }) => salesCrmTrainersApi.options({ search: blankToUndefined(search), limit: 50 }, signal) });
  const toggle = (id: string) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const submit = () => {
    if (picked.length === 0) { setError("Choose at least one trainer"); return; }
    setError("");
    void run(async () => onSaved(await salesCrmRequirementsApi.bulkSelect(requirementId, picked)));
  };
  return (
    <CrmDialog id="requirement-select-trainers" title="Select trainers" subtitle="Trainers are added for review; an approver confirms them" onClose={onClose} busy={saving} requiredAction="sourcing.work" footer={<DialogFooter onClose={onClose} saving={saving} onSubmit={submit} label={`Add ${picked.length || ""} trainer${picked.length === 1 ? "" : "s"}`.replace("  ", " ")} />}>
      {errorNotice(serverError)}
      <RequirementField id="requirement-trainer-search" label="Search trainers">
        {(field) => <input {...field} data-autofocus type="search" maxLength={200} value={search} onChange={(e) => setSearch(e.target.value)} disabled={saving} />}
      </RequirementField>
      {options.isPending && <p className={styles["req-muted"]}>Loading trainers…</p>}
      {options.isError && errorNotice(classifyCrmError(options.error).message)}
      {options.data && options.data.length === 0 && <p className={styles["req-muted"]}>No trainers match.</p>}
      <ul className={styles["req-list"]} aria-label="Trainers">
        {(options.data ?? []).map((trainer) => {
          const mapped = alreadyMapped.includes(trainer.id);
          return (
            <li key={trainer.id}>
              <label className={styles["req-rating-option"]}>
                <input type="checkbox" checked={mapped || picked.includes(trainer.id)} disabled={mapped || saving} onChange={() => toggle(trainer.id)} />
                <span>{trainer.name}{mapped ? " (already added)" : ""} <span className={styles["req-muted"]}>{trainer.technologies.slice(0, 3).join(", ")}</span></span>
              </label>
            </li>
          );
        })}
      </ul>
      {error && <div role="alert" className={styles["req-field-error"]}>{error}</div>}
    </CrmDialog>
  );
}

// ── approval (sourcing.work + the sourcing-lead relationship) ───────────────────

export function ReviewTrainerDialog({ requirementId, mapping, mode, expectedApprovedMappingId, canSeeRate, onClose, onSaved }: {
  requirementId: string;
  mapping: RequirementTrainerMapping;
  mode: "approve" | "reject";
  /** The mapping that was approved when the page loaded; a different one now is a 409. */
  expectedApprovedMappingId: string | null;
  canSeeRate: boolean;
  onClose: () => void;
  onSaved: (mapping: RequirementTrainerMapping) => void;
}) {
  const [rate, setRate] = useState(mapping.proposedRate === null ? "" : String(Number(mapping.proposedRate)));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const { saving, serverError, run } = useSaver();
  const name = `${mapping.trainer.firstName} ${mapping.trainer.lastName}`.trim();
  const submit = () => {
    if (mode === "reject") {
      if (!reason.trim()) { setError("Say why the trainer is rejected"); return; }
      setError("");
      void run(async () => onSaved(await salesCrmRequirementsApi.review(requirementId, mapping.id, { status: "REJECTED", rejectionReason: reason.trim() })));
      return;
    }
    if (canSeeRate && rate.trim() && !(Number.isFinite(Number(rate)) && Number(rate) >= 0)) { setError("Enter a rate of 0 or more"); return; }
    setError("");
    void run(async () => onSaved(await salesCrmRequirementsApi.review(requirementId, mapping.id, { status: "APPROVED", approvedRate: canSeeRate && rate.trim() ? Number(rate) : undefined, expectedApprovedMappingId })));
  };
  return (
    <CrmDialog id="requirement-review-trainer" title={mode === "approve" ? "Approve trainer" : "Reject trainer"} subtitle={name} onClose={onClose} busy={saving} requiredAction="sourcing.work" footer={<DialogFooter onClose={onClose} saving={saving} onSubmit={submit} label={mode === "approve" ? "Approve" : "Reject"} />}>
      {errorNotice(serverError)}
      {mode === "approve" ? (
        <>
          {expectedApprovedMappingId && <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-warning"]}`}>Another trainer is approved today. Approving this one replaces that approval.</div>}
          {canSeeRate && (
            <RequirementField id="requirement-approved-rate" label="Approved daily rate" error={error}>
              {(field) => <input {...field} data-autofocus type="text" inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); setError(""); }} disabled={saving} />}
            </RequirementField>
          )}
        </>
      ) : (
        <RequirementField id="requirement-reject-reason" label="Reason" required error={error}>
          {(field) => <textarea {...field} data-autofocus className={ui["ui-textarea"]} rows={3} maxLength={1000} value={reason} onChange={(e) => { setReason(e.target.value); setError(""); }} disabled={saving} />}
        </RequirementField>
      )}
    </CrmDialog>
  );
}
