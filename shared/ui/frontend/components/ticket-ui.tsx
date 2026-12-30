'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

/*
 * Ticket UI primitives (DESIGN.md 1.3, 4, 5). Presentational only.
 * Status = coloured dot + word. Priority = tinted pill with a border.
 * Request type = wash tag. Confirm = in-app pop-up replacing window.confirm.
 */

const STATUS: Record<string, { label: string; color: string }> = {
  PENDING_APPROVAL: { label: 'Pending approval', color: '#E6C35C' },
  OPEN: { label: 'Open', color: '#9AAAC0' },
  IN_PROGRESS: { label: 'In progress', color: 'var(--nm-blue-dot, #18468B)' },
  REVIEW: { label: 'Under review', color: '#E6C35C' },
  DONE: { label: 'Done', color: '#6CC08B' },
  CLOSED: { label: 'Closed', color: 'var(--nm-grey, #646C7C)' },
  BLOCKED: { label: 'Blocked', color: 'var(--nm-red, #B91C1C)' },
  // Meeting tickets only (owner, 9 Dec 2026).
  APPROVED: { label: 'Approved', color: '#6CC08B' },
  REJECTED: { label: 'Rejected', color: 'var(--nm-red, #B91C1C)' },
  CANCELLED: { label: 'Cancelled', color: 'var(--nm-grey, #646C7C)' },
};

/**
 * A meeting ticket's stage, from its meeting: Open (booked), In progress
 * (running, then waiting for approval), Approved or Rejected. Null for other tickets.
 */
export function meetingTicketStatus(meeting?: { status?: string | null; approvalStatus?: string | null; startedAt?: string | Date | null } | null): string | null {
  if (!meeting) return null;
  if (meeting.approvalStatus === 'REJECTED') return 'REJECTED';
  if (meeting.approvalStatus === 'APPROVED' || meeting.approvalStatus === 'NOT_REQUIRED') return 'APPROVED';
  if (meeting.status === 'CANCELLED') return 'CANCELLED';
  if (meeting.startedAt || meeting.status === 'IN_PROGRESS' || meeting.status === 'COMPLETED') return 'IN_PROGRESS';
  return 'OPEN';
}

export function ticketStatusLabel(status: string) {
  return STATUS[status]?.label ?? status.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
}

/** Coloured dot + word. Pass `blocked` to show the Blocked state instead of the status. */
export function TicketStatus({ status, blocked, className = '' }: { status: string; blocked?: boolean; className?: string }) {
  const key = blocked ? 'BLOCKED' : status;
  const s = STATUS[key] ?? { label: ticketStatusLabel(key), color: 'var(--nm-grey, #646C7C)' };
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[14px] font-medium text-[var(--text-primary)] ${className}`}>
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}

const PRIORITY: Record<string, { label: string; text: string; fill: string; border: string }> = {
  URGENT: { label: 'Urgent', text: 'var(--nm-red, #B54848)', fill: 'var(--nm-red-bg, #FEF6F6)', border: 'var(--nm-red-line, #F8DCDC)' },
  HIGH: { label: 'High', text: 'var(--nm-orange, #BC6A33)', fill: 'var(--nm-orange-bg, #FFF8F1)', border: 'var(--nm-orange-line, #F9E2CC)' },
  MEDIUM: { label: 'Medium', text: 'var(--nm-blue, #18468B)', fill: 'var(--nm-blue-bg, #F0F7FF)', border: 'var(--nm-blue-line, #E3E7EE)' },
  LOW: { label: 'Low', text: 'var(--nm-yellow, #977428)', fill: 'var(--nm-yellow-bg, #FFFCEB)', border: 'var(--nm-yellow-line, #F3E6B3)' },
};

export function TicketPriority({ priority, className = '' }: { priority?: string | null; className?: string }) {
  if (!priority) return null;
  const p = PRIORITY[priority] ?? PRIORITY.MEDIUM;
  return (
    <span className={`apex-ticket-priority inline-flex h-6 items-center whitespace-nowrap rounded-full border px-2.5 text-[12px] font-semibold ${className}`}
      style={{ color: p.text, background: p.fill, borderColor: p.border }}>
      {p.label}
    </span>
  );
}

/** Wash pill, navy 12px text (DESIGN.md 5 "Tag"). */
export function TicketTag({ children, className = '', title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={`apex-ticket-tag inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--apex-wash,#F0F7FF)] px-2.5 text-[12px] font-semibold text-[var(--apex-ink,#0A1B42)] ${className}`}>
      {children}
    </span>
  );
}

export function ticketTypeLabel(type?: string | null) {
  if (!type) return '';
  if (type === 'TASK') return 'Task';
  if (type === 'QUERY') return 'Query';
  if (type === 'SUPPORT' || type === 'REQUEST' || type === 'HELP') return 'Help';
  return type.charAt(0) + type.slice(1).toLowerCase();
}

