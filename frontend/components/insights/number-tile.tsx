'use client';

import type { LucideIcon } from 'lucide-react';
import { TONE, type Tone } from './tokens';
import { InfoTip } from './info-tip';

export interface NumberTileProps {
  /** Already formatted, with its unit: "42", "19 of 22", "7h 45m", "—". */
  value: string;
  /** One to three words. */
  label: string;
  /** One line (under 90 characters) from the definitions file, shown by the "i". */
  info?: string;
  /** Colour of the dot before the label. Only status numbers get a colour. */
  tone?: Tone;
  loading?: boolean;
  /** @deprecated Not shown. Kept only while pages move to `info`. */
  sentence?: string;
  /** @deprecated Used as the "i" text when `info` is missing. */
  rule?: string;
  /** @deprecated Not shown. */
  icon?: LucideIcon;
}

/** The number on top, one short label under it with a small status dot, and an "i" for the explanation. */
export function NumberTile({ value, label, info, rule, tone = 'neutral', loading }: NumberTileProps) {
  const tip = info ?? rule;
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[12px] border border-[var(--border-secondary)] bg-[var(--surface-card)] p-4">
      <div className="flex items-start justify-between gap-2">
        {loading ? (
          <span className="apex-skeleton block h-8 w-20 rounded-control" aria-label="Loading" />
        ) : (
          <strong className="min-w-0 whitespace-nowrap text-[28px] font-bold leading-8 tracking-tight tabular-nums text-apex-text">{value}</strong>
        )}
        {label && tip && <InfoTip text={tip} about={label} />}
      </div>
      <span className="flex min-h-4 items-center gap-2 text-sm font-semibold leading-4 text-apex-muted">
        {label && <i aria-hidden="true" className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: TONE[tone].fill }} />}
        {label}
      </span>
    </div>
  );
}
