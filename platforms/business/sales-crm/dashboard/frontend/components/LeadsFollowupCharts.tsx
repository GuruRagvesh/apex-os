"use client";

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { Search } from "lucide-react";
import type { DashboardGroupBy, LeadsFollowupVisuals } from "@apex/sales-crm-shared";
import { axisTicks } from "./DashboardCharts";
import styles from "../styles/sales-analytics.module.css";

/**
 * The Leads & Follow-up charts (redesign, 2026-12-01). Presentation only: every number arrives aggregated from the server. Each chart
 * measures its own container (ResizeObserver) and redraws at the new size, keeps every data bucket (only axis labels are thinned), gives
 * exact values in tooltips and in a hidden data list, and scrolls inside its card only when the data genuinely needs more room.
 */

type Bucket = { key: string; label: string };

/** The element's content size, kept current as it resizes. Falls back to `fallback` before layout (and in tests without layout). */
export function useSize<T extends HTMLElement>(fallback: { width: number; height: number }): [RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState(fallback);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => {
      const width = node.clientWidth, height = node.clientHeight;
      if (width > 0) setSize((current) => (current.width === width && current.height === (height || current.height) ? current : { width, height: height || current.height }));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

const pct = (value: number) => `${Number.isInteger(value) ? value : value.toFixed(1)}%`;

/** Axis labels for the buckets: short months (with the year when the range crosses years), the week range, or the day. */
export function bucketLabels(buckets: Bucket[], granularity: DashboardGroupBy): { labels: string[]; years: string } {
  const years = [...new Set(buckets.map((bucket) => bucket.key.slice(0, 4)))];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const labels = buckets.map((bucket) => {
    if (granularity !== "month") return bucket.label;
    const month = months[Number(bucket.key.slice(5, 7)) - 1] ?? bucket.label;
    return years.length > 1 ? `${month} '${bucket.key.slice(2, 4)}` : month;
  });
  return { labels, years: years.length > 1 ? `${years[0]}–${years.at(-1)}` : years[0] ?? "" };
}

export interface AreaSeries { id: string; name: string; values: number[]; color: string; tip?: (index: number) => string }

/**
 * An area / line chart that fills its card: a clear line, a faint gradient fill fading to transparent, hollow markers, subtle grid lines,
 * exact values above the points (one series) or in tooltips (several). X labels are thinned so they never overlap; every bucket keeps its
 * point. It scrolls sideways only when the buckets cannot fit at a readable spacing.
 */
export function AreaChart({ label, buckets, labels, series, percent = false, pointLabels = series.length === 1, height = 268 }: {
  label: string; buckets: Bucket[]; labels?: string[]; series: AreaSeries[]; percent?: boolean; pointLabels?: boolean; height?: number;
}) {
  const [frame, size] = useSize<HTMLDivElement>({ width: 560, height });
  const gradient = useId().replace(/:/g, "");
  if (!buckets.length) return <p className={styles.state} role="status">No intervals in this range.</p>;
  const names = labels ?? buckets.map((bucket) => bucket.label);
  const margin = { left: 40, right: 18, top: 26, bottom: 34 };
  const minStep = 26;
  const width = Math.max(size.width, margin.left + margin.right + minStep * Math.max(buckets.length - 1, 1));
  const plotW = width - margin.left - margin.right, plotH = height - margin.top - margin.bottom;
  const max = percent ? 100 : axisTicks(Math.max(1, ...series.flatMap((s) => s.values))).at(-1) ?? 1;
  const ticks = percent ? [0, 25, 50, 75, 100] : axisTicks(max);
  const x = (i: number) => margin.left + (buckets.length === 1 ? plotW / 2 : (i * plotW) / (buckets.length - 1));
  const y = (v: number) => margin.top + (1 - v / max) * plotH;
  const step = buckets.length > 1 ? plotW / (buckets.length - 1) : plotW;
  const widest = Math.max(...names.map((name) => name.length)) * 6.4 + 10;
  const every = Math.max(1, Math.ceil(widest / step));
  const fillOpacity = series.length > 1 ? 0.1 : 0.22;
  return (
    <div className={styles.chartFrame}>
      <div ref={frame} className={styles.areaFrame} tabIndex={0} role="region" aria-label={label}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className={styles.areaSvg}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.id} id={`${gradient}-${s.id}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={fillOpacity} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((tick) => (
            <g key={tick}>
              <line className={styles.gridLine} x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} />
              <text className={styles.axisText} x={margin.left - 6} y={y(tick) + 4} textAnchor="end">{percent ? `${tick}%` : tick}</text>
            </g>
          ))}
          {/* Every bucket keeps its point; only every n-th label is written so labels never overlap. */}
          {names.map((name, i) => (i % every === 0
            ? <text key={buckets[i].key} className={styles.axisText} x={x(i)} y={height - 10} textAnchor={i === 0 && buckets.length > 1 ? "start" : i === names.length - 1 && buckets.length > 1 ? "end" : "middle"}>{name}</text>
            : null))}
          {series.map((s) => {
            const points = s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
            const area = `M${x(0)},${y(0)} ${s.values.map((v, i) => `L${x(i)},${y(v)}`).join(" ")} L${x(s.values.length - 1)},${y(0)} Z`;
            return (
              <g key={s.id}>
                <path d={area} fill={`url(#${gradient}-${s.id})`} stroke="none" />
                <polyline points={points} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                {s.values.map((v, i) => (
                  <g key={i}>
                    <circle cx={x(i)} cy={y(v)} r={4.5} className={styles.hollowPoint} stroke={s.color}>
                      <title>{s.tip ? s.tip(i) : `${s.name}, ${names[i]}: ${percent ? pct(v) : v}`}</title>
                    </circle>
                    {pointLabels && <text className={styles.pointText} x={x(i)} y={y(v) - 10} textAnchor="middle">{percent ? pct(v) : v}</text>}
                  </g>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
      <ul className="sr-only" aria-label={`${label}, values`}>
        {buckets.map((bucket, i) => <li key={bucket.key}>{`${bucket.label}: ${series.map((s) => `${series.length > 1 ? `${s.name} ` : ""}${percent ? pct(s.values[i] ?? 0) : s.values[i] ?? 0}`).join(", ")}`}</li>)}
      </ul>
    </div>
  );
}

/** Person slots in view: six on desktop and laptop, fewer when each slot would be under 60px. */
export function visibleSlots(width: number): number {
  return Math.max(2, Math.min(6, Math.floor(width / 60)));
}

/** A bounded blue scale (six shades) normalised to the values on screen; zero is a neutral pale blue-grey. Equal values share one shade. */
export function shadeOf(value: number, values: readonly number[], shades = 6): number {
  if (value <= 0) return 0;
  const positive = values.filter((v) => v > 0);
  const max = Math.max(...positive), min = Math.min(...positive);
  if (max === min) return Math.ceil(shades / 2);
  return Math.min(shades, Math.max(1, Math.ceil(((value - min) / (max - min)) * (shades - 1)) + 1));
}

/**
 * Leads by person: vertical columns, six equal person slots in view on desktop and laptop (fewer where six would be unreadably narrow),
 * the rest through a horizontal scroller inside the card. The Y axis stays fixed outside the scroller. Heights are proportional to the
 * counts; the colour comes from the bounded blue scale.
 */
export function PersonColumns({ label, rows, onSelect }: { label: string; rows: Array<{ key: string; label: string; value: number }>; onSelect?: (key: string) => void }) {
  const [viewport, size] = useSize<HTMLDivElement>({ width: 480, height: 0 });
  if (!rows.length) return <p className={styles.state} role="status">No people in this view.</p>;
  const values = rows.map((row) => row.value);
  const ticks = axisTicks(Math.max(1, ...values));
  const top = ticks.at(-1) ?? 1;
  const slot = size.width / visibleSlots(size.width);
  return (
    <div className={styles.columnsChart}>
      <div className={styles.columnsAxis} aria-hidden="true">
        {ticks.map((tick) => <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>{tick}</span>)}
      </div>
      <div ref={viewport} className={styles.columnsViewport} tabIndex={0} role="region" aria-label={label}>
        <ol className={styles.columnsTrack} style={{ width: `${slot * rows.length}px`, gridTemplateColumns: `repeat(${rows.length}, ${slot}px)` }} aria-label={label}>
          {rows.map((row) => {
            const tip = `${row.label}: ${row.value} lead${row.value === 1 ? "" : "s"}`;
            const bar = (
              <>
                <span className={styles.personPlot}>
                  <span className={`${styles.personBar} ${styles[`shade${shadeOf(row.value, values)}`]}`} style={{ height: `${(row.value / top) * 100}%` }}>
                    <span className={styles.personValue}>{row.value}</span>
                  </span>
                </span>
                <span className={styles.personName} title={row.label}>{row.label}</span>
              </>
            );
            return (
              <li key={row.key} className={styles.personSlot} title={tip}>
                {onSelect
                  ? <button type="button" className={styles.personButton} onClick={() => onSelect(row.key)} aria-label={`Show only ${row.label}: ${row.value} lead${row.value === 1 ? "" : "s"}`}>{bar}</button>
                  : <div className={styles.personButton} aria-label={tip}>{bar}</div>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/**
 * Leads by stage: one thick bar per stage in the CRM's fixed order (zeros kept), about seven rows in view with the rest scrolling inside
 * the card. The filled length is the count; the count sits inside a long enough bar, otherwise just after it; the share has its own column.
 */
export function StageBars({ label, rows }: { label: string; rows: LeadsFollowupVisuals["leadsByStage"] }) {
  const max = Math.max(1, ...rows.map((row) => row.leads));
  return (
    <ul className={styles.stageList} aria-label={label}>
      {rows.map((row) => {
        const share = row.leads / max;
        const inside = share >= 0.2;
        return (
          <li key={row.stage} className={styles.stageRow} title={`${row.stage}: ${row.leads} lead${row.leads === 1 ? "" : "s"} (${pct(row.percent)})`} aria-label={`${row.stage}: ${row.leads} leads, ${pct(row.percent)}`}>
            <span className={styles.stageName}>{row.stage}</span>
            <span className={styles.stageTrack} aria-hidden="true">
              {row.leads > 0 && <span className={styles.stageFill} style={{ width: `${share * 100}%` }}>{inside ? <span className={styles.stageCountIn}>{row.leads}</span> : null}</span>}
              {!inside && <span className={styles.stageCountOut}>{row.leads}</span>}
            </span>
            <span className={styles.stagePercent} aria-hidden="true">{pct(row.percent)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The person-by-time heatmap: exact values in every cell (zeros too), the Person header and the name column stay put while the time columns
 * scroll sideways, and the time header stays put while the people scroll. `due` uses the restrained amber / orange / red scale.
 */
export function StickyHeatmap({ label, rows, columns, tone, onCell, cellTip }: {
  label: string; rows: Array<{ id: string; label: string; counts: number[] }>; columns: string[]; tone: "created" | "due";
  onCell?: (row: { id: string; label: string }) => void; cellTip: (row: { label: string; counts: number[] }, index: number) => string;
}) {
  if (!rows.length) return <p className={styles.state} role="status">No people in this view.</p>;
  const all = rows.flatMap((row) => row.counts);
  return (
    <div className={styles.chartFrame}>
      <div className={styles.stickyHeat} tabIndex={0} role="region" aria-label={label}>
        <table className={`${styles.heatGrid} ${tone === "due" ? styles.heatDue : styles.heatCreated}`}>
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              <th scope="col" className={styles.heatCorner}>Person</th>
              {columns.map((column, i) => <th key={`${column}-${i}`} scope="col" className={styles.heatHead}>{column}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className={styles.heatName} title={row.label}><span>{row.label}</span></th>
                {row.counts.map((value, i) => {
                  const level = shadeOf(value, all, 5);
                  const cls = `${styles.heatBox} ${styles[`heat${tone === "due" ? "D" : "C"}${level}`]}`;
                  const tip = cellTip(row, i);
                  return (
                    <td key={i} title={tip}>
                      {onCell && value > 0
                        ? <button type="button" className={cls} onClick={() => onCell(row)} aria-label={tip}>{value}</button>
                        : <span className={cls} aria-label={tip}>{value}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.heatLegend} aria-label="Colour scale: low to high">
        <span>Low</span>
        {[0, 1, 2, 3, 4, 5].map((level) => <i key={level} className={`${styles.heatBox} ${styles[`heat${tone === "due" ? "D" : "C"}${level}`]}`} aria-hidden="true" />)}
        <span>High</span>
      </div>
    </div>
  );
}

/**
 * Leads by department: a two-slice filled pie with a soft shadow. Angles are proportional to the counts; the larger slice is the medium
 * blue and the smaller the light blue. A zero total shows an empty state, never invented slices.
 */
export function DepartmentPie({ rows, outside }: { rows: LeadsFollowupVisuals["leadsByDepartment"]; outside: number }) {
  const total = rows.reduce((sum, row) => sum + row.leads, 0);
  if (!rows.length) return <p className={styles.state} role="status">Neither sales department is part of your view.</p>;
  if (total === 0) return <p className={styles.state} role="status">No leads were created in these departments in this period.</p>;
  const order = rows.map((row, index) => ({ ...row, index })).sort((a, b) => b.leads - a.leads || a.index - b.index);
  const colorOf = (index: number) => (order[0].index === index ? "var(--nb-pie-strong)" : "var(--nb-pie-soft)");
  const r = 88, c = 100;
  const slices = rows.map((row, i) => {
    const before = rows.slice(0, i).reduce((sum, prev) => sum + prev.leads, 0);
    const sweep = (row.leads / total) * Math.PI * 2;
    const start = -Math.PI / 2 + (before / total) * Math.PI * 2, end = start + sweep;
    const large = sweep > Math.PI ? 1 : 0;
    const path = row.leads === total
      ? null
      : `M${c},${c} L${c + r * Math.cos(start)},${c + r * Math.sin(start)} A${r},${r} 0 ${large} 1 ${c + r * Math.cos(end)},${c + r * Math.sin(end)} Z`;
    return { row, path };
  });
  const share = (leads: number) => Math.round((leads / total) * 1000) / 10;
  return (
    <div className={styles.pieWrap}>
      <svg viewBox="0 0 200 200" className={styles.pieSvg} role="img" aria-label={`Leads by department: ${rows.map((row) => `${row.departmentName} ${row.leads} (${share(row.leads)}%)`).join(", ")}`}>
        <defs>
          <radialGradient id="pie-sheen" cx="35%" cy="30%" r="80%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </radialGradient>
        </defs>
        <g className={styles.pieShadow}>
          {slices.map(({ row, path }, i) => (row.leads === 0 ? null : path
            ? <path key={row.departmentId} d={path} fill={colorOf(i)} className={styles.pieSlice}><title>{`${row.departmentName}: ${row.leads} (${share(row.leads)}%)`}</title></path>
            : <circle key={row.departmentId} cx={c} cy={c} r={r} fill={colorOf(i)} className={styles.pieSlice}><title>{`${row.departmentName}: ${row.leads} (100%)`}</title></circle>))}
          <circle cx={c} cy={c} r={r} fill="url(#pie-sheen)" pointerEvents="none" />
        </g>
      </svg>
      <ul className={styles.pieLegend} aria-label="Leads by department">
        {rows.map((row, i) => (
          <li key={row.departmentId}>
            <span className={styles.legendSwatch} style={{ background: colorOf(i) }} aria-hidden="true" />
            <span className={styles.pieName}>{row.departmentName}</span>
            <strong>{row.leads}</strong>
            <span className={styles.piePercent}>{share(row.leads)}%</span>
          </li>
        ))}
      </ul>
      {outside > 0 && <p className={styles.cardNote}>{outside} lead{outside === 1 ? "" : "s"} owned outside these departments (or unowned) are not in either slice.</p>}
    </div>
  );
}

/** The five people shown first in the conversion chart: most converted leads, then most worked leads, then name (always the same). */
export function defaultConversionPeople(rows: LeadsFollowupVisuals["conversion"], limit = 5): string[] {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  return [...rows]
    .sort((a, b) => sum(b.converted) - sum(a.converted) || sum(b.worked) - sum(a.worked) || a.personName.localeCompare(b.personName, "en", { sensitivity: "base" }))
    .slice(0, limit)
    .map((row) => row.personId);
}

export const SERIES_COLORS = ["var(--nb-series-1)", "var(--nb-series-2)", "var(--nb-series-3)", "var(--nb-report-accent-3)", "var(--nb-report-accent-4)"];

/**
 * Conversion rate by person over time: always a percentage area / line chart (0–100%). Up to five people are drawn at once; the legend
 * lists every authorized person in view and toggles who is drawn, without touching the global Owner filter.
 */
export function ConversionChart({ buckets, labels, rows }: { buckets: Bucket[]; labels: string[]; rows: LeadsFollowupVisuals["conversion"] }) {
  const defaults = useMemo(() => defaultConversionPeople(rows), [rows]);
  const [chosen, setChosen] = useState<string[] | null>(null);
  // Type-to-search over the chips: hides people whose name does not match; selected people always stay visible.
  const [nameQuery, setNameQuery] = useState("");
  const selected = (chosen ?? defaults).filter((id) => rows.some((row) => row.personId === id));
  if (!rows.length) return <p className={styles.state} role="status">No people in this view.</p>;
  const needle = nameQuery.trim().toLowerCase();
  const pickerRows = needle ? rows.filter((row) => selected.includes(row.personId) || row.personName.toLowerCase().includes(needle)) : rows;
  const shown = rows.filter((row) => selected.includes(row.personId));
  const colorFor = (personId: string) => SERIES_COLORS[selected.indexOf(personId) % SERIES_COLORS.length];
  const toggle = (personId: string) => {
    const current = selected;
    if (current.includes(personId)) setChosen(current.filter((id) => id !== personId));
    else if (current.length < 5) setChosen([...current, personId]);
  };
  return (
    <div className={styles.chartFrame}>
      {/* Who is drawn stays announced to assistive technology; the selected chips show it visually. */}
      <p className="sr-only" role="status">Showing {shown.length} of {rows.length} {rows.length === 1 ? "person" : "people"}{rows.length > 1 ? ", up to five at a time" : ""}.</p>
      {shown.length
        ? <AreaChart label="Conversion rate by person over time" percent pointLabels={rows.length === 1} buckets={buckets} labels={labels}
            series={shown.map((row) => ({ id: row.personId, name: row.personName, values: row.rate, color: colorFor(row.personId), tip: (i) => `${row.personName}, ${buckets[i].label}: ${pct(row.rate[i])} (${row.converted[i]} converted of ${row.worked[i]} worked leads)` }))} />
        : <p className={styles.state} role="status">No one selected.</p>}
      {rows.length > 1 && (
        <label className="relative mb-1.5 block max-w-[260px]">
          <span className="sr-only">Search people in the conversion chart</span>
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--nb-muted)]" />
          <input type="search" value={nameQuery} onChange={(e) => setNameQuery(e.target.value)} placeholder="Type a name…" autoComplete="off"
            className="min-h-[30px] max-lg:min-h-[44px] w-full rounded-[var(--nb-radius-control)] border border-[var(--nb-line)] bg-[var(--nb-card)] py-1 pl-8 pr-2 text-[12px] text-[var(--nb-text)] outline-none focus:border-[var(--nb-brand)]" />
        </label>
      )}
      {rows.length > 1 && needle && pickerRows.length === selected.length && <p className={styles.cardNote}>No one else matches.</p>}
      {rows.length > 1 && (
        <ul className={styles.seriesPicker} aria-label="People in the conversion chart">
          {pickerRows.map((row) => {
            const on = selected.includes(row.personId);
            return (
              <li key={row.personId}>
                <button type="button" aria-pressed={on} disabled={!on && selected.length >= 5} onClick={() => toggle(row.personId)} className={styles.seriesToggle}>
                  <span className={styles.legendSwatch} style={{ background: on ? colorFor(row.personId) : "transparent", borderColor: on ? colorFor(row.personId) : undefined }} aria-hidden="true" />
                  {row.personName}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
