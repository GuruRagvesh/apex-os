'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { useModalDismissPolicy, useModalFocusTrap, type ModalDismissPolicy } from '@apex/shared-ui';
import { cn, getInitials } from '@apex/shared-utilities';
import { ModalPortal } from '@/components/ui/ModalPortal';

/*
 * Ticket details look (DESIGN.md 3, 4, 5). Presentational only: every
 * handler and permission comes from the page.
 */

const BTN = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border text-[14px] font-semibold leading-5 transition-colors disabled:cursor-not-allowed disabled:opacity-50';
/** Heights: 32px for every button on the page itself, 40px in pop-ups (owner, 29 Dec 2026). */
export const BTN_MD = 'h-10 px-4';
export const BTN_SM = 'h-8 px-3';
export const BTN_PRIMARY = `${BTN} border-transparent bg-[var(--accent)] text-white hover:bg-[var(--accent-hover,#000B2B)]`;
export const BTN_OUTLINE = `${BTN} border-[var(--accent)] bg-[var(--surface-card)] text-[var(--accent)] hover:bg-[var(--accent-subtle)]`;
export const BTN_TEXT = `${BTN} border-transparent bg-transparent px-1 text-[var(--accent)] hover:underline`;
export const BTN_DANGER = `${BTN} border-transparent bg-[#B91C1C] text-white hover:bg-[#991818]`;
export const ICON_BTN = 'inline-flex h-8 w-8 flex-none items-center justify-center rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] disabled:opacity-50';

export const LABEL_CAPS = 'text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]';
export const FIELD_LABEL = 'mb-1.5 block text-[12px] font-bold leading-4 text-[var(--text-secondary)]';
export const INPUT = 'apex-input !h-10 !rounded-[12px] !text-[14px]';
export const TEXTAREA = 'apex-input !rounded-[12px] !text-[14px] resize-none';

