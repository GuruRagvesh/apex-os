"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { classifyCrmError, type DealPaymentStatus, type DealRecord, type DealStage, type DealStatus, type UpdateDealInput } from "@apex/sales-crm-shared";
import { salesCrmDealsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { isStaleRecordError } from "@apex/sales-crm-shared/lib/crm-format";
import { DEAL_PAYMENT_STATUSES, DEAL_STAGES, DEAL_STATUSES, amountError, dateInputValue } from "../lib/deal-vocab";
import styles from "../styles/deals.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface Props {
  deal: DealRecord;
  onClose: () => void;
  onSaved: (deal: DealRecord) => void;
  /** Called after a stale-version refusal so the page reloads the latest values (the typed values stay in the form). */
  onStale: () => void;
}

/**
 * Edit a deal (`deals.work`, and the lead's owner or an admin; the server decides). Only changed fields are sent, always with
 * the version the person loaded. The amount field exists only when the server says the person may see money. Won, Lost and the
 * win attribution are the server's business: moving the stage is all the person does. The save button is disabled while the
 * request runs, and a revocation of `deals.work` closes the dialog.
 */
export default function DealEditDialog({ deal, onClose, onSaved, onStale }: Props) {
  const canMoney = deal.access.canViewMoney;
  // What the person saw when the dialog opened. Changes are measured against this, never against a later refresh: after a stale
  // refusal the list reloads, and a field the person did not touch must not be sent back with its old value over someone else's change.
  const [base] = useState(() => ({ stage: deal.stage, paymentStatus: deal.paymentStatus ?? "Pending", status: deal.status, value: deal.value === null ? "" : String(deal.value), closeAt: dateInputValue(deal.expectedCloseAt) }));
  const [stage, setStage] = useState<DealStage>(deal.stage);
  const [paymentStatus, setPaymentStatus] = useState<DealPaymentStatus>(deal.paymentStatus ?? "Pending");
  const [status, setStatus] = useState<DealStatus>(deal.status);
  const [value, setValue] = useState(deal.value === null ? "" : String(deal.value));
  const [closeAt, setCloseAt] = useState(dateInputValue(deal.expectedCloseAt));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [valueError, setValueError] = useState("");

  const submit = async () => {
    if (saving) return;
    const input: UpdateDealInput = { expectedUpdatedAt: deal.updatedAt };
    if (stage !== base.stage) input.stage = stage;
    if (paymentStatus !== base.paymentStatus) input.paymentStatus = paymentStatus;
    if (status !== base.status) input.status = status;
    if (canMoney && value.trim() !== base.value) {
      const problem = amountError(value);
      if (problem) { setValueError(problem); return; }
      input.value = Number(value.trim());
    }
    if (closeAt !== base.closeAt) input.expectedCloseAt = closeAt === "" ? null : closeAt;
    if (Object.keys(input).length === 1) { setError("Change at least one field before saving."); return; }
    setSaving(true);
    setError("");
    setValueError("");
    try {
      onSaved(await salesCrmDealsApi.update(deal.id, input));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") {
        if (isStaleRecordError(failure)) { setError("Someone else changed this deal. The list has been refreshed; check the values and save again."); onStale(); }
        else setError(classified.message);
      }
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="deal-edit"
      title="Edit deal"
      subtitle={deal.lead.company ?? undefined}
      onClose={onClose}
      busy={saving}
      requiredAction="deals.work"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
        </>
      }
    >
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
      <div className={styles["deal-form"]}>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="deal-stage">Stage</label>
          <Select id="deal-stage" data-autofocus className="w-full" triggerClassName={ui["ui-select"]} value={stage} onChange={(e) => setStage(e.target.value as DealStage)}>
            {DEAL_STAGES.map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
          {(stage === "Won" && base.stage !== "Won") && <div className={styles["deal-hint"]}>You will be recorded as the person who won this deal.</div>}
          {(stage !== base.stage && base.stage === "Won") && <div className={styles["deal-hint"]}>Moving a won deal to another stage clears who won it.</div>}
        </div>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="deal-payment">Payment status</label>
          <Select id="deal-payment" className="w-full" triggerClassName={ui["ui-select"]} value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as DealPaymentStatus)}>
            {DEAL_PAYMENT_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
        </div>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="deal-status">Status</label>
          <Select id="deal-status" className="w-full" triggerClassName={ui["ui-select"]} value={status} onChange={(e) => setStatus(e.target.value as DealStatus)}>
            {DEAL_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
        </div>
        {canMoney ? (
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]} htmlFor="deal-value">Value (INR)</label>
            <input id="deal-value" inputMode="decimal" className={`${ui["ui-input"]} ${valueError ? styles["deal-invalid"] : ""}`} value={value} aria-invalid={Boolean(valueError)} aria-describedby={valueError ? "deal-value-error" : undefined} onChange={(e) => { setValue(e.target.value); setValueError(""); }} />
            {valueError && <div id="deal-value-error" role="alert" className={styles["deal-field-error"]}>{valueError}</div>}
          </div>
        ) : (
          <div className={styles["deal-hint"]}>The amount is hidden for your access, so it cannot be changed here.</div>
        )}
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="deal-close">Expected close date</label>
          <input id="deal-close" type="date" className={ui["ui-input"]} value={closeAt} onChange={(e) => setCloseAt(e.target.value)} />
        </div>
      </div>
    </CrmDialog>
  );
}
