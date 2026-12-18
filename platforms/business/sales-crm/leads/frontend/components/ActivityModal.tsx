"use client";

import { Select } from "@apex/shared-ui";
import { useRef, useState } from "react";
import { Activity, LeadStage, type LeadRequirementInput } from "@apex/sales-crm-shared";
import { RequirementForm, type RequirementDraftHandle } from "@apex/sales-crm-requirements";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { STAGE_FORMS, STAGE_REQUIREMENTS_MAX, type StageFieldConfig } from "../../shared/types/stage-forms";
import { getLocalTodayISO, isFutureDateTime, isTodayOrFutureDate, isTodayOrPastDate, minTimeForDate } from "../../shared/types/date-utils";
import { MEETING_SET, requirementsStageComment } from "../api/lead-actions";
import { Plus, Trash2, X } from "lucide-react";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/**
 * The types a person can pick in Add Activity, at every stage: exactly these fourteen, in this order (owner 2026-12-10). There is no
 * Custom type any more. Picking a "Closed → …" or "Hold → …" type records the activity under that name; it does not move the stage
 * (Change Stage does that). Types the CRM writes itself (Lead Created, Status Changed, Owner Changed, Follow-up Done) are not offered.
 * Activities saved earlier under other names keep their names.
 */
export const ADD_ACTIVITY_TYPES: readonly string[] = [
  "Call",
  "Ringing / No Response",
  "Meeting Set",
  "Disconnected",
  "Email",
  "SMS / WhatsApp",
  "LinkedIn Text",
  "Closed → Not Interested",
  "Closed → Irrelevant",
  "Closed → Wrong Number",
  "Hold → Call in Future",
  "Requirement Received",
  "Hold → No Response",
  "Closed → No Response",
];
const DEFAULT_ACTIVITY_TYPE = ADD_ACTIVITY_TYPES[0];

/** The Leads row menu's Email, Call and Message open Add Activity with their type already chosen (owner, 17 Dec 2026). In the address: &type=call. */
export const ACTIVITY_SHORTCUTS = { email: "Email", call: "Call", message: "SMS / WhatsApp" } as const;
export type ActivityShortcut = keyof typeof ACTIVITY_SHORTCUTS;
export const activityTypeFromShortcut = (value: string | null | undefined): string | undefined =>
  value && Object.hasOwn(ACTIVITY_SHORTCUTS, value) ? ACTIVITY_SHORTCUTS[value as ActivityShortcut] : undefined;

export interface ActivityModalProps {
  onClose: () => void;
  /** May be async; the caller keeps the dialog open and passes the reason back through submitError on failure. */
  onSave: (act: Activity, requirements?: LeadRequirementInput[]) => void | Promise<void>;
  submitError?: string;
  initialStage?: LeadStage;
  /** The type of activity chosen when the dialog opens; the person can still change it. */
  initialActivityType?: string;
  noteOnlyMode?: boolean;
  stageChangeMode?: boolean;
  /** The lead the requirements of a Level 3(A), 4(A) or 6 change belong to. */
  requirementLead?: { id: string; companyId?: string; companyName: string; pocName?: string };
}

