"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Share2 } from "lucide-react";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmReportSharesApi, type LeadReportSlug } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import styles from "../../styles/lead-reports.module.css";

type Days = 1 | 7 | 30;
const DAYS: Array<[Days, string]> = [[1, "1 day"], [7, "7 days"], [30, "30 days"]];

export const sharedReportUrl = (token: string, origin = typeof window === "undefined" ? "" : window.location.origin) => `${origin}/shared/report/${token}`;

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A small .html file that opens the live shared report (its filters and Build Report work there), for sending as an attachment. */
export function sharedReportHtml(title: string, url: string, expiresAt: string): string {
  const t = escapeHtml(title); const u = escapeHtml(url);
  const until = new Date(expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t}</title><meta http-equiv="refresh" content="0;url=${u}"><style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#ECFDF5;color:#062C22}main{max-width:520px;padding:32px;background:#fff;border-radius:16px;box-shadow:0 10px 30px rgba(3,31,22,.12)}a{display:inline-block;margin-top:12px;padding:10px 16px;border-radius:10px;background:#047857;color:#fff;text-decoration:none;font-weight:600}small{display:block;margin-top:14px;color:#4B5563}</style></head><body><main><h1>${t}</h1><p>Opening the live Sales CRM report. Filters and Build Report work there.</p><a href="${u}">Open the report</a><small>This link works until ${escapeHtml(until)}.</small></main></body></html>`;
}

function save(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/html;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Share on a lead report (owner, 22 Dec 2026): makes a link anyone can open without signing in. The page shows this report with
 * its filters and Build Report, answered as the sharer sees it. The link can also be saved as an .html file. Links expire (1, 7 or
 * 30 days) and can be turned off here.
 */
export default function ShareReportButton({ slug, title, userId }: { slug: LeadReportSlug; title: string; userId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.secondary} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Share2 size={14} aria-hidden="true" style={{ marginRight: 6, verticalAlign: "-2px" }} />Share report
      </button>
      {open && <ShareReportDialog slug={slug} title={title} userId={userId} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * The Share box. From a report page it shares that report; from Sales Reports (Settings, Share Reports) it first asks which report,
 * from `choices`.
 */
export function ShareReportDialog({ slug: initialSlug, title: initialTitle, userId, onClose, choices }: { slug: LeadReportSlug; title: string; userId: string; onClose: () => void; choices?: Array<{ slug: LeadReportSlug; title: string }> }) {
  const [picked, setPicked] = useState<{ slug: LeadReportSlug; title: string }>({ slug: initialSlug, title: initialTitle });
  const { slug, title } = picked;
  const client = useQueryClient();
  const key = ["sales-crm", "lead-reports", userId, slug, "shares"];
  const [days, setDays] = useState<Days>(7);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const existing = useQuery({ queryKey: key, retry: false, queryFn: ({ signal }) => salesCrmReportSharesApi.mine(slug, signal) });
  const until = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

  const create = async () => {
    setBusy(true); setError(""); setCopied(false);
    try {
      const made = await salesCrmReportSharesApi.create({ slug, title, expiresInDays: days });
      setLink({ url: sharedReportUrl(made.token), expiresAt: made.expiresAt });
      void client.invalidateQueries({ queryKey: key });
    } catch (err) {
      setError(classifyCrmError(err).message || "The link could not be made.");
    } finally { setBusy(false); }
  };
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); setCopied(true); }
    catch { setError("Copy did not work here. Select the link and copy it."); }
  };
  const turnOff = async (id: string) => {
    try { await salesCrmReportSharesApi.revoke(id); void client.invalidateQueries({ queryKey: key }); }
    catch (err) { setError(classifyCrmError(err).message || "The link could not be turned off."); }
  };

  return (
    <CrmDialog id="share-report" kind="info" title={`Share ${title}`} onClose={onClose}
      footer={<button type="button" className={styles.secondary} onClick={onClose}>Close</button>}>
      <div style={{ display: "grid", gap: 14 }}>
        {choices && choices.length > 1 && (
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Report</span>
            <select className={styles.control} value={slug} onChange={(e) => { const next = choices.find((c) => c.slug === e.target.value); if (next) { setPicked(next); setLink(null); setCopied(false); } }}>
              {choices.map((c) => <option key={c.slug} value={c.slug}>{c.title}</option>)}
            </select>
          </label>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
          <label className={styles.field} style={{ minWidth: 160 }}>
            <span className={styles.fieldLabel}>Link works for</span>
            <select className={styles.control} value={days} onChange={(e) => setDays(Number(e.target.value) as Days)}>
              {DAYS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button type="button" className={styles.primary} onClick={() => void create()} disabled={busy}>{busy ? "Making link…" : link ? "Make another link" : "Make link"}</button>
        </div>
        {link && (
          <div style={{ display: "grid", gap: 8 }}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Share link (works until {until(link.expiresAt)})</span>
              <input className={styles.control} readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button type="button" className={styles.primary} onClick={() => void copy()}>{copied ? "Link copied" : "Copy link"}</button>
              <button type="button" className={styles.secondary} onClick={() => save(`${title.replace(/[^a-zA-Z0-9]+/g, "-")}.html`, sharedReportHtml(title, link.url, link.expiresAt))}>Download HTML file</button>
              <a className={styles.secondary} href={link.url} target="_blank" rel="noreferrer">Open</a>
            </div>
          </div>
        )}
        {error && <p role="alert" className={styles.fieldError}>{error}</p>}
        {(existing.data?.length ?? 0) > 0 && (
          <div>
            <p className={styles.fieldLabel} style={{ margin: "0 0 6px" }}>Your working links for this report</p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
              {existing.data!.map((share) => (
                <li key={share.id} style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ color: "var(--nb-text, #0C0F0E)", fontSize: 13 }}>Works until {until(share.expiresAt)}</span>
                  <button type="button" className={styles.secondary} onClick={() => void turnOff(share.id)}>Turn off</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </CrmDialog>
  );
}
