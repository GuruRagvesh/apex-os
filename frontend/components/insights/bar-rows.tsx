'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { TONE, type Tone } from './tokens';

export interface BarRow {
  key: string;
  label: ReactNode;
  /** Already formatted, e.g. "18 of 22". */
  valueText: string;
  /** Bar length is value out of max. Either null draws no bar. */
  value: number | null;
  max: number | null;
  tone?: Tone;
}

/** Horizontal bars with the value written next to each. */
export function BarRows({ rows, labelWidth = 120 }: { rows: BarRow[]; labelWidth?: number }) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => {
        const share = row.value != null && row.max ? Math.max(0, Math.min(1, row.value / row.max)) : 0;
        const fill = TONE[row.tone ?? 'neutral'].fill;
        return (
          <li
            key={row.key}
            className="grid min-h-[32px] items-center gap-3 text-sm"
            style={{ gridTemplateColumns: `${labelWidth}px minmax(0,1fr) 96px` }}
          >
            <span className="truncate text-apex-text">{row.label}</span>
            <span className="h-3 overflow-hidden rounded-full bg-[var(--bg-tertiary)]" aria-hidden="true">
              <span className="block h-full w-full origin-left rounded-full" style={{ transform: `scaleX(${share})`, background: fill }} />
            </span>
            <b className="text-right text-xs font-semibold tabular-nums text-apex-text">{row.valueText}</b>
          </li>
        );
      })}
    </ul>
  );
}

export interface CountLine {
  key: string;
  label: string;
  value: string;
  href?: string;
}

/** A plain list of "label … number" lines, optionally links. */
export function CountLines({ lines }: { lines: CountLine[] }) {
  return (
    <ul className="flex flex-col">
      {lines.map((line, i) => {
        const className = `flex min-h-[40px] items-center justify-between gap-3 text-sm text-apex-text ${i > 0 ? 'border-t border-[var(--border-subtle)]' : ''}`;
        const content = (
          <>
            <span>{line.label}</span>
            <b className="tabular-nums">{line.value}</b>
          </>
        );
        return (
          <li key={line.key}>
            {line.href ? (
              <Link href={line.href} className={`${className} rounded-control hover:text-[var(--accent-text)]`}>{content}</Link>
            ) : (
              <div className={className}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
