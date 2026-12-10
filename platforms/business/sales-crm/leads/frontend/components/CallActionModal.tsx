"use client";

import { Select } from "@apex/shared-ui";
import { useEffect, useState, type FormEvent } from "react";
import { X, PhoneCall } from "lucide-react";
import { Lead, crmErrorMessage } from "@apex/sales-crm-shared";
import OccurredAtPicker, { useOccurredAt } from "@apex/sales-crm-shared/components/OccurredAtPicker";
import { getLocalTodayISO } from "../../shared/types/date-utils";
import type { CallLogInput } from "../api/lead-actions";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

// Ported from the standalone CRM (components/communication/CallActionModal.tsx):
// same fields, validation and idempotency key. The markup uses this workspace's
// modal primitives instead of the source's global classes. It only logs a call
// and offers a tel: link; nothing here places a call or sends a message.

export type CallData = CallLogInput;

interface CallActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead;
  onLogCall: (callData: CallData, idempotencyKey: string) => Promise<void>;
  onStartCall?: (phoneNumber: string) => void;
}

export default function CallActionModal({ isOpen, onClose, lead, onLogCall, onStartCall }: CallActionModalProps) {
  const [phoneUsed, setPhoneUsed] = useState(lead.phone || "");
  const [callOutcome, setCallOutcome] = useState<CallData["callOutcome"]>("Connected");
  const [durationMinutes, setDurationMinutes] = useState(1);
  const [notes, setNotes] = useState("");
  const [followupDate, setFollowupDate] = useState("");
  const [followupTime, setFollowupTime] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [today] = useState(getLocalTodayISO);
  // One key per open dialog: a retry after a timeout is the same call log on the server.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const hasPartialFollowupSchedule = Boolean(followupDate || followupTime) && !(followupDate && followupTime);
  const canSave = Boolean(phoneUsed && notes.trim() && !hasPartialFollowupSchedule);
  // Date & time: opens on now each time the dialog opens, may be moved to any later date and time (never an earlier one).
  const occurred = useOccurredAt();
  const resetOccurred = occurred.reset;
  useEffect(() => { if (isOpen) resetOccurred(); }, [isOpen, resetOccurred]);

  if (!isOpen) return null;

  const resetForm = () => {
    setPhoneUsed(lead.phone || "");
    setCallOutcome("Connected");
    setDurationMinutes(1);
    setNotes("");
    setFollowupDate("");
    setFollowupTime("");
    setNextAction("");
    setSubmitError("");
    setIdempotencyKey(crypto.randomUUID());
  };

  const resetAndClose = () => {
    if (isSubmitting) return;
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave || isSubmitting) return;
    const when = occurred.resolve();
    if (!when.ok) return;
    setSubmitError("");
    setIsSubmitting(true);
    try {
      await onLogCall(
        { phoneUsed, callOutcome, durationMinutes, notes, followupDate: followupDate || undefined, followupTime: followupTime || undefined, nextAction: nextAction || undefined, occurredAt: when.occurredAt },
        idempotencyKey,
      );
      setIsSubmitting(false);
      resetForm();
      onClose();
    } catch (error) {
      setSubmitError(crmErrorMessage(error) || "Unable to save the call log");
      setIsSubmitting(false);
    }
  };

  return (
    <div className={ui["ui-modal-overlay"]} role="dialog" aria-modal="true" aria-labelledby="call-modal-title">
      <div className={`${ui["ui-modal"]} ${styles["lead-modal-lg"]}`}>
        <form onSubmit={handleSubmit}>
          <div className={ui["ui-modal-header"]}>
            <div>
              <h3 id="call-modal-title" className={ui["ui-modal-title"]}><PhoneCall size={18} aria-hidden="true" /> Log Call</h3>
              <p className={styles["lead-modal-subtitle"]}>Capture the outcome, notes, and follow-up from this lead call.</p>
            </div>
            <button type="button" className={ui["ui-modal-close"]} onClick={resetAndClose} aria-label="Close call log" disabled={isSubmitting}>
              <X size={16} />
            </button>
          </div>

          <div className={ui["ui-modal-body"]}>
            <div className={styles["lead-activity-create-grid"]}>
              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor="call-phone-used">Phone Number Used</label>
                <Select id="call-phone-used" className="w-full" triggerClassName={ui["ui-select"]} value={phoneUsed} onChange={(e) => setPhoneUsed(e.target.value)} required>
                  {lead.phone && <option value={lead.phone}>{lead.phone} (Primary)</option>}
                  {lead.alternateNumber && <option value={lead.alternateNumber}>{lead.alternateNumber} (Alternate)</option>}
                  {!lead.phone && !lead.alternateNumber && <option value="">No phone number available</option>}
                </Select>
              </div>

              <OccurredAtPicker id="call-occurred-at" state={occurred} disabled={isSubmitting} />

              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor="call-outcome">Call Outcome</label>
                <Select id="call-outcome" className="w-full" triggerClassName={ui["ui-select"]} value={callOutcome} onChange={(e) => setCallOutcome(e.target.value as CallData["callOutcome"])} required>
                  <option value="Connected">Connected</option>
                  <option value="Not answered">Not answered</option>
                  <option value="Busy">Busy</option>
                  <option value="Invalid number">Invalid number</option>
                  <option value="Callback requested">Callback requested</option>
                  <option value="Not interested">Not interested</option>
                  <option value="Converted to meeting">Converted to meeting</option>
                </Select>
              </div>

              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor="call-duration">Duration (Minutes)</label>
                <input id="call-duration" type="number" min="0" max="1440" className={ui["ui-input"]} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} />
              </div>

              <div className={`${ui["ui-form-group"]} ${styles["lead-activity-full-span"]}`}>
                <label className={ui["ui-label"]} htmlFor="call-notes">Notes *</label>
                <textarea id="call-notes" className={ui["ui-textarea"]} rows={4} placeholder="What was discussed?" value={notes} onChange={(e) => setNotes(e.target.value)} required />
              </div>

              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor="call-followup-date">Follow-up Date (Optional)</label>
                <input id="call-followup-date" type="date" className={ui["ui-input"]} min={today} value={followupDate} onChange={(e) => setFollowupDate(e.target.value)} />
              </div>
              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor="call-followup-time">Follow-up Time (Optional)</label>
                <input id="call-followup-time" type="time" className={ui["ui-input"]} value={followupTime} onChange={(e) => setFollowupTime(e.target.value)} />
              </div>

              <div className={`${ui["ui-form-group"]} ${styles["lead-activity-full-span"]}`}>
                <label className={ui["ui-label"]} htmlFor="call-next-action">Next Action (Optional)</label>
                <input id="call-next-action" type="text" className={ui["ui-input"]} placeholder="e.g., Send proposal" value={nextAction} onChange={(e) => setNextAction(e.target.value)} />
              </div>
            </div>

            {hasPartialFollowupSchedule && (
              <div className={styles["lead-field-error-text"]}>Add both follow-up date and time, or leave both empty.</div>
            )}
            {submitError && (
              <div className={styles["lead-field-error-text"]} role="alert">{submitError}</div>
            )}
          </div>

          <div className={ui["ui-modal-footer"]}>
            {onStartCall && (
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => onStartCall(phoneUsed)} disabled={!phoneUsed || isSubmitting}>
                <PhoneCall size={14} aria-hidden="true" /> Start Call
              </button>
            )}
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={resetAndClose} disabled={isSubmitting}>Cancel</button>
            <button type="submit" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} disabled={!canSave || isSubmitting}>
              {isSubmitting ? "Saving..." : "Save Call Log"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
