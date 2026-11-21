'use client';

// The six Night Blue chart components (recharts). Each one:
//   - takes rows already counted by the server (the browser never works a number out);
//   - colours its series from NB_SERIES, in order;
//   - draws no text under 11.5px;
//   - has an aria-label and a visually hidden table as its text alternative.
//
// Slot → component
//   1 wide    ColumnChart            totals by day or month (grouped, or `stacked`)
//   2 narrow  DonutChart             split by category; total in the centre; legend with value and %
//   3 wide    DepartmentColumnChart  by department (= ColumnChart; `stacked` when parts add to a whole)
//   4 narrow  ScatterChart           two measures, one labelled dot per department or person
//   5 wide    LineChart              a rate or level over time
//   6 narrow  HorizontalBarChart     a second comparison by department
//
// Shared row shape: { label: string, [seriesKey]: number | null }. null is a gap, never 0.
import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart as ReLineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart as ReScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { DASH, formatNumber } from './format';
import { HiddenTable } from './kit-parts';
import { NB, NB_TEXT, seriesColour } from './tokens';

export interface ChartSeries {
  key: string;
  label: string;
}

export type ChartRow = { label: string } & Record<string, string | number | null>;

interface CommonProps {
  /** One sentence naming what the chart shows; read by screen readers. */
  ariaLabel: string;
  /** Number → text for ticks, tooltips and the hidden table. Defaults to formatNumber. */
  valueFormat?: (value: number) => string;
}

const AXIS_TICK = { fill: NB.muted, fontSize: NB_TEXT.axis };
const TOOLTIP_STYLE = {
  contentStyle: { background: NB.card, border: `1px solid ${NB.cardBorder}`, borderRadius: 10, fontSize: NB_TEXT.axis, color: NB.text },
  labelStyle: { color: NB.text, fontWeight: 700 },
  itemStyle: { color: NB.text },
};

const fmt = (format: ((v: number) => string) | undefined, value: unknown) =>
  typeof value === 'number' ? (format ?? formatNumber)(value) : DASH;

function Legend({ items }: { items: Array<{ label: string; colour: string }> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-hidden="true">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5" style={{ fontSize: NB_TEXT.axis, color: NB.muted }}>
          <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: item.colour }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/** Legend on top, the drawing filling the rest of the card body, and the hidden table. */
function ChartBox({ ariaLabel, legend, table, children }: { ariaLabel: string; legend?: ReactNode; table: ReactNode; children: ReactNode }) {
  return (
    <figure className="flex h-full min-h-0 flex-col gap-2">
      {legend}
      <div role="img" aria-label={ariaLabel} className="min-h-0 flex-1">
        {children}
      </div>
      {table}
    </figure>
  );
}

function seriesTable(caption: string, rows: ChartRow[], series: ChartSeries[], format?: (v: number) => string) {
  return (
    <HiddenTable
      caption={caption}
      columns={['', ...series.map((s) => s.label)]}
      rows={rows.map((r) => [r.label, ...series.map((s) => fmt(format, r[s.key]))])}
    />
  );
}

// ── 1 / 3: ColumnChart ──────────────────────────────────────────────────────

export interface ColumnChartProps extends CommonProps {
  rows: ChartRow[];
  series: ChartSeries[];
  /** Stack the series (use when the parts add up to a whole). Default: side by side. */
  stacked?: boolean;
}

export function ColumnChart({ rows, series, stacked, ariaLabel, valueFormat }: ColumnChartProps) {
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={series.map((s, i) => ({ label: s.label, colour: seriesColour(i) }))} />}
      table={seriesTable(ariaLabel, rows, series, valueFormat)}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -12 }} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke={NB.track} />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: NB.track }} interval="preserveStartEnd" minTickGap={6} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(valueFormat, v)} />
          <Tooltip {...TOOLTIP_STYLE} cursor={{ fill: NB.track }} formatter={(v: unknown) => fmt(valueFormat, v)} />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={seriesColour(i)}
              stackId={stacked ? 'stack' : undefined}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={36}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
}

/** Slot 3: the same column chart, with departments on the x axis. */
export const DepartmentColumnChart = ColumnChart;

// ── 2: DonutChart ───────────────────────────────────────────────────────────

export interface DonutSlice {
  label: string;
  value: number;
}

export interface DonutChartProps extends CommonProps {
  slices: DonutSlice[];
  /** Text in the centre: usually the total. */
  centreValue: string;
  centreLabel: string;
}

export function DonutChart({ slices, centreValue, centreLabel, ariaLabel, valueFormat }: DonutChartProps) {
  const total = slices.reduce((t, s) => t + s.value, 0);
  const pct = (v: number) => (total > 0 ? `${Math.round((v / total) * 100)}%` : DASH);
  return (
    <figure className="flex h-full min-h-0 flex-col gap-3">
      <div role="img" aria-label={ariaLabel} className="relative min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="92%" paddingAngle={1} stroke={NB.card} isAnimationActive={false}>
              {slices.map((s, i) => (
                <Cell key={s.label} fill={seriesColour(i)} />
              ))}
            </Pie>
            <Tooltip {...TOOLTIP_STYLE} formatter={(v: unknown) => fmt(valueFormat, v)} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
          <span className="font-bold tabular-nums" style={{ fontSize: NB_TEXT.title, color: NB.text }}>
            {centreValue}
          </span>
          <span style={{ fontSize: NB_TEXT.min, color: NB.muted }}>{centreLabel}</span>
        </div>
      </div>
      <ul className="flex flex-col gap-1" aria-hidden="true">
        {slices.map((s, i) => (
          <li key={s.label} className="flex min-w-0 items-center gap-1.5" style={{ fontSize: NB_TEXT.axis, color: NB.text }}>
            <i className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: seriesColour(i) }} />
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <span className="font-bold tabular-nums">{fmt(valueFormat, s.value)}</span>
            <span className="w-9 text-right tabular-nums" style={{ color: NB.muted }}>
              {pct(s.value)}
            </span>
          </li>
        ))}
      </ul>
      <HiddenTable
        caption={ariaLabel}
        columns={['', 'Value', 'Share']}
        rows={[...slices.map((s) => [s.label, fmt(valueFormat, s.value), pct(s.value)]), ['Total', centreValue, total > 0 ? '100%' : DASH]]}
      />
    </figure>
  );
}

