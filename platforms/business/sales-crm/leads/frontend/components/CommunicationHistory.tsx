"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { SALES_CRM_COMMUNICATIONS_CHANGED_EVENT, salesCrmCommunicationsApi, type SalesCrmCommunicationRecord } from "@apex/sales-crm-shared/api";
import styles from "./MessageComposer.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

// WP-19 communication history for one lead (R6 list with keyset "Load more", R7 detail). The server decides what each
// viewer may see: a redacted record shows "Details hidden" and nothing is reconstructed here. Communication records are
// immutable, so there is no edit or delete control.

const CHANNEL_LABEL: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", teams: "Teams" };
const PAGE = 20;

function templateText(record: SalesCrmCommunicationRecord): string {
  if (!record.template.id) return "Manual message";
  if (!record.template.available) return "Template no longer available";
  return `Template revision ${record.template.revision}${record.template.edited ? " (edited)" : ""}`;
}

interface Props {
  leadId: string;
  /** Changing this reloads the first page (e.g. after a message is logged). */
  refreshKey?: number;
}

export default function CommunicationHistory({ leadId, refreshKey = 0 }: Props) {
  const [items, setItems] = useState<SalesCrmCommunicationRecord[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SalesCrmCommunicationRecord | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const controllers = useRef(new Set<AbortController>());

  useEffect(() => () => { controllers.current.forEach((c) => c.abort()); controllers.current.clear(); }, []);

  /** Fetches one page; every state update happens after the response (or failure) arrives. */
  const load = useCallback((from: string | null) => {
    const controller = new AbortController();
    controllers.current.add(controller);
    // Started inside the promise chain, so even a synchronous failure is handled below.
    return Promise.resolve()
      .then(() => salesCrmCommunicationsApi.history(leadId, { limit: PAGE, ...(from ? { cursor: from } : {}) }, controller.signal))
      .then((page) => {
        // Keyed by id, so a page that overlaps a refresh never shows the same record twice.
        setItems((current) => {
          const base = from ? current : [];
          const seen = new Set(base.map((r) => r.id));
          return [...base, ...page.items.filter((r) => !seen.has(r.id))];
        });
        setCursor(page.nextCursor);
        setError(null);
        // A fresh first page closes any open detail.
        if (!from) { setOpenId(null); setDetail(null); }
      })
      .catch((e) => {
        const err = classifyCrmError(e);
        if (err.kind !== "cancelled") setError(err.message);
      })
      .finally(() => {
        controllers.current.delete(controller);
        setLoading(false);
      });
  }, [leadId]);

  useEffect(() => { void load(null); }, [load, refreshKey]);
  // Realtime (WP-20 S5): history is component state, so the workspace tells it, with no detail, that a message may have
  // been logged; it re-reads the first page of this lead through the same authorized call.
  useEffect(() => {
    const onChanged = () => { void load(null); };
    window.addEventListener(SALES_CRM_COMMUNICATIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(SALES_CRM_COMMUNICATIONS_CHANGED_EVENT, onChanged);
  }, [load]);

  const loadMore = () => {
    if (!cursor) return;
    setLoading(true);
    void load(cursor);
  };

  const toggleDetail = async (id: string) => {
    if (openId === id) { setOpenId(null); setDetail(null); return; }
    setOpenId(id);
    setDetail(null);
    setDetailError(null);
    const controller = new AbortController();
    controllers.current.add(controller);
    try {
      const { record } = await salesCrmCommunicationsApi.detail(leadId, id, controller.signal);
      setDetail(record);
    } catch (e) {
      const err = classifyCrmError(e);
      if (err.kind !== "cancelled") setDetailError(err.message);
    } finally {
      controllers.current.delete(controller);
    }
  };

  return (
    <section className={styles.history} aria-label="Communication history" aria-live="polite" aria-busy={loading || undefined}>
      {error && <p className={styles.error}>Messages could not be loaded: {error}</p>}
      {!loading && !error && items.length === 0 && <p className={styles.muted}>No messages logged on this lead yet.</p>}
      {items.map((record) => (
        <article key={record.id} className={styles.historyItem}>
          <div className={styles.historyHead}>
            <strong>{CHANNEL_LABEL[record.channel ?? ""] ?? "Message"}</strong>
            <span className={`${ui["ui-badge"]} ${ui["ui-badge-warning"]}`}>{record.statusLabel}</span>
          </div>
          <span className={styles.muted}>
            {record.actor.name ?? "Unknown"} · <time dateTime={record.loggedAt}>{new Date(record.loggedAt).toLocaleString()}</time> · {templateText(record)}
          </span>
          {record.redacted ? (
            <span className={styles.muted}>Details hidden</span>
          ) : (
            <>
              {record.subject && <span className={styles.historyBody}><strong>{record.subject}</strong></span>}
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${ui["ui-btn-sm"]}`} aria-expanded={openId === record.id} onClick={() => void toggleDetail(record.id)}>
                {openId === record.id ? "Hide message" : "View message"}
              </button>
              {openId === record.id && (
                detailError ? <p className={styles.error} role="alert">{detailError}</p>
                : !detail ? <span className={styles.muted} role="status">Loading…</span>
                : detail.redacted ? <span className={styles.muted}>Details hidden</span>
                : (
                  <div className={styles.preview}>
                    {detail.destination.masked && <p className={styles.muted}>To {detail.destination.masked}</p>}
                    {detail.recipients?.length ? <p className={styles.muted}>{detail.recipients.length} internal recipient{detail.recipients.length === 1 ? "" : "s"}</p> : null}
                    {detail.body}
                  </div>
                )
              )}
            </>
          )}
        </article>
      ))}
      {loading && <p className={styles.muted}>Loading messages…</p>}
      {cursor && !loading && (
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={loadMore}>Load more</button>
      )}
    </section>
  );
}