export default function ActivityModal({ onClose, onSave, initialStage, initialActivityType, noteOnlyMode, stageChangeMode, submitError, requirementLead }: ActivityModalProps) {
  const currentStage = initialStage || "Created";
  // Capturing a requirement needs `requirements.manage`; the server checks it again and creates the requirement in the same transaction as the stage change.
  const canCapture = (useSalesCrmAccess((state) => state.entitlement?.actions) ?? []).includes("requirements.manage");
  const [systemDateTime] = useState(() => new Date().toISOString());
  const [normalActivityType, setNormalActivityType] = useState(initialActivityType && ADD_ACTIVITY_TYPES.includes(initialActivityType) ? initialActivityType : DEFAULT_ACTIVITY_TYPE);
  const isMeetingSet = normalActivityType === MEETING_SET;
  const [includeFollowup, setIncludeFollowup] = useState(false);
  const [followupDate, setFollowupDate] = useState("");
  const [followupTime, setFollowupTime] = useState("");
  const [followupNote, setFollowupNote] = useState("");
  const [activityType, setActivityType] = useState<LeadStage | "Custom">(noteOnlyMode ? "Custom" : (initialStage || "Created"));
  const [comment, setComment] = useState("");

  const [stageDetails, setStageDetails] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Level 3(A), 4(A) and 6: one entry per open requirement form; each form holds its own values and hands them over on save.
  const [requirementKeys, setRequirementKeys] = useState<number[]>([]);
  const nextRequirementKey = useRef(1);
  const requirementForms = useRef(new Map<number, RequirementDraftHandle>());
  const addRequirement = () => {
    const key = nextRequirementKey.current++;
    setRequirementKeys((keys) => [...keys, key]);
  };

  const handleStageChange = (stage: LeadStage | "Custom") => {
    setActivityType(stage);
    setStageDetails({});
    setErrors({});
    setRequirementKeys([]);
  };

  const handleFieldChange = (key: string, value: string) => {
    const hiddenKeys = STAGE_FORMS[activityType].fields
      .filter(field => field.visibleWhen?.field === key && field.visibleWhen.equals !== value)
      .map(field => field.key);

    setStageDetails(prev => {
      const next = { ...prev, [key]: value };
      hiddenKeys.forEach(hiddenKey => delete next[hiddenKey]);
      return next;
    });
    setErrors(prev => {
      const next = { ...prev, [key]: "" };
      hiddenKeys.forEach(hiddenKey => delete next[hiddenKey]);
      return next;
    });
  };

  // Normal activity save (non-stage change)
  // Meeting Set has no Comment: the meeting note is the activity's text (owner 2026-12-17).
  const activityText = (isMeetingSet ? followupNote : comment).trim();
  const handleNormalActivitySave = () => {
    if (!activityText) return;

    let hasErr = false;
    const newErr: Record<string, string> = {};
    // Meeting Set (owner 2026-12-11): the meeting's date and time are required, never in the past; it is saved as a meeting follow-up.
    const schedules = includeFollowup || isMeetingSet;
    if (schedules) {
      if (!followupDate) { newErr.followupDate = "Date is required"; hasErr = true; }
      else if (!isTodayOrFutureDate(followupDate)) { newErr.followupDate = "Date cannot be in the past"; hasErr = true; }
      if (!followupTime) { newErr.followupTime = "Time is required"; hasErr = true; }
      else if (!newErr.followupDate && !isFutureDateTime(followupDate, followupTime)) { newErr.followupTime = "Pick a time later than now"; hasErr = true; }
    }

    if (hasErr) {
      setErrors(newErr);
      return;
    }

    onSave({
      id: "a-temp-modal-id",
      dateTime: systemDateTime,
      activityType: normalActivityType,
      comment: activityText,
      stage: currentStage,
      createdBy: "Current User",
      message: activityText,
      followupDate: schedules ? followupDate : undefined,
      followupTime: schedules ? followupTime : undefined,
      followupNote: schedules ? followupNote.trim() : undefined,
    });
  };

  const isNormalActivity = !stageChangeMode && !noteOnlyMode;
  const canSaveNormalActivity = Boolean(activityText);

  // Stage change save
  const handleStageSave = () => {
    // Add Note is one note field only: no stage form fields, no second comment box.
    const formConfig = noteOnlyMode ? { ...STAGE_FORMS[activityType], fields: [], commentField: undefined } : STAGE_FORMS[activityType];
    // A stage whose form already has its own reason / remark / note uses that text as the stage comment (one field, stored once).
    const commentField = formConfig.commentField;
    const addsRequirements = Boolean(formConfig.addsRequirements) && !noteOnlyMode;
    if (!commentField && !addsRequirements && !comment.trim()) {
      setErrors({ _comment: "Comment is required" });
      return;
    }

    const newErrors: Record<string, string> = {};

    let hasErrors = false;

    // Validate fields
    formConfig.fields.forEach(field => {
      // Check visibility
      if (field.visibleWhen) {
        if (stageDetails[field.visibleWhen.field] !== field.visibleWhen.equals) {
          return; // Skip validation if not visible
        }
      }

      const val = stageDetails[field.key] || "";
      if (field.required && !val.trim()) {
        newErrors[field.key] = "This field is required";
        hasErrors = true;
      } else if (val) {
        if (field.datePolicy === "today-or-future" && !isTodayOrFutureDate(val)) {
          newErrors[field.key] = "Date cannot be in the past";
          hasErrors = true;
        } else if (field.datePolicy === "today-or-past" && !isTodayOrPastDate(val)) {
          newErrors[field.key] = "Date cannot be in the future";
          hasErrors = true;
        } else if (field.type === "number" && field.min !== undefined && Number(val) < field.min) {
          newErrors[field.key] = `Value must be at least ${field.min}`;
          hasErrors = true;
        }
      }
    });

    // A scheduled date may be today, but then its time must still be later than now.
    const scheduled = formConfig.scheduledAction;
    if (scheduled?.timeField) {
      const scheduledDate = stageDetails[scheduled.dateField] || "";
      const scheduledTime = stageDetails[scheduled.timeField] || "";
      const dateField = formConfig.fields.find((field) => field.key === scheduled.dateField);
      const shown = !dateField?.visibleWhen || stageDetails[dateField.visibleWhen.field] === dateField.visibleWhen.equals;
      if (shown && scheduledDate && scheduledTime && !newErrors[scheduled.dateField] && !newErrors[scheduled.timeField] && !isFutureDateTime(scheduledDate, scheduledTime)) {
        newErrors[scheduled.timeField] = "Pick a time later than now";
        hasErrors = true;
      }
    }

    if (hasErrors) {
      setErrors(newErrors);
      return;
    }

    // Every open requirement is checked, so each form shows its own mistakes at once; one incomplete form stops the save.
    const drafts = addsRequirements && canCapture ? requirementKeys.map((key) => requirementForms.current.get(key)?.collect() ?? null) : [];
    if (drafts.includes(null)) {
      setErrors({ _requirements: "Complete the marked fields, or remove the requirement you do not need" });
      return;
    }
    const requirements = drafts as LeadRequirementInput[];

    // Prepare followup fields if scheduledAction exists
    let fDate, fTime, fNote;
    if (formConfig.scheduledAction) {
      const action = formConfig.scheduledAction;
      // A conditional date (Closed: "Re-contact Date" only when "Can Re-contact?" is Yes) is scheduled only while it is shown;
      // a value left behind from before the condition changed must not create a follow-up (the server refuses it too).
      const dateConfig = formConfig.fields.find((field) => field.key === action.dateField);
      const condition = dateConfig?.visibleWhen;
      const dateVisible = !condition || stageDetails[condition.field] === condition.equals;
      fDate = dateVisible ? stageDetails[action.dateField] : undefined;
      fTime = action.timeField ? stageDetails[action.timeField] : "09:00";
      fNote = action.noteField ? stageDetails[action.noteField] : "";
    }

    onSave({
      id: "a-temp-modal-id",
      dateTime: new Date().toISOString(),
      activityType: activityType === "Custom" ? (initialStage || "Created") : activityType,
      comment: addsRequirements ? requirementsStageComment(formConfig.title, requirements) : commentField ? (stageDetails[commentField] || "").trim() : comment.trim(),
      stage: activityType === "Custom" ? (initialStage || "Created") : activityType,
      createdBy: "Current User",
      stageDetails: Object.fromEntries(Object.entries(stageDetails).filter(([key]) => key !== commentField)),
      followupDate: fDate,
      followupTime: fTime,
      followupNote: fNote
    }, requirements.length ? requirements : undefined);
  };

  const systemDateLabel = new Date(systemDateTime).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  if (isNormalActivity) {
    return (
      <div className={ui["ui-modal-overlay"]}>
        <div className={`${ui["ui-modal"]} ${styles["lead-modal-lg"]}`} role="dialog" aria-modal="true" aria-labelledby="add-activity-title">
          <div className={ui["ui-modal-header"]}>
            <div>
              <h3 id="add-activity-title" className={ui["ui-modal-title"]}>Add Activity</h3>
              <p className={styles["lead-modal-subtitle"]}>Activity will be saved under the lead&apos;s current stage.</p>
            </div>
            <button type="button" className={ui["ui-modal-close"]} onClick={onClose} aria-label="Close"><X size={16} aria-hidden="true" /></button>
          </div>
          <div className={ui["ui-modal-body"]}>
            <div className={styles["lead-activity-create-grid"]}>
              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]}>Current lead stage</label>
                <input className={`${ui["ui-input"]} ${styles["lead-readonly-field"]}`} value={STAGE_FORMS[currentStage].title} readOnly />
              </div>

              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]}>Date & time</label>
                <input className={`${ui["ui-input"]} ${styles["lead-readonly-field"]}`} value={systemDateLabel} readOnly />
              </div>

              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor="activityType">Type of activity</label>
                <Select
                  id="activityType"
                  className="w-full"
                  triggerClassName={ui["ui-select"]}
                  value={normalActivityType}
                  onChange={e => setNormalActivityType(e.target.value)}
                >
                  {ADD_ACTIVITY_TYPES.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </Select>
              </div>

              {!isMeetingSet && (
              <div className={`${ui["ui-form-group"]} ${styles["lead-activity-full-span"]}`}>
                <label className={ui["ui-label"]}>Comment *</label>
                <textarea
                  className={`${ui["ui-textarea"]} ${styles["lead-stage-comment-textarea"]}`}
                  placeholder="Add the activity note, outcome, or next action"
                  rows={4}
                  value={comment}
                  onChange={e => setComment(e.target.value)}
                />
              </div>
              )}

              {!isMeetingSet && (
              <div className={`${ui["ui-form-group"]} ${styles["lead-activity-followup-toggle"]} ${styles["lead-activity-full-span"]}`}>
                <label className={styles["lead-checkbox-row"]}>
                  <input
                    type="checkbox"
                    checked={includeFollowup}
                    onChange={e => {
                      setIncludeFollowup(e.target.checked);
                      if (!e.target.checked) {
                        setFollowupDate("");
                        setFollowupTime("");
                        setFollowupNote("");
                        setErrors({});
                      }
                    }}
                  />
                  <span>Schedule a follow-up</span>
                </label>
              </div>
              )}

              {(includeFollowup || isMeetingSet) && (
                <div className={`${styles["lead-activity-followup-panel"]} ${styles["lead-activity-full-span"]} ${styles["lead-activity-create-grid"]}`} style={{ gap: 'var(--space-4)', marginTop: 0 }}>
                  <div className={ui["ui-form-group"]} style={{ marginBottom: 0 }}>
                    <label className={ui["ui-label"]} htmlFor="followupDate">{isMeetingSet ? "Meeting date *" : "Follow-up date *"}</label>
                    <input
                      id="followupDate"
                      type="date"
                      className={`${ui["ui-input"]} ${errors.followupDate ? styles["lead-field-error-input"] : ''}`}
                      min={getLocalTodayISO()}
                      value={followupDate}
                      onChange={e => {
                        setFollowupDate(e.target.value);
                        setErrors(prev => ({...prev, followupDate: ""}));
                      }}
                    />
                    {errors.followupDate && <div className={styles["lead-field-error-text"]}>{errors.followupDate}</div>}
                  </div>
                  <div className={ui["ui-form-group"]} style={{ marginBottom: 0 }}>
                    <label className={ui["ui-label"]} htmlFor="followupTime">{isMeetingSet ? "Meeting time *" : "Follow-up time *"}</label>
                    <input
                      id="followupTime"
                      type="time"
                      min={minTimeForDate(followupDate)}
                      className={`${ui["ui-input"]} ${errors.followupTime ? styles["lead-field-error-input"] : ''}`}
                      value={followupTime}
                      onChange={e => {
                        setFollowupTime(e.target.value);
                        setErrors(prev => ({...prev, followupTime: ""}));
                      }}
                    />
                    {errors.followupTime && <div className={styles["lead-field-error-text"]}>{errors.followupTime}</div>}
                  </div>
                  <div className={`${ui["ui-form-group"]} ${styles["lead-activity-full-span"]}`} style={{ marginBottom: 0 }}>
                    <label className={ui["ui-label"]} htmlFor="followupNote">{isMeetingSet ? "Meeting note *" : "Follow-up note"}</label>
                    <textarea
                      id="followupNote"
                      className={ui["ui-textarea"]}
                      placeholder={isMeetingSet ? "Add meeting note" : "Add follow-up note"}
                      rows={3}
                      value={followupNote}
                      onChange={e => setFollowupNote(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
          {submitError && <div role="alert" className={styles["lead-field-error-text"]}>{submitError}</div>}
        <div className={ui["ui-modal-footer"]}>
            <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Cancel</button>
            <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={handleNormalActivitySave} disabled={!canSaveNormalActivity}>
              Save Activity
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Stage change logic rendering
  const activeConfig = noteOnlyMode ? { ...STAGE_FORMS[activityType], fields: [], commentField: undefined } : STAGE_FORMS[activityType];
  const addsRequirements = Boolean(activeConfig.addsRequirements) && !noteOnlyMode;
  const renderStageField = (field: StageFieldConfig) => {
              if (field.visibleWhen) {
                if (stageDetails[field.visibleWhen.field] !== field.visibleWhen.equals) return null;
              }

              const value = stageDetails[field.key] || "";
              const err = errors[field.key];
              const spanClass = field.fullWidth ? styles["lead-activity-full-span"] : "";

              let min, max;
              if (field.datePolicy === "today-or-future") min = getLocalTodayISO();
              if (field.type === "time" && activeConfig.scheduledAction?.timeField === field.key) min = minTimeForDate(stageDetails[activeConfig.scheduledAction.dateField] || "");
              if (field.datePolicy === "today-or-past") max = getLocalTodayISO();

              return (
                <div key={field.key} className={`${ui["ui-form-group"]} ${spanClass}`} style={{ marginBottom: 0 }}>
                  <label className={ui["ui-label"]} htmlFor={field.key}>{field.label} {field.required && "*"}</label>
                  {field.type === "select" ? (
                    <Select
                      id={field.key}
                      className="w-full"
                      triggerClassName={`${ui["ui-select"]} ${err ? styles["lead-field-error-input"] : ''}`}
                      value={value}
                      onChange={e => handleFieldChange(field.key, e.target.value)}
                    >
                      <option value="">Select {field.label}</option>
                      {field.options?.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </Select>
                  ) : field.type === "textarea" ? (
                    <textarea
                      id={field.key}
                      className={`${ui["ui-textarea"]} ${err ? styles["lead-field-error-input"] : ''}`}
                      placeholder={field.placeholder || field.label}
                      rows={3}
                      value={value}
                      onChange={e => handleFieldChange(field.key, e.target.value)}
                    />
                  ) : (
                    <input
                      id={field.key}
                      type={field.type === "owner" ? "text" : field.type}
                      className={`${ui["ui-input"]} ${err ? styles["lead-field-error-input"] : ''}`}
                      placeholder={field.placeholder || field.label}
                      value={value}
                      min={field.type === "number" ? field.min : min}
                      max={max}
                      onChange={e => handleFieldChange(field.key, e.target.value)}
                    />
                  )}
                  {err && <div className={styles["lead-field-error-text"]}>{err}</div>}
                </div>
              );
  };

  return (
    <div className={ui["ui-modal-overlay"]}>
      <div className={`${ui["ui-modal"]} ${styles["lead-modal-lg"]}`} role="dialog" aria-modal="true" aria-labelledby="stage-activity-title">
        <div className={ui["ui-modal-header"]}>
          <h3 id="stage-activity-title" className={ui["ui-modal-title"]}>{noteOnlyMode ? "Add Note" : "Update Stage & Activity"}</h3>
          <button type="button" className={ui["ui-modal-close"]} onClick={onClose} aria-label="Close"><X size={16} aria-hidden="true" /></button>
        </div>
        <div className={ui["ui-modal-body"]}>
          <div className={styles["lead-activity-modal-grid"]}>
            {!noteOnlyMode && (
              <div className={`${ui["ui-form-group"]} ${styles["lead-activity-full-span"]}`}>
                <label className={ui["ui-label"]} htmlFor="new-stage-select">New Stage</label>
                <select id="new-stage-select" className={ui["ui-select"]} value={activityType} onChange={e => handleStageChange(e.target.value as LeadStage | "Custom")}>
                  {Object.values(STAGE_FORMS).map(conf => (
                    <option key={conf.stage} value={conf.stage}>{conf.title}</option>
                  ))}
                </select>
              </div>
            )}

            {activeConfig.fields.map(renderStageField)}

            {addsRequirements && !canCapture && (
              <p role="note" className={`${styles["lead-activity-full-span"]} ${styles["lead-capture-hint"]}`}>Your access does not include creating requirements, so the stage will change without one.</p>
            )}
            {addsRequirements && canCapture && requirementLead && (
              <div className={`${styles["lead-activity-full-span"]} ${styles["lead-requirement-list"]}`}>
                {requirementKeys.map((key, index) => (
                  <section key={key} className={styles["lead-capture-panel"]} aria-label={`Requirement ${index + 1}`}>
                    <div className={styles["lead-requirement-head"]}>
                      <h4>Requirement {index + 1}</h4>
                      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]}`} aria-label={`Remove requirement ${index + 1}`} onClick={() => { setRequirementKeys((keys) => keys.filter((item) => item !== key)); setErrors({}); }}>
                        <Trash2 size={14} aria-hidden="true" /> Remove
                      </button>
                    </div>
                    <RequirementForm
                      mode="draft"
                      id={`stage-requirement-${key}`}
                      leadContext={requirementLead}
                      handle={(form) => { if (form) requirementForms.current.set(key, form); else requirementForms.current.delete(key); }}
                    />
                  </section>
                ))}
                {errors._requirements && <div role="alert" className={styles["lead-field-error-text"]}>{errors._requirements}</div>}
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={addRequirement} disabled={requirementKeys.length >= STAGE_REQUIREMENTS_MAX}>
                  <Plus size={16} aria-hidden="true" /> {requirementKeys.length ? "Add Another Requirement" : "Add Requirement"}
                </button>
              </div>
            )}

            {!activeConfig.commentField && !addsRequirements && (
            <div className={`${ui["ui-form-group"]} ${styles["lead-activity-full-span"]}`} style={{ marginTop: '16px', marginBottom: 0 }}>
              <label className={ui["ui-label"]} htmlFor="stage-comment">{noteOnlyMode ? "Note *" : "Stage Comment *"}</label>
              <textarea
                id="stage-comment"
                className={`${ui["ui-textarea"]} ${styles["lead-stage-comment-textarea"]} ${errors._comment ? styles["lead-field-error-input"] : ''}`}
                placeholder={noteOnlyMode ? "Note *" : "Stage Comment *"}
                rows={3}
                value={comment}
                onChange={e => {
                  setComment(e.target.value);
                  setErrors(prev => ({...prev, _comment: ""}));
                }}
              />
              {errors._comment && <div className={styles["lead-field-error-text"]}>{errors._comment}</div>}
            </div>
            )}
          </div>
        </div>
        {submitError && <div role="alert" className={styles["lead-field-error-text"]}>{submitError}</div>}
        <div className={ui["ui-modal-footer"]}>
          <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Cancel</button>
          <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={handleStageSave}>
            Save Activity
          </button>
        </div>
      </div>
    </div>
  );
}
