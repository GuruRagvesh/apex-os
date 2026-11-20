'use client';

import type { ReactNode } from 'react';
import { Clock, Info, Lock, PowerOff, RefreshCw } from 'lucide-react';
import type { Audience } from './insights-types';

/** Pill: who these numbers are about. */
export function YouAreSeeing({ audience, departmentName }: { audience: Audience | null | undefined; departmentName?: string | null }) {
  if (!audience) return null;
  let text: string;
  if (audience.kind === 'TEAM') text = 'Shows your team as it is today.';
  else if (audience.kind === 'SELF') text = 'You are seeing: Only you';
  else if (audience.departmentId) text = `You are seeing: Department: ${departmentName ?? 'the one picked in the top bar'}`;
  else text = 'You are seeing: Whole company';
  return (
    <span className="inline-flex h-9 items-center gap-2 rounded-control bg-[var(--accent-subtle)] px-3 text-sm font-semibold text-[var(--accent-text)]">
      {text}
    </span>
  );
}

/** "As of 10:42": when the numbers were last worked out. */
export function AsOf({ time }: { time: string | null | undefined }) {
  if (!time) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-apex-muted">
      <Clock size={12} aria-hidden="true" />
      As of {time}
    </span>
  );
}

/** Badge for a month that is not closed. */
export function OpenMonthBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-bg)] px-3 py-1 text-xs font-semibold text-[var(--warning-text)]">
      <Info size={12} aria-hidden="true" />
      Numbers can still change
    </span>
  );
}

function StatePanel({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-card border border-[var(--section-border)] bg-[var(--surface-card)] p-8 text-center shadow-[var(--shadow-card)]">
      <span className="grid h-10 w-10 place-items-center rounded-control bg-[var(--neutral-bg)] text-[var(--neutral-text)]" aria-hidden="true">
        {icon}
      </span>
      <p className="text-md font-semibold text-apex-text">{title}</p>
      {children}
    </div>
  );
}

/** The dashboard's switch is off for this user, or the role may not open it. */
export function NotAvailable() {
  return <StatePanel icon={<Lock size={18} />} title="Not available yet" />;
}

/** Processing is not official, so the server sent no numbers. Exactly one sentence. */
export function ProcessingOff() {
  return <StatePanel icon={<PowerOff size={18} />} title="Attendance processing is not switched on, so there are no numbers yet." />;
}

/** The line shown for a number or card whose source dashboard is switched off. */
export const NOT_SWITCHED_ON = 'Not switched on yet';

/**
 * Card body for a part that comes from a dashboard whose switch is off. The
 * server sends no data for it; this says so in one line, at normal card height.
 */
export function NotSwitchedOn() {
  return (
    <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-[12px] bg-[var(--bg-tertiary)] p-4 text-center">
      <PowerOff size={16} className="text-apex-muted" aria-hidden="true" />
      <span className="text-sm font-semibold text-apex-text">{NOT_SWITCHED_ON}</span>
    </div>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <StatePanel icon={<Info size={18} />} title="The numbers could not be loaded.">
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 inline-flex h-9 items-center gap-2 rounded-control border border-[var(--border-secondary)] bg-[var(--surface-card)] px-4 text-sm font-semibold text-apex-text hover:bg-[var(--bg-tertiary)]"
      >
        <RefreshCw size={14} aria-hidden="true" />
        Try again
      </button>
    </StatePanel>
  );
}
