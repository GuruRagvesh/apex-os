"use client";

import { Select } from "@apex/shared-ui";
import { useRef, useState } from "react";
import { classifyCrmError, type TrainerActivity, type TrainerDocument, type TrainerDocumentCategory, type TrainerFeedback } from "@apex/sales-crm-shared";
import { salesCrmTrainersApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import OccurredAtPicker, { useOccurredAt } from "@apex/sales-crm-shared/components/OccurredAtPicker";
import { blankToUndefined, newRequestKey } from "@apex/sales-crm-shared/lib/crm-format";
import TrainerField from "./TrainerField";
import styles from "../styles/trainers.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const closeFooter = (onClose: () => void) => (
  <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>
);

/** The full list behind a "+N more" on a tag block. */
export function TrainerTagsDialog({ title, tags, onClose }: { title: string; tags: readonly string[]; onClose: () => void }) {
  return (
    <CrmDialog id="trainer-tags" title={title} onClose={onClose} kind="info" requiredAction="trainers.view" footer={closeFooter(onClose)}>
      {tags.length === 0 ? <p className={styles["trainers-muted"]}>Nothing recorded.</p> : (
        <div className={styles["trainers-tags"]}>{tags.map((tag) => <span key={tag} className={styles["trainers-tag"]}>{tag}</span>)}</div>
      )}
    </CrmDialog>
  );
}

const ACTIVITY_SUGGESTIONS = ["Screening call", "Interview", "Reference check", "Rate negotiation", "Availability check"];

interface TrainerActivityDialogProps {
  trainerId: string;
  onClose: () => void;
  onSaved: (activity: TrainerActivity) => void;
}

/** Log an activity on a trainer (leads.activity.create + trainers.view). One key per opened dialog: a retry is one record. */
export function TrainerActivityDialog({ trainerId, onClose, onSaved }: TrainerActivityDialogProps) {
  const requestKey = useRef(newRequestKey());
  // Date & time: opens on now, may be moved to any later date and time (never an earlier one; the server checks too).
  const occurred = useOccurredAt();
  const [activityType, setActivityType] = useState("");
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    const found: Record<string, string> = {};
    if (!activityType.trim()) found.type = "Say what kind of activity it was";
    if (!comment.trim()) found.comment = "Describe what happened";
    setErrors(found);
    const when = occurred.resolve();
    if (Object.keys(found).length || !when.ok) return;
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmTrainersApi.addActivity(trainerId, { activityType: activityType.trim(), comment: comment.trim(), occurredAt: when.occurredAt }, requestKey.current));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="trainer-activity"
      title="Log activity"
      subtitle="Recorded on the trainer with your name and the date and time you choose"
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
      <TrainerField id="trainer-activity-type" label="Activity type" required error={errors.type}>
        {(props) => (
          <>
            <input {...props} data-autofocus type="text" maxLength={100} list="trainer-activity-types" value={activityType} onChange={(e) => { setActivityType(e.target.value); setErrors((c) => ({ ...c, type: "" })); }} disabled={saving} />
            <datalist id="trainer-activity-types">{ACTIVITY_SUGGESTIONS.map((item) => <option key={item} value={item} />)}</datalist>
          </>
        )}
      </TrainerField>
      <OccurredAtPicker id="trainer-activity-occurred-at" state={occurred} disabled={saving} />
      <TrainerField id="trainer-activity-comment" label="What happened" required error={errors.comment}>
        {(props) => <textarea {...props} className={ui["ui-textarea"]} rows={4} maxLength={10000} value={comment} onChange={(e) => { setComment(e.target.value); setErrors((c) => ({ ...c, comment: "" })); }} disabled={saving} />}
      </TrainerField>
    </CrmDialog>
  );
}

interface TrainerFeedbackDialogProps {
  trainerId: string;
  trainerLabel: string;
  onClose: () => void;
  onSaved: (feedback: TrainerFeedback) => void;
}

