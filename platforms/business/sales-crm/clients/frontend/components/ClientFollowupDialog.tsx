"use client";

import { Select } from "@apex/shared-ui";
import { useRef, useState } from "react";
import { classifyCrmError, type ClientFollowup } from "@apex/sales-crm-shared";
import { salesCrmClientsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ClientField from "./ClientField";
import { blankToUndefined, istInstant, localToday, newRequestKey } from "../lib/client-view";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const TYPES = ["Call", "Email", "Meeting", "Proposal", "Other"];

interface ClientFollowupDialogProps {
  clientId: string;
  onClose: () => void;
  onSaved: (followup: ClientFollowup) => void;
}

/** Schedule a follow-up on a client (followups.manage + clients.view). The time is entered as India time and must be in the future. */
export default function ClientFollowupDialog({ clientId, onClose, onSaved }: ClientFollowupDialogProps) {
  const requestKey = useRef(newRequestKey());
  const [type, setType] = useState("Call");
  const [nextAction, setNextAction] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const clear = (key: string) => setErrors((current) => ({ ...current, [key]: "" }));

  const submit = async () => {
    if (saving) return;
    const found: Record<string, string> = {};
    if (!nextAction.trim()) found.nextAction = "Say what needs to happen next";
    if (!date) found.date = "Date is required";
    if (!time) found.time = "Time is required";
    if (date && time && new Date(istInstant(date, time)).getTime() <= Date.now()) found.date = "The date and time must be in the future";
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmClientsApi.addFollowup(clientId, { type, nextAction: nextAction.trim(), comment: blankToUndefined(comment), dueAt: istInstant(date, time) }, requestKey.current));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="client-followup"
      title="Schedule follow-up"
      subtitle="Times are in India time (IST)"
      onClose={onClose}
      busy={saving}
      requiredAction="followups.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Schedule follow-up"}</button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
      <ClientField id="client-followup-type" label="Type" required>
        {(props) => (
          <Select id={props.id} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} data-autofocus className="w-full" triggerClassName={ui["ui-select"]} value={type} onChange={(e) => setType(e.target.value)} disabled={saving}>
            {TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
        )}
      </ClientField>
      <ClientField id="client-followup-action" label="Next action" required error={errors.nextAction}>
        {(props) => <input {...props} type="text" maxLength={500} value={nextAction} onChange={(e) => { setNextAction(e.target.value); clear("nextAction"); }} disabled={saving} />}
      </ClientField>
      <div className={ui["ui-form-grid"]}>
        <ClientField id="client-followup-date" label="Date" required error={errors.date}>
          {(props) => <input {...props} type="date" min={localToday()} value={date} onChange={(e) => { setDate(e.target.value); clear("date"); }} disabled={saving} />}
        </ClientField>
        <ClientField id="client-followup-time" label="Time" required error={errors.time}>
          {(props) => <input {...props} type="time" value={time} onChange={(e) => { setTime(e.target.value); clear("time"); }} disabled={saving} />}
        </ClientField>
      </div>
      <ClientField id="client-followup-comment" label="Notes">
        {(props) => <textarea {...props} className={ui["ui-textarea"]} rows={3} maxLength={10000} value={comment} onChange={(e) => setComment(e.target.value)} disabled={saving} />}
      </ClientField>
    </CrmDialog>
  );
}
