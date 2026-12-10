"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { Activity, LeadStage } from "@apex/sales-crm-shared";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { REQUIREMENT_CAPTURE_FIELD_KEYS, REQUIREMENT_TITLE_MAX, STAGE_FORMS, type StageFieldConfig } from "../../shared/types/stage-forms";
import { getLocalTodayISO, isFutureDateTime, isTodayOrFutureDate, isTodayOrPastDate, minTimeForDate } from "../../shared/types/date-utils";
import FulfillmentOwnerPicker from "./FulfillmentOwnerPicker";
import { X } from "lucide-react";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/**
 * The types a person can pick in Add Activity, at every stage. Existing names are kept exactly (reports and activity tabs match on
 * them). Types the CRM writes itself (Lead Created, Status Changed, Owner Changed, Follow-up Done) are not offered: Follow-up Done
 * is refused without a linked follow-up. "Custom" saves the name typed in the Activity name box instead.
 */
export const CUSTOM_ACTIVITY_TYPE = "Custom";
export const CUSTOM_ACTIVITY_NAME_MAX = 100;
export const ADD_ACTIVITY_TYPE_GROUPS: ReadonlyArray<{ label: string; types: readonly string[] }> = [
  { label: "Calls", types: ["Call", "Missed Call", "Call Dropped", "Reconnected", "Teams Call"] },
  { label: "Messages", types: ["Email", "WhatsApp", "SMS", "LinkedIn Message", "Campaign Response"] },
  { label: "Meetings", types: ["Meeting", "Demo", "Site Visit"] },
  { label: "Deal work", types: ["Follow-up", "Proposal", "Quotation", "Deal Update"] },
  { label: "Lead details", types: ["Lead Updated", "Contact Details Incorrect"] },
  { label: "Other", types: [CUSTOM_ACTIVITY_TYPE] },
];
const DEFAULT_ACTIVITY_TYPE = ADD_ACTIVITY_TYPE_GROUPS[0].types[0];

export interface ActivityModalProps {
  onClose: () => void;
  /** May be async; the caller keeps the dialog open and passes the reason back through submitError on failure. */
  onSave: (act: Activity) => void | Promise<void>;
  submitError?: string;
  initialStage?: LeadStage;
  noteOnlyMode?: boolean;
  stageChangeMode?: boolean;
}

