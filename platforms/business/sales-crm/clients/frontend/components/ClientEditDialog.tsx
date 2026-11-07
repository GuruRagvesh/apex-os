"use client";

import { useState, type FormEvent } from "react";
import { classifyCrmError, type ClientDetail, type ClientRecord, type UpdateClientInput } from "@apex/sales-crm-shared";
import { salesCrmClientsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ClientField from "./ClientField";
import { blankToUndefined, contactName, duplicateField, isEmail, isWebAddress, isStaleRecordError, locationsText, parseLocations } from "../lib/client-view";
import styles from "../styles/clients.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface ClientEditDialogProps {
  client: ClientDetail;
  onClose: () => void;
  onSaved: (client: ClientRecord) => void;
  /**
   * Someone else saved this client first (409 SALES_CRM_STALE_RECORD). The screen reloads the client and shows the
   * message; the dialog is re-created from the fresh record (it is keyed by `updatedAt`), so the form is reset.
   */
  onStale: (message: string) => void;
  /** Shown at the top of the form (the stale-edit explanation after a reload). */
  notice?: string;
}

type FormState = {
  companyName: string; industry: string; classification: string; status: string; paymentTerms: string; website: string; locations: string;
  empanelledAt: string; logisticsValue: string; pocFullName: string; pocDesignation: string; pocEmail: string; pocPhone: string;
};

const DUPLICATE_TO_FIELD: Record<string, keyof FormState> = { companyName: "companyName", pocEmail: "pocEmail", pocPhone: "pocPhone" };

function initialState(client: ClientDetail): FormState {
  const primary = client.contacts.find((contact) => contact.isPrimary) ?? client.contacts[0];
  return {
    companyName: client.companyName,
    industry: client.industry ?? "",
    classification: client.classification ?? "",
    status: client.status,
    paymentTerms: client.paymentTerms ?? "",
    website: client.website ?? "",
    locations: locationsText(client.operatingLocations),
    empanelledAt: client.empanelledAt ? client.empanelledAt.slice(0, 10) : "",
    logisticsValue: client.logisticsValue ?? "",
    pocFullName: contactName(primary),
    pocDesignation: primary?.designation ?? "",
    pocEmail: primary?.email ?? "",
    pocPhone: primary?.phone ?? "",
  };
}

