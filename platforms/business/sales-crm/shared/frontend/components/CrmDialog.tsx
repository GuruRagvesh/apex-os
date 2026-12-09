"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import styles from "../styles/crm-dialog.module.css";
import ui from "../styles/primitives.module.css";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * How the dialog may be dismissed (spec: Pop-ups).
 *  - info:    a press outside the dialog, Escape or × closes it (it holds nothing to lose).
 *  - form:    only × or Cancel close it; Escape and outside presses do nothing, so typed input is never thrown away by accident.
 *  - confirm: Escape is the safe Cancel; a press outside does nothing.
 */
export type CrmDialogKind = "info" | "form" | "confirm";

interface CrmDialogProps {
  /** Used for aria-labelledby; must be unique on the page. */
  id: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** While a save is running: Escape and the close button are ignored so the request is never abandoned half-way. */
  busy?: boolean;
  /** If the person loses this Sales CRM function while the dialog is open (mid-session revocation), it closes itself. */
  requiredAction?: string;
  /** How it may be dismissed; see CrmDialogKind. Default "form". */
  kind?: CrmDialogKind;
  /** Extra class for the dialog frame (e.g. a narrower width). */
  className?: string;
  children: ReactNode;
  footer: ReactNode;
}

/**
 * The accessible shell every Sales CRM dialog uses (Leads follow-ups and ownership, Clients, Trainers): role="dialog"
 * + aria-modal, focus moves in on open, Tab stays inside, and focus returns to the control that opened it. Escape and outside
 * presses follow the dialog's kind (see CrmDialogKind); nothing closes it while a save is running. Below 640 px the dialog fills the screen (see `.crm-dialog` in crm-dialog.module.css).
 */
export default function CrmDialog({ id, title, subtitle, onClose, busy = false, requiredAction, kind = "form", className, children, footer }: CrmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = `${id}-title`;
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const stillAllowed = !requiredAction || actions.includes(requiredAction);

  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const first = dialog?.querySelector<HTMLElement>("[data-autofocus]") ?? dialog?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? dialog)?.focus();
    return () => {
      const back = opener.current;
      if (back && document.contains(back)) back.focus();
    };
  }, []);

  useEffect(() => {
    if (!stillAllowed) onClose();
  }, [stillAllowed, onClose]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      // A form keeps its input: only × or Cancel close it.
      if (!busy && kind !== "form") onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const nodes = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (nodes.length === 0) { event.preventDefault(); return; }
    const firstNode = nodes[0];
    const lastNode = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === firstNode) { event.preventDefault(); lastNode.focus(); }
    else if (!event.shiftKey && document.activeElement === lastNode) { event.preventDefault(); firstNode.focus(); }
  };

  return (
    <div
      className={ui["ui-modal-overlay"]}
      data-dialog-kind={kind}
      // A press on the scrim never pulls focus out of the dialog (so Escape keeps working); only an information dialog closes on it.
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (kind === "info" && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy || undefined}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={[ui["ui-modal"], styles["crm-dialog"], className].filter(Boolean).join(" ")}
      >
        <div className={ui["ui-modal-header"]}>
          <div>
            <h3 id={titleId} className={ui["ui-modal-title"]}>{title}</h3>
            {subtitle && <p className={styles["crm-dialog-subtitle"]}>{subtitle}</p>}
          </div>
          <button type="button" className={`${ui["ui-modal-close"]} ${styles["crm-dialog-close"]}`} aria-label="Close dialog" onClick={() => { if (!busy) onClose(); }} disabled={busy}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className={ui["ui-modal-body"]}>{children}</div>
        <div className={ui["ui-modal-footer"]}>{footer}</div>
      </div>
    </div>
  );
}
