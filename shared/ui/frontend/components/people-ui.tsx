'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { ModalPortal, useModalDismissPolicy, useModalFocusTrap, type ModalDismissPolicy } from './modal-policy';

/*
 * People UI primitives for Users & Roles (canvas page 19, agreed 2026-11-27).
 * Presentational only: role words and colours, status pills, the standard pop-up,
 * small icon actions and the button looks. Colours come from globals.css
 * (.ui-pill / .ui-tone-*), which also carry the dark-theme versions.
 */

export type PillTone = 'green' | 'blue' | 'sky' | 'yellow' | 'red' | 'grey' | 'navy';

/** Roles in words, never codes (TEAM_LEAD → Team Lead). */
export const ROLE_WORDS: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin', ADMIN: 'Admin', MANAGER: 'Manager', TEAM_LEAD: 'Team Lead', EMPLOYEE: 'Employee', INTERN: 'Intern',
};
/** One colour per level on every screen: Super Admin navy, Admin / HR Admin blue, Manager / HR sky, Team Lead green, Employee / Intern grey. */
const ROLE_TONE: Record<string, PillTone> = {
  SUPER_ADMIN: 'navy', ADMIN: 'blue', HR_ADMIN: 'blue', MANAGER: 'sky', HR: 'sky', TEAM_LEAD: 'green', EMPLOYEE: 'grey', INTERN: 'grey',
};

const titleCase = (value: string) => value.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** "TEAM_LEAD" → "Team Lead"; unknown codes become title case. */
export function roleWords(role?: string | null): string {
  if (!role) return '—';
  return ROLE_WORDS[role] ?? titleCase(role.replaceAll('_', ' '));
}

/**
 * The role as people see it. With the HR flag: "HR Admin" for an Admin / Super Admin base role,
 * "HR" otherwise (the base role stays in the tooltip).
 */
export function RoleBadge({ role, isHR = false, className = '' }: { role?: string | null; isHR?: boolean; className?: string }) {
  const admin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const key = isHR ? (admin ? 'HR_ADMIN' : 'HR') : (role ?? '');
  const label = isHR ? (admin ? 'HR Admin' : 'HR') : roleWords(role);
  return (
    <span title={isHR ? `Base role ${roleWords(role)} with HR authority` : undefined} className={`ui-pill ui-tone-${ROLE_TONE[key] ?? 'grey'} ${className}`}>
      {label}
    </span>
  );
}

/** A status in words with a dot (Active green, Joining blue, Inactive grey, Archived yellow …). */
export function Pill({ tone, children, title, className = '' }: { tone: PillTone; children: ReactNode; title?: string; className?: string }) {
  return <span title={title} className={`ui-pill ui-dot ui-tone-${tone} ${className}`}>{children}</span>;
}

/** Button looks (DESIGN.md): blue filled, blue outline, red filled, and the soft red (red border, light red fill). */
export const peopleBtn = {
  primary: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] bg-[var(--accent)] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50',
  outline: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-4 text-[14px] font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-subtle)] disabled:cursor-not-allowed disabled:opacity-50',
  danger: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] bg-[#B91C1C] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#991818] disabled:cursor-not-allowed disabled:opacity-50',
  softDanger: 'ui-soft-danger inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border px-4 text-[14px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  /** Add to any of the above for the small row size. */
  small: '!h-8 !rounded-[10px] !px-3 !text-[12px]',
};

/** A 32px square icon button with a tooltip (blue outline, or red for destructive). Clicks never reach the card or row under it. */
export function IconAction({ label, onClick, children, danger = false, disabled = false, href }: {
  label: string; onClick?: () => void; children: ReactNode; danger?: boolean; disabled?: boolean; href?: string;
}) {
  const cls = `inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border bg-[var(--surface-card)] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${danger ? 'border-[#B91C1C] text-[#B91C1C] hover:bg-[rgba(185,28,28,0.08)] dark:border-[#FCA5A5] dark:text-[#FCA5A5]' : 'border-[var(--accent)] text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]'}`;
  if (href) return <a href={href} title={label} aria-label={label} className={cls} onClick={(e) => e.stopPropagation()}>{children}</a>;
  return <button type="button" title={label} aria-label={label} disabled={disabled} className={cls} onClick={(e) => { e.stopPropagation(); onClick?.(); }}>{children}</button>;
}

/**
 * The one pop-up style for Users & Roles. Its semantic dismissal policy is
 * enforced by the shared modal contract rather than by ad-hoc event handlers.
 * `closeOnOutside` remains as a compatibility alias for informational pop-ups.
 */
export function PeoplePopup({ title, subtitle, icon, width = 560, onClose, footer, children, busy = false, labelledBy = 'people-popup-title', dismissPolicy, closeOnOutside = false }: {
  title: ReactNode; subtitle?: ReactNode; icon?: ReactNode; width?: number; onClose: () => void; footer?: ReactNode; children: ReactNode; busy?: boolean; labelledBy?: string; dismissPolicy?: ModalDismissPolicy; closeOnOutside?: boolean;
}) {
  const policy: ModalDismissPolicy = dismissPolicy ?? (closeOnOutside ? 'informational' : 'data-entry');
  const { requestDismiss, onBackdropMouseDown } = useModalDismissPolicy({ policy, onClose, busy });
  const { dialogRef, onDialogKeyDown } = useModalFocusTrap<HTMLDivElement>();
  return (
    <ModalPortal>
      <div data-apex-modal-backdrop="true" data-dismiss-policy={policy} className="fixed inset-0 z-[60] flex items-end justify-center bg-[rgba(0,11,43,0.4)] backdrop-blur-[2px] sm:items-center sm:p-6" onMouseDown={onBackdropMouseDown}>
        <div ref={dialogRef} tabIndex={-1} onKeyDown={onDialogKeyDown} role="dialog" aria-modal="true" aria-labelledby={labelledBy} style={{ maxWidth: width }} className="apex-modal flex max-h-[100dvh] w-full flex-col overflow-hidden rounded-t-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)] sm:max-h-[calc(100dvh-3rem)] sm:rounded-[20px]">
        <div className="flex items-start gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
          {icon && <span className="mt-0.5 text-[var(--accent-text)]">{icon}</span>}
          <div className="min-w-0 flex-1">
            <h2 id={labelledBy} className="text-[16px] font-bold leading-6 text-[var(--text-primary)]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{subtitle}</p>}
          </div>
          <button type="button" aria-label="Close" disabled={busy} onClick={() => requestDismiss('close-button')} className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-40"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-end">{footer}</div>}
        </div>
      </div>
    </ModalPortal>
  );
}
