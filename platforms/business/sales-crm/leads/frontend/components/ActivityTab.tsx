"use client";

import { useState } from "react";
import { Settings, CheckCircle, ArrowRight } from "lucide-react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Activity, LeadNote, LeadStage, Role, useAuth, canManageActivityTabs, crmErrorMessage } from "@apex/sales-crm-shared";
import ActivityModal from "./ActivityModal";
import ActivityTabManager, { CustomTab } from "./ActivityTabManager";
import { STAGE_FORMS } from "../../shared/types/stage-forms";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

// WP-19: communication records are immutable (the server refuses edit and delete) and their details are structured,
// so they get a badge instead of the stage-details grid and no edit/delete controls. Only the three WP-19 types are
// "Logged only — not sent"; migrated source types keep their own label.
const LOGGED_COMMUNICATION_TYPES = ["Email Logged", "WhatsApp Logged", "Teams Logged"];
const SOURCE_COMMUNICATION_TYPES = ["Email Sent", "Email Failed", "WhatsApp Sent", "WhatsApp Opened", "WhatsApp Failed", "Teams Share", "Teams Failed"];
const isLoggedCommunication = (act: Activity) => LOGGED_COMMUNICATION_TYPES.includes(act.activityType);
const isCommunicationRecord = (act: Activity) => isLoggedCommunication(act) || SOURCE_COMMUNICATION_TYPES.includes(act.activityType);

interface ActivityTabProps {
  activities: Activity[];
  currentStage: LeadStage;
  /** Saves a new activity; rejects with the server's reason so this tab can show it. Absent when the person may not add activities. */
  onAddActivity?: (act: Activity) => void | Promise<void>;
  notes?: LeadNote[];
  /** Admin-only correction of an existing activity (leads.sensitive.edit); the server enforces it too. */
  onEditActivity?: (activityId: string, comment: string) => Promise<void>;
  onDeleteActivity?: (activityId: string) => Promise<void>;
}