export default function ActivityModal({ onClose, onSave, initialStage, noteOnlyMode, stageChangeMode, submitError }: ActivityModalProps) {
  const currentStage = initialStage || "Created";
  // Capturing a requirement needs `requirements.manage`; the server checks it again and creates the requirement in the same transaction as the stage change.
  const canCapture = (useSalesCrmAccess((state) => state.entitlement?.actions) ?? []).includes("requirements.manage");
  const [systemDateTime] = useState(() => new Date().toISOString());
  const [normalActivityType, setNormalActivityType] = useState(DEFAULT_ACTIVITY_TYPE);
  const [customActivityName, setCustomActivityName] = useState("");
  const [includeFollowup, setIncludeFollowup] = useState(false);
  const [followupDate, setFollowupDate] = useState("");
  const [followupTime, setFollowupTime] = useState("");
  const [followupNote, setFollowupNote] = useState("");
  const [activityType, setActivityType] = useState<LeadStage | "Custom">(noteOnlyMode ? "Custom" : (initialStage || "Created"));
  const [comment, setComment] = useState("");

  const [stageDetails, setStageDetails] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleStageChange = (stage: LeadStage | "Custom") => {
    setActivityType(stage);
    setStageDetails({});
    setErrors({});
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
  const handleNormalActivitySave = () => {
    if (!comment.trim()) return;

    let hasErr = false;
    const newErr: Record<string, string> = {};
    const isCustom = normalActivityType === CUSTOM_ACTIVITY_TYPE;
    const customName = customActivityName.trim().replace(/\s+/g, " ");
    if (isCustom && !customName) { newErr.customActivityName = "Enter the activity name"; hasErr = true; }
    if (includeFollowup) {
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
      activityType: isCustom ? customName : normalActivityType,
      comment: comment.trim(),
      stage: currentStage,
      createdBy: "Current User",
      message: comment.trim(),
      followupDate: includeFollowup ? followupDate : undefined,
      followupTime: includeFollowup ? followupTime : undefined,
      followupNote: includeFollowup ? followupNote.trim() : undefined,
    });
  };

  const isNormalActivity = !stageChangeMode && !noteOnlyMode;
  const canSaveNormalActivity = Boolean(comment.trim()) && (normalActivityType !== CUSTOM_ACTIVITY_TYPE || Boolean(customActivityName.trim()));

  // Stage change save
  const handleStageSave = () => {
    // Add Note is one note field only: no stage form fields, no second comment box.
    const formConfig = noteOnlyMode ? { ...STAGE_FORMS[activityType], fields: [], commentField: undefined } : STAGE_FORMS[activityType];
    // A stage whose form already has its own reason / remark / note uses that text as the stage comment (one field, stored once).
    const commentField = formConfig.commentField;
    if (!commentField && !comment.trim()) {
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

    // Requirement capture: the title is what asks for a requirement; details or a priority alone would be silently ignored.
    const captured = formConfig.fields.some(field => field.captures);
    if (captured && canCapture) {
      const title = (stageDetails.requirementTitle || "").trim();
      const others = REQUIREMENT_CAPTURE_FIELD_KEYS.filter(key => key !== "requirementTitle").some(key => (stageDetails[key] || "").trim());
      if (!title && others) { newErrors.requirementTitle = "Add a title to create the requirement, or clear the other requirement fields"; hasErrors = true; }
      else if (title.length > REQUIREMENT_TITLE_MAX) { newErrors.requirementTitle = `Use ${REQUIREMENT_TITLE_MAX} characters or fewer`; hasErrors = true; }
    }

    if (hasErrors) {
      setErrors(newErrors);
      return;
    }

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
      comment: commentField ? (stageDetails[commentField] || "").trim() : comment.trim(),
      stage: activityType === "Custom" ? (initialStage || "Created") : activityType,
      createdBy: "Current User",
      stageDetails: Object.fromEntries(Object.entries(stageDetails).filter(([key]) =>
        key !== commentField && (canCapture || !(REQUIREMENT_CAPTURE_FIELD_KEYS as readonly string[]).includes(key)))),
      followupDate: fDate,
      followupTime: fTime,
      followupNote: fNote
    });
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
                  onChange={e => {
                    setNormalActivityType(e.target.value);
                    setErrors(prev => ({ ...prev, customActivityName: "" }));
                  }}
                >
                  {ADD_ACTIVITY_TYPE_GROUPS.map(group => (
                    <optgroup key={group.label} label={group.label}>
                      {group.types.map(type => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </div>

              {normalActivityType === CUSTOM_ACTIVITY_TYPE && (
                <div className={ui["ui-form-group"]}>
                  <label className={ui["ui-label"]} htmlFor="customActivityName">Activity name *</label>
                  <input
                    id="customActivityName"
                    className={`${ui["ui-input"]} ${errors.customActivityName ? styles["lead-field-error-input"] : ""}`}
                    placeholder="e.g. Webinar invite"
                    maxLength={CUSTOM_ACTIVITY_NAME_MAX}
                    value={customActivityName}
                    onChange={e => {
                      setCustomActivityName(e.target.value);
                      setErrors(prev => ({ ...prev, customActivityName: "" }));
                    }}
                  />
                  {errors.customActivityName && <div className={styles["lead-field-error-text"]}>{errors.customActivityName}</div>}
                </div>
              )}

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

              {includeFollowup && (
                <div className={`${styles["lead-activity-followup-panel"]} ${styles["lead-activity-full-span"]} ${styles["lead-activity-create-grid"]}`} style={{ gap: 'var(--space-4)', marginTop: 0 }}>
                  <div className={ui["ui-form-group"]} style={{ marginBottom: 0 }}>
                    <label className={ui["ui-label"]} htmlFor="followupDate">Follow-up date *</label>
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
                    <label className={ui["ui-label"]} htmlFor="followupTime">Follow-up time *</label>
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
                    <label className={ui["ui-label"]}>Follow-up note</label>
                    <textarea
                      className={ui["ui-textarea"]}
                      placeholder="Add follow-up note"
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
  const captureFields = activeConfig.fields.filter(field => field.captures);
  const renderStageField = (field: StageFieldConfig) => {
              if (field.captures && !canCapture) return null; // requirement capture needs requirements.manage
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

              if (field.type === "sourcing-owner") {
                return <FulfillmentOwnerPicker key={field.key} id={field.key} label={field.label} value={value} error={err} fullWidth={Boolean(field.fullWidth)} onChange={(userId) => handleFieldChange(field.key, userId)} />;
              }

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

            {activeConfig.fields.filter(field => !field.captures).map(renderStageField)}

            {captureFields.length > 0 && (
              <fieldset className={`${styles["lead-activity-full-span"]} ${styles["lead-capture-panel"]}`}>
                <legend className={styles["lead-capture-legend"]}>Requirement (optional)</legend>
                <p role="note" className={styles["lead-capture-hint"]}>
                  {canCapture
                    ? "Add a requirement title to create the requirement together with this stage change. Leave it blank to change the stage only."
                    : "Your access does not include creating requirements, so the stage will change without one."}
                </p>
                {canCapture && <div className={styles["lead-capture-grid"]}>{captureFields.map(renderStageField)}</div>}
              </fieldset>
            )}


            {!activeConfig.commentField && (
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
