'use client';

// KpiCard: one of the six numbers inside the hero.
//
// Props
//   icon       lucide icon, drawn white on a brand square
//   label      short dashboard label ("Pending Approvals"), 14.5px bold
//   value      text to show; null shows "—" (not computable, or no records)
//   subLabel   optional 12.5px muted line under the label ("60% of 5 expected")
//   info       optional plain-words rule, shown as the card's tooltip
//   flagged    the server's Needs-attention flag for this KPI
//   loading    draws a placeholder instead of the number
//
// The number is ~29px bold with tabular figures; every KPI number has the same colour.
// A number too wide for a narrow card is drawn smaller (kpiValueFontSize), never cut.
import type { LucideIcon } from 'lucide-react';
import { kpiValueFontSize } from './chart-layout';
import { DASH } from './format';
import { cardBoxStyle, IconSquare, NeedsAttention } from './kit-parts';
import { NB, NB_TEXT } from './tokens';

export interface KpiCardProps {
  icon: LucideIcon;
  label: string;
  value: string | null;
  subLabel?: string;
  info?: string;
  flagged?: boolean;
  loading?: boolean;
}

export function KpiCard({ icon, label, value, subLabel, info, flagged, loading }: KpiCardProps) {
  return (
    <div
      data-nb="kpi-card"
      data-flagged={flagged ? 'true' : undefined}
      title={info}
      className="flex min-w-0 flex-col gap-2 p-4"
      style={{ ...cardBoxStyle(flagged), containerType: 'inline-size' }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <IconSquare icon={icon} size={34} />
        {flagged && <NeedsAttention />}
      </div>
      {loading ? (
        <span aria-hidden="true" className="block h-[34px] w-20 animate-pulse rounded-md" style={{ background: NB.track }} />
      ) : (
        <span
          className="whitespace-nowrap font-bold leading-tight tabular-nums"
          style={{ fontSize: kpiValueFontSize(value ?? DASH, NB_TEXT.kpiNumber), color: NB.text }}
        >
          {value ?? DASH}
        </span>
      )}
      <span data-nb="kpi-label" className="break-words font-bold leading-snug" style={{ fontSize: NB_TEXT.kpiLabel, color: NB.text }}>
        {label}
      </span>
      {subLabel && !loading && (
        <span className="break-words leading-snug" style={{ fontSize: NB_TEXT.kpiSub, color: NB.muted }}>
          {subLabel}
        </span>
      )}
    </div>
  );
}
