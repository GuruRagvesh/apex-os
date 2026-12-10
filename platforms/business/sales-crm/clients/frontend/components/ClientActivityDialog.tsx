"use client";

import { Select } from "@apex/shared-ui";
import { useRef, useState } from "react";
import { classifyCrmError, type ClientActivity } from "@apex/sales-crm-shared";
import { salesCrmClientsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import OccurredAtPicker, { useOccurredAt } from "@apex/sales-crm-shared/components/OccurredAtPicker";
import ClientField from "./ClientField";
import { newRequestKey } from "../lib/client-view";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const TYPES = [
  { value: "CALL", label: "Call" },
  { value: "EMAIL", label: "Email" },
  { value: "MEETING", label: "Meeting" },
  { value: "NOTE", label: "Note" },
] as const;

interface ClientActivityDialogProps {
  clientId: string;
  onClose: () => void;
  onSaved: (activity: ClientActivity) => void;
}

/** Log an activity on a client (leads.activity.create + clients.view). One key per opened dialog: a retry is one record. */
export default function ClientActivityDialog({ clientId, onClose, onSaved }: ClientActivityDialogProps) {
  const requestKey = useRef(newRequestKey());
  const [activityType, setActivityType] = useState<(typeof TYPES)[number]["value"]>("CALL");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  // Date & time: opens on now, may be moved to any later date and time (never an earlier one; the server checks too).
  const occurred = useOccurredAt();

  const submit = async () => {
    if (saving) return;
    if (!comment.trim()) { setError("Describe what happened"); return; }
    const when = occurred.resolve();
    if (!when.ok) return;
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmClientsApi.addActivity(clientId, { activityType, comment: comment.trim(), occurredAt: when.occurredAt }, requestKey.current));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="client-activity"
      title="Log activity"
      subtitle="Recorded on the client with your name and the date and time you choose"
      onClose={onClose}
      busy={saving}
      requiredAction="leads.activity.create"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Save activity"}</button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
      <ClientField id="client-activity-type" label="Type" required>
        {(props) => (
          <Select id={props.id} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} data-autofocus className="w-full" triggerClassName={ui["ui-select"]} value={activityType} onChange={(e) => setActivityType(e.target.value as typeof activityType)} disabled={saving}>
            {TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
          </Select>
        )}
      </ClientField>
      <OccurredAtPicker id="client-activity-occurred-at" state={occurred} disabled={saving} />
      <ClientField id="client-activity-comment" label="What happened" required error={error}>
        {(props) => (
          <textarea {...props} className={ui["ui-textarea"]} rows={4} maxLength={10000} value={comment} onChange={(e) => { setComment(e.target.value); setError(""); }} disabled={saving} />
        )}
      </ClientField>
    </CrmDialog>
  );
}
