"use client";

import { useState } from "react";
import { classifyCrmError } from "@apex/sales-crm-shared";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const MAX_NOTE = 5000;

interface FollowupCompleteDialogProps {
  /** What is being completed, shown so the person knows which follow-up this is. */
  summary: string;
  onClose: () => void;
  /** Rejects with the request's error; the dialog stays open and shows the server's reason. */
  onComplete: (completionNote: string) => Promise<void>;
}

/** Port of the source "Mark Follow-up as Completed" dialog: the completion note is required. */
export default function FollowupCompleteDialog({ summary, onClose, onComplete }: FollowupCompleteDialogProps) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = note.trim();

  const submit = async () => {
    if (!trimmed || saving) return;
    setSaving(true);
    setError("");
    try {
      await onComplete(trimmed);
    } catch (err) {
      const failure = classifyCrmError(err);
      if (failure.kind !== "cancelled") setError(failure.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="followup-complete"
      title="Mark follow-up as completed"
      subtitle={summary}
      onClose={onClose}
      busy={saving}
      requiredAction="followups.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={!trimmed || saving}>
            {saving ? "Saving…" : "Mark Completed"}
          </button>
        </>
      }
    >
      {error && <div role="alert" className={`${ui["ui-alert"]} ${ui["ui-alert-danger"]} ${styles["lead-dialog-alert"]}`}>{error}</div>}
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="followup-completion-note">Completion note *</label>
        <textarea
          id="followup-completion-note"
          data-autofocus
          className={ui["ui-textarea"]}
          rows={4}
          maxLength={MAX_NOTE}
          required
          aria-required="true"
          placeholder="Enter notes about the follow-up..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={saving}
        />
      </div>
    </CrmDialog>
  );
}
