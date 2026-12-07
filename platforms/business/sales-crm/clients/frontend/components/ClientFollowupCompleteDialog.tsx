"use client";

import { useState } from "react";
import { classifyCrmError, type ClientFollowup } from "@apex/sales-crm-shared";
import { salesCrmClientsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ClientField from "./ClientField";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface ClientFollowupCompleteDialogProps {
  clientId: string;
  followup: ClientFollowup;
  onClose: () => void;
  onSaved: (followup: ClientFollowup) => void;
  /** Someone else completed it first (409): the screen reloads the client so the follow-up shows its real state. */
  onConflict: (message: string) => void;
}

/** Complete a pending client follow-up (followups.manage + clients.view). The note is required and is also logged as an activity. */
export default function ClientFollowupCompleteDialog({ clientId, followup, onClose, onSaved, onConflict }: ClientFollowupCompleteDialogProps) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    if (!note.trim()) { setError("Say what the outcome was"); return; }
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmClientsApi.completeFollowup(clientId, followup.id, note.trim()));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind === "cancelled") { setSaving(false); return; }
      if (classified.kind === "conflict") { onConflict(classified.message); return; }
      setServerError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="client-followup-complete"
      title="Complete follow-up"
      subtitle={`${followup.type}: ${followup.nextAction}`}
      onClose={onClose}
      busy={saving}
      requiredAction="followups.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Mark completed"}</button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
      <ClientField id="client-followup-outcome" label="Outcome" required error={error}>
        {(props) => <textarea {...props} data-autofocus className={ui["ui-textarea"]} rows={4} maxLength={5000} value={note} onChange={(e) => { setNote(e.target.value); setError(""); }} disabled={saving} />}
      </ClientField>
    </CrmDialog>
  );
}
