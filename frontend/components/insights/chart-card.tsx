'use client';

// ChartCard: the white, fixed-height frame every chart sits in.
//
// Props
//   title          short label ("Late Arrivals Trend"), 15.5px bold, 5x16 brand marker on its left
//   subtitle       optional muted line: the span the chart covers ("Mon 16 – Thu 19 Nov"); wraps, never cut
//   flagged        the server's Needs-attention flag for this chart
//   notAvailable   true when the data cannot be computed from stored data: an empty
//                  frame saying "Not available yet" (list it in docs/insights/NOT_AVAILABLE.md)
//   empty          a short message when the data exists but has no rows for this choice
//   loading        placeholder while the request is in flight
//   children       the chart (one of the kit's six chart components)
//
// Fixed height (NB_CHART_CARD_HEIGHT) so the cards in a row align.
import type { ReactNode } from 'react';
import { cardBoxStyle, NeedsAttention } from './kit-parts';
import { NB, NB_CHART_CARD_HEIGHT, NB_TEXT } from './tokens';

export interface ChartCardProps {
  title: string;
  subtitle?: string;
  flagged?: boolean;
  notAvailable?: boolean;
  empty?: string | null;
  loading?: boolean;
  children?: ReactNode;
}

function EmptyFrame({ text }: { text: string }) {
  return (
    <div
      className="flex h-full items-center justify-center rounded-xl text-center font-semibold"
      style={{ border: `1px dashed ${NB.silver}`, color: NB.muted, fontSize: NB_TEXT.body }}
    >
      {text}
    </div>
  );
}

export function ChartCard({ title, subtitle, flagged, notAvailable, empty, loading, children }: ChartCardProps) {
  let body: ReactNode = children;
  if (notAvailable) body = <EmptyFrame text="Not available yet" />;
  else if (loading) body = <div aria-hidden="true" className="h-full animate-pulse rounded-xl" style={{ background: NB.track }} />;
  else if (empty) body = <EmptyFrame text={empty} />;

  return (
    <section
      data-nb="chart-card"
      data-flagged={flagged ? 'true' : undefined}
      aria-label={title}
      className="flex min-w-0 flex-col gap-3 p-4"
      style={{ ...cardBoxStyle(flagged), height: NB_CHART_CARD_HEIGHT }}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-[1_1_10rem]">
          <h2 className="flex items-start gap-2 font-bold leading-tight" style={{ fontSize: NB_TEXT.chartTitle, color: NB.text }}>
            <span aria-hidden="true" className="mt-[1px] inline-block shrink-0" style={{ width: 5, height: 16, borderRadius: 2, background: NB.brand }} />
            <span className="min-w-0 break-words">{title}</span>
          </h2>
          {subtitle && (
            <p className="mt-1 break-words pl-[13px]" style={{ fontSize: NB_TEXT.min, color: NB.muted }}>
              {subtitle}
            </p>
          )}
        </div>
        {flagged && <NeedsAttention />}
      </header>
      <div className="min-h-0 flex-1">{body}</div>
    </section>
  );
}
