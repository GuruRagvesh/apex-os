"use client";

import { lazy, Suspense, useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { LoadingSkeleton } from "@apex/sales-crm-shared";
import styles from "../styles/sales-analytics.module.css";

// The Requirements component's own requirement view (details, trainers, documents, notes and every action it allows), loaded only when a
// requirement is opened from the board. It reads the record and its `access` answers from the server, so permissions are exactly the page's.
const RequirementDetail = lazy(() => import("@apex/sales-crm-requirements").then((module) => ({ default: module.RequirementDetail })));

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A side drawer over the Dashboard that shows one requirement with the existing requirement view, so the person acts on it without leaving
 * the Dashboard (no navigation, the address does not change). role="dialog" + aria-modal; focus moves in, Tab stays inside, Escape or the
 * close button closes it and focus returns to the row that opened it. The requirement's own dialogs (edit, note, upload…) open above it.
 *
 * An information pop-up (the spec's "info" kind): a press outside, Escape or × closes it. It is drawn inside the CRM root (like the Leads
 * row menu), not on <body>: the CRM's tokens and its Night Blue / Green theme live on that root, and outside it the drawer had no surface.
 */
/** The CRM root (it carries data-salescrm-theme and every CRM token); <body> only in an isolated render without one. */
export function drawerRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-salescrm-theme]") ?? document.body;
}

export default function RequirementDrawer({ requirementId, summary, onClose }: { requirementId: string; summary: string; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A dialog opened from inside the requirement handles its own keys (it stops Escape) and traps Tab itself.
    if ((event.target as HTMLElement).closest?.('[role="dialog"]') !== panel.current) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const nodes = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (nodes.length === 0) { event.preventDefault(); return; }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={styles.drawerOverlay} data-dialog-kind="info" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="dashboard-requirement-title" tabIndex={-1} className={styles.drawer} onKeyDown={onKeyDown}>
        <div className={styles.drawerHead}>
          <div>
            <h2 id="dashboard-requirement-title" className={styles.drawerTitle}>Requirement</h2>
            <p className={styles.cardNote}>{summary}</p>
          </div>
          <button type="button" className={styles.drawerClose} onClick={onClose} aria-label="Close requirement">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.drawerBody}>
          <Suspense fallback={<LoadingSkeleton rows={6} label="Loading requirement" />}>
            <RequirementDetail requirementId={requirementId} embedded />
          </Suspense>
        </div>
      </div>
    </div>,
    drawerRoot(),
  );
}
