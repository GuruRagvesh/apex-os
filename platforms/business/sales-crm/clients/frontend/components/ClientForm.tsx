"use client";

import { useState, type FormEvent } from "react";
import { classifyCrmError, type ClientRecord, type CreateClientInput } from "@apex/sales-crm-shared";
import { salesCrmClientsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ClientField from "./ClientField";
import { blankToUndefined, duplicateField, isEmail, isWebAddress, parseLocations } from "../lib/client-view";
import styles from "../styles/clients.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface ClientFormProps {
  onClose: () => void;
  onSaved: (client: ClientRecord) => void;
}

type FormState = {
  companyName: string; industry: string; classification: string; status: string; paymentTerms: string; website: string; locations: string;
  pocFullName: string; pocDesignation: string; pocEmail: string; pocPhone: string;
};

const INITIAL: FormState = {
  companyName: "", industry: "", classification: "New Client", status: "Prospect", paymentTerms: "Net 30 Days", website: "", locations: "",
  pocFullName: "", pocDesignation: "", pocEmail: "", pocPhone: "",
};

/** Maps the field a 409 duplicate names onto the form field it belongs to. */
const DUPLICATE_TO_FIELD: Record<string, keyof FormState> = { companyName: "companyName", pocEmail: "pocEmail", pocPhone: "pocPhone" };

/** Create a client account and its primary contact (clients.manage). The creator becomes the owner on the server. */
export default function ClientForm({ onClose, onSaved }: ClientFormProps) {
  const [form, setForm] = useState<FormState>(INITIAL);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (key: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const validate = (): boolean => {
    const found: Partial<Record<keyof FormState, string>> = {};
    const required: Array<[keyof FormState, string]> = [
      ["companyName", "Company name is required"], ["industry", "Industry is required"], ["classification", "Classification is required"],
      ["status", "Account status is required"], ["pocFullName", "Contact name is required"], ["pocDesignation", "Designation is required"],
    ];
    for (const [key, message] of required) if (!form[key].trim()) found[key] = message;
    if (!form.pocEmail.trim()) found.pocEmail = "Work email is required";
    else if (!isEmail(form.pocEmail)) found.pocEmail = "Enter a valid email address";
    if (form.website.trim() && !isWebAddress(form.website)) found.website = "Enter a full web address starting with http:// or https://";
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving || !validate()) return;
    setSaving(true);
    setFormError("");
    const payload: CreateClientInput = {
      companyName: form.companyName.trim(),
      industry: form.industry.trim(),
      classification: form.classification.trim(),
      status: form.status.trim(),
      paymentTerms: blankToUndefined(form.paymentTerms),
      website: blankToUndefined(form.website),
      operatingLocations: parseLocations(form.locations),
      pocFullName: form.pocFullName.trim(),
      pocDesignation: form.pocDesignation.trim(),
      pocEmail: form.pocEmail.trim(),
      pocPhone: blankToUndefined(form.pocPhone),
    };
    try {
      const created = await salesCrmClientsApi.create(payload);
      onSaved(created);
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
      id="client-create"
      title="Create client account"
      subtitle="Register a new client company and its primary contact"
      onClose={onClose}
      busy={saving}
      requiredAction="clients.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>
            {saving ? "Saving…" : "Register client and contact"}
          </button>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        {formError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{formError}</div>}
        <h3 className={styles["clients-form-section"]}>1. Company details</h3>
        <div className={ui["ui-form-grid"]}>
          <ClientField id="client-company" label="Company name" required error={errors.companyName}>
            {(props) => <input {...props} data-autofocus type="text" maxLength={250} value={form.companyName} onChange={(e) => set("companyName", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-industry" label="Industry" required error={errors.industry}>
            {(props) => <input {...props} type="text" maxLength={150} value={form.industry} onChange={(e) => set("industry", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-classification" label="Classification" required error={errors.classification}>
            {(props) => <input {...props} type="text" maxLength={50} value={form.classification} onChange={(e) => set("classification", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-status" label="Account status" required error={errors.status}>
            {(props) => <input {...props} type="text" maxLength={30} value={form.status} onChange={(e) => set("status", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-payment" label="Payment terms" error={errors.paymentTerms}>
            {(props) => <input {...props} type="text" maxLength={100} value={form.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-website" label="Website" error={errors.website} hint="Include https://">
            {(props) => <input {...props} type="url" maxLength={500} placeholder="https://company.com" value={form.website} onChange={(e) => set("website", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-locations" label="Operating locations" hint="Separate with commas; the first is the head office">
            {(props) => <input {...props} type="text" placeholder="Bengaluru, Mumbai" value={form.locations} onChange={(e) => set("locations", e.target.value)} disabled={saving} />}
          </ClientField>
        </div>
        <h3 className={styles["clients-form-section"]}>2. Primary contact</h3>
        <div className={ui["ui-form-grid"]}>
          <ClientField id="client-poc-name" label="Contact full name" required error={errors.pocFullName}>
            {(props) => <input {...props} type="text" maxLength={200} value={form.pocFullName} onChange={(e) => set("pocFullName", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-poc-designation" label="Designation" required error={errors.pocDesignation}>
            {(props) => <input {...props} type="text" maxLength={150} value={form.pocDesignation} onChange={(e) => set("pocDesignation", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-poc-email" label="Work email" required error={errors.pocEmail}>
            {(props) => <input {...props} type="email" maxLength={320} value={form.pocEmail} onChange={(e) => set("pocEmail", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-poc-phone" label="Phone number" error={errors.pocPhone}>
            {(props) => <input {...props} type="tel" maxLength={50} value={form.pocPhone} onChange={(e) => set("pocPhone", e.target.value)} disabled={saving} />}
          </ClientField>
        </div>
      </form>
    </CrmDialog>
  );
}