/** Edit a client (clients.manage and the server's `access.canEdit`). Only changed fields are sent, with the version that was loaded. */
export default function ClientEditDialog({ client, onClose, onSaved, onStale, notice }: ClientEditDialogProps) {
  const [initial] = useState(() => initialState(client));
  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (key: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const changedKeys = (Object.keys(form) as (keyof FormState)[]).filter((key) => form[key].trim() !== initial[key].trim());

  const validate = (): boolean => {
    const found: Partial<Record<keyof FormState, string>> = {};
    if (!form.companyName.trim()) found.companyName = "Company name is required";
    if (!form.industry.trim()) found.industry = "Industry is required";
    if (!form.classification.trim()) found.classification = "Classification is required";
    if (!form.status.trim()) found.status = "Account status is required";
    if (!form.pocFullName.trim()) found.pocFullName = "Contact name is required";
    if (!form.pocDesignation.trim()) found.pocDesignation = "Designation is required";
    if (!form.pocEmail.trim()) found.pocEmail = "Work email is required";
    else if (!isEmail(form.pocEmail)) found.pocEmail = "Enter a valid email address";
    if (form.website.trim() && !isWebAddress(form.website)) found.website = "Enter a full web address starting with http:// or https://";
    if (form.logisticsValue.trim() && !(Number(form.logisticsValue) >= 0)) found.logisticsValue = "Enter an amount of zero or more";
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving || changedKeys.length === 0 || !validate()) return;
    const changes: Omit<UpdateClientInput, "expectedUpdatedAt"> = {};
    for (const key of changedKeys) {
      switch (key) {
        case "locations": changes.operatingLocations = parseLocations(form.locations); break;
        case "logisticsValue": if (form.logisticsValue.trim()) changes.logisticsValue = Number(form.logisticsValue); break;
        case "empanelledAt": if (form.empanelledAt) changes.empanelledAt = form.empanelledAt; break;
        case "website": case "paymentTerms": case "pocPhone": { const value = blankToUndefined(form[key]); if (value !== undefined) changes[key] = value; break; }
        default: changes[key] = form[key].trim();
      }
    }
    if (Object.keys(changes).length === 0) return;
    setSaving(true);
    setServerError("");
    try {
      const saved = await salesCrmClientsApi.update(client.id, { ...changes, expectedUpdatedAt: client.updatedAt });
      onSaved(saved);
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
      id="client-edit"
      title="Edit client"
      subtitle={client.companyName}
      onClose={onClose}
      busy={saving}
      requiredAction="clients.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving || changedKeys.length === 0}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        {notice && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-warning"]}`}>{notice}</div>}
        {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
        <h3 className={styles["clients-form-section"]}>Company details</h3>
        <div className={ui["ui-form-grid"]}>
          <ClientField id="client-edit-company" label="Company name" required error={errors.companyName}>
            {(props) => <input {...props} data-autofocus type="text" maxLength={250} value={form.companyName} onChange={(e) => set("companyName", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-industry" label="Industry" required error={errors.industry}>
            {(props) => <input {...props} type="text" maxLength={150} value={form.industry} onChange={(e) => set("industry", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-classification" label="Classification" required error={errors.classification}>
            {(props) => <input {...props} type="text" maxLength={50} value={form.classification} onChange={(e) => set("classification", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-status" label="Account status" required error={errors.status}>
            {(props) => <input {...props} type="text" maxLength={30} value={form.status} onChange={(e) => set("status", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-payment" label="Payment terms" error={errors.paymentTerms}>
            {(props) => <input {...props} type="text" maxLength={100} value={form.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-logistics" label="Total logistics value (₹)" error={errors.logisticsValue}>
            {(props) => <input {...props} type="number" min={0} step="0.01" inputMode="decimal" value={form.logisticsValue} onChange={(e) => set("logisticsValue", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-website" label="Website" error={errors.website} hint="Include https://">
            {(props) => <input {...props} type="url" maxLength={500} value={form.website} onChange={(e) => set("website", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-empanelled" label="Empanelment date">
            {(props) => <input {...props} type="date" value={form.empanelledAt} onChange={(e) => set("empanelledAt", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-locations" label="Operating locations" hint="Separate with commas; the first is the head office">
            {(props) => <input {...props} type="text" value={form.locations} onChange={(e) => set("locations", e.target.value)} disabled={saving} />}
          </ClientField>
        </div>
        <h3 className={styles["clients-form-section"]}>Primary contact</h3>
        <div className={ui["ui-form-grid"]}>
          <ClientField id="client-edit-poc-name" label="Contact full name" required error={errors.pocFullName}>
            {(props) => <input {...props} type="text" maxLength={200} value={form.pocFullName} onChange={(e) => set("pocFullName", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-poc-designation" label="Designation" required error={errors.pocDesignation}>
            {(props) => <input {...props} type="text" maxLength={150} value={form.pocDesignation} onChange={(e) => set("pocDesignation", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-poc-email" label="Work email" required error={errors.pocEmail}>
            {(props) => <input {...props} type="email" maxLength={320} value={form.pocEmail} onChange={(e) => set("pocEmail", e.target.value)} disabled={saving} />}
          </ClientField>
          <ClientField id="client-edit-poc-phone" label="Phone number" error={errors.pocPhone}>
            {(props) => <input {...props} type="tel" maxLength={50} value={form.pocPhone} onChange={(e) => set("pocPhone", e.target.value)} disabled={saving} />}
          </ClientField>
        </div>
      </form>
    </CrmDialog>
  );
}
