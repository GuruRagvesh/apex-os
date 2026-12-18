"use client";

import { type ReactNode, useRef, useState } from "react";
import { Lead, LeadStage, Activity, Role, classifyCrmError, type LeadRequirementInput } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { SearchableSelect, Select } from "@apex/shared-ui";
import ActivityModal, { activityTypeFromShortcut } from "./ActivityModal";
import CallActionModal, { CallData } from "./CallActionModal";
import { Phone, Mail, MoreVertical, Activity as ActivityIcon, Edit3, PhoneCall, MessageSquare, UserRound, Briefcase, MapPin, CalendarClock, Gauge, Clock3 } from "lucide-react";
import MessageComposer from "./MessageComposer";
import CommunicationHistory from "./CommunicationHistory";
import { useSearchParams } from "next/navigation";
import { STAGE_FORMS } from "../../shared/types/stage-forms";
import { buildActivityBody, buildCallLogBody, buildStageChangeBody } from "../api/lead-actions";
import { buildUpdatePayload } from "../api/lead-adapter";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import ProtectedValue from "./ProtectedValue";
import LeadContactActions from "./LeadContactActions";
import LeadSourcePicker from "./LeadSourcePicker";
import PocListPopup, { extraPocsOf, withExtraPocs, type ExtraPocs } from "./PocListPopup";

/** What a read-only field shows when nothing is recorded: a plain muted value, never a warning or validation box. */
export const NOT_RECORDED = "Not recorded";
const isBlank = (value: unknown) => value === undefined || value === null || String(value).trim() === "";
function fieldValue(value: unknown, extraClass = "") {
  const blank = isBlank(value);
  return <span className={[styles["lead-field-value"], blank ? styles["lead-field-empty"] : "", extraClass].filter(Boolean).join(" ")}>{blank ? NOT_RECORDED : String(value)}</span>;
}
const STAGE_OPTIONS = Object.keys(STAGE_FORMS).filter((key) => key !== "Custom") as LeadStage[];

interface LeadInfoPanelProps {
  lead: Lead;
  /** "Something changed, reload this lead." The server is the source of truth; nothing is edited locally. */
  onUpdate: (updatedLead: Lead) => void;
  /** People the lead can be handed to (WP-10a). Empty when the signed-in person may not reassign. */
  assignableUsers?: { id: string; name: string; role?: Role }[];
  /** Destructive lead action shown after the properties card. */
  archiveControl?: ReactNode;
}

