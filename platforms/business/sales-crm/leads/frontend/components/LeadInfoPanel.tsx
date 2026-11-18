"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lead, LeadStage, Activity, Role, useAuth, classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, salesCrmOwnershipApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import ActivityModal from "./ActivityModal";
import CallActionModal, { CallData } from "./CallActionModal";
import OwnershipRequestDialog from "./OwnershipRequestDialog";
import { Phone, Mail, MoreHorizontal, Activity as ActivityIcon, Edit3, PhoneCall, MessageSquare } from "lucide-react";
import MessageComposer from "./MessageComposer";
import CommunicationHistory from "./CommunicationHistory";
import { useSearchParams } from "next/navigation";
import { getLocalTomorrowISO, isStrictFutureDate } from "../../shared/types/date-utils";
import { STAGE_FORMS } from "../../shared/types/stage-forms";
import { buildActivityBody, buildCallLogBody, buildStageChangeBody } from "../api/lead-actions";
import { buildUpdatePayload } from "../api/lead-adapter";
import { pendingRequestForLead } from "../api/ownership-logic";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const HIDDEN = "Hidden";
const STAGE_OPTIONS = Object.keys(STAGE_FORMS).filter((key) => key !== "Custom") as LeadStage[];

interface LeadInfoPanelProps {
  lead: Lead;
  /** "Something changed, reload this lead." The server is the source of truth; nothing is edited locally. */
  onUpdate: (updatedLead: Lead) => void;
  /** People the lead can be handed to (WP-10a). Empty when the signed-in person may not reassign. */
  assignableUsers?: { id: string; name: string; role?: Role }[];
}

