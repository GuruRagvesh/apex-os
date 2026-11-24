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
//   3 wide    DepartmentColumnChart  by department (ColumnChart keeping every label; `stacked` when parts add to a whole)
//   4 narrow  ScatterChart           two measures, one labelled dot per department or person
//   5 wide    LineChart              a rate or level over time
//   6 narrow  HorizontalBarChart     a second comparison by department
//
// Shared row shape: { label: string, [seriesKey]: number | null }. null is a gap, never 0.
import { useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Customized,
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
import { UPRIGHT_LABEL_BELOW, UPRIGHT_LABEL_MAX, fitFontSize, measuredTextWidth, placeScatterLabels, textWidth, uprightCategoryLabel, valueAxisWidth, wrapCategoryLabel, type WrappedLabel } from './chart-layout';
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
        <li key={item.label} className="flex min-w-0 items-start gap-1.5" style={{ fontSize: NB_TEXT.axis, color: NB.muted }}>
          <i className="mt-[3px] inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: item.colour }} />
          <span className="min-w-0 break-words">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** Legend on top, the drawing filling the rest of the card body, and the hidden table. */
function ChartBox({ ariaLabel, legend, table, children, categoryAxis }: {
  ariaLabel: string;
  legend?: ReactNode;
  table: ReactNode;
  children: ReactNode;
  /** The axis that lists categories, and how many: every one must show a label (checked by verify-insights-layout). */
  categoryAxis?: { axis: 'x' | 'y'; count: number };
}) {
  return (
    <figure
      className="flex h-full min-h-0 flex-col gap-2"
      data-nb-category-axis={categoryAxis?.axis}
      data-nb-categories={categoryAxis?.count}
    >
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

const TICK_LINE_HEIGHT = 14;

/** Every value a value axis must fit: each number, and each row's total when stacked. */
function axisValues(rows: ChartRow[], series: ChartSeries[], stacked: boolean | undefined): number[] {
  return rows.flatMap((r) => {
    const values = series.map((s) => r[s.key]).filter((v): v is number => typeof v === 'number');
    return stacked ? [values.reduce((t, v) => t + v, 0)] : values;
  });
}

/** A category tick drawn as one or more lines, at its own size (worked out by wrapCategoryLabel). */
function WrappedTick({ x, y, index, labels, axis, upright }: { x?: number; y?: number; index?: number; labels: WrappedLabel[]; axis: 'x' | 'y'; upright?: boolean }) {
  const own = labels[index ?? 0];
  if (x == null || y == null || !own?.lines.length) return null;
  if (upright) {
    // Rotated to read bottom to top, ending just under the axis; extra lines sit side by side.
    const lineGap = own.fontSize + 1;
    const first = -((own.lines.length - 1) * lineGap) / 2;
    return (
      <text transform={`translate(${x},${y + 4}) rotate(-90)`} textAnchor="end" fill={AXIS_TICK.fill} fontSize={own.fontSize} data-nb-axis-tick="">
        {own.lines.map((line, i) => (
          <tspan key={i} x={0} y={first + i * lineGap} dy="0.32em">
            {line}
          </tspan>
        ))}
      </text>
    );
  }
  const firstDy = axis === 'x' ? '0.71em' : `${0.32 * own.fontSize - ((own.lines.length - 1) * TICK_LINE_HEIGHT) / 2}px`;
  return (
    <text x={x} y={y} textAnchor={axis === 'x' ? 'middle' : 'end'} fill={AXIS_TICK.fill} fontSize={own.fontSize} data-nb-axis-tick="">
      {own.lines.map((line, i) => (
        <tspan key={i} x={x} dy={i === 0 ? firstDy : TICK_LINE_HEIGHT}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

function ColumnChartBase({ rows, series, stacked, ariaLabel, valueFormat, categories }: ColumnChartProps & { categories?: boolean }) {
  const [boxWidth, setBoxWidth] = useState(0);
  const yWidth = valueAxisWidth(axisValues(rows, series, stacked), (v) => fmt(valueFormat, v), NB_TEXT.axis);
  const margin = { top: 4, right: 4, bottom: 0, left: 0 };
  // Category axis: every label is shown, wrapped to the width of its column.
  const band = rows.length ? (boxWidth - yWidth - margin.left - margin.right) / rows.length : 0;
  // Columns too narrow for a word across (many departments on a phone): labels stand upright.
  const upright = categories && band > 0 && band < UPRIGHT_LABEL_BELOW;
  const labels = categories && band > 0
    ? rows.map((r) => (upright ? uprightCategoryLabel(r.label, UPRIGHT_LABEL_MAX, NB_TEXT.axis, NB_TEXT.axisFloor) : wrapCategoryLabel(r.label, band - 4, NB_TEXT.axis, NB_TEXT.axisFloor)))
    : [];
  const xHeight = !labels.length
    ? 30
    : upright
      ? Math.ceil(Math.max(...labels.flatMap((l) => l.lines.map((line) => measuredTextWidth(line, l.fontSize))))) + 10
      : Math.max(...labels.map((l) => l.lines.length)) * TICK_LINE_HEIGHT + 10;
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={series.map((s, i) => ({ label: s.label, colour: seriesColour(i) }))} />}
      table={seriesTable(ariaLabel, rows, series, valueFormat)}
      categoryAxis={categories ? { axis: 'x', count: rows.length } : undefined}
    >
      <ResponsiveContainer width="100%" height="100%" onResize={categories ? (w: number) => setBoxWidth(w) : undefined}>
        <BarChart data={rows} margin={margin} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke={NB.track} />
          {categories ? (
            <XAxis dataKey="label" tick={<WrappedTick labels={labels} axis="x" upright={upright} />} tickLine={false} axisLine={{ stroke: NB.track }} interval={0} height={xHeight} />
          ) : (
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: NB.track }} interval="preserveStartEnd" minTickGap={6} />
          )}
          <YAxis width={yWidth} tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(valueFormat, v)} />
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

/** Slot 1: totals by day or month. Dates are thinned when they would collide. */
export function ColumnChart(props: ColumnChartProps) {
  return <ColumnChartBase {...props} />;
}

/** Slot 3: the same column chart with departments on the x axis. Every department keeps its label, wrapped to its column. */
export function DepartmentColumnChart(props: ColumnChartProps) {
  return <ColumnChartBase {...props} categories />;
}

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

/** Smallest height of the donut's drawing (the ring stays readable; matches the layout check's 96px ring with margin). */
const DONUT_MIN_HEIGHT = 120;

export function DonutChart({ slices, centreValue, centreLabel, ariaLabel, valueFormat }: DonutChartProps) {
  const total = slices.reduce((t, s) => t + s.value, 0);
  const pct = (v: number) => (total > 0 ? `${Math.round((v / total) * 100)}%` : DASH);
  return (
    <figure className="flex h-full min-h-0 flex-col gap-3">
      {/* A size container: the centre number is sized to the hole (about 57% of the
          drawing's shorter side; 48cqmin leaves a margin) and its small label is left out
          when the hole is too small for it (the legend and the table still say it).
          The drawing keeps at least DONUT_MIN_HEIGHT: a long legend (one row per
          department) scrolls instead of squeezing the ring away. */}
      <div role="img" aria-label={ariaLabel} className="relative flex-1 [container-type:size]" style={{ minHeight: DONUT_MIN_HEIGHT }}>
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
          <span className="font-bold tabular-nums" style={{ fontSize: fitFontSize(centreValue, '48cqmin', NB_TEXT.title, NB_TEXT.min), color: NB.text }}>
            {centreValue}
          </span>
          <span className="[@container(max-height:120px)]:hidden [@container(max-width:120px)]:hidden" style={{ fontSize: NB_TEXT.min, color: NB.muted }}>
            {centreLabel}
          </span>
        </div>
      </div>
      {/* Scrolls when it has more rows than fit under the drawing. Focusable so a
          keyboard can scroll it; its rows are hidden from screen readers, which read
          the table below instead. */}
      <div data-nb-scroll="legend" tabIndex={0} role="group" aria-label={`${ariaLabel}: legend`} className="min-h-0 shrink overflow-y-auto">
        <ul className="flex flex-col gap-1" aria-hidden="true">
          {slices.map((s, i) => (
            <li key={s.label} className="flex min-w-0 items-center gap-1.5" style={{ fontSize: NB_TEXT.axis, color: NB.text }}>
              <i className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: seriesColour(i) }} />
              <span className="min-w-0 flex-1 break-words">{s.label}</span>
              <span className="font-bold tabular-nums">{fmt(valueFormat, s.value)}</span>
              <span className="w-9 text-right tabular-nums" style={{ color: NB.muted }}>
                {pct(s.value)}
              </span>
            </li>
          ))}
        </ul>
      </div>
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

/** Dot area (ZAxis range) and the radius it gives. */
const DOT_AREA = 90;
const DOT_RADIUS = Math.sqrt(DOT_AREA / Math.PI);

/**
 * The dots' names, drawn after every dot is placed (recharts <Customized> receives the
 * chart's state). Each name sits where it touches no other name, no dot and no edge;
 * a dot with no free spot keeps its name in the tooltip and the hidden table.
 */
function ScatterLabels(props: any) {
  const dots: Array<{ cx: number; cy: number; payload: ScatterPoint }> = props.formattedGraphicalItems?.[0]?.props?.points ?? [];
  const offset = props.offset;
  if (!dots.length || !offset || !props.width) return null;
  const bounds = { left: offset.left + 1, top: 1, right: props.width - 1, bottom: offset.top + offset.height - 1 };
  const placed = placeScatterLabels(
    dots.map((d) => ({ cx: d.cx, cy: d.cy, label: d.payload.label })),
    bounds,
    NB_TEXT.min,
    DOT_RADIUS,
  );
  return (
    <g aria-hidden="true">
      {placed.map((at, i) =>
        at ? (
          <text key={i} x={at.x} y={at.y} textAnchor={at.anchor} fill={NB.text} fontSize={NB_TEXT.min} pointerEvents="none">
            {dots[i].payload.label}
          </text>
        ) : null,
      )}
    </g>
  );
}

export function ScatterChart({ points, xLabel, yLabel, xFormat, yFormat, ariaLabel }: ScatterChartProps) {
  const yWidth = valueAxisWidth(points.map((p) => p.y), (v) => fmt(yFormat, v), NB_TEXT.axis);
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={[{ label: `${xLabel} (across) · ${yLabel} (up)`, colour: seriesColour(0) }]} />}
      table={<HiddenTable caption={ariaLabel} columns={['', xLabel, yLabel]} rows={points.map((p) => [p.label, fmt(xFormat, p.x), fmt(yFormat, p.y)])} />}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ReScatterChart margin={{ top: 16, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={NB.track} />
          {/* The axis padding keeps the outer dots, and so their names, off the chart's edges. */}
          <XAxis type="number" dataKey="x" name={xLabel} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: NB.track }} tickFormatter={(v: number) => fmt(xFormat, v)} domain={['auto', 'auto']} padding={{ left: 16, right: 16 }} />
          <YAxis type="number" dataKey="y" name={yLabel} width={yWidth} tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(yFormat, v)} padding={{ top: 18, bottom: 10 }} />
          <ZAxis range={[DOT_AREA, DOT_AREA]} />
          <Tooltip cursor={{ stroke: NB.silver }} content={<ScatterTip xLabel={xLabel} yLabel={yLabel} xFormat={xFormat} yFormat={yFormat} />} />
          <Scatter data={points} fill={seriesColour(0)} isAnimationActive={false} />
          <Customized component={ScatterLabels} />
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
  const yWidth = valueAxisWidth(axisValues(rows, series, false), (v) => fmt(valueFormat, v), NB_TEXT.axis);
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={series.map((s, i) => ({ label: s.label, colour: seriesColour(i) }))} />}
      table={seriesTable(ariaLabel, rows, series, valueFormat)}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ReLineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={NB.track} />
          {/* The padding keeps the first date clear of the value axis's lowest number. */}
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: NB.track }} interval="preserveStartEnd" minTickGap={6} padding={{ left: 16, right: 16 }} />
          <YAxis width={yWidth} tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(valueFormat, v)} />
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
  const [boxWidth, setBoxWidth] = useState(0);
  // The label column: as wide as the longest label, at most 40% of the chart; longer labels wrap.
  const longest = Math.max(0, ...rows.map((r) => textWidth(r.label, NB_TEXT.axis)));
  const yWidth = Math.ceil(Math.max(48, Math.min(longest + 10, boxWidth ? boxWidth * 0.4 : 112)));
  const labels = rows.map((r) => wrapCategoryLabel(r.label, yWidth - 8, NB_TEXT.axis, NB_TEXT.axisFloor));
  return (
    <ChartBox
      ariaLabel={ariaLabel}
      legend={<Legend items={series.map((s, i) => ({ label: s.label, colour: seriesColour(i) }))} />}
      table={seriesTable(ariaLabel, rows, series, valueFormat)}
      categoryAxis={{ axis: 'y', count: rows.length }}
    >
      <ResponsiveContainer width="100%" height="100%" onResize={(w: number) => setBoxWidth(w)}>
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid horizontal={false} stroke={NB.track} />
          <XAxis type="number" tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => fmt(valueFormat, v)} />
          <YAxis type="category" dataKey="label" tick={<WrappedTick labels={labels} axis="y" />} tickLine={false} axisLine={false} width={yWidth} interval={0} />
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