export default function LeadInfoPanel({ lead, onUpdate, assignableUsers, archiveControl }: LeadInfoPanelProps) {
  const searchParams = useSearchParams();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const ownerDirectory = assignableUsers ?? [];

  // Authority comes from the server (lead.access) and the session's entitlement. The browser only
  // hides what it already knows will be refused; the server still decides every request.
  const access = lead.access;
  const canEdit = Boolean(access?.canEdit) && actions.includes("leads.update");
  // Stage change: owner or Admin / Super Admin only (server: canChangeStage). Never implied by the shared-lead operations.
  const canChangeStage = Boolean(access?.canChangeStage) && actions.includes("leads.update");
  // Shared-lead operation: the server's per-lead canAddActivity capability is deliberately
  // narrower than the broad leads.activity.create entitlement. It unlocks only an ordinary
  // activity here and never a stage, note, message or call.
  const canAddActivity = Boolean(access?.canAddActivity);
  // Notes, messages and call logging keep their existing owner/manager/admin edit boundary. A shared-lead activity grant
  // must never become a back door to those separate operations.
  const canCommunicate = canEdit && actions.includes("leads.activity.create");
  // Ownership changes are immediate. The backend re-checks the action, lead scope and target eligibility.
  const canChangeOwner = actions.includes("leads.reassign") && Boolean(access?.canEdit) && !access?.isFormerOwner && ownerDirectory.length > 0;
  const canViewContacts = Boolean(access?.canViewContact);
  const canLogCall = canCommunicate && canViewContacts && Boolean(lead.phone);

  const initialAction = searchParams.get("action") === "add-activity";
  const [isActivityModalOpen, setActivityModalOpen] = useState(initialAction);
  // The type the Leads row menu asked for; used once, then Add Activity starts at its normal first type again.
  const [presetType, setPresetType] = useState(() => (initialAction ? activityTypeFromShortcut(searchParams.get("type")) : undefined));
  const [pendingStage, setPendingStage] = useState<LeadStage | undefined>(undefined);
  const [pendingNoteOnly, setPendingNoteOnly] = useState(false);
  const [showCallModal, setShowCallModal] = useState(false);
  const [showMessage, setShowMessage] = useState(false);
  const [messagesVersion, setMessagesVersion] = useState(0);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  // POCs pop-up (owner 2026-12-11): POC 2 to POC 5, kept in the lead's additional information.
  const [showPocs, setShowPocs] = useState(false);
  const pocAnchor = useRef<HTMLDivElement>(null);
  const extraPocs = extraPocsOf(lead.customFields);
  const hasExtraPocs = Object.keys(extraPocs).length > 0;
  const saveExtraPocs = async (pocs: ExtraPocs) => {
    try {
      await salesCrmLeadsApi.update(lead.id, { customFields: withExtraPocs(lead.customFields, pocs) });
    } catch (err) {
      throw new Error(classifyCrmError(err).message || "The POCs could not be saved.");
    }
    onUpdate(lead);
  };
  const [actionError, setActionError] = useState("");
  // One request id per open stage dialog: a retry or a double click is one stage change on the server.
  const stageRequestId = useRef<string | null>(null);
  // Preserve the stage visible when this dialog opened. A background update must not silently
  // replace it; the backend returns 409 and makes the person reload the winning change.
  const expectedStage = useRef<LeadStage | null>(null);
  const saving = useRef(false);

  // Quick Actions Menu
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  // Edit State
  const [isEditingPrimary, setIsEditingPrimary] = useState(false);
  const [isEditingSecondary, setIsEditingSecondary] = useState(false);
  const [editLead, setEditLead] = useState<Lead>(lead);
  const [primaryError, setPrimaryError] = useState("");
  const [secondaryError, setSecondaryError] = useState("");

  // A reload brings new server data; show it unless the person is in the middle of an edit. When an edit
  // ends (saved or cancelled) the form goes back to the server's copy. State is adjusted during render,
  // the React-documented way to follow a prop, so no effect has to set state.
  const editing = isEditingPrimary || isEditingSecondary;
  const [synced, setSynced] = useState({ lead, editing });
  if (!editing && (synced.lead !== lead || synced.editing)) {
    setSynced({ lead, editing: false });
    setEditLead(lead);
  } else if (editing && !synced.editing) {
    setSynced({ lead: synced.lead, editing: true });
  }

  // Property Filters
  const propertyGroups = ["Personal Information", "Contact Information", "Source Information", "Sales Information"];
  const [selectedGroups, setSelectedGroups] = useState<string[]>(["Personal Information"]);
  const [showGroupSelector, setShowGroupSelector] = useState(false);

  const toggleGroup = (group: string) => {
    setSelectedGroups(prev => {
      if (prev.includes(group)) {
        const next = prev.filter(g => g !== group);
        return next.length === 0 ? ["Personal Information"] : next;
      }
      return [...prev, group];
    });
  };

  const toggleAllGroups = () => {
    if (selectedGroups.length === propertyGroups.length) {
      setSelectedGroups(["Personal Information"]);
    } else {
      setSelectedGroups(propertyGroups);
    }
  };

  const closeActivityModal = () => {
    setActivityModalOpen(false);
    setPresetType(undefined);
    setPendingStage(undefined);
    setPendingNoteOnly(false);
    stageRequestId.current = null;
    expectedStage.current = null;
    setActionError("");
  };

  const handleStageChangeClick = (newStage: LeadStage) => {
    if (!canChangeStage) return;
    expectedStage.current = lead.leadStage;
    setPendingStage(newStage);
    setPendingNoteOnly(false);
    setActionError("");
    setActivityModalOpen(true);
  };

  /** Failures the person can act on: say what happened, and reload when the lead changed underneath them. */
  const reportActionError = (err: unknown) => {
    const failure = classifyCrmError(err);
    setActionError(failure.message);
    if (failure.kind === "conflict" || failure.kind === "not-found") {
      stageRequestId.current = null;
      onUpdate(lead);
    }
  };

  const handleSaveActivity = async (act: Activity, requirements?: LeadRequirementInput[]) => {
    if (saving.current) return;
    saving.current = true;
    setActionError("");
    try {
      if (pendingStage && !pendingNoteOnly) {
        stageRequestId.current ??= crypto.randomUUID();
        await salesCrmLeadsApi.changeStage(lead.id, buildStageChangeBody(act, stageRequestId.current, expectedStage.current, requirements));
      } else if (pendingNoteOnly) {
        await salesCrmLeadsApi.addNote(lead.id, act.comment);
      } else {
        await salesCrmLeadsApi.addActivity(lead.id, buildActivityBody(act));
      }
      closeActivityModal();
      setShowMoreMenu(false);
      onUpdate(lead);
    } catch (err) {
      reportActionError(err);
    } finally {
      saving.current = false;
    }
  };

  const handleLogCall = async (call: CallData, idempotencyKey: string) => {
    await salesCrmLeadsApi.logCall(lead.id, buildCallLogBody(call), idempotencyKey);
    onUpdate(lead);
  };

  const handleSavePrimary = async () => {
    if (!canEdit && !canChangeOwner) return;
    setPrimaryError("");
    try {
      if (editLead.leadOwner !== lead.leadOwner) {
        if (!canChangeOwner) { setPrimaryError("You cannot change the owner of this lead."); return; }
        await salesCrmLeadsApi.reassignOwner(lead.id, editLead.leadOwner);
      }
      const changes = buildUpdatePayload(lead, editLead);
      if (canEdit && Object.keys(changes).length) await salesCrmLeadsApi.update(lead.id, changes);
    } catch (err) {
      const failure = classifyCrmError(err);
      setPrimaryError(failure.message);
      if (failure.kind === "conflict") onUpdate(lead);
      return;
    }
    setIsEditingPrimary(false);
    onUpdate(lead);
  };

  const handleSaveSecondary = async () => {
    if (!canEdit && !canChangeOwner) return;
    setSecondaryError("");
    try {
      if (editLead.leadOwner !== lead.leadOwner) {
        if (!canChangeOwner) { setSecondaryError("You cannot change the owner of this lead."); return; }
        await salesCrmLeadsApi.reassignOwner(lead.id, editLead.leadOwner);
      }
      const changes = buildUpdatePayload(lead, editLead);
      if (canEdit && Object.keys(changes).length) await salesCrmLeadsApi.update(lead.id, changes);
    } catch (err) {
      const failure = classifyCrmError(err);
      setSecondaryError(failure.message);
      if (failure.kind === "conflict") onUpdate(lead);
      return;
    }
    setIsEditingSecondary(false);
    onUpdate(lead);
  };

  const ownerName = (id: string) => ownerDirectory.find((u) => u.id === id)?.name || (id === lead.leadOwner ? lead.leadOwnerName : undefined) || "Owner not recorded";

  const getInitials = (name: string) => name ? name.charAt(0).toUpperCase() + name.charAt(name.indexOf(' ') + 1 || 1).toUpperCase() : "?";

  const calculateAge = (createdDate?: string) => {
    if (!createdDate) return "-";
    const diff = new Date().getTime() - new Date(createdDate).getTime();
    return Math.floor(diff / (1000 * 3600 * 24)) + " Days";
  };

  return (
    <div className={styles["lead-info-panel"]}>
      {access?.isFormerOwner && (
        <div role="status" className={styles["lead-readonly-banner"]}>
          You are a former owner of this lead. You can read it, but you cannot change it.
        </div>
      )}
      {!access?.isFormerOwner && access && !access.canEdit && (
        <div role="status" className={styles["lead-readonly-banner"]}>
          {access.canAddActivity || access.canManageFollowups || access.canAddRequirement
            ? "This lead belongs to someone else. You can add activities, follow-ups or requirements your access allows, but only its owner or an admin can change its stage or details."
            : "This lead belongs to someone else. You can read it, but only its owner or an admin can change it."}
        </div>
      )}
      {actionError && !isActivityModalOpen && (
        <div role="alert" className={styles["lead-field-error-text"]}>{actionError}</div>
      )}
      {/* Reference layout: a brand band behind separate stacked blocks (identity + actions, contact details, metrics, properties). */}
      <div className={styles["lead-profile-stack"]}>
      {/* Identity Card (Primary) */}
      <div className={`${ui["ui-card"]} ${styles["lead-header-info"]} ${styles["lead-profile-card"]} ${styles["lead-panel-primary-border"]}`} onDoubleClick={() => { if (canEdit || canChangeOwner) setIsEditingPrimary(true); }}>
        <div className={`lead-summary-identity-row ${styles["lead-profile-identity"]}`}>
          <div className={`${styles["lead-avatar"]} ${styles["lead-panel-avatar-lg"]}`}>
            {getInitials(editLead.poc || "***")}
          </div>
          <div className={`${styles["lead-title-area"]} ${styles["lead-profile-heading"]}`}>
            {isEditingPrimary ? (
              <input className={`${ui["ui-input"]} lead-title-input`} value={editLead.company} onChange={e => setEditLead({...editLead, company: e.target.value})} />
            ) : (
              <h2 className={`${styles["lead-company"]} ${styles["lead-panel-company-title"]}`}>{editLead.company}</h2>
            )}
            <span className={styles["lead-profile-stage-chip"]}>{editLead.leadStage || "No stage"}</span>
          </div>
        </div>

        <LeadContactActions lead={editLead} canViewContact={canViewContacts}>
          <div className={`${styles["lead-stage-action"]} ${styles["lead-profile-tile"]}`}><select aria-label="Lead stage"
                  className={`${ui["ui-select"]} ui-select-sm ${styles["lead-flex-1"]}`}
                  disabled={!canChangeStage}
                  value={editLead.leadStage}
                  onChange={e => handleStageChangeClick(e.target.value as LeadStage)}
                >
                  {STAGE_OPTIONS.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
                </select><span className={styles["lead-profile-tile-caption"]} aria-hidden="true">Stage</span></div>
           {(canAddActivity || canCommunicate || canChangeStage) && (
           <div className={styles["lead-relative"]}>
             <button aria-expanded={showMoreMenu} aria-label="More lead actions" ref={moreButtonRef} className={`${styles["lead-profile-action"]} ${styles["lead-profile-action-button"]}`} onClick={() => setShowMoreMenu(!showMoreMenu)}>
                <MoreVertical size={18} strokeWidth={1.8} aria-hidden="true" /><span aria-hidden="true">More</span>
             </button>
             {showMoreMenu && (
               <div className={`${ui["ui-card"]} ${styles["lead-absolute"]} ${styles["lead-panel-more-menu"]}`}>
                 {canAddActivity && (
                   <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => { setPendingStage(undefined); setPendingNoteOnly(false); setActivityModalOpen(true); }}>
                     <ActivityIcon size={14} className={styles["lead-mr-2"]} /> Add Activity
                   </button>
                 )}
                 {canCommunicate && (
                   <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => { setPendingStage(undefined); setPendingNoteOnly(true); setActivityModalOpen(true); }}>
                     <Edit3 size={14} className={styles["lead-mr-2"]} /> Add Note
                   </button>
                 )}
                 {canChangeStage && (
                   <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => handleStageChangeClick(editLead.leadStage)}>
                     <ActivityIcon size={14} className={styles["lead-mr-2"]} /> Change Stage
                   </button>
                 )}
                 {canCommunicate && (
                   <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => { setShowMoreMenu(false); setShowMessage(true); }}>
                     <MessageSquare size={14} className={styles["lead-mr-2"]} /> Message (logged only)
                   </button>
                 )}
                 {canLogCall && (
                   <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => { setShowMoreMenu(false); setShowCallModal(true); }}>
                     <PhoneCall size={14} className={styles["lead-mr-2"]} /> Log Call
                   </button>
                 )}
               </div>
             )}
           </div>
           )}
        </LeadContactActions>
      </div>

      {/* Contact and lead details: its own block, as in the reference. Double-click edits, with the same permissions. */}
      <div ref={pocAnchor} className={`${ui["ui-card"]} ${styles["lead-profile-block"]}`} onDoubleClick={() => { if (canEdit || canChangeOwner) setIsEditingPrimary(true); }}>
        <div className={`lead-primary-fields-block ${styles["lead-profile-block-body"]}`}>
            <div className={styles["lead-field-grid"]}>


              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}><UserRound size={16} strokeWidth={1.8} aria-hidden="true" />POC</span>
                {isEditingPrimary ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.poc} onChange={e => setEditLead({...editLead, poc: e.target.value})} />
                ) : (
                  // The name with "+ Add More" right after it, on the same line (layout 2026-12-14). It reads "Show All" once the lead has
                  // extra POCs; read-only viewers only get Show All.
                  <span className={styles["lead-poc-value"]}>
                    {fieldValue(editLead.poc)}
                    {canViewContacts && (hasExtraPocs || canEdit) && (
                      <button type="button" className={styles["lead-poc-more"]} aria-haspopup="dialog" aria-expanded={showPocs} aria-label={hasExtraPocs ? "Show all POCs" : "Add more POCs"}
                        onClick={(event) => { event.stopPropagation(); setShowPocs((open) => !open); }} onDoubleClick={(event) => event.stopPropagation()}>
                        {hasExtraPocs ? "Show All" : "+ Add More"}
                      </button>
                    )}
                  </span>
                )}
              </div>
              {showPocs && (
                <PocListPopup anchor={pocAnchor} mainPoc={lead.poc} initial={extraPocs} canEdit={canEdit} onSave={saveExtraPocs} onClose={() => setShowPocs(false)} />
              )}

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}><Briefcase size={16} strokeWidth={1.8} aria-hidden="true" />Role</span>
                {isEditingPrimary && canViewContacts ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.designation} onChange={e => setEditLead({...editLead, designation: e.target.value})} />
                ) : (
                  canViewContacts ? fieldValue(editLead.designation) : <span className={styles["lead-field-value"]}><ProtectedValue /></span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}><Phone size={16} strokeWidth={1.8} aria-hidden="true" />Phone</span>
                {isEditingPrimary && canViewContacts ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.phone} onChange={e => setEditLead({...editLead, phone: e.target.value})} />
                ) : (
                  canViewContacts ? fieldValue(editLead.phone) : <span className={styles["lead-field-value"]}><ProtectedValue /></span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}><Mail size={16} strokeWidth={1.8} aria-hidden="true" />Email</span>
                {isEditingPrimary && canViewContacts ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.email} onChange={e => setEditLead({...editLead, email: e.target.value})} />
                ) : (
                  canViewContacts ? fieldValue(editLead.email, styles["lead-word-break-all"]) : <span className={styles["lead-field-value"]}><ProtectedValue /></span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}><MapPin size={16} strokeWidth={1.8} aria-hidden="true" />Location</span>
                {isEditingPrimary ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.location} onChange={e => setEditLead({...editLead, location: e.target.value})} />
                ) : (
                  fieldValue(editLead.location)
                )}
              </div>

            </div>
        </div>

        {isEditingPrimary && (
          <div className={`${styles["lead-mt-3"]} lead-pt-3 lead-border-top ${styles["lead-p-8"]}`}>
             {primaryError && <div role="alert" className={styles["lead-field-error-text"]}>{primaryError}</div>}
             <button
               className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]}`}
               onClick={handleSavePrimary}
               disabled={editLead.leadOwner === lead.leadOwner && Object.keys(buildUpdatePayload(lead, editLead)).length === 0}
             >
               Save Primary Details
             </button>
          </div>
        )}
      </div>

      {/* Metric tiles, as in the reference (score and next follow-up side by side). */}
      <div className={styles["lead-profile-metric-grid"]} onDoubleClick={() => { if (canEdit) setIsEditingPrimary(true); }}>
              <div className={`${styles["lead-field-row"]} ${styles["lead-profile-metric-tile"]}`}>
                <span className={styles["lead-field-label"]}><Gauge size={16} strokeWidth={1.8} aria-hidden="true" />Lead Score</span>
                {isEditingPrimary ? (
                   <input type="number" className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.leadScore || ""} onChange={e => setEditLead({...editLead, leadScore: parseInt(e.target.value) || undefined})} />
                ) : (
                   fieldValue(editLead.leadScore)
                )}
              </div>

              <div className={`${styles["lead-field-row"]} ${styles["lead-profile-metric-tile"]}`}>
                <span className={styles["lead-field-label"]}><CalendarClock size={16} strokeWidth={1.8} aria-hidden="true" />Next follow-up</span>
                {fieldValue(editLead.nextFollowUpAt ? new Date(editLead.nextFollowUpAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : editLead.nextFollowUpDate)}
              </div>
      </div>

      {/* Properties Accordion / Dropdown */}
      <div className={`${ui["ui-card"]} ${styles["lead-profile-block"]}`}>
        <div className={`${ui["ui-card-header"]} ${styles["lead-flex"]} ${styles["lead-justify-between"]} ${styles["lead-align-center"]} ${styles["lead-cursor-pointer"]}`} onClick={() => setShowGroupSelector(!showGroupSelector)}>
          <div className={`${styles["lead-flex-row"]} ${styles["lead-align-center"]}`}>
            <h3 className={`${ui["ui-card-title"]} ${styles["lead-mr-2"]}`}>Lead Properties</h3>
            {(canEdit || canChangeOwner) && <button type="button" aria-label="Edit lead properties" onClick={e => { e.stopPropagation(); setIsEditingSecondary(true); }}><Edit3 size={16} aria-hidden="true" /></button>}
          </div>
          <span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]}`}>{selectedGroups.length} Selected</span>
        </div>

        {showGroupSelector && (
          <div className={`${ui["ui-card-body"]} ${styles["lead-bg-hover"]} lead-border-bottom ${styles["lead-panel-scroll-200"]}`}>
            <div className={`${styles["lead-grid"]} ${styles["lead-panel-grid-2"]}`}>
              <label className={`${styles["lead-flex"]} ${styles["lead-align-center"]} ${styles["lead-gap-2"]} ${styles["lead-cursor-pointer"]} ${styles["lead-mb-2"]}`}>
                <input type="checkbox" checked={selectedGroups.length === propertyGroups.length} onChange={toggleAllGroups} />
                <span className={`${styles["lead-text-sm"]} ${styles["lead-font-medium"]}`}>Select All</span>
              </label>
              {propertyGroups.map(g => (
                <label key={g} className={`${styles["lead-flex"]} ${styles["lead-align-center"]} ${styles["lead-gap-2"]} ${styles["lead-cursor-pointer"]} ${styles["lead-mb-2"]}`}>
                  <input type="checkbox" checked={selectedGroups.includes(g)} onChange={() => toggleGroup(g)} />
                  <span className={styles["lead-text-sm"]}>{g}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className={ui["ui-card-body"]} onDoubleClick={() => { if(canEdit || canChangeOwner) setIsEditingSecondary(true); }}>
          {secondaryError && <div role="alert" className={styles["lead-field-error-text"]}>{secondaryError}</div>}
          {isEditingSecondary && (
            <div className={`${styles["lead-mb-4"]} ${styles["lead-flex"]} ${styles["lead-justify-end"]}`}>
               <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={handleSaveSecondary}>Save Properties</button>
            </div>
          )}

          <div className={styles["lead-field-grid"]}>
              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}><Clock3 size={16} strokeWidth={1.8} aria-hidden="true" />Lead Age</span>
                <span className={styles["lead-field-value"]}>{calculateAge(editLead.createdDate)}</span>
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}><UserRound size={16} strokeWidth={1.8} aria-hidden="true" />Owner</span>
                {isEditingSecondary && canChangeOwner ? (
                  <select aria-label="Lead owner" className={`${ui["ui-select"]} ui-select-sm ${styles["lead-flex-1"]}`} value={editLead.leadOwner} onChange={e => setEditLead({...editLead, leadOwner: e.target.value})}>
                    {!ownerDirectory.some(u => u.id === editLead.leadOwner) && <option value={editLead.leadOwner}>{ownerName(editLead.leadOwner)}</option>}
                    {ownerDirectory.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                ) : (
                  <span className={styles["lead-field-value"]}>{ownerName(editLead.leadOwner)}</span>
                )}
              </div>
            {selectedGroups.includes("Personal Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Personal Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Gender</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.gender || ""} onChange={e => setEditLead({...editLead, gender: e.target.value})} /> : fieldValue(editLead.gender)}
                </div>
              </>
            )}

            {selectedGroups.includes("Contact Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-mt-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Contact Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Alternate No</span>
                  {isEditingSecondary && canViewContacts ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.alternateNumber || ""} onChange={e => setEditLead({...editLead, alternateNumber: e.target.value})} /> : canViewContacts ? fieldValue(editLead.alternateNumber) : <span className={styles["lead-field-value"]}><ProtectedValue /></span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>LinkedIn</span>
                  {isEditingSecondary && canViewContacts ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.linkedin || ""} onChange={e => setEditLead({...editLead, linkedin: e.target.value})} /> : canViewContacts ? fieldValue(editLead.linkedin) : <span className={styles["lead-field-value"]}><ProtectedValue /></span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Website</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.website || ""} onChange={e => setEditLead({...editLead, website: e.target.value})} /> : fieldValue(editLead.website)}
                </div>
              </>
            )}

            {selectedGroups.includes("Source Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-mt-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Source Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Lead Source</span>
                  {isEditingSecondary ? <LeadSourcePicker className={styles["lead-field-edit-sm"]} value={editLead.leadSource} onChange={(leadSource) => setEditLead({ ...editLead, leadSource })} /> : fieldValue(editLead.leadSource)}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Partner Name</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.partnerName || ""} onChange={e => setEditLead({...editLead, partnerName: e.target.value})} /> : fieldValue(editLead.partnerName)}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Branch</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.branch || ""} onChange={e => setEditLead({...editLead, branch: e.target.value})} /> : fieldValue(editLead.branch)}
                </div>
              </>
            )}

            {selectedGroups.includes("Sales Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-mt-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Sales Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Company Size</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.companySize || ""} onChange={e => setEditLead({...editLead, companySize: e.target.value})} /> : fieldValue(editLead.companySize)}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Industry</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.industry || ""} onChange={e => setEditLead({...editLead, industry: e.target.value})} /> : fieldValue(editLead.industry)}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Priority</span>
                  {isEditingSecondary ? <Select className="w-full" triggerClassName={`${ui["ui-select"]} ${styles["lead-field-edit-sm"]} max-md:min-h-[44px]`} value={editLead.priority} onChange={e => setEditLead({...editLead, priority: e.target.value as "High" | "Medium" | "Low"})}><option>High</option><option>Medium</option><option>Low</option></Select> : <span className={styles["lead-field-value"]}>{editLead.priority}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Qualification Result</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.qualificationResult || ""} onChange={e => setEditLead({...editLead, qualificationResult: e.target.value})} /> : fieldValue(editLead.qualificationResult)}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Service Interest</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.serviceInterest || ""} onChange={e => setEditLead({...editLead, serviceInterest: e.target.value})} /> : fieldValue(editLead.serviceInterest)}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Technologies</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.technologies?.join(", ") || ""} onChange={e => setEditLead({...editLead, technologies: e.target.value.split(", ")})} /> : fieldValue(editLead.technologies?.join(", "))}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Group Owner</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.groupOwner || ""} onChange={e => setEditLead({...editLead, groupOwner: e.target.value})} /> : fieldValue(editLead.groupOwner)}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Initial Notes</span>
                  {isEditingSecondary ? <textarea className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.initialNotes || ""} onChange={e => setEditLead({...editLead, initialNotes: e.target.value})} /> : fieldValue(editLead.initialNotes)}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      </div>

      {archiveControl}

      {!access?.isSharedOnly && (
        <div className={ui["ui-card"]}>
          <div className={ui["ui-card-body"]}>
            <h3 className={styles["lead-field-label"]}>Messages (logged only — not sent)</h3>
            <CommunicationHistory leadId={lead.id} refreshKey={messagesVersion} />
          </div>
        </div>
      )}

      {showMessage && (
        <MessageComposer leadId={lead.id} leadName={lead.company} onClose={() => { setShowMessage(false); requestAnimationFrame(() => moreButtonRef.current?.focus()); }} onLogged={() => setMessagesVersion((v) => v + 1)} />
      )}

      {isActivityModalOpen && (
        <ActivityModal
          onClose={closeActivityModal}
          onSave={handleSaveActivity}
          submitError={actionError}
          initialStage={pendingStage || lead.leadStage}
          initialActivityType={presetType}
          noteOnlyMode={pendingNoteOnly}
          stageChangeMode={Boolean(pendingStage)}
          requirementLead={{ id: lead.id, companyId: lead.companyId, companyName: lead.company, pocName: lead.poc }}
        />
      )}
      <CallActionModal
        isOpen={showCallModal}
        onClose={() => setShowCallModal(false)}
        lead={lead}
        onLogCall={handleLogCall}
        onStartCall={(phone) => { window.location.href = `tel:${phone}`; }}
      />
    </div>
  );
}
