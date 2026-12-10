'use client';

import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';

/**
 * "Are you sure?" for the meeting pop-ups (Cancel meeting). Same look and use as the
 * app-wide confirm the redesign adds to shared UI; kept here so meetings ship on their own.
 *   const { confirm, dialog } = useMeetingConfirm();
 *   if (!(await confirm({ title, confirmLabel }))) return;
 */
type ConfirmOptions = { title: string; message?: ReactNode; confirmLabel: string; cancelLabel?: string };

export function useMeetingConfirm() {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => { resolver.current = resolve; setOpts(o); }), []);
  const close = useCallback((ok: boolean) => { resolver.current?.(ok); resolver.current = null; setOpts(null); }, []);
  const dialog = opts ? <MeetingConfirmDialog {...opts} onCancel={() => close(false)} onConfirm={() => close(true)} /> : null;
  return { confirm, dialog };
}

function MeetingConfirmDialog({ title, message, confirmLabel, cancelLabel = 'Cancel', onConfirm, onCancel }: ConfirmOptions & { onConfirm: () => void; onCancel: () => void }) {
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  // Opened only from a click, so the page is already in the browser.
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-[rgba(0,11,43,0.4)] p-4 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="meeting-confirm-title" className="w-full max-w-[400px] overflow-hidden rounded-[20px] bg-[var(--surface-card,#fff)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]">
        <div className="flex items-center gap-2 px-5 pt-5">
          <AlertTriangle size={20} strokeWidth={1.8} className="text-[#B91C1C]" aria-hidden="true" />
          <h2 id="meeting-confirm-title" className="flex-1 text-[16px] font-bold leading-6 text-[var(--text-primary)]">{title}</h2>
        </div>
        {message && <div className="px-5 pt-2 text-[14px] leading-5 text-[var(--text-secondary)]">{message}</div>}
        <div className="flex justify-end gap-2 px-5 pb-5 pt-5">
          <button type="button" onClick={onCancel} className="inline-flex h-10 items-center rounded-[12px] border border-[var(--accent)] bg-transparent px-4 text-[14px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-subtle)]">{cancelLabel}</button>
          <button ref={confirmRef} type="button" onClick={onConfirm} className="inline-flex h-10 items-center rounded-[12px] bg-[#B91C1C] px-4 text-[14px] font-semibold text-white hover:bg-[#991818]">{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