type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  /** danger = red action (delete, close, remove); primary = blue. Default danger. */
  tone?: 'danger' | 'primary';
  cancelLabel?: string;
};

/**
 * In-app replacement for window.confirm.
 *   const { confirm, dialog } = useConfirmDialog();
 *   if (!(await confirm({ title: 'Delete ticket?', confirmLabel: 'Delete' }))) return;
 *   ...render {dialog} once in the component.
 */
export function useConfirmDialog() {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => {
    resolver.current = resolve;
    setOpts(o);
  }), []);

  const close = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpts(null);
  }, []);

  const dialog = opts ? <ConfirmDialog {...opts} onCancel={() => close(false)} onConfirm={() => close(true)} /> : null;
  return { confirm, dialog };
}

export function ConfirmDialog({ title, message, confirmLabel, cancelLabel = 'Cancel', tone = 'danger', onConfirm, onCancel, busy }: ConfirmOptions & {
  onConfirm: () => void; onCancel: () => void; busy?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (!mounted) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mounted, onCancel]);
  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-[rgba(0,11,43,0.4)] p-4 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="apex-confirm-title"
        className="w-full max-w-[400px] overflow-hidden rounded-[20px] bg-[var(--surface-card,#fff)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]">
        <div className="flex items-center gap-2 px-5 pt-5">
          <AlertTriangle size={20} strokeWidth={1.8} className={tone === 'danger' ? 'text-[var(--nm-red,#B91C1C)]' : 'text-[var(--accent)]'} aria-hidden="true" />
          <h2 id="apex-confirm-title" className="flex-1 text-[16px] font-bold leading-6 text-[var(--text-primary)]">{title}</h2>
          <button type="button" onClick={onCancel} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]">
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        {message && <div className="px-5 pt-3 text-[14px] leading-5 text-[var(--text-secondary)]">{message}</div>}
        <div className="mt-5 flex justify-end gap-2 bg-[var(--bg-secondary,#F0F7FF)] px-5 py-4">
          <button type="button" onClick={onCancel}
            className="inline-flex h-10 items-center rounded-[12px] border border-[var(--accent)] bg-transparent px-4 text-[14px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-subtle)]">
            {cancelLabel}
          </button>
          <button ref={confirmRef} type="button" onClick={onConfirm} disabled={busy}
            className={`inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold text-white disabled:opacity-50 ${tone === 'danger' ? 'bg-[#B91C1C] hover:bg-[#991818]' : 'bg-[var(--accent)] hover:bg-[#000B2B]'}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/*
 * Status tones (owner, 2026-11-25): badge = tinted fill + light border + coloured text,
 * like the priority badges. Open grey · In progress blue · Under review yellow · Done green.
 */
/** One badge tone: coloured text on a tint with a light border, a dot, and the hover hint for hero tiles. */
/** `short`: the name used on phones when `label` is too long for a quarter of the screen. */
export type HeroTone = { label: string; short?: string; text: string; fill: string; border: string; dot: string; hint: string };

export const TICKET_STATUS_TONE: Record<string, HeroTone> = {
  ALL: { label: 'All', text: 'var(--apex-ink, #0A1B42)', fill: 'var(--nm-box, #FFFFFF)', border: 'var(--apex-line, #E3E7EE)', dot: 'var(--apex-ink, #0A1B42)', hint: 'Every ticket you can see, in any stage.' },
  OPEN: { label: 'Open', text: 'var(--nm-grey, #646C7C)', fill: 'rgba(154,170,192,.14)', border: 'rgba(154,170,192,.6)', dot: '#9AAAC0', hint: 'Created, but work has not started yet.' },
  IN_PROGRESS: { label: 'In progress', text: 'var(--nm-blue, #18468B)', fill: 'var(--nm-blue-bg, #F0F7FF)', border: 'var(--nm-blue-line, rgba(24,70,139,.35))', dot: 'var(--nm-blue-dot, #18468B)', hint: 'Work has started and is not yet submitted.' },
  REVIEW: { label: 'Under review', text: 'var(--nm-yellow, #977428)', fill: 'var(--nm-yellow-bg, #FFFCEB)', border: 'var(--nm-yellow-line, #F3E6B3)', dot: '#E6C35C', hint: 'Submitted and waiting for the reviewer to approve or send back.' },
  DONE: { label: 'Done', text: 'var(--nm-green, #2E7D4F)', fill: 'rgba(108,192,139,.12)', border: 'rgba(108,192,139,.5)', dot: '#6CC08B', hint: 'Approved and finished.' },
  OVERDUE: { label: 'Overdue', text: 'var(--nm-red, #B54848)', fill: 'var(--nm-red-bg, #FEF6F6)', border: 'var(--nm-red-line, #F8DCDC)', dot: 'var(--nm-red, #B91C1C)', hint: 'Past the due time and not finished yet.' },
};

/** Lane / status title as a badge: dot + word on the status tint, with a light border. */
export function TicketStatusBadge({ status, className = '' }: { status: string; className?: string }) {
  const t = TICKET_STATUS_TONE[status] ?? TICKET_STATUS_TONE.ALL;
  return (
    <span className={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-full border px-3 text-[14px] font-bold ${className}`}
      style={{ color: t.text, background: t.fill, borderColor: t.border }}>
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.dot }} />
      {t.label}
    </span>
  );
}