export function Box({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...rest}
      className={cn(
        'min-w-0 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-5',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function BoxTitle({ children, id }: { children: ReactNode; id?: string }) {
  return <h2 id={id} className="m-0 text-[20px] font-bold leading-7 text-[var(--text-primary)]">{children}</h2>;
}

/** Standard pop-up. `closeOnOutside` remains a compatibility alias for informational pop-ups. */
export function Popup({ title, icon, onClose, closeLabel = 'Close', children, footer, maxWidth = 460, labelledBy, describedBy, dismissPolicy, closeOnOutside = false }: {
  title: ReactNode;
  icon?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  children?: ReactNode;
  footer?: ReactNode;
  maxWidth?: number;
  labelledBy?: string;
  describedBy?: string;
  dismissPolicy?: ModalDismissPolicy;
  closeOnOutside?: boolean;
}) {
  const titleId = labelledBy ?? 'ticket-popup-title';
  const policy: ModalDismissPolicy = dismissPolicy ?? (closeOnOutside ? 'informational' : 'data-entry');
  const { requestDismiss, onBackdropMouseDown } = useModalDismissPolicy({ policy, onClose: onClose ?? (() => undefined) });
  const { dialogRef, onDialogKeyDown } = useModalFocusTrap<HTMLDivElement>();
  return (
    <ModalPortal>
      <div data-apex-modal-backdrop="true" data-dismiss-policy={policy} className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,11,43,0.4)] p-4 backdrop-blur-[2px]"
        onMouseDown={onBackdropMouseDown}>
        <div
          ref={dialogRef}
          tabIndex={-1}
          onKeyDown={onDialogKeyDown}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={describedBy}
          className="flex max-h-[calc(100vh-32px)] w-full flex-col overflow-hidden rounded-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]"
          style={{ maxWidth }}
        >
          <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] px-5 py-4">
            {icon && <span className="flex-none text-[var(--accent)]" aria-hidden="true">{icon}</span>}
            <h3 id={titleId} className="m-0 min-w-0 flex-1 text-[16px] font-bold leading-6 text-[var(--text-primary)] [overflow-wrap:anywhere]">{title}</h3>
            {onClose && (
              <button type="button" onClick={() => requestDismiss('close-button')} aria-label={closeLabel} title={closeLabel} className={ICON_BTN}>
                <X size={16} strokeWidth={1.8} />
              </button>
            )}
          </div>
          {children && <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto p-5">{children}</div>}
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-5 py-3.5">
              {footer}
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}

/** Coloured notice line: blocked (red), waiting / self-assigned (amber). */
export function Banner({ tone, icon, children, action }: { tone: 'danger' | 'warning'; icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-[14px] border px-3.5 py-3 text-[14px] leading-5',
        tone === 'danger'
          ? 'border-[var(--nm-red-line,#F8DCDC)] bg-[var(--nm-red-bg,#FEF6F6)] text-[var(--nm-red,#8F2F2F)] dark:border-[var(--border-primary)] dark:bg-[var(--danger-bg)] dark:text-[var(--danger-text)]'
          : 'border-[var(--nm-yellow-line,#F3E6B3)] bg-[var(--nm-yellow-bg,#FFFCEB)] text-[var(--nm-yellow,#7A5A12)] dark:border-[var(--border-primary)] dark:bg-[var(--warning-bg)] dark:text-[var(--warning-text)]',
      )}
    >
      {icon && <span className="flex-none self-start pt-0.5" aria-hidden="true">{icon}</span>}
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
      {action && <div className="flex flex-none flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export type StepView = {
  key: string;
  label: string;
  state: 'done' | 'current' | 'todo' | 'closed' | 'rejected';
  date?: string | null;
  clickable: boolean;
  onClick?: () => void;
  title?: string;
};

/** Horizontal progress: done = filled + check, current = ring, future = grey ring, closed = grey fill + × (a closed ticket ends here). */
export function ProgressStepper({ steps }: { steps: StepView[] }) {
  return (
    <ol className="m-0 grid list-none p-0" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((s, i) => {
        const inner = (
          <>
            {i < steps.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute top-[11px] h-0.5"
                style={{ left: 'calc(50% + 16px)', right: 'calc(-50% + 16px)', background: s.state === 'done' && steps[i + 1]?.state !== 'closed' && steps[i + 1]?.state !== 'rejected' ? 'var(--accent)' : 'var(--border-primary)' }}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                'relative flex h-6 w-6 flex-none items-center justify-center rounded-full',
                s.state === 'done' && 'bg-[var(--accent)] text-white',
                s.state === 'current' && 'border-2 border-[var(--accent)] bg-[var(--surface-card)]',
                s.state === 'todo' && 'border-[1.5px] border-[var(--border-primary)] bg-[var(--surface-card)]',
                s.state === 'closed' && 'bg-[var(--text-secondary)] text-white',
                s.state === 'rejected' && 'bg-[#B91C1C] text-white',
              )}
            >
              {s.state === 'done' && <Check size={14} strokeWidth={1.8} />}
              {(s.state === 'closed' || s.state === 'rejected') && <X size={14} strokeWidth={1.8} />}
            </span>
            <span
              className={cn(
                'text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]',
                s.state === 'current' ? 'text-[var(--accent)]' : s.state === 'rejected' ? 'text-[var(--nm-red,#B91C1C)]' : s.state === 'todo' ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]',
                s.clickable && 'underline-offset-2 group-hover:underline',
              )}
            >
              {s.label}
            </span>
            <span className="text-[12px] leading-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{s.date || ' '}</span>
          </>
        );
        const cls = 'group relative flex w-full flex-col items-center gap-1.5 px-1 text-center';
        return (
          <li key={s.key} className="min-w-0" aria-current={s.state === 'current' ? 'step' : undefined}>
            {s.clickable ? (
              <button type="button" onClick={s.onClick} title={s.title} className={cn(cls, 'cursor-pointer rounded-[12px] bg-transparent')}>
                {inner}
              </button>
            ) : (
              <div className={cls} title={s.title}>{inner}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export type DetailCell = { key: string; label: ReactNode; value: ReactNode; title?: string; danger?: boolean; /** the clock this cell shows is running now (blue, as the old header did) */ active?: boolean; render?: ReactNode };

/** Details: 2 columns with thin dividers. A cell may supply its own content (render). */
export function DetailsGrid({ cells }: { cells: DetailCell[] }) {
  const list = cells.length % 2 === 1 ? [...cells, { key: '__filler', label: '', value: '' }] : cells;
  return (
    <dl className="m-0 grid grid-cols-2 rounded-[14px] border border-[var(--border-primary)]">
      {list.map((c, i) => (
        <div
          key={c.key}
          className={cn(
            'relative min-w-0 px-3 py-2.5',
            i % 2 === 1 && 'border-l border-[var(--border-primary)]',
            i >= 2 && 'border-t border-[var(--border-primary)]',
          )}
        >
          {c.render ?? (
            <>
              <dt className="text-[12px] leading-4 text-[var(--text-secondary)]">{c.label}</dt>
              <dd
                className={cn('m-0 mt-0.5 text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]', c.danger ? 'text-[var(--nm-red,#C25555)]' : c.active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]')}
                title={c.title}
              >
                {c.value}
              </dd>
            </>
          )}
        </div>
      ))}
    </dl>
  );
}

export function Avatar({ name, tone = 'accent' }: { name?: string | null; tone?: 'accent' | 'danger' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-6 w-6 flex-none items-center justify-center rounded-full text-[12px] font-bold leading-none text-white',
        tone === 'danger' ? 'bg-[#B91C1C]' : 'bg-[var(--accent)]',
      )}
    >
      {getInitials(name || '?')}
    </span>
  );
}

type Person = { userId: string; name: string };

/**
 * "Assigned to" cell: primary name + "+N" and a round blue button that opens the
 * list of every assignee (× where allowed) and the existing change control.
 */
export function AssigneeCell({ label, primary, extras, canEdit, onRemovePrimary, onRemoveExtra, removingPrimary, removingExtra, changeControl }: {
  label: string;
  primary: Person | null;
  extras: Person[];
  canEdit: boolean;
  onRemovePrimary: () => void;
  onRemoveExtra: (userId: string, name?: string) => void;
  removingPrimary: boolean;
  removingExtra: boolean;
  /** The existing assignee select, shown after "Add or change assignee". */
  changeControl: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      // Clicks inside a confirm pop-up (portal) must not count as "outside".
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if ((target as HTMLElement)?.closest?.('[role="alertdialog"]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);
  useEffect(() => { if (!open) setChanging(false); }, [open]);

  const lead = primary ?? extras[0] ?? null;
  const more = primary ? extras.length : Math.max(0, extras.length - 1);

  return (
    <div ref={ref}>
      <dt className="text-[12px] leading-4 text-[var(--text-secondary)]">{label}</dt>
      <dd className="m-0 mt-0.5 flex min-w-0 items-center gap-1.5 text-[14px] font-semibold leading-5 text-[var(--text-primary)]">
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {lead ? lead.name : <span className="font-normal text-[var(--text-secondary)]">Unassigned</span>}
          {more > 0 && <span className="text-[var(--text-secondary)]"> +{more}</span>}
        </span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Show assignees"
          title="Show assignees"
          className="inline-flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full bg-[var(--accent)] text-white hover:bg-[var(--accent-hover,#000B2B)]"
        >
          <ChevronDown size={14} strokeWidth={1.8} className={cn('transition-transform', open && 'rotate-180')} />
        </button>
      </dd>
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className="absolute left-2 top-full z-30 mt-1 flex w-[min(300px,calc(100vw-64px))] flex-col gap-2 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_16px_40px_rgba(0,11,43,0.16)]"
        >
          <span className={LABEL_CAPS}>{label}</span>
          {!primary && extras.length === 0 && (
            <span className="text-[14px] text-[var(--text-secondary)]">Unassigned</span>
          )}
          {primary && (
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-[14px] text-[var(--text-primary)]">
                <Avatar name={primary.name} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{primary.name}</span>
                <span className="inline-flex h-6 flex-none items-center rounded-full bg-[var(--bg-tertiary)] px-2.5 text-[12px] font-semibold text-[var(--text-primary)]">Primary</span>
              </span>
              {canEdit && (
                <button type="button" onClick={onRemovePrimary} disabled={removingPrimary} title="Unassign primary assignee" aria-label={`Unassign ${primary.name}`} className={ICON_BTN}>
                  <X size={14} strokeWidth={1.8} />
                </button>
              )}
            </div>
          )}
          {extras.map((p) => (
            <div key={p.userId} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-[14px] text-[var(--text-primary)]">
                <Avatar name={p.name} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
              </span>
              {canEdit && (
                <button type="button" onClick={() => onRemoveExtra(p.userId, p.name)} disabled={removingExtra} title="Remove from ticket" aria-label={`Remove ${p.name}`} className={ICON_BTN}>
                  <X size={14} strokeWidth={1.8} />
                </button>
              )}
            </div>
          ))}
          {canEdit && (
            changing ? (
              <div className="mt-1">{changeControl}</div>
            ) : (
              <div className="mt-1">
                <button type="button" onClick={() => setChanging(true)} className={cn(BTN_OUTLINE, BTN_SM)}>
                  Add or change assignee
                </button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
