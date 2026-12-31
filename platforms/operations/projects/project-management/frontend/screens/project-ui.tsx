'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { ModalPortal, SearchableSelect, useModalDismissPolicy, useModalFocusTrap, type HeroTone, type ModalDismissPolicy, type SearchableSelectProps } from '@apex/shared-ui';
import { cn, getInitials } from '@apex/shared-utilities';

/*
 * Projects look (DESIGN.md 3–5, boards PR-List / PR-Detail / PR-Popups).
 * Presentational only: every handler and permission comes from the screens.
 */

const BTN = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border text-[14px] font-semibold leading-5 transition-colors disabled:cursor-not-allowed disabled:opacity-50';
export const BTN_MD = 'h-10 px-4';
export const BTN_SM = 'h-8 px-3';
export const BTN_PRIMARY = `${BTN} border-transparent bg-[var(--accent)] text-white hover:bg-[var(--accent-hover,#000B2B)]`;
export const BTN_OUTLINE = `${BTN} border-[var(--accent)] bg-[var(--surface-card)] text-[var(--accent)] hover:bg-[var(--accent-subtle)]`;
export const BTN_DANGER = `${BTN} border-transparent bg-[#B91C1C] text-white hover:bg-[#991818]`;
export const BTN_TEXT = `${BTN} border-transparent bg-transparent px-1 text-[var(--accent)] hover:underline`;
export const ICON_BTN = 'inline-flex h-8 w-8 flex-none items-center justify-center rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] disabled:opacity-50';
/** White "on hero" buttons (explicit hex: the dark theme rewrites .bg-white). */
export const HERO_BTN = 'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[12px] border border-[#E3E7EE] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[#0A1B42] transition-colors hover:bg-[#F0F7FF]';

export const LABEL_CAPS = 'text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]';
export const FIELD_LABEL = 'mb-1.5 block text-[12px] font-bold leading-4 text-[var(--text-secondary)]';
export const INPUT = 'apex-input !h-10 !rounded-[12px] !text-[14px] w-full';
export const SELECT = 'apex-select !h-10 !rounded-[12px] !text-[14px] w-full';
export const TEXTAREA = 'apex-input !rounded-[12px] !text-[14px] resize-none w-full';
export const OVERDUE_RED = 'var(--nm-red, #C25555)';

/** Tinted badge: dot + word, light border (same style as ticket stage badges). */
export function ToneBadge({ tone, size = 'sm', title }: { tone: HeroTone; size?: 'sm' | 'md'; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full border font-bold',
        size === 'md' ? 'h-8 px-3 text-[14px]' : 'h-6 px-2.5 text-[12px]',
      )}
      style={{ color: tone.text, background: tone.fill, borderColor: tone.border }}
    >
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: tone.dot }} />
      {tone.label}
    </span>
  );
}

/** White pill with a blue number (DESIGN.md 5 "Count"). */
export function CountPill({ n }: { n: number }) {
  return (
    <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--surface-card)] px-2 text-[12px] font-bold tabular-nums text-[var(--accent)]">
      {n}
    </span>
  );
}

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
  return <h2 id={id} className="m-0 flex min-w-0 items-center gap-2 text-[20px] font-bold leading-7 text-[var(--text-primary)]">{children}</h2>;
}

/** Title on the left, one control on the right; wraps on narrow screens. */
export function BoxHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <BoxTitle>{title}</BoxTitle>
      {children}
    </div>
  );
}

export function Avatar({ name, size = 24, title }: { name?: string | null; size?: 24 | 32; title?: string }) {
  return (
    <span
      title={title}
      aria-hidden={title ? undefined : true}
      className={cn(
        'inline-flex flex-none items-center justify-center rounded-full bg-[var(--accent)] text-[12px] font-bold leading-none text-white',
        size === 32 ? 'h-8 w-8' : 'h-6 w-6',
      )}
    >
      {getInitials(name || '?')}
    </span>
  );
}

