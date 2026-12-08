"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { Lead, LeadStage, ColumnConfig, useAuth, classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { GripVertical, MoreVertical, Mail, Phone, PhoneCall, PlusCircle, UserCog, MessageSquare, Archive } from "lucide-react";
import CallActionModal, { CallData } from "./CallActionModal";
import MessageComposer from "./MessageComposer";
import ArchiveLeadDialog from "./ArchiveLeadDialog";
import { buildCallLogBody } from "../api/lead-actions";
import { moveByKey } from "../api/reorder";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import ProtectedValue from "./ProtectedValue";

interface LeadListProps {
  leads: Lead[];
  columns: ColumnConfig[];
  onSelectLead: (leadId: string) => void;
  /** After a change to one lead. `serverRow` is the server's list row for it when the mutation returned one. */
  onUpdateLead: (lead: Lead, serverRow?: unknown) => void;
  canBulkManage: boolean;
  selectedIds: string[];
  onToggleSelect: (leadId: string) => void;
  onToggleSelectAll: () => void;
  onQuickAddActivity: (leadId: string) => void;
  /** People a lead can be handed to (WP-10a); empty when the signed-in person may not reassign. */
  assignableUsers?: { id: string; name: string }[];
  /**
   * Archives one lead through the page's single archive mutation (the same one the lead page uses). The row menu offers
   * "Archive Lead" only when the person has leads.delete and this is supplied; the server decides again.
   */
  onArchiveLead?: (leadId: string) => void | Promise<void>;
  /** Saves a new column order after a header is dragged onto another (the same preference Leads Settings saves). */
  onReorderColumns?: (columns: ColumnConfig[]) => void;
}

/**
 * Where the row menu is drawn. The CRM's spacing and colour tokens (--space-*, --color-*) and its light/dark theme live on the
 * .salesCrmRoot wrapper, so a menu portaled to <body> sits outside them: its padding collapses to 0 and its surface goes
 * transparent. It is portaled into the CRM root instead (position: fixed keeps it out of the table's overflow). Without a
 * CRM root (an isolated render) it falls back to <body>.
 */
function popoverRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-salescrm-theme]") ?? document.body;
}

