'use client';

// Whole-page states for an insights page, in the Night Blue card style:
//   NotAvailable    switch off (404) or not for this role (403)
//   ProcessingOff   attendance processing is not official, so the server sent no numbers
//   LoadFailed      any other error, with a retry button
// and InsightsQueryView, which picks one of them for a dashboard's one query.
import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Info, Lock, PowerOff, RefreshCw } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { isNotAvailableError } from './insights-api';
import type { InsightsEnvelope } from './insights-types';
import { cardBoxStyle, IconSquare } from './kit-parts';
import { NB, NB_TEXT } from './tokens';

function StatePanel({ icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 p-8 text-center" style={cardBoxStyle(false)}>
      <IconSquare icon={icon} size={40} />
      <p className="font-semibold" style={{ fontSize: NB_TEXT.chartTitle, color: NB.text }}>
        {title}
      </p>
      {children}
    </div>
  );
}

export function NotAvailable() {
  return <StatePanel icon={Lock} title="Not available yet" />;
}

export function ProcessingOff() {
  return <StatePanel icon={PowerOff} title="Attendance processing is not switched on, so there are no numbers yet." />;
}

/** The line shown for a number or card whose source dashboard is switched off. */
export const NOT_SWITCHED_ON = 'Not switched on yet';

/**
 * Card body for a part that comes from a dashboard whose switch is off. The
 * server sends no data for it; this says so in one line, at normal card height.
 */
export function NotSwitchedOn() {
  return (
    <div
      className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-xl p-4 text-center"
      style={{ border: `1px dashed ${NB.silver}`, background: NB.card }}
    >
      <PowerOff size={16} aria-hidden="true" style={{ color: NB.muted }} />
      <span className="font-semibold" style={{ fontSize: NB_TEXT.body, color: NB.text }}>
        {NOT_SWITCHED_ON}
      </span>
    </div>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <StatePanel icon={Info} title="The numbers could not be loaded.">
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex h-9 items-center gap-2 rounded-full px-4 font-semibold"
        style={{ fontSize: NB_TEXT.body, background: NB.brand, color: NB.onBrand }}
      >
        <RefreshCw size={14} aria-hidden="true" />
        Try again
      </button>
    </StatePanel>
  );
}

/**
 * Turns a dashboard's one query into what to show:
 *  - 404 / 403 → "Not available yet";
 *  - any other failure → a retry panel;
 *  - data null (processing not official) → one sentence;
 *  - otherwise children, with data undefined while loading (cards show placeholders).
 */
export function InsightsQueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<InsightsEnvelope<T>>;
  children: (data: T | undefined, envelope: InsightsEnvelope<T> | undefined) => ReactNode;
}) {
  if (query.isError) {
    if (isNotAvailableError(query.error)) return <NotAvailable />;
    return <LoadFailed onRetry={() => void query.refetch()} />;
  }
  const envelope = query.data;
  if (envelope && envelope.data == null) return <ProcessingOff />;
  return <>{children(envelope?.data ?? undefined, envelope)}</>;
}
