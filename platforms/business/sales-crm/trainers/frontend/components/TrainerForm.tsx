"use client";

import { useState, type FormEvent } from "react";
import { classifyCrmError, type TrainerRecord } from "@apex/sales-crm-shared";
import { salesCrmTrainersApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { duplicateField } from "@apex/sales-crm-shared/lib/crm-format";
import TrainerFields, { EMPTY_TRAINER_FORM, createPayloadFromForm, validateTrainerForm, type TrainerFormErrors, type TrainerFormState } from "./TrainerFields";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface TrainerFormProps {
  onClose: () => void;
  onSaved: (trainer: TrainerRecord) => void;
}

/** Duplicates name the field they clashed on; the form maps it back to the input. */
const DUPLICATE_TO_FIELD: Record<string, keyof TrainerFormState> = { email: "email", phone: "phone" };

/** Create a trainer (trainers.manage). The creator becomes the owner on the server. */
export default function TrainerForm({ onClose, onSaved }: TrainerFormProps) {
  const [form, setForm] = useState<TrainerFormState>(EMPTY_TRAINER_FORM);
  const [errors, setErrors] = useState<TrainerFormErrors>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (key: keyof TrainerFormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving) return;
    const found = validateTrainerForm(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setFormError("");
    try {
      onSaved(await salesCrmTrainersApi.create(createPayloadFromForm(form)));
    } catch (error) {
      const failure = classifyCrmError(error);
      if (failure.kind !== "cancelled") {
        const field = duplicateField(error);
        const target = field ? DUPLICATE_TO_FIELD[field] : undefined;
        if (target) setErrors((current) => ({ ...current, [target]: failure.message }));
        else setFormError(failure.message);
      }
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="trainer-create"
      title="Add trainer"
      subtitle="Register a trainer profile"
      onClose={onClose}
      busy={saving}
      requiredAction="trainers.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Register trainer"}</button>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        {formError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{formError}</div>}
        <TrainerFields idPrefix="trainer-create" form={form} errors={errors} disabled={saving} set={set} />
      </form>
    </CrmDialog>
  );
}