/** Rate a trainer 1 to 5 (requirements.manage + trainers.view). The dialog stays busy until the request ends, so a feedback is sent once. */
export function TrainerFeedbackDialog({ trainerId, trainerLabel, onClose, onSaved }: TrainerFeedbackDialogProps) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    if (rating === null) { setError("Choose a rating from 1 to 5"); return; }
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmTrainersApi.addFeedback(trainerId, { rating, comment: blankToUndefined(comment) }));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="trainer-feedback"
      title="Add feedback"
      subtitle={trainerLabel}
      onClose={onClose}
      busy={saving}
      requiredAction="requirements.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Save feedback"}</button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
      <fieldset className={styles["trainers-rating-picker"]} aria-describedby={error ? "trainer-feedback-rating-error" : undefined}>
        <legend>Rating (required)</legend>
        {[1, 2, 3, 4, 5].map((value) => (
          <label key={value} className={styles["trainers-rating-option"]}>
            <input type="radio" name="trainer-rating" value={value} checked={rating === value} onChange={() => { setRating(value); setError(""); }} disabled={saving} />
            <span>{value} {value === 1 ? "star" : "stars"}</span>
          </label>
        ))}
      </fieldset>
      {error && <div id="trainer-feedback-rating-error" role="alert" className={styles["trainers-field-error"]}>{error}</div>}
      <TrainerField id="trainer-feedback-comment" label="Comment">
        {(props) => <textarea {...props} className={ui["ui-textarea"]} rows={4} maxLength={10000} value={comment} onChange={(e) => setComment(e.target.value)} disabled={saving} />}
      </TrainerField>
    </CrmDialog>
  );
}

const CATEGORIES: ReadonlyArray<{ value: TrainerDocumentCategory; label: string }> = [
  { value: "RESUME", label: "Resume" },
  { value: "CERTIFICATE", label: "Certificate" },
  { value: "CONTRACT", label: "Contract" },
  { value: "IDENTITY", label: "Identity" },
  { value: "OTHER", label: "Other" },
];

interface TrainerDocumentLinkDialogProps {
  trainerId: string;
  onClose: () => void;
  onSaved: (document: TrainerDocument) => void;
}

/** Register a link to a document stored elsewhere (trainers.manage). Files are not uploaded here; only the web address is kept. */
export function TrainerDocumentLinkDialog({ trainerId, onClose, onSaved }: TrainerDocumentLinkDialogProps) {
  const [category, setCategory] = useState<TrainerDocumentCategory>("RESUME");
  const [fileName, setFileName] = useState("");
  const [url, setUrl] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    const found: Record<string, string> = {};
    if (!fileName.trim()) found.fileName = "Give the document a name";
    if (!url.trim()) found.url = "The web address is required";
    else if (!/^https?:\/\/\S+$/i.test(url.trim())) found.url = "Enter a full web address starting with http:// or https://";
    else if (/^https?:\/\/[^/\s]*@/i.test(url.trim())) found.url = "The address must not contain a user name or password";
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setServerError("");
    try {
      onSaved(await salesCrmTrainersApi.addDocumentLink(trainerId, { category, fileName: fileName.trim(), url: url.trim() }));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="trainer-document-link"
      title="Add document link"
      subtitle="Keeps a link to a document stored elsewhere; each new link in a category becomes its next version"
      onClose={onClose}
      busy={saving}
      requiredAction="trainers.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Saving…" : "Add link"}</button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
      <TrainerField id="trainer-doc-category" label="Category" required>
        {(props) => (
          <Select id={props.id} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} data-autofocus className="w-full" triggerClassName={ui["ui-select"]} value={category} onChange={(e) => setCategory(e.target.value as TrainerDocumentCategory)} disabled={saving}>
            {CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </Select>
        )}
      </TrainerField>
      <TrainerField id="trainer-doc-name" label="Document name" required error={errors.fileName}>
        {(props) => <input {...props} type="text" maxLength={255} value={fileName} onChange={(e) => { setFileName(e.target.value); setErrors((c) => ({ ...c, fileName: "" })); }} disabled={saving} />}
      </TrainerField>
      <TrainerField id="trainer-doc-url" label="Web address" required error={errors.url} hint="Starts with https://">
        {(props) => <input {...props} type="url" maxLength={1000} value={url} onChange={(e) => { setUrl(e.target.value); setErrors((c) => ({ ...c, url: "" })); }} disabled={saving} />}
      </TrainerField>
    </CrmDialog>
  );
}
