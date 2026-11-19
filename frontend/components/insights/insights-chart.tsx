'use client';

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatNumber } from './format';
import { INK, TONE, type Tone } from './tokens';

export interface ChartSeries {
  key: string;
  label: string;
  tone: Tone;
  kind?: 'bar' | 'line';
  /** Bars with the same stack id sit on top of each other. */
  stackId?: string;
  dashed?: boolean;
}

export interface InsightsChartProps<T extends object> {
  data: T[];
  xKey: keyof T & string;
  series: ChartSeries[];
  height?: number;
  /** Turns an x value into its tick text. */
  xTick?: (value: string) => string;
  /** Turns a y value into its tick and tooltip text. */
  yFormat?: (value: number) => string;
  /** A vertical marker, e.g. the start time or today. x must be one of the x values. */
  marker?: { x: string; label: string } | null;
  ariaLabel: string;
}

/** Legend chips, drawn above the chart like the design boards. */
export function ChartLegend({ items }: { items: Array<{ label: string; tone: Tone; kind?: 'bar' | 'line' | 'marker' }> }) {
  return (
    <div className="mb-3 flex flex-wrap gap-4">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-2 text-xs font-medium text-apex-muted">
          {item.kind === 'line' || item.kind === 'marker' ? (
            <i className="inline-block h-0.5 w-3" style={{ background: item.kind === 'marker' ? INK.secondary : TONE[item.tone].fill }} />
          ) : (
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: TONE[item.tone].fill }} />
          )}
          {item.label}
        </span>
      ))}
    </div>
  );
}

/** Recharts bars and lines in theme colours. Null values leave a gap, never a zero. */
export function InsightsChart<T extends object>({ data, xKey, series, height = 220, xTick, yFormat, marker, ariaLabel }: InsightsChartProps<T>) {
  const format = yFormat ?? ((v: number) => formatNumber(v));
  const labels = Object.fromEntries(series.map((s) => [s.key, s.label]));
  return (
    <div>
      <ChartLegend
        items={[
          ...series.map((s) => ({ label: s.label, tone: s.tone, kind: s.kind })),
          ...(marker ? [{ label: marker.label, tone: 'neutral' as Tone, kind: 'marker' as const }] : []),
        ]}
      />
      <div role="img" aria-label={ariaLabel} style={{ height }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={INK.grid} />
            <XAxis
              dataKey={xKey}
              tickFormatter={xTick}
              tick={{ fill: INK.secondary, fontSize: 12 }}
              axisLine={{ stroke: INK.grid }}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={8}
            />
            <YAxis
              tickFormatter={(v: number) => format(v)}
              tick={{ fill: INK.secondary, fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
              width={48}
            />
            <Tooltip
              cursor={{ fill: 'var(--bg-tertiary)' }}
              contentStyle={{
                background: INK.elevated,
                border: `1px solid ${INK.border}`,
                borderRadius: 8,
                color: INK.primary,
                fontSize: 12,
              }}
              labelStyle={{ color: INK.primary, fontWeight: 600 }}
              labelFormatter={(label) => (xTick ? xTick(String(label)) : String(label))}
              formatter={(value, name) => [value == null ? '—' : format(Number(value)), labels[String(name)] ?? String(name)]}
            />
            {marker && <ReferenceLine x={marker.x} stroke={INK.secondary} strokeDasharray="4 4" />}
            {series.map((s) =>
              s.kind === 'line' ? (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  name={s.key}
                  type="monotone"
                  stroke={TONE[s.tone].fill}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? '4 4' : undefined}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ) : (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.key}
                  stackId={s.stackId}
                  fill={TONE[s.tone].fill}
                  radius={s.stackId ? 0 : [4, 4, 0, 0]}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