// ── 4: ScatterChart ─────────────────────────────────────────────────────────

export interface ScatterPoint {
  label: string;
  x: number;
  y: number;
}

export interface ScatterChartProps extends Omit<CommonProps, 'valueFormat'> {
  points: ScatterPoint[];
  xLabel: string;
  yLabel: string;
  xFormat?: (value: number) => string;
  yFormat?: (value: number) => string;
}

function ScatterTip({ active, payload, xLabel, yLabel, xFormat, yFormat }: any) {
  const point: ScatterPoint | undefined = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div style={{ ...TOOLTIP_STYLE.contentStyle, padding: '8px 10px' }}>
      <p className="font-bold">{point.label}</p>
      <p>{xLabel}: {fmt(xFormat, point.x)}</p>
      <p>{yLabel}: {fmt(yFormat, point.y)}</p>
    </div>
  );
}

/** One line of text above a dot (recharts would wrap "Dept Name" onto two lines). */
function PointLabel(props: any) {
  const { x, y, width, value } = props;
  if (x == null || y == null) return null;
  return (
    <text x={Number(x) + Number(width ?? 0) / 2} y={Number(y) - 6} textAnchor="middle" fill={NB.text} fontSize={NB_TEXT.min}>
      {String(value ?? '')}
    </text>
  );
}

export function ScatterChart({ points, xLabel, yLabel, xFormat, yFormat, ariaLabel }: ScatterChartProps) {
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={[{ label: `${xLabel} (across) · ${yLabel} (up)`, colour: seriesColour(0) }]} />}
      table={<HiddenTable caption={ariaLabel} columns={['', xLabel, yLabel]} rows={points.map((p) => [p.label, fmt(xFormat, p.x), fmt(yFormat, p.y)])} />}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ReScatterChart margin={{ top: 16, right: 16, bottom: 0, left: -12 }}>
          <CartesianGrid stroke={NB.track} />
          <XAxis type="number" dataKey="x" name={xLabel} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: NB.track }} tickFormatter={(v: number) => fmt(xFormat, v)} domain={['auto', 'auto']} />
          <YAxis type="number" dataKey="y" name={yLabel} tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(yFormat, v)} />
          <ZAxis range={[90, 90]} />
          <Tooltip cursor={{ stroke: NB.silver }} content={<ScatterTip xLabel={xLabel} yLabel={yLabel} xFormat={xFormat} yFormat={yFormat} />} />
          <Scatter data={points} fill={seriesColour(0)} isAnimationActive={false}>
            <LabelList dataKey="label" content={PointLabel} />
          </Scatter>
        </ReScatterChart>
      </ResponsiveContainer>
    </ChartBox>
  );
}

// ── 5: LineChart ────────────────────────────────────────────────────────────

export interface LineChartProps extends CommonProps {
  rows: ChartRow[];
  series: ChartSeries[];
}

export function LineChart({ rows, series, ariaLabel, valueFormat }: LineChartProps) {
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={series.map((s, i) => ({ label: s.label, colour: seriesColour(i) }))} />}
      table={seriesTable(ariaLabel, rows, series, valueFormat)}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ReLineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid vertical={false} stroke={NB.track} />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: NB.track }} interval="preserveStartEnd" minTickGap={6} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(valueFormat, v)} />
          <Tooltip {...TOOLTIP_STYLE} formatter={(v: unknown) => fmt(valueFormat, v)} />
          {series.map((s, i) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={seriesColour(i)}
              strokeWidth={2.5}
              dot={{ r: 3, fill: seriesColour(i) }}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </ReLineChart>
      </ResponsiveContainer>
    </ChartBox>
  );
}

// ── 6: HorizontalBarChart ───────────────────────────────────────────────────

export interface HorizontalBarChartProps extends CommonProps {
  rows: ChartRow[];
  series: ChartSeries[];
  stacked?: boolean;
}

export function HorizontalBarChart({ rows, series, stacked, ariaLabel, valueFormat }: HorizontalBarChartProps) {
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={series.map((s, i) => ({ label: s.label, colour: seriesColour(i) }))} />}
      table={seriesTable(ariaLabel, rows, series, valueFormat)}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid horizontal={false} stroke={NB.track} />
          <XAxis type="number" tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(valueFormat, v)} />
          <YAxis type="category" dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} width={96} />
          <Tooltip {...TOOLTIP_STYLE} cursor={{ fill: NB.track }} formatter={(v: unknown) => fmt(valueFormat, v)} />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={seriesColour(i)}
              stackId={stacked ? 'stack' : undefined}
              radius={!stacked || i === series.length - 1 ? [0, 4, 4, 0] : 0}
              maxBarSize={22}
              background={i === 0 ? { fill: NB.track, radius: 4 } : undefined}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
}
