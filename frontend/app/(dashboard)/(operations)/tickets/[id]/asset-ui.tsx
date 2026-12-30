'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';

/*
 * Look of the asset ticket panel and its pop-ups (DESIGN.md 3, 4). Presentational only.
 */

const BTN_BASE = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[12px] text-[14px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
/** 40px: pop-up actions only. */
export const BTN = `${BTN_BASE} h-10 px-4`;
/** 32px: every button on the ticket page itself, one size for all (owner, 29 Dec 2026). */
export const BTN_SM = `${BTN_BASE} h-8 px-3`;
export const PRIMARY = 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]';
export const OUTLINE = 'border border-[var(--accent)] bg-transparent text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]';
/** Reject / Remove / Cancel form only. */
export const DANGER = 'bg-[#B91C1C] text-white hover:bg-[#991818]';

/** A box (panel): white, 20px corners, box shadow. */
export const BOX = 'min-w-0 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 shadow-[0_1px_2px_rgba(0,11,43,0.04),0_8px_24px_rgba(0,11,43,0.05)]';
export const BOX_TITLE = 'text-[20px] font-bold leading-7 text-[var(--text-primary)]';
/** Small caps label (12px bold, uppercase). */
export const CAPS = 'text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]';
export const FIELD_LABEL = 'text-[12px] font-bold leading-4 text-[var(--text-secondary)]';

/** The standard pop-up: × on the title row, wash footer. Escape handling stays with each dialog. */
export function Popup({ titleId, title, titleHint, onClose, children, footer }: {
  titleId: string; title: ReactNode; titleHint?: string; onClose: () => void; children: ReactNode; footer: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(10,27,66,0.35)] p-4 backdrop-blur-[2px] sm:items-center sm:p-6">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="flex max-h-[calc(100dvh-32px)] w-full max-w-[440px] flex-col overflow-hidden rounded-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] px-5 py-4">
          <h2 id={titleId} title={titleHint} className="min-w-0 flex-1 break-words text-[16px] font-bold leading-6 text-[var(--text-primary)]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]">
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">{children}</div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-5 py-3.5">{footer}</div>
      </div>
    </div>
  );
}