export default function LeadList({
  leads,
  columns,
  onSelectLead,
  onUpdateLead,
  canBulkManage,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onQuickAddActivity,
  assignableUsers,
  onArchiveLead,
  onReorderColumns,
}: LeadListProps) {
  const { user } = useAuth();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const ownerChoices = assignableUsers ?? [];
  const [callLead, setCallLead] = useState<Lead | null>(null);
  const [messageLead, setMessageLead] = useState<Lead | null>(null);
  const [archiveLead, setArchiveLead] = useState<Lead | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [ownerChangeId, setOwnerChangeId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number; bottom: number; width: number; height: number } | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const ownerRef = useRef<HTMLDivElement>(null);

  const getStageColor = (stage: LeadStage) => {
    switch (stage) {
      case "Created":
      case "Cold":
      case "Level 0":
      case "Level 0(A)":
        return ui["ui-badge-warning"];
      case "Level 1":
      case "Level 1(A)":
      case "Level 2":
      case "Level 3":
        return ui["ui-badge-info"];
      case "Level 4":
      case "Level 4(A)":
      case "Level 5":
      case "Level 6":
        return ui["ui-badge-success"];
      case "Closed":
      case "Invalid":
      case "Hold":
        return "ui-badge-error";
      default:
        return "ui-badge-secondary";
    }
  };

  const isAllSelected = leads.length > 0 && selectedIds.length === leads.length;
  const visibleColumns = columns.filter((c) => c.visible);
  // Dragging a header onto another moves that column there. Leads Settings offers the same move with buttons (keyboard).
  const draggedColumn = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const endColumnDrag = () => { draggedColumn.current = null; setDropTarget(null); };
  const dropColumnOn = (targetId: string) => {
    const fromId = draggedColumn.current;
    endColumnDrag();
    if (!fromId || !onReorderColumns) return;
    const next = moveByKey(columns, (c) => c.id, fromId, targetId);
    if (next !== columns) onReorderColumns(next);
  };

  // What the server says the person may do with this lead (lead.access); the server checks again on every request.
  const canWriteLead = (lead: Lead) => Boolean(lead.access?.canEdit);
  const canSeeContact = (lead: Lead) => Boolean(lead.access?.canViewContact);
  // Archiving is administrator-only on the server (leads.delete); the menu item is a convenience, not the check.
  const canArchive = actions.includes("leads.delete") && Boolean(onArchiveLead);
  const canChangeOwner = (lead: Lead) => actions.includes("leads.reassign") && canWriteLead(lead) && !lead.access?.isFormerOwner && ownerChoices.length > 0;

  const closeAll = useCallback(() => {
    setOpenMenuId(null);
    setOwnerChangeId(null);
    setMenuPos(null);
  }, []);

  // Close menus on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ownerChangeId) {
        if (ownerRef.current && !ownerRef.current.contains(t)) {
          closeAll();
        }
      } else if (openMenuId) {
        if (menuRef.current && !menuRef.current.contains(t)) {
          closeAll();
        }
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [closeAll, ownerChangeId, openMenuId]);

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const openFor = openMenuId;
      closeAll();
      if (openFor) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-lead-actions="${CSS.escape(openFor)}"]`)?.focus());
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [closeAll, openMenuId]);

  // Close on scroll or resize
  useEffect(() => {
    const handler = (e: Event) => {
      const t = e.target as Node;
      if (menuRef.current && menuRef.current.contains(t)) return;
      if (ownerRef.current && ownerRef.current.contains(t)) return;
      closeAll();
    };
    window.addEventListener("scroll", handler, true);
    window.addEventListener("resize", closeAll);
    return () => {
      window.removeEventListener("scroll", handler, true);
      window.removeEventListener("resize", closeAll);
    };
  }, [closeAll]);

  // Position portal popovers before paint so the menu never flashes in-table.
  useLayoutEffect(() => {
    if (openMenuId && menuPos) {
      const el = ownerChangeId ? ownerRef.current : menuRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const spaceBelow = window.innerHeight - menuPos.bottom;
        const spaceAbove = menuPos.top;

        let topPx = 0;
        if (spaceBelow >= rect.height || spaceBelow > spaceAbove) {
          topPx = menuPos.bottom + 4;
        } else {
          topPx = menuPos.top - rect.height - 4;
        }

        const maxTop = Math.max(4, window.innerHeight - rect.height - 4);
        const boundedTop = Math.min(Math.max(4, topPx), maxTop);
        // Anchor to the right of the trigger button, but don't clip viewport edges.
        const leftPx = Math.max(4, menuPos.right - rect.width);
        const maxLeft = Math.max(4, window.innerWidth - rect.width - 4);
        const boundedLeft = Math.min(leftPx, maxLeft);

        el.style.top = `${boundedTop}px`;
        el.style.left = `${boundedLeft}px`;
        el.style.opacity = "1";
        // Keyboard users land on the first available action.
        el.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
      }
    }
  }, [openMenuId, menuPos, ownerChangeId]);

  /** Arrow keys, Home and End move between the menu's enabled actions; Tab leaves the menu (it closes on outside focus). */
  const handleMenuKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled)"));
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % items.length;
    else if (event.key === "ArrowUp") next = at <= 0 ? items.length - 1 : at - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    if (next < 0) return;
    event.preventDefault();
    items[next].focus();
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const handleToggleMenu = (e: React.MouseEvent, leadId: string) => {
    e.stopPropagation();
    if (openMenuId === leadId) {
      closeAll();
      return;
    }
    const target = e.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();

    setMenuPos({
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height
    });
    setOpenMenuId(leadId);
    setOwnerChangeId(null);

  };

  const handleEmail = (lead: Lead) => {
    const subject = encodeURIComponent(
      `SalesCRM follow-up - ${lead.company}`
    );
    const body = encodeURIComponent(
      [
        `Company: ${lead.company}`,
        `POC: ${lead.poc}`,
        `From / Logged in user: ${user?.name || "Unknown"} (${user?.email || ""})`,
      ].join("\n")
    );
    const mailto = `mailto:${lead.email || ""}?subject=${subject}&body=${body}`;


    const anchor = document.createElement("a");
    anchor.href = mailto;
    anchor.click();
    closeAll();
  };

  const handleCall = (lead: Lead) => {
    if (!lead.phone) {
      showToast("No phone number available for this lead.");
      closeAll();
      return;
    }


    const anchor = document.createElement("a");
    anchor.href = `tel:${lead.phone}`;
    anchor.click();
    closeAll();
  };

  const handleAddActivity = (lead: Lead) => {
    closeAll();
    onQuickAddActivity(lead.id);
  };

  const handleChangeOwner = async (lead: Lead, newOwnerId: string) => {
    const newOwner = ownerChoices.find((u) => u.id === newOwnerId);
    let updated: unknown;
    try {
      updated = await salesCrmLeadsApi.reassignOwner(lead.id, newOwnerId);
    } catch (err) {
      showToast(classifyCrmError(err).message);
      closeAll();
      onUpdateLead(lead); // the owner list or the lead may have changed meanwhile
      return;
    }
    onUpdateLead({ ...lead, leadOwner: newOwnerId }, updated); // the canonical row, redacted for this viewer by the server
    showToast(`Owner changed to ${newOwner?.name || "the selected person"}`);
    closeAll();
  };

  const handleLogCall = async (call: CallData, idempotencyKey: string) => {
    if (!callLead) return;
    await salesCrmLeadsApi.logCall(callLead.id, buildCallLogBody(call), idempotencyKey);
    onUpdateLead(callLead);
  };

  const getOwnerDisplay = (lead: Lead) => {
    const name = lead.leadOwnerName || ownerChoices.find((u) => u.id === lead.leadOwner)?.name || lead.leadOwner;
    return <span className={styles["lead-font-medium"]}>{name || "-"}</span>;
  };

  const renderCellContent = (lead: Lead, col: ColumnConfig) => {
    const canViewContacts = canSeeContact(lead);

    if (col.isCustom) {
      return lead.customFields && lead.customFields[col.id]
        ? lead.customFields[col.id]
        : "-";
    }

    switch (col.id) {
      case "leadOwner":
        return getOwnerDisplay(lead);
      case "company":
        return (
          <>
            {lead.company}
            {lead.tags && lead.tags.length > 0 && (
              <div className={styles["lead-tag-container"]}>
                {lead.tags.map((t) => (
                  <span
                    key={t}
                    className={`${ui["ui-badge"]} ui-badge-secondary ${styles["lead-tag"]} ${styles["lead-text-xs"]}`}
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}
          </>
        );
      case "poc":
        return (
          <>
            <span className={styles["lead-text-medium"]}>
              {lead.poc || "-"}
            </span>
            <div className={`${styles["lead-text-muted"]} ${styles["lead-text-sm"]}`}>
              {canViewContacts ? lead.designation : <ProtectedValue />}
            </div>
          </>
        );
      case "contact":
        return (
          <>
            <div className={styles["lead-text-primary"]}>
              {canViewContacts ? lead.email : <ProtectedValue />}
            </div>
            <div className={styles["lead-text-primary"]}>
              {canViewContacts ? lead.phone : <ProtectedValue />}
            </div>
          </>
        );
      case "stage":
        return (
          <span className={`${ui["ui-badge"]} ${getStageColor(lead.leadStage)}`}>
            {lead.leadStage}
          </span>
        );
      case "score":
        return lead.leadScore || "-";
      case "activity": {
        if (lead.activities && lead.activities.length > 0) {
          const latest = lead.activities.reduce((a, b) =>
            new Date(a.dateTime).getTime() > new Date(b.dateTime).getTime()
              ? a
              : b
          );
          return new Date(latest.dateTime).toLocaleString();
        }
        return lead.lastActivityDate
          ? new Date(lead.lastActivityDate).toLocaleDateString()
          : "-";
      }
      case "action": {
        return (
          <button
            className={`${ui["ui-btn"]} ui-btn-icon ${ui["ui-btn-sm"]} lead-action-trigger`}
            onClick={(e) => handleToggleMenu(e, lead.id)}
            data-lead-actions={lead.id}
            title="Actions"
          >
            <MoreVertical size={16} />
          </button>
        );
      }
      default:
        return (
          (lead as unknown as Record<string, string>)[col.id] || "-"
        );
    }
  };

  const renderActionMenu = () => {
    if (!openMenuId) return null;
    const lead = leads.find(l => l.id === openMenuId);
    if (!lead) return null;

    const hasContact = canSeeContact(lead);
    const canWrite = canWriteLead(lead);
    // The server derives this narrow capability for the individual lead. Do not require the
    // broad leads.activity.create entitlement here: that action also governs unrelated owner-only
    // communication operations, while canAddActivity permits only an ordinary activity.
    const canAddActivity = Boolean(lead.access?.canAddActivity);
    const canLogCall = canAddActivity && hasContact && Boolean(lead.phone);
    const ownerAllowed = canChangeOwner(lead);
    const isOwnerOpen = ownerChangeId === lead.id;

    if (isOwnerOpen) {
      return createPortal(
        <div className={`${styles["lead-action-popover"]} ${styles["lead-owner-picker"]}`} ref={ownerRef}>
          <div className={styles["lead-owner-picker-title"]}>Assign Owner</div>
          {ownerChoices.map((u) => (
            <button
              key={u.id}
              className={`${styles["lead-action-item"]} ${u.id === lead.leadOwner ? styles["lead-action-item--active"] : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                if (u.id !== lead.leadOwner) {
                  handleChangeOwner(lead, u.id);
                }
              }}
              disabled={u.id === lead.leadOwner}
              title={u.id === lead.leadOwner ? "Current owner" : `Assign to ${u.name}`}
            >
              <span>{u.name}</span>
            </button>
          ))}
        </div>,
        popoverRoot()
      );
    }

    return createPortal(
      <div className={styles["lead-action-popover"]} ref={menuRef} role="group" aria-label="Lead actions" onKeyDown={handleMenuKeys}>
        {/* Why Email and Call are unavailable, as visible text (a title alone is not shown to touch or keyboard users). */}
        {!hasContact && <p id={`lead-${lead.id}-contact-hidden`} className={styles["lead-action-reason"]}>Contact details are hidden for you</p>}
        <button
          className={styles["lead-action-item"]}
          disabled={!hasContact}
          aria-describedby={hasContact ? undefined : `lead-${lead.id}-contact-hidden`}
          onClick={(e) => {
            e.stopPropagation();
            if (hasContact) handleEmail(lead);
          }}
          title={hasContact ? "Send Email" : "Contact details are hidden for you"}
        >
          <Mail size={14} />
          <span>Email</span>
        </button>
        <button
          className={styles["lead-action-item"]}
          disabled={!hasContact}
          aria-describedby={hasContact ? undefined : `lead-${lead.id}-contact-hidden`}
          onClick={(e) => {
            e.stopPropagation();
            if (hasContact) handleCall(lead);
          }}
          title={hasContact ? "Call Lead" : "Contact details are hidden for you"}
        >
          <Phone size={14} />
          <span>Call</span>
        </button>
        <button
          className={styles["lead-action-item"]}
          disabled={!canAddActivity}
          onClick={(e) => {
            e.stopPropagation();
            if (canAddActivity) handleAddActivity(lead);
          }}
          title={canAddActivity ? "Add Activity" : "You cannot add activities to this lead"}
        >
          <PlusCircle size={14} />
          <span>Add Activity</span>
        </button>
        {actions.includes("leads.activity.create") && (
          <button
            className={styles["lead-action-item"]}
            disabled={!canWrite}
            onClick={(e) => {
              e.stopPropagation();
              if (!canWrite) return;
              setMessageLead(lead);
              closeAll();
            }}
            title={canWrite ? "Log a message (not sent)" : "Only the lead owner or an admin can log a message"}
          >
            <MessageSquare size={14} />
            <span>Message</span>
          </button>
        )}
        {canLogCall && (
          <button
            className={styles["lead-action-item"]}
            onClick={(e) => {
              e.stopPropagation();
              setCallLead(lead);
              closeAll();
            }}
            title="Log a call"
          >
            <PhoneCall size={14} />
            <span>Log Call</span>
          </button>
        )}
        <button
          className={styles["lead-action-item"]}
          disabled={!ownerAllowed}
          onClick={(e) => {
            e.stopPropagation();
            if (ownerAllowed) {
              setOwnerChangeId(lead.id);
            }
          }}
          title={ownerAllowed ? "Change Owner" : "You cannot change the owner of this lead"}
        >
          <UserCog size={14} />
          <span>Change Owner</span>
        </button>
        {canArchive && canWrite && (
          <>
            <div className={styles["lead-action-separator"]} role="separator" />
            <button
              className={`${styles["lead-action-item"]} ${styles["lead-action-item--danger"]}`}
              onClick={(e) => {
                e.stopPropagation();
                setArchiveLead(lead);
                closeAll();
              }}
              title="Archive this lead (it leaves the active lists; restoring is not currently available)"
            >
              <Archive size={14} />
              <span>Archive Lead</span>
            </button>
          </>
        )}
      </div>,
      popoverRoot()
    );
  };

  return (
    <div className={`${styles["lead-table-container"]} ${ui["ui-card"]} ${styles["lead-overflow-x"]}`}>
      {toast && (
        <div className={styles["lead-inline-toast"]}>{toast}</div>
      )}
      <table className={`${ui["ui-table"]} ${styles["lead-table"]}`}>
        <thead>
          <tr>
            {canBulkManage && (
              <th className={`${styles["lead-w-40"]} ${styles["lead-text-center"]}`}>
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  onChange={onToggleSelectAll}
                  title="Select all"
                />
              </th>
            )}
            {visibleColumns.map((col) => (
              <th
                key={col.id}
                className={`${styles[`lead-col-${col.id}`] ?? ""} ${col.id === "action" ? styles["lead-actions-col"] : ""} ${onReorderColumns ? styles["lead-col-draggable"] : ""} ${dropTarget === col.id ? styles["lead-col-drop-target"] : ""}`}
                data-column-id={col.id}
                draggable={Boolean(onReorderColumns)}
                title={onReorderColumns ? "Drag to move this column" : undefined}
                onDragStart={onReorderColumns ? (e) => {
                  draggedColumn.current = col.id;
                  try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", col.id); } catch { /* some browsers refuse setData here */ }
                } : undefined}
                onDragOver={onReorderColumns ? (e) => {
                  if (!draggedColumn.current) return;
                  e.preventDefault();
                  if (dropTarget !== col.id) setDropTarget(col.id);
                } : undefined}
                onDragLeave={onReorderColumns ? () => { if (dropTarget === col.id) setDropTarget(null); } : undefined}
                onDrop={onReorderColumns ? (e) => { e.preventDefault(); dropColumnOn(col.id); } : undefined}
                onDragEnd={onReorderColumns ? endColumnDrag : undefined}
              >
                {onReorderColumns && <GripVertical size={12} aria-hidden="true" className={styles["lead-col-grip"]} />}
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {leads.length === 0 ? (
            <tr>
              <td
                colSpan={
                  visibleColumns.length + (canBulkManage ? 1 : 0)
                }
                className={`${styles["lead-table-empty"]} ${styles["lead-text-center"]}`}
              >
                No leads found matching the criteria.
              </td>
            </tr>
          ) : (
            leads.map((lead) => {
              const isSelected = selectedIds.includes(lead.id);

              return (
                <tr
                  key={lead.id}
                  className={`${styles["lead-table-row"]} ${isSelected ? "selected" : ""}`}
                >
                  {canBulkManage && (
                    <td
                      className={styles["lead-text-center"]}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(lead.id)}
                        title={`Select ${lead.company}`}
                      />
                    </td>
                  )}
                  {visibleColumns.map((col) => (
                    <td
                      key={col.id}
                      className={`${styles[`lead-col-${col.id}`] ?? ""} ${col.id === "action" ? styles["lead-actions-col"] : ""} ${["company", "poc"].includes(col.id) ? styles["wrap-cell"] : ""}`}
                      onClick={
                        col.id === "action"
                          ? (e) => e.stopPropagation()
                          : () => onSelectLead(lead.id)
                      }
                    >
                      {renderCellContent(lead, col)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>

      {renderActionMenu()}
      {archiveLead && onArchiveLead && (
        <ArchiveLeadDialog
          company={archiveLead.company}
          onCancel={() => setArchiveLead(null)}
          onConfirm={async () => {
            const id = archiveLead.id;
            await onArchiveLead(id);
            setArchiveLead(null);
          }}
        />
      )}
      {callLead && (
        <CallActionModal isOpen onClose={() => setCallLead(null)} lead={callLead} onLogCall={handleLogCall} onStartCall={(phone) => { window.location.href = `tel:${phone}`; }} />
      )}
      {messageLead && (
        <MessageComposer
          leadId={messageLead.id}
          leadName={messageLead.company}
          onClose={() => {
            const id = messageLead.id;
            setMessageLead(null);
            // The menu item that opened the composer is gone; focus returns to that row's Actions button.
            requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-lead-actions="${CSS.escape(id)}"]`)?.focus());
          }}
        />
      )}
    </div>
  );
}
