'use client';

import type { LucideIcon } from 'lucide-react';
import { TONE, type Tone } from './tokens';

export interface NumberTileProps {
  /** Already formatted: "42", "19 of 22", "7h 45m", "—". */
  value: string;
  label: string;
  sentence: string;
  /** How the number is counted; shown as the tile's tip. */
  rule?: string;
  icon: LucideIcon;
  tone?: Tone;
  loading?: boolean;
}

/** One big number, a short label, and one small line saying what counts. */
export function NumberTile({ value, label, sentence, rule, icon: Icon, tone = 'accent', loading }: NumberTileProps) {
  const colors = TONE[tone];
  return (
    <div
      title={rule}
      className="flex min-h-[120px] min-w-0 flex-col gap-1 rounded-card border border-[var(--section-border)] bg-[var(--surface-card)] p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex items-start justify-between gap-2">
        {loading ? (
          <span className="apex-skeleton block h-8 w-20 rounded-control" aria-label="Loading" />
        ) : (
          <strong className="min-w-0 break-words text-3xl font-extrabold tracking-tight tabular-nums text-apex-text">{value}</strong>
        )}
        <span
          aria-hidden="true"
          className="grid h-8 w-8 flex-none place-items-center rounded-control"
          style={{ background: colors.bg, color: colors.text }}
        >
          <Icon size={16} />
        </span>
      </div>
      <span className="text-md font-bold text-apex-text">{label}</span>
      <span className="text-xs font-medium text-apex-muted">{sentence}</span>
    </div>
  );
}