export default function LeadInfoPanel({ lead, onUpdate, assignableUsers }: LeadInfoPanelProps) {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const ownerDirectory = assignableUsers ?? [];

  // Authority comes from the server (lead.access) and the session's entitlement. The browser only
  // hides what it already knows will be refused; the server still decides every request.
  const access = lead.access;
  const canEdit = Boolean(access?.canEdit) && actions.includes("leads.update");
  const canLogActivity = Boolean(access?.canEdit) && actions.includes("leads.activity.create");
  // Direct owner change (the existing PATCH /leads/:id/owner route, unchanged) is offered with the manager-level
  // functions that carry it: leads.reassign together with leads.bulk. Everyone else who owns the lead and holds
  // leads.reassign asks through the approval workflow instead (WP-11b). The server enforces both paths itself.
  const canChangeOwner = actions.includes("leads.reassign") && actions.includes("leads.bulk") && !access?.isFormerOwner && ownerDirectory.length > 0;
  const canRequestTransfer = actions.includes("leads.reassign") && Boolean(access?.canEdit) && !access?.isFormerOwner && !canChangeOwner && Boolean(user?.id) && lead.leadOwner === user?.id;
  const canViewContacts = Boolean(access?.canViewContact);
  const canLogCall = canLogActivity && canViewContacts && Boolean(lead.phone);
  const qc = useQueryClient();
  const userId = user?.id ?? "";

  const initialAction = searchParams.get("action") === "add-activity";
  const [isActivityModalOpen, setActivityModalOpen] = useState(initialAction);
  const [pendingStage, setPendingStage] = useState<LeadStage | undefined>(undefined);
  const [pendingNoteOnly, setPendingNoteOnly] = useState(false);
  const [showCallModal, setShowCallModal] = useState(false);
  const [showMessage, setShowMessage] = useState(false);
  const [messagesVersion, setMessagesVersion] = useState(0);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const [actionError, setActionError] = useState("");
  // One request id per open stage dialog: a retry or a double click is one stage change on the server.
  const stageRequestId = useRef<string | null>(null);
  // Preserve the stage visible when this dialog opened. A background update must not silently
  // replace it; the backend returns 409 and makes the person reload the winning change.
  const expectedStage = useRef<LeadStage | null>(null);
  const saving = useRef(false);

  // Ownership transfer request (WP-11b): the owner asks, a manager approves.
  const [showTransferDialog, setShowTransferDialog] = useState(false);
  const [transferNotice, setTransferNotice] = useState("");
  const [seenUserId, setSeenUserId] = useState(userId);
  if (seenUserId !== userId) {
    setSeenUserId(userId);
    setShowTransferDialog(false);
    setTransferNotice("");
  }
  const requestsKey = ["sales-crm", "ownership-requests", userId, "lead", lead.id] as const;
  const requestsQuery = useQuery({
    queryKey: requestsKey,
    enabled: Boolean(userId) && canRequestTransfer,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmOwnershipApi.list({ leadId: lead.id, signal }),
  });
  const pendingTransfer = canRequestTransfer ? pendingRequestForLead(requestsQuery.data, lead.id) : undefined;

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

  const reminderClass = (value: unknown) => {
    if (value === undefined || value === null) return styles["lead-field-reminder"];
    return String(value).trim() ? "" : styles["lead-field-reminder"];
  };

  const closeActivityModal = () => {
    setActivityModalOpen(false);
    setPendingStage(undefined);
    setPendingNoteOnly(false);
    stageRequestId.current = null;
    expectedStage.current = null;
    setActionError("");
  };

  const handleStageChangeClick = (newStage: LeadStage) => {
    if (!canEdit) return;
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

  const handleSaveActivity = async (act: Activity) => {
    if (saving.current) return;
    saving.current = true;
    setActionError("");
    try {
      if (pendingStage && !pendingNoteOnly) {
        stageRequestId.current ??= crypto.randomUUID();
        await salesCrmLeadsApi.changeStage(lead.id, buildStageChangeBody(act, stageRequestId.current, expectedStage.current));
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
    if (!canEdit) return;
    setSecondaryError("");
    try {
      const changes = buildUpdatePayload(lead, editLead);
      if (Object.keys(changes).length) await salesCrmLeadsApi.update(lead.id, changes);
    } catch (err) {
      const failure = classifyCrmError(err);
      setSecondaryError(failure.message);
      if (failure.kind === "conflict") onUpdate(lead);
      return;
    }
    setIsEditingSecondary(false);
    onUpdate(lead);
  };

  const ownerName = (id: string) => ownerDirectory.find((u) => u.id === id)?.name || (id === lead.leadOwner ? lead.leadOwnerName : undefined) || id;

  void isStrictFutureDate;
  void getLocalTomorrowISO;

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
          This lead belongs to someone else. You can read it, but only its owner or an admin can change it.
        </div>
      )}
      {showTransferDialog && (
        <OwnershipRequestDialog
          leadId={lead.id}
          company={lead.company}
          currentOwnerId={lead.leadOwner}
          owners={ownerDirectory}
          onClose={() => setShowTransferDialog(false)}
          onCreated={() => {
            setShowTransferDialog(false);
            setTransferNotice("Transfer request sent for approval.");
            void qc.invalidateQueries({ queryKey: ["sales-crm", "ownership-requests", userId] });
            onUpdate(lead);
          }}
          onConflict={() => {
            void qc.invalidateQueries({ queryKey: ["sales-crm", "ownership-requests", userId] });
            onUpdate(lead);
          }}
        />
      )}
      {actionError && !isActivityModalOpen && (
        <div role="alert" className={styles["lead-field-error-text"]}>{actionError}</div>
      )}
      {/* Identity Card (Primary) */}
      <div className={`${ui["ui-card"]} ${styles["lead-header-info"]} ${styles["lead-profile-card"]} ${styles["lead-panel-primary-border"]}`} onDoubleClick={() => { if (canEdit || canChangeOwner) setIsEditingPrimary(true); }}>
        <div className={`lead-summary-identity-row ${styles["lead-profile-identity"]}`}>
          <div className={`${styles["lead-avatar"]} ${styles["lead-panel-avatar-lg"]}`}>
            {getInitials(canViewContacts ? editLead.poc : "***")}
          </div>
          <div className={`${styles["lead-title-area"]} ${styles["lead-profile-heading"]}`}>
            {isEditingPrimary ? (
              <input className={`${ui["ui-input"]} lead-title-input`} value={editLead.company} onChange={e => setEditLead({...editLead, company: e.target.value})} />
            ) : (
              <h2 className={`${styles["lead-company"]} ${styles["lead-panel-company-title"]}`}>{editLead.company}</h2>
            )}
          </div>
        </div>

        {/* Quick Actions Row */}
        <div className={styles["lead-profile-actions"]}>
           <a href={canViewContacts && editLead.phone ? `tel:${editLead.phone}` : "#"} className={styles["lead-profile-action"]}>
              <Phone size={14} className={styles["lead-mr-2"]} /> Phone
           </a>
           <a href={canViewContacts && editLead.email ? `mailto:${editLead.email}` : "#"} className={styles["lead-profile-action"]}>
              <Mail size={14} className={styles["lead-mr-2"]} /> Email
           </a>
           {(canLogActivity || canEdit) && (
           <div className={styles["lead-relative"]}>
             <button ref={moreButtonRef} className={`${styles["lead-profile-action"]} ${styles["lead-profile-action-button"]}`} onClick={() => setShowMoreMenu(!showMoreMenu)}>
                <MoreHorizontal size={14} className={styles["lead-mr-2"]} /> More
             </button>
             {showMoreMenu && (
               <div className={`${ui["ui-card"]} ${styles["lead-absolute"]} ${styles["lead-panel-more-menu"]}`}>
                 <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => { setPendingNoteOnly(false); setActivityModalOpen(true); }}>
                   <ActivityIcon size={14} className={styles["lead-mr-2"]} /> Add Activity
                 </button>
                 <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => { setPendingNoteOnly(true); setActivityModalOpen(true); }}>
                   <Edit3 size={14} className={styles["lead-mr-2"]} /> Add Note
                 </button>
                 <button className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]} ${styles["lead-w-full"]} ${styles["lead-text-left"]}`} onClick={() => handleStageChangeClick(editLead.leadStage)}>
                   <ActivityIcon size={14} className={styles["lead-mr-2"]} /> Change Stage
                 </button>
                 {canLogActivity && (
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
        </div>

        {/* Primary Editable details block */}
        <div className={`lead-primary-fields-block ${styles["lead-p-8"]} ${styles["lead-mt-2"]}`}>
            <div className={styles["lead-field-grid"]}>
              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Stage</span>
                <select
                  className={`${ui["ui-select"]} ui-select-sm ${styles["lead-flex-1"]}`}
                  disabled={!canEdit}
                  value={editLead.leadStage}
                  onChange={e => handleStageChangeClick(e.target.value as LeadStage)}
                >
                  {STAGE_OPTIONS.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
                </select>
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>POC</span>
                {isEditingPrimary ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.poc} onChange={e => setEditLead({...editLead, poc: e.target.value})} />
                ) : (
                  <span className={styles["lead-field-value"]}>{canViewContacts ? editLead.poc : HIDDEN}</span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Role</span>
                {isEditingPrimary ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]} ${reminderClass(editLead.designation)}`} value={editLead.designation} onChange={e => setEditLead({...editLead, designation: e.target.value})} />
                ) : (
                  <span className={`${styles["lead-field-value"]} ${canViewContacts ? reminderClass(editLead.designation) : ""}`}>{canViewContacts ? editLead.designation : HIDDEN}</span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Phone</span>
                {isEditingPrimary ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.phone} onChange={e => setEditLead({...editLead, phone: e.target.value})} />
                ) : (
                  <span className={styles["lead-field-value"]}>{canViewContacts ? (editLead.phone || "-") : HIDDEN}</span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Email</span>
                {isEditingPrimary ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.email} onChange={e => setEditLead({...editLead, email: e.target.value})} />
                ) : (
                  <span className={`${styles["lead-field-value"]} ${styles["lead-word-break-all"]}`}>{canViewContacts ? (editLead.email || "-") : HIDDEN}</span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Location</span>
                {isEditingPrimary ? (
                  <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]} ${reminderClass(editLead.location)}`} value={editLead.location} onChange={e => setEditLead({...editLead, location: e.target.value})} />
                ) : (
                  <span className={`${styles["lead-field-value"]} ${reminderClass(editLead.location)}`}>{editLead.location || "-"}</span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Next FollowUp</span>
                <span className={styles["lead-field-value"]}>{editLead.nextFollowUpDate || "-"}</span>
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Lead Score</span>
                {isEditingPrimary ? (
                   <input type="number" className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={editLead.leadScore || ""} onChange={e => setEditLead({...editLead, leadScore: parseInt(e.target.value) || undefined})} />
                ) : (
                   <span className={styles["lead-field-value"]}>{editLead.leadScore || "-"}</span>
                )}
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Lead Age</span>
                <span className={styles["lead-field-value"]}>{calculateAge(editLead.createdDate)}</span>
              </div>

              <div className={styles["lead-field-row"]}>
                <span className={styles["lead-field-label"]}>Owner</span>
                {isEditingPrimary && canChangeOwner ? (
                  <select aria-label="Lead owner" className={`${ui["ui-select"]} ui-select-sm ${styles["lead-flex-1"]}`} value={editLead.leadOwner} onChange={e => setEditLead({...editLead, leadOwner: e.target.value})}>
                    {!ownerDirectory.some(u => u.id === editLead.leadOwner) && <option value={editLead.leadOwner}>{ownerName(editLead.leadOwner)}</option>}
                    {ownerDirectory.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                ) : (
                  <span className={styles["lead-field-value"]}>{ownerName(editLead.leadOwner)}</span>
                )}
              </div>
              {canRequestTransfer && !isEditingPrimary && (
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Transfer</span>
                  {pendingTransfer ? (
                    <span role="status" className={styles["lead-field-value"]}>
                      Transfer to {pendingTransfer.toOwner?.name ?? "another person"} is waiting for approval.
                    </span>
                  ) : (
                    <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => { setTransferNotice(""); setShowTransferDialog(true); }}>
                      Request transfer
                    </button>
                  )}
                </div>
              )}
              {transferNotice && <div role="status" className={styles["lead-field-value"]}>{transferNotice}</div>}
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

      {/* Properties Accordion / Dropdown */}
      <div className={`${ui["ui-card"]} ${styles["lead-mt-4"]}`}>
        <div className={`${ui["ui-card-header"]} ${styles["lead-flex"]} ${styles["lead-justify-between"]} ${styles["lead-align-center"]} ${styles["lead-cursor-pointer"]}`} onClick={() => setShowGroupSelector(!showGroupSelector)}>
          <div className={`${styles["lead-flex-row"]} ${styles["lead-align-center"]}`}>
            <h3 className={`${ui["ui-card-title"]} ${styles["lead-mr-2"]}`}>Lead Properties</h3>
            <Edit3 size={14} className={styles["lead-text-muted"]} />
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

        <div className={ui["ui-card-body"]} onDoubleClick={() => { if(canEdit) setIsEditingSecondary(true); }}>
          {secondaryError && <div role="alert" className={styles["lead-field-error-text"]}>{secondaryError}</div>}
          {isEditingSecondary && (
            <div className={`${styles["lead-mb-4"]} ${styles["lead-flex"]} ${styles["lead-justify-end"]}`}>
               <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={handleSaveSecondary}>Save Properties</button>
            </div>
          )}

          <div className={styles["lead-field-grid"]}>
            {selectedGroups.includes("Personal Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Personal Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Gender</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.gender || ""} onChange={e => setEditLead({...editLead, gender: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.gender || "-"}</span>}
                </div>
              </>
            )}

            {selectedGroups.includes("Contact Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-mt-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Contact Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Alternate No</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.alternateNumber || ""} onChange={e => setEditLead({...editLead, alternateNumber: e.target.value})} /> : <span className={styles["lead-field-value"]}>{canViewContacts ? (editLead.alternateNumber || "-") : HIDDEN}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>LinkedIn</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]} ${reminderClass(editLead.linkedin)}`} value={editLead.linkedin || ""} onChange={e => setEditLead({...editLead, linkedin: e.target.value})} /> : <span className={`${styles["lead-field-value"]} ${canViewContacts ? reminderClass(editLead.linkedin) : ""}`}>{canViewContacts ? (editLead.linkedin || "-") : HIDDEN}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Website</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]} ${reminderClass(editLead.website)}`} value={editLead.website || ""} onChange={e => setEditLead({...editLead, website: e.target.value})} /> : <span className={`${styles["lead-field-value"]} ${reminderClass(editLead.website)}`}>{editLead.website || "-"}</span>}
                </div>
              </>
            )}

            {selectedGroups.includes("Source Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-mt-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Source Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Lead Source</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]} ${reminderClass(editLead.leadSource)}`} value={editLead.leadSource || ""} onChange={e => setEditLead({...editLead, leadSource: e.target.value})} /> : <span className={`${styles["lead-field-value"]} ${reminderClass(editLead.leadSource)}`}>{editLead.leadSource || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Partner Name</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.partnerName || ""} onChange={e => setEditLead({...editLead, partnerName: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.partnerName || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Branch</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.branch || ""} onChange={e => setEditLead({...editLead, branch: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.branch || "-"}</span>}
                </div>
              </>
            )}

            {selectedGroups.includes("Sales Information") && (
              <>
                <div className={`${styles["lead-field-row"]} ${styles["lead-mb-2"]} ${styles["lead-mt-2"]} ${styles["lead-grid-col-full"]}`}><span className={`${styles["lead-text-xs"]} ${styles["lead-text-muted"]} ${styles["lead-font-medium"]}`}>Sales Information</span></div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Company Size</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]} ${reminderClass(editLead.companySize)}`} value={editLead.companySize || ""} onChange={e => setEditLead({...editLead, companySize: e.target.value})} /> : <span className={`${styles["lead-field-value"]} ${reminderClass(editLead.companySize)}`}>{editLead.companySize || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Industry</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.industry || ""} onChange={e => setEditLead({...editLead, industry: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.industry || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Priority</span>
                  {isEditingSecondary ? <select className={`${ui["ui-select"]} ${styles["lead-field-edit-sm"]}`} value={editLead.priority} onChange={e => setEditLead({...editLead, priority: e.target.value as "High" | "Medium" | "Low"})}><option>High</option><option>Medium</option><option>Low</option></select> : <span className={styles["lead-field-value"]}>{editLead.priority}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Qualification Result</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.qualificationResult || ""} onChange={e => setEditLead({...editLead, qualificationResult: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.qualificationResult || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Service Interest</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.serviceInterest || ""} onChange={e => setEditLead({...editLead, serviceInterest: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.serviceInterest || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Technologies</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.technologies?.join(", ") || ""} onChange={e => setEditLead({...editLead, technologies: e.target.value.split(", ")})} /> : <span className={styles["lead-field-value"]}>{editLead.technologies?.join(", ") || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Group Owner</span>
                  {isEditingSecondary ? <input className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.groupOwner || ""} onChange={e => setEditLead({...editLead, groupOwner: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.groupOwner || "-"}</span>}
                </div>
                <div className={styles["lead-field-row"]}>
                  <span className={styles["lead-field-label"]}>Initial Notes</span>
                  {isEditingSecondary ? <textarea className={`${ui["ui-input"]} ${styles["lead-field-edit-sm"]}`} value={editLead.initialNotes || ""} onChange={e => setEditLead({...editLead, initialNotes: e.target.value})} /> : <span className={styles["lead-field-value"]}>{editLead.initialNotes || "-"}</span>}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className={ui["ui-card"]}>
        <div className={ui["ui-card-body"]}>
          <h3 className={styles["lead-field-label"]}>Messages (logged only — not sent)</h3>
          <CommunicationHistory leadId={lead.id} refreshKey={messagesVersion} />
        </div>
      </div>

      {showMessage && (
        <MessageComposer leadId={lead.id} leadName={lead.company} onClose={() => { setShowMessage(false); requestAnimationFrame(() => moreButtonRef.current?.focus()); }} onLogged={() => setMessagesVersion((v) => v + 1)} />
      )}

      {isActivityModalOpen && (
        <ActivityModal
          onClose={closeActivityModal}
          onSave={handleSaveActivity}
          submitError={actionError}
          initialStage={pendingStage || lead.leadStage}
          noteOnlyMode={pendingNoteOnly}
          stageChangeMode={Boolean(pendingStage)}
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