export default function ActivityTab({ activities, currentStage, onAddActivity, notes, onEditActivity, onDeleteActivity }: ActivityTabProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const queryAction = searchParams.get("action");
  const { user } = useAuth();
  const userRole = (user?.role as Role | undefined) ?? Role.EMPLOYEE;
  const canManageTabs = canManageActivityTabs(userRole);

  const [isModalOpen, setModalOpen] = useState(queryAction === "add-activity" && Boolean(onAddActivity));
  const [submitError, setSubmitError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [rowError, setRowError] = useState("");
  const [prevQueryAction, setPrevQueryAction] = useState(queryAction);
  const [isManagerOpen, setManagerOpen] = useState(false);


  const [tabOrder, setTabOrder] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem(`salescrm_activity_tab_order:${user?.id ?? "anonymous"}`);
        if (stored) return JSON.parse(stored);
      } catch {}
    }
    return []; // Empty means default order: "all", then custom tabs
  });

  const [customTabs, setCustomTabs] = useState<CustomTab[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem(`salescrm_activity_tabs:${user?.id ?? "anonymous"}`);
        if (stored) return JSON.parse(stored);
      } catch (e) {
        console.error(e);
      }
    }
    return [];
  });

  const [defaultTabId, setDefaultTabId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem(`salescrm_default_activity_tab:${user?.id ?? "anonymous"}`) || "all";
    }
    return "all";
  });

  const [activeTabId, setActiveTabId] = useState<string>(defaultTabId);

  const handleSetTabs = (newTabs: CustomTab[]) => {
    setCustomTabs(newTabs);
    localStorage.setItem(`salescrm_activity_tabs:${user?.id ?? "anonymous"}`, JSON.stringify(newTabs));
  };


  const handleSetTabOrder = (newOrder: string[]) => {
    setTabOrder(newOrder);
    localStorage.setItem(`salescrm_activity_tab_order:${user?.id ?? "anonymous"}`, JSON.stringify(newOrder));
  };

  const handleSetDefault = (id: string) => {
    setDefaultTabId(id);
    setActiveTabId(id);
    localStorage.setItem(`salescrm_default_activity_tab:${user?.id ?? "anonymous"}`, id);
  };

  if (queryAction !== prevQueryAction) {
    setPrevQueryAction(queryAction);
    if (queryAction === "add-activity") {
      setModalOpen(true);
    }
  }

  const handleCloseModal = () => {
    setModalOpen(false);
    if (queryAction === "add-activity") {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("action");
      params.delete("tab");
      router.replace(`${pathname}?${params.toString()}`);
    }
  };

  const handleSaveModal = async (act: Activity) => {
    if (!onAddActivity) return;
    setSubmitError("");
    try {
      await onAddActivity(act);
      handleCloseModal();
    } catch (error) {
      setSubmitError(crmErrorMessage(error));
    }
  };

  const saveEdit = async (activityId: string) => {
    if (!onEditActivity || !editText.trim()) return;
    setRowError("");
    try {
      await onEditActivity(activityId, editText.trim());
      setEditingId(null);
    } catch (error) {
      setRowError(crmErrorMessage(error));
    }
  };

  const confirmDelete = async (activityId: string) => {
    if (!onDeleteActivity) return;
    setRowError("");
    try {
      await onDeleteActivity(activityId);
      setConfirmDeleteId(null);
    } catch (error) {
      setRowError(crmErrorMessage(error));
    }
  };

  // Filter activities based on active tab
  let visibleActivities = activities;
  if (activeTabId !== "all") {
    const tabDef = customTabs.find(t => t.id === activeTabId);
    if (tabDef) {
      visibleActivities = activities.filter(act => {
        const typeMatch = tabDef.activityTypes.length === 0 || tabDef.activityTypes.some(t => act.activityType.toLowerCase().includes(t.toLowerCase()));
        const stageMatch = tabDef.stages.length === 0 || tabDef.stages.some(s => act.stage.toLowerCase().includes(s.toLowerCase()));
        return typeMatch && stageMatch;
      });
    }
  }

  // Sort activities newest-first
  visibleActivities = [...visibleActivities].sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime());

  const formatGroupDate = (dateString: string) => {
    const d = new Date(dateString);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const formatted = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    if (d.toDateString() === today.toDateString()) return "Today, " + formatted;
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday, " + formatted;

    return formatted;
  };

  const groupedActivities = visibleActivities.reduce((acc, act) => {
    const groupKey = formatGroupDate(act.dateTime);
    const group = acc.find(g => g.date === groupKey);
    if (group) {
      group.items.push(act);
    } else {
      acc.push({ date: groupKey, items: [act] });
    }
    return acc;
  }, [] as { date: string, items: Activity[] }[]);

  return (
    <div>
      <div className={styles["lead-tab-header"]}>
        <h3 className={styles["lead-tab-title"]}>Lead activity history</h3>
        <div className={styles["lead-flex-row"]}>
          {canManageTabs && (
            <button className={`${ui["ui-btn"]} ui-btn-outline`} onClick={() => setManagerOpen(true)}>
              <Settings size={16} /> Manage Tabs
            </button>
          )}
          {onAddActivity && (
            <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setModalOpen(true)}>
              + Add Activity
            </button>
          )}
        </div>
      </div>

      {customTabs.length > 0 && (
        <div className={styles["lead-tab-custom-container"]}>
          {(() => {
            const allAvailable = ["all", ...customTabs.map(t => t.id)];
            let displayOrder = tabOrder.length > 0 ? [...tabOrder] : ["all", ...customTabs.map(t => t.id)];
            // ensure any newly added tabs that aren't in tabOrder are appended
            const missing = allAvailable.filter(id => !displayOrder.includes(id));
            displayOrder = [...displayOrder, ...missing];
            // remove deleted tabs
            displayOrder = displayOrder.filter(id => allAvailable.includes(id));

            return displayOrder.map(id => {
              if (id === "all") {
                return (
                  <button key="all" className={`${styles["lead-tab-custom"]} ${activeTabId === "all" ? "active" : ""}`} onClick={() => setActiveTabId("all")}>
                    All Activities
                  </button>
                );
              }
              const t = customTabs.find(tab => tab.id === id);
              if (!t) return null;
              return (
                <button key={t.id} className={`${styles["lead-tab-custom"]} ${activeTabId === t.id ? "active" : ""}`} onClick={() => setActiveTabId(t.id)}>
                  {t.name}
                </button>
              );
            });
          })()}
        </div>
      )}

      {isModalOpen && onAddActivity && (
        <ActivityModal
          onClose={() => { setSubmitError(""); handleCloseModal(); }}
          onSave={handleSaveModal}
          submitError={submitError}
          initialStage={currentStage}
        />
      )}

      {notes && notes.length > 0 && (
        <section aria-label="Notes" className={styles["lead-notes-list"]}>
          <h4 className={styles["lead-timeline-title"]}>Notes</h4>
          {notes.map((note) => (
            <div key={note.id} className={styles["lead-timeline-card"]}>
              <div className={styles["lead-timeline-message"]}>{note.body}</div>
              <div className={styles["lead-timeline-meta"]}>
                <div className={styles["lead-timeline-meta-item"]}>{new Date(note.createdAt).toLocaleString()}{note.createdBy ? ` · ${note.createdBy}` : ""}</div>
              </div>
            </div>
          ))}
        </section>
      )}

      {rowError && <div role="alert" className={styles["lead-field-error-text"]}>{rowError}</div>}

      {isManagerOpen && (
        <ActivityTabManager
          isOpen={isManagerOpen}
          onClose={() => setManagerOpen(false)}
          tabs={customTabs}
          setTabs={handleSetTabs}
          tabOrder={tabOrder}
          setTabOrder={handleSetTabOrder}
          defaultTabId={defaultTabId}
          setDefaultTabId={handleSetDefault}
          user={user}
        />
      )}

      {visibleActivities.length === 0 ? (
        <div className={ui["ui-empty-state"]}>
          No activities found for this tab.
        </div>
      ) : (
        <div className={styles["lead-timeline"]}>
          {groupedActivities.map(group => (
            <div key={group.date} className={styles["lead-timeline-group"]}>
              <div className={styles["lead-timeline-date"]}>{group.date}</div>
              <div className={styles["lead-timeline-items"]}>
                {group.items.map(act => (
                  <div key={act.id} className={styles["lead-timeline-item"]}>
                    <div className={styles["lead-timeline-marker"]}>
                      <CheckCircle size={14} />
                    </div>
                    <div className={styles["lead-timeline-content"]}>
                      <div className={styles["lead-timeline-card"]}>
                        <div className={styles["lead-timeline-card-header"]}>
                          <h4 className={styles["lead-timeline-title"]}>
                            {act.activityType}
                            {isLoggedCommunication(act) && <> <span className={`${ui["ui-badge"]} ${ui["ui-badge-warning"]}`}>Logged only — not sent</span></>}
                          </h4>
                          <span className={styles["lead-timeline-time"]}>
                            {new Date(act.dateTime).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>

                        {editingId === act.id ? (
                          <div className={styles["lead-timeline-message"]}>
                            <textarea aria-label="Activity comment" className={ui["ui-textarea"]} rows={3} value={editText} onChange={(e) => setEditText(e.target.value)} />
                            <div className={styles["lead-activity-row-actions"]}>
                              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={() => saveEdit(act.id)} disabled={!editText.trim()}>Save</button>
                              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => setEditingId(null)}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          (act.comment || act.message) && (
                            <div className={styles["lead-timeline-message"]}>
                              {act.comment || act.message}
                            </div>
                          )
                        )}
                        {(onEditActivity || onDeleteActivity) && editingId !== act.id && !isCommunicationRecord(act) && (
                          <div className={styles["lead-activity-row-actions"]}>
                            {onEditActivity && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]}`} onClick={() => { setEditingId(act.id); setEditText(act.comment || ""); setConfirmDeleteId(null); }}>Edit</button>}
                            {onDeleteActivity && (confirmDeleteId === act.id ? (
                              <>
                                <span className={styles["lead-field-error-text"]}>Delete this activity?</span>
                                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={() => confirmDelete(act.id)}>Delete</button>
                                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => setConfirmDeleteId(null)}>Keep</button>
                              </>
                            ) : (
                              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]}`} onClick={() => setConfirmDeleteId(act.id)}>Delete</button>
                            ))}
                          </div>
                        )}

                        {act.stageDetails && Object.keys(act.stageDetails).length > 0 && !isCommunicationRecord(act) && (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px', padding: '12px', background: 'var(--color-bg-elevated)', borderRadius: 'var(--radius-md)', margin: '8px 0', border: '1px solid var(--color-border)' }}>
                            {Object.entries(act.stageDetails).map(([key, value]) => {
                              if (!value) return null;
                              const stageConfig = STAGE_FORMS[act.stage as LeadStage | "Custom"];
                              const fieldConfig = stageConfig?.fields.find(f => f.key === key);
                              const label = fieldConfig ? fieldConfig.label : key;
                              return (
                                <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', fontWeight: 500 }}>{label}</span>
                                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)' }}>{value}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className={styles["lead-timeline-meta"]}>
                          {act.previousStage && act.previousStage !== act.stage ? (
                            <div className={styles["lead-timeline-stage-change"]}>
                              <span className={`${ui["ui-badge"]} ui-badge-neutral`}>{act.previousStage}</span>
                              <ArrowRight size={12} className="ui-text-muted" />
                              <span className={`${ui["ui-badge"]} ${ui["ui-badge-primary"]}`}>{act.stage}</span>
                            </div>
                          ) : (
                            <div className={styles["lead-timeline-meta-item"]}>
                              <span className="ui-text-muted">Stage:</span> {act.stage}
                            </div>
                          )}
                          <div className={styles["lead-timeline-meta-item"]}>
                            <span className="ui-text-muted">By:</span> {act.createdBy}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
