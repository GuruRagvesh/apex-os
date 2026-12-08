"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { classifyCrmError, type ClientNote } from "@apex/sales-crm-shared";
import { salesCrmClientsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ClientField from "./ClientField";
import { blankToUndefined } from "../lib/client-view";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface ClientNoteDialogProps {
  clientId: string;
  onClose: () => void;
  onSaved: (note: ClientNote) => void;
}

/** Add a note to a client (leads.activity.create + clients.view). A private note is seen only by its author and administrators. */
export default function ClientNoteDialog({ clientId, onClose, onSaved }: ClientNoteDialogProps) {
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("");
  const [visibility, setVisibility] = useState<"OWNER" | "ALL_AUTHORIZED_USERS">("OWNER");
  const [error, setError] = useState("");
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    if (!body.trim()) { setError("Write the note"); return; }
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmClientsApi.addNote(clientId, { body: body.trim(), category: blankToUndefined(category), visibility }));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="client-note"
      title="Add note"
      onClose={onClose}
      busy={saving}
      requiredAction="leads.activity.create"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Save note"}</button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
      <ClientField id="client-note-body" label="Note" required error={error}>
        {(props) => <textarea {...props} data-autofocus className={ui["ui-textarea"]} rows={5} maxLength={10000} value={body} onChange={(e) => { setBody(e.target.value); setError(""); }} disabled={saving} />}
      </ClientField>
      <ClientField id="client-note-category" label="Category">
        {(props) => <input {...props} type="text" maxLength={100} value={category} onChange={(e) => setCategory(e.target.value)} disabled={saving} />}
      </ClientField>
      <ClientField id="client-note-visibility" label="Who can see it" required>
        {(props) => (
          <Select id={props.id} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)} disabled={saving}>
            <option value="OWNER">Only me and administrators</option>
            <option value="ALL_AUTHORIZED_USERS">Everyone who can view this client</option>
          </Select>
        )}
      </ClientField>
    </CrmDialog>
  );
}