/** Hero filter select (32px, chevron), as on Tickets. */
// The rounded shared drop-down (a native <select>'s open list has square corners). The hero's blue edge + lift
// (globals.css `.apex-page-hero select`) is set here on the trigger; the green hero rules already style buttons.
export function FilterSelect({ className = '', children, searchable = false, ...props }: Omit<SearchableSelectProps, 'searchable'> & { searchable?: boolean }) {
  return (
    <SearchableSelect
      {...props}
      searchable={searchable}
      className={`min-w-0 max-w-full ${className}`}
      triggerClassName={`h-8 max-w-full min-w-0 cursor-pointer rounded-[12px] border border-[#C9D6EA] bg-[var(--surface-card)] pl-3 pr-2.5 text-[14px] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,11,43,.22),0_4px_12px_rgba(0,11,43,.16)] outline-none transition-colors focus:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </SearchableSelect>
  );
}

/** Thin brand bar on wash (blue, or green in the green theme). */
export function ProgressBar({ value, height = 6 }: { value: number; height?: number }) {
  return (
    <div className="w-full overflow-hidden rounded-full bg-[var(--bg-tertiary)]" style={{ height }} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-[var(--nm-fill,var(--apex-brand,#18468B))] transition-all" style={{ width: `${value}%` }} />
    </div>
  );
}

/** Standard pop-up: 20px corners, pop-up shadow, title row with ×, wash footer. Portalled to body. */
export function Popup({ title, onClose, dismissPolicy = 'data-entry', children, footer, maxWidth = 520, titleId = 'project-popup-title' }: {
  title: ReactNode;
  onClose: () => void;
  dismissPolicy?: ModalDismissPolicy;
  children?: ReactNode;
  footer?: ReactNode;
  maxWidth?: number;
  titleId?: string;
}) {
  const { requestDismiss, onBackdropMouseDown } = useModalDismissPolicy({ policy: dismissPolicy, onClose });
  const { dialogRef, onDialogKeyDown } = useModalFocusTrap<HTMLDivElement>();
  return (
    <ModalPortal><div
      data-apex-modal-backdrop="true"
      data-dismiss-policy={dismissPolicy}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,11,43,0.4)] p-4 backdrop-blur-[2px]"
      onMouseDown={onBackdropMouseDown}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[calc(100vh-32px)] w-full flex-col overflow-hidden rounded-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]"
        style={{ maxWidth }}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] px-5 py-4">
          <h3 id={titleId} className="m-0 min-w-0 flex-1 text-[16px] font-bold leading-6 text-[var(--text-primary)] [overflow-wrap:anywhere]">{title}</h3>
          <button type="button" onClick={() => requestDismiss('close-button')} aria-label="Close" title="Close" className={ICON_BTN}>
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        {children && <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-5">{children}</div>}
        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div></ModalPortal>
  );
}

export type DetailCell = { key: string; label: ReactNode; value: ReactNode; danger?: boolean; wide?: boolean };

/** Details: 2 columns with thin dividers; a wide cell spans both columns. */
export function DetailsGrid({ cells }: { cells: DetailCell[] }) {
  const narrow = cells.filter((c) => !c.wide);
  const wide = cells.filter((c) => c.wide);
  const list: DetailCell[] = [...narrow, ...(narrow.length % 2 === 1 ? [{ key: '__filler', label: '', value: '' }] : []), ...wide];
  return (
    <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-[var(--border-primary)] bg-[var(--border-primary)]">
      {list.map((c) => (
        <div key={c.key} className={cn('min-w-0 bg-[var(--surface-card)] px-3 py-2.5', c.wide && 'col-span-2')}>
          {c.key !== '__filler' && (
            <>
              <dt className="text-[12px] leading-4 text-[var(--text-secondary)]">{c.label}</dt>
              <dd className={cn('m-0 mt-0.5 text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]', c.danger ? 'text-[var(--nm-red,#C25555)]' : 'text-[var(--text-primary)]')}>
                {c.value}
              </dd>
            </>
          )}
        </div>
      ))}
    </dl>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="flex h-64 items-center justify-center" role="status" aria-label={label}>
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--border-primary)] border-t-[var(--accent)]" />
    </div>
  );
}
