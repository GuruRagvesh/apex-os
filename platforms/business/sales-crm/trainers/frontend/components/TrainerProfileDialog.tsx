"use client";

import { useState, type FormEvent } from "react";
import { classifyCrmError, type TrainerDetail, type TrainerRecord } from "@apex/sales-crm-shared";
import { salesCrmTrainersApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { duplicateField, isStaleRecordError } from "@apex/sales-crm-shared/lib/crm-format";
import TrainerFields, { changesFromForm, trainerFormFromRecord, validateTrainerForm, type TrainerFormErrors, type TrainerFormState } from "./TrainerFields";
import { trainerName } from "../lib/trainer-view";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface TrainerProfileDialogProps {
  trainer: TrainerDetail;
  onClose: () => void;
  onSaved: (trainer: TrainerRecord) => void;
  /**
   * Someone else saved this trainer first (409 SALES_CRM_STALE_RECORD). The screen reloads the trainer and shows the
   * message; the dialog is re-created from the fresh record (it is keyed by `updatedAt`), so the form is reset.
   */
  onStale: (message: string) => void;
  /** Shown at the top of the form (the stale-edit explanation after a reload). */
  notice?: string;
}

const DUPLICATE_TO_FIELD: Record<string, keyof TrainerFormState> = { email: "email", phone: "phone" };

/**
 * Edit a trainer (trainers.manage and the server's `access.canEdit`). Only changed fields are sent, together with the
 * version that was loaded. The daily rate field is only editable here because this dialog is only offered to people
 * who manage trainers, who see the rate.
 */
export default function TrainerProfileDialog({ trainer, onClose, onSaved, onStale, notice }: TrainerProfileDialogProps) {
  const [initial] = useState(() => trainerFormFromRecord(trainer));
  const [form, setForm] = useState<TrainerFormState>(initial);
  const [errors, setErrors] = useState<TrainerFormErrors>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (key: keyof TrainerFormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const changes = changesFromForm(form, initial);
  const hasChanges = Object.keys(changes).length > 0;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving || !hasChanges) return;
    const found = validateTrainerForm(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmTrainersApi.update(trainer.id, { ...changes, expectedUpdatedAt: trainer.updatedAt }));
    } catch (error) {
      const failure = classifyCrmError(error);
      if (failure.kind === "cancelled") { setSaving(false); return; }
      if (isStaleRecordError(error)) { setSaving(false); onStale(failure.message); return; }
      const field = duplicateField(error);
      const target = field ? DUPLICATE_TO_FIELD[field] : undefined;
      if (target) setErrors((current) => ({ ...current, [target]: failure.message }));
      else setServerError(failure.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="trainer-edit"
      title="Edit trainer"
      subtitle={trainerName(trainer)}
      onClose={onClose}
      busy={saving}
      requiredAction="trainers.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving || !hasChanges}>{saving ? "Saving…" : "Save changes"}</button>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        {notice && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-warning"]}`}>{notice}</div>}
        {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
        <TrainerFields idPrefix="trainer-edit" form={form} errors={errors} disabled={saving} set={set} />
      </form>
    </CrmDialog>
  );
}
