'use client';

// Whole-page states for an Insights tab, in the Night Blue card style:
//   LoadFailed      the numbers could not be loaded, with a retry button
// and InsightsQueryView, which picks it or the dashboard for a tab's one query.
// There is no "Not available yet" lock: the dashboards are always on, and the
// tab row shows only the tabs this person's role may open.
import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Info, RefreshCw } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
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
 * Turns a tab's one query into what to show: any failure → a retry panel;
 * otherwise children, with data undefined while loading (cards show placeholders).
 */
export function InsightsQueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<InsightsEnvelope<T>>;
  children: (data: T | undefined, envelope: InsightsEnvelope<T> | undefined) => ReactNode;
}) {
  if (query.isError) return <LoadFailed onRetry={() => void query.refetch()} />;
  const envelope = query.data;
  return <>{children(envelope?.data, envelope)}</>;
}
