"use client";

import { useState } from "react";
import { classifyCrmError, type FollowUp } from "@apex/sales-crm-shared";
import type { SalesCrmFollowupUpdateInput } from "@apex/sales-crm-shared/api";
import { istInstant } from "../api/lead-actions";
import { getLocalTodayISO } from "../../shared/types/date-utils";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface FollowupEditDialogProps {
  followup: FollowUp;
  onClose: () => void;
  /** Receives only what changed. Rejects with the request's error; the dialog stays open and shows the reason. */
  onSave: (changes: SalesCrmFollowupUpdateInput) => Promise<void>;
}

/** Reschedule or edit a follow-up (Admin / Super Admin on the server; the caller decides whether to offer it). */
export default function FollowupEditDialog({ followup, onClose, onSave }: FollowupEditDialogProps) {
  const [date, setDate] = useState(followup.followupDate ?? "");
  const [time, setTime] = useState(followup.followupTime ?? "");
  const [nextAction, setNextAction] = useState(followup.nextAction ?? "");
  const [note, setNote] = useState(followup.comment ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const pending = followup.status !== "Completed";
  const whenChanged = date !== (followup.followupDate ?? "") || time !== (followup.followupTime ?? "");
  const actionChanged = nextAction.trim() !== (followup.nextAction ?? "").trim();
  const noteChanged = note.trim() !== (followup.comment ?? "").trim();
  const changed = whenChanged || actionChanged || noteChanged;

  const submit = async () => {
    if (saving) return;
    const found: Record<string, string> = {};
    if (!date) found.date = "Date is required";
    if (!time) found.time = "Time is required";
    if (!nextAction.trim()) found.nextAction = "Next action is required";
    if (pending && whenChanged && date && time && new Date(istInstant(date, time)).getTime() <= Date.now()) {
      found.date = "The new date and time must be in the future";
    }
    setErrors(found);
    if (Object.keys(found).length) return;

    const changes: SalesCrmFollowupUpdateInput = {};
    if (whenChanged) changes.dueAt = istInstant(date, time);
    if (actionChanged) changes.nextAction = nextAction.trim();
    if (noteChanged) changes.note = note.trim();

    setSaving(true);
    setServerError("");
    try {
      await onSave(changes);
    } catch (err) {
      const failure = classifyCrmError(err);
      if (failure.kind !== "cancelled") setServerError(failure.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="followup-edit"
      title="Edit follow-up"
      subtitle={`${followup.followupType} · currently ${followup.status}`}
      onClose={onClose}
      busy={saving}
      requiredAction="leads.sensitive.edit"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={!changed || saving}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-alert"]} ${ui["ui-alert-danger"]} ${styles["lead-dialog-alert"]}`}>{serverError}</div>}
      <div className={ui["ui-form-grid"]} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="followup-edit-date">Follow-up date *</label>
          <input id="followup-edit-date" data-autofocus type="date" className={`${ui["ui-input"]} ${errors.date ? styles["lead-field-error-input"] : ""}`} min={pending ? getLocalTodayISO() : undefined} value={date} aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? "followup-edit-date-error" : undefined} onChange={(e) => { setDate(e.target.value); setErrors((p) => ({ ...p, date: "" })); }} disabled={saving} />
          {errors.date && <div id="followup-edit-date-error" role="alert" className={styles["lead-field-error-text"]}>{errors.date}</div>}
        </div>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="followup-edit-time">Follow-up time *</label>
          <input id="followup-edit-time" type="time" className={`${ui["ui-input"]} ${errors.time ? styles["lead-field-error-input"] : ""}`} value={time} aria-invalid={Boolean(errors.time)} aria-describedby={errors.time ? "followup-edit-time-error" : undefined} onChange={(e) => { setTime(e.target.value); setErrors((p) => ({ ...p, time: "" })); }} disabled={saving} />
          {errors.time && <div id="followup-edit-time-error" role="alert" className={styles["lead-field-error-text"]}>{errors.time}</div>}
        </div>
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="followup-edit-action">Next action *</label>
        <input id="followup-edit-action" type="text" maxLength={500} className={`${ui["ui-input"]} ${errors.nextAction ? styles["lead-field-error-input"] : ""}`} value={nextAction} aria-invalid={Boolean(errors.nextAction)} aria-describedby={errors.nextAction ? "followup-edit-action-error" : undefined} onChange={(e) => { setNextAction(e.target.value); setErrors((p) => ({ ...p, nextAction: "" })); }} disabled={saving} />
        {errors.nextAction && <div id="followup-edit-action-error" role="alert" className={styles["lead-field-error-text"]}>{errors.nextAction}</div>}
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="followup-edit-note">Notes</label>
        <textarea id="followup-edit-note" rows={3} maxLength={5000} className={ui["ui-textarea"]} value={note} onChange={(e) => setNote(e.target.value)} disabled={saving} />
      </div>
    </CrmDialog>
  );
}
