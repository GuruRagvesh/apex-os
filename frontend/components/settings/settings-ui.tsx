'use client';

/**
 * Settings building blocks (owner, 2026-11-26, canvas page 16):
 * white 20px boxes, ⓘ tips that hold the old helper sentences, a 5-second
 * "unsaved changes" pop-up that never covers the page, segmented toggles and
 * an in-app reason pop-up that replaces window.prompt.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Info } from 'lucide-react';

/** ⓘ next to a heading or label; the sentence shows on hover or keyboard focus. */
export function InfoTip({ text, testId, align = 'center' }: { text: ReactNode; testId?: string; align?: 'center' | 'left' | 'right' }) {
  const id = useId();
  const place = align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2';
  return (
    <span className="group relative inline-flex shrink-0 align-middle">
      <span
        tabIndex={0}
        role="img"
        aria-label="More information"
        aria-describedby={id}
        className="inline-flex h-5 w-5 cursor-help items-center justify-center rounded-full text-[var(--text-tertiary)] outline-none transition-colors hover:text-[var(--accent)] focus-visible:text-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
      >
        <Info size={14} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span
        id={id}
        role="tooltip"
        data-testid={testId}
        className={`pointer-events-none absolute top-[calc(100%+6px)] z-[60] w-max max-w-[280px] rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 py-2 text-left text-[12px] font-normal normal-case leading-[18px] tracking-normal text-[var(--text-secondary)] opacity-0 shadow-[0_8px_24px_rgba(0,11,43,.12)] transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${place}`}
      >
        {text}
      </span>
    </span>
  );
}

/** White 20px box with a title row; `right` may hold one action or a toggle. */
export function SettingsBox({ title, tip, right, children, className = '', as: Tag = 'section' }: {
  title?: ReactNode; tip?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string; as?: 'section' | 'div';
}) {
  return (
    <Tag className={`rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 ${className}`}>
      {(title || right) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="flex items-center gap-1.5 text-[20px] font-bold leading-7 text-[var(--text-primary)]">{title}{tip && <InfoTip text={tip} />}</h2>}
          {right}
        </div>
      )}
      {children !== undefined && <div className={title || right ? 'mt-4' : ''}>{children}</div>}
    </Tag>
  );
}

/** Buttons in the DESIGN.md look: blue filled, blue outline, red filled. */
export const btnPrimary = 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] bg-[var(--accent)] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50';
export const btnOutline = 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-4 text-[14px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-subtle)] disabled:cursor-not-allowed disabled:opacity-50';
export const btnDanger = 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] bg-[#B91C1C] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#991818] disabled:cursor-not-allowed disabled:opacity-50';
export const btnSmall = '!h-8 !px-3';
export const btnText = 'inline-flex h-10 items-center whitespace-nowrap rounded-[12px] px-2 text-[14px] font-semibold text-[var(--accent)] hover:underline disabled:cursor-not-allowed disabled:opacity-50';

/** Segmented toggle, only as wide as its options. */
export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T | undefined; options: { id: T; label: string; title?: string }[]; onChange: (id: T) => void; label: string;
}) {
  return (
    <span role="group" aria-label={label} className="inline-flex w-fit rounded-[12px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-0.5">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} title={o.title} onClick={() => onChange(o.id)}
          className="h-8 rounded-[10px] px-3 text-[14px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1"
          style={value === o.id
            ? { backgroundColor: 'var(--surface-card)', color: 'var(--accent)', fontWeight: 700, boxShadow: '0 1px 2px rgba(0,11,43,.12)' }
            : { color: 'var(--text-secondary)' }}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

/**
 * "Unsaved changes" pop-up (owner, 2026-11-26): shows at the bottom for 5 seconds
 * each time something changes, then fades. The same buttons always stay at the
 * end of the box, so nothing is lost when it fades, and it never sits over the page.
 */
export function UnsavedPopup({ active, changeKey, message, actions }: { active: boolean; changeKey: string; message: string; actions: ReactNode }) {
  const [shown, setShown] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!active) { setShown(false); return; }
    setShown(true);
    const timer = window.setTimeout(() => setShown(false), 5000);
    return () => window.clearTimeout(timer);
  }, [active, changeKey]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-6 left-1/2 z-[70] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 transition-all duration-300 motion-reduce:transition-none ${shown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-[var(--apex-ink,#0A1B42)] px-4 py-3 text-white shadow-[0_16px_40px_rgba(0,11,43,.24)]">
        <span className="flex items-center gap-2 text-[14px] font-bold"><Info size={16} strokeWidth={1.8} className="text-[#A9E5E3]" aria-hidden="true" />{message}</span>
        <span className="flex flex-wrap items-center gap-2">{actions}</span>
      </div>
    </div>,
    document.body,
  );
}

/** In-app replacement for window.prompt: a required reason, red or blue action. */
export function ReasonDialog({ open, title, label, confirmLabel, tone = 'danger', busy, onCancel, onConfirm }: {
  open: boolean; title: string; label: string; confirmLabel: string; tone?: 'danger' | 'primary'; busy?: boolean;
  onCancel: () => void; onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const fieldId = useId();
  useEffect(() => { if (open) setReason(''); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(0,11,43,.45)] p-4" role="presentation">
      <form role="dialog" aria-modal="true" aria-labelledby={`${fieldId}-t`} className="w-full max-w-[420px] rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 shadow-2xl"
        onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onConfirm(reason.trim()); }}>
        <div className="flex items-center gap-2">
          <AlertTriangle size={20} strokeWidth={1.8} className={tone === 'danger' ? 'text-[#B91C1C]' : 'text-[var(--accent)]'} aria-hidden="true" />
          <h3 id={`${fieldId}-t`} className="text-[20px] font-bold leading-7 text-[var(--text-primary)]">{title}</h3>
        </div>
        <label htmlFor={fieldId} className="mt-4 block text-[14px] font-semibold text-[var(--text-primary)]">{label} <span className="text-[#B91C1C]">*</span></label>
        <textarea id={fieldId} autoFocus required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="apex-input mt-1 w-full resize-none" />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnOutline} onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className={tone === 'danger' ? btnDanger : btnPrimary} disabled={busy || !reason.trim()}>{confirmLabel}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
