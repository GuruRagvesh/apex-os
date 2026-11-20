'use client';

import type { ReactNode } from 'react';
import { Clock, Info, Lock, PowerOff, RefreshCw } from 'lucide-react';
import type { Audience } from './insights-types';

/** Plain bordered chip: who these numbers are about. */
export function YouAreSeeing({ audience, departmentName }: { audience: Audience | null | undefined; departmentName?: string | null }) {
  if (!audience) return null;
  let scope: string;
  if (audience.kind === 'TEAM') scope = 'My team';
  else if (audience.kind === 'SELF') scope = 'Only me';
  else if (audience.departmentId) scope = departmentName ?? 'One department';
  else scope = 'Whole company';
  return (
    <span className="inline-flex h-9 items-center rounded-control border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 text-sm font-semibold text-apex-muted">
      Scope: {scope}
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
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-[12px] border border-[var(--border-secondary)] bg-[var(--surface-card)] p-8 text-center">
      <span className="text-[var(--text-tertiary)]" aria-hidden="true">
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
