"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Lock, SearchX } from "lucide-react";

// Shared Sales CRM state panels (doc 04 §1): loading, error with retry,
// forbidden and not-found. Plain markup with the workspace's theme tokens so
// every screen shows the same wording and layout.

const panel: React.CSSProperties = {
  background: "var(--color-surface, #FFFFFF)",
  border: "1px solid var(--color-border, #E6E8EC)",
  borderRadius: 12,
  padding: 24,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 10,
  textAlign: "center",
};

export function LoadingSkeleton({ rows = 6, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" style={{ ...panel, alignItems: "stretch" }}>
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} aria-hidden="true" style={{ height: 18, borderRadius: 6, background: "var(--color-border, #E6E8EC)", opacity: 0.6 - i * 0.04, width: `${92 - (i % 3) * 12}%` }} />
      ))}
    </div>
  );
}

interface PanelProps {
  title: string;
  message?: string;
  children?: ReactNode;
}

function Panel({ icon, title, message, role, children }: PanelProps & { icon: ReactNode; role: "alert" | "status" }) {
  return (
    <div role={role} style={panel}>
      {icon}
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--color-text-primary, #0C0F0E)" }}>{title}</h3>
      {message && <p style={{ margin: 0, fontSize: "var(--crm-fs-14, 13px)", color: "var(--color-text-secondary, #5B625E)", maxWidth: 480 }}>{message}</p>}
      {children}
    </div>
  );
}

const actionButton: React.CSSProperties = { padding: "10px 16px", minHeight: 44, borderRadius: "var(--crm-r-ctl, 8px)", border: "1px solid var(--color-border, #E6E8EC)", background: "transparent", color: "inherit", cursor: "pointer", fontWeight: 600 };

export function ErrorPanel({ title = "Something went wrong", message, onRetry }: { title?: string; message?: string; onRetry?: () => void }) {
  return (
    <Panel role="alert" icon={<AlertTriangle size={22} aria-hidden="true" />} title={title} message={message}>
      {onRetry && <button type="button" style={actionButton} onClick={onRetry}>Retry</button>}
    </Panel>
  );
}

export function ForbiddenPanel({ title = "You don't have access to this", message, onBack }: { title?: string; message?: string; onBack?: () => void }) {
  return (
    <Panel role="alert" icon={<Lock size={22} aria-hidden="true" />} title={title} message={message ?? "Your Sales CRM permissions don't include this."}>
      {onBack && <button type="button" style={actionButton} onClick={onBack}>Back to leads</button>}
    </Panel>
  );
}

export function NotFoundPanel({ title = "Lead not found", message = "This lead doesn't exist or you can't see it.", onBack }: { title?: string; message?: string; onBack?: () => void }) {
  return (
    <Panel role="status" icon={<SearchX size={22} aria-hidden="true" />} title={title} message={message}>
      {onBack && <button type="button" style={actionButton} onClick={onBack}>Back to leads</button>}
    </Panel>
  );
}
