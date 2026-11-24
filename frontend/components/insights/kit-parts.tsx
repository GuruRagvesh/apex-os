'use client';

// Small shared pieces of the Night Blue kit.
//
// IconSquare       flat icon, white on a solid brand square (the one icon style).
// cardBoxStyle     white card box; with `flagged` the Needs-attention border and glow.
// NeedsAttention   the small "Needs attention" label shown on a flagged box.
// HiddenTable      a visually hidden table: the text alternative of a chart.
// DashboardNumber  a dashboard's number ("01") in digits whose zero has no slash.
import type { CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import { NB, NB_ALERT_SHADOW, NB_DIGITS_FONT, NB_RADIUS, NB_TEXT } from './tokens';

export function IconSquare({ icon: Icon, size = 36 }: { icon: LucideIcon; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.28), background: NB.brand, color: NB.onBrand }}
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={2} />
    </span>
  );
}

/** The box every KPI and chart card uses. Flagged: 2px alert border plus the alert glow; contents keep their colours. */
export function cardBoxStyle(flagged: boolean | undefined): CSSProperties {
  return {
    background: NB.card,
    borderRadius: NB_RADIUS,
    border: flagged ? `2px solid ${NB.alert}` : `1px solid ${NB.cardBorder}`,
    boxShadow: flagged ? NB_ALERT_SHADOW : undefined,
    color: NB.text,
  };
}

/** Wraps onto two lines in a card too narrow for it, rather than spilling out. */
export function NeedsAttention() {
  return (
    <span
      className="inline-flex max-w-full items-center rounded-[10px] px-2 py-0.5 text-center font-semibold leading-tight"
      style={{ fontSize: NB_TEXT.min, background: NB.alert, color: NB.onBrand }}
    >
      Needs attention
    </span>
  );
}

export interface HiddenTableProps {
  caption: string;
  columns: string[];
  rows: Array<Array<string>>;
}

/** Visually hidden, read by screen readers: the chart's numbers as a table. */
export function HiddenTable({ caption, columns, rows }: HiddenTableProps) {
  // The wrapper, not the table, is the visually hidden box: a table ignores width: 1px.
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A dashboard's number ("01" … "10"). The app font draws its zero with a slash,
 * which at label size reads as a mark drawn over the zero; these digits use a
 * font with a plain zero. The text stays "01" (copy and screen readers unchanged).
 */
export function DashboardNumber({ number, style }: { number: string; style?: CSSProperties }) {
  return <span style={{ fontFamily: NB_DIGITS_FONT, fontVariantNumeric: 'tabular-nums', ...style }}>{number}</span>;
}