export type HeroKpi = { key: string; count: number | null | undefined; active?: boolean; onClick?: () => void };

/**
 * Page hero for ticket pages (canvas page 13, option B, chosen 2026-11-25): deep navy on the
 * left → royal blue → sky blue → a soft teal on the right. Title text is white. Title + actions, then filters, then small status KPI tiles (hover explains each).
 */
const KPI_COLS: Record<number, string> = { 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6' };
/** Phones: every count on one screen, never scrolled off the edge (owner, 7 Dec). Four or eight → rows of four; otherwise rows of three so longer names fit. */
const PHONE_COLS = (n: number) => (n % 4 === 0 ? 'max-sm:grid-cols-4' : 'max-sm:grid-cols-3');

/**
 * `tones` swaps the tile vocabulary for other pages (Projects passes its status tones);
 * Tickets and Kanban keep the ticket stage tones. `kpiColumns` = tiles per row on wide screens.
 */
export function TicketsHero({ title, actions, filters, kpis, kpiLabel = 'Tickets by stage', tones = TICKET_STATUS_TONE, kpiColumns = 6 }: {
  title: ReactNode; actions?: ReactNode; filters?: ReactNode; kpis: HeroKpi[]; kpiLabel?: string;
  tones?: Record<string, HeroTone>; kpiColumns?: 4 | 5 | 6;
}) {
  return (
    <section className="apex-page-hero relative rounded-[20px] p-4 max-sm:p-3 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-6"
      style={{ background: 'var(--apex-hero, linear-gradient(100deg, #142A73 0%, #2A4DB0 38%, #2E7FC4 70%, #A9E5E3 100%))' }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[28px] font-bold leading-9 text-white max-sm:text-[24px]">{title}</h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {filters && <div className="mt-4 flex flex-wrap items-center gap-2">{filters}</div>}
      <div className={`-mx-1 mt-4 flex gap-3 overflow-x-auto px-1 pb-1 lg:grid ${KPI_COLS[kpiColumns] ?? KPI_COLS[6]} lg:overflow-visible max-sm:mx-0 max-sm:mt-3 max-sm:grid max-sm:gap-1.5 max-sm:overflow-visible max-sm:px-0 max-sm:pb-0 ${PHONE_COLS(kpis.length)}`} role="group" aria-label={kpiLabel}>
        {kpis.map((k) => {
          const t = tones[k.key] ?? tones.ALL ?? TICKET_STATUS_TONE.ALL;
          const Tag = k.onClick ? 'button' : 'div';
          return (
            <Tag key={k.key} {...(k.onClick ? { type: 'button' as const, onClick: k.onClick, 'aria-pressed': Boolean(k.active) } : {})}
              className="apex-tip-host relative flex min-w-[136px] flex-1 flex-col items-start gap-1 rounded-[14px] border bg-[#FFFFFF] px-3 py-2.5 text-left transition-shadow hover:shadow-[0_8px_20px_rgba(0,11,43,.10)] max-sm:min-h-8 max-sm:min-w-0 max-sm:justify-center max-sm:gap-0 max-sm:rounded-[10px] max-sm:px-1 max-sm:py-0"
              style={{ borderColor: k.active ? 'var(--apex-brand-border, rgba(24,70,139,.35))' : 'var(--apex-line, #E3E7EE)', backgroundColor: k.active ? 'var(--apex-wash, #F0F7FF)' : 'var(--nm-box, #FFFFFF)' }}>
              {/* Phone: the pill becomes a plain small name above the number. */}
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[12px] font-bold max-sm:h-auto max-sm:max-w-full max-sm:gap-1 max-sm:border-0 max-sm:!bg-transparent max-sm:px-0 max-sm:text-[11px] max-sm:font-semibold max-sm:leading-3" style={{ color: t.text, background: t.fill, borderColor: t.border }}>
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full max-sm:h-1.5 max-sm:w-1.5" style={{ background: t.dot }} />{t.short ? <><span className="max-sm:sr-only">{t.label}</span><span aria-hidden="true" className="min-w-0 truncate sm:hidden">{t.short}</span></> : <span className="min-w-0 truncate">{t.label}</span>}
              </span>
              <span className="text-[20px] font-bold leading-7 tabular-nums text-[var(--apex-brand,#18468B)] max-sm:text-[16px] max-sm:leading-[18px]">{typeof k.count === 'number' ? k.count.toLocaleString() : '—'}</span>
              <span className="apex-tip" role="tooltip">{t.hint}</span>
            </Tag>
          );
        })}
      </div>
    </section>
  );
}
