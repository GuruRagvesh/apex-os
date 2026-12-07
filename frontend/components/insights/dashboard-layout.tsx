'use client';

// NightBlueDashboard: the one layout every insights dashboard uses.
//
//   ┌ Hero (the only gradient) ──────────────────────────────────────────┐
//   │ [icon] Title                                         aside (notes) │
//   │ Business | Department | Account | Period | Person                  │
//   │ KPI KPI KPI KPI KPI KPI                                             │
//   └────────────────────────────────────────────────────────────────────┘
//   ─ thin silver line ─
//   [ chart 1 (wide, 2 cols) ][ chart 2 (narrow) ]
//   [ chart 3 (wide)         ][ chart 4 (narrow) ]
//   [ chart 5 (wide)         ][ chart 6 (narrow) ]      gap 12px
//
// Props
//   icon, title   the dashboard's flat icon and short name
//   aside         optional notes on the hero's right (scope, "As of")
//   filters       FilterBarProps (Department, Period, Person; Business/Account are built in)
//   kpis          exactly six KpiCardProps, in hero order          (type: Six<...>)
//   charts        exactly six ChartSlot, in slot order 1-6          (type: Six<...>)
//
// A ChartSlot is a ChartCardProps plus `key` and `chart` (the chart element).
//
// Columns follow the dashboard's own width (a CSS container), not the window's: the
// app sidebar and the dashboard list take a varying share of the window. Six KPIs in
// a row from 840px, three from 600px; charts two-plus-one from 760px, else stacked.
// Flags arrive from the server (payload.flags) and are passed straight into
// `flagged`; a value the data cannot give is passed as null ("—") or
// `notAvailable: true` ("Not available yet").
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChartCard, type ChartCardProps } from './chart-card';
import { FilterBar, type FilterBarProps } from './filter-bar';
import { IconSquare } from './kit-parts';
import { KpiCard, type KpiCardProps } from './kpi-card';
import { NB, NB_GAP, NB_HERO_GRADIENT, NB_TEXT } from './tokens';

/** Exactly six: the type system refuses five or seven. */
export type Six<T> = readonly [T, T, T, T, T, T];

export interface ChartSlot extends Omit<ChartCardProps, 'children'> {
  key: string;
  chart: ReactNode;
}

export interface NightBlueDashboardProps {
  icon: LucideIcon;
  title: string;
  aside?: ReactNode;
  filters: FilterBarProps;
  kpis: Six<KpiCardProps>;
  charts: Six<ChartSlot>;
}

export function HeroBanner({ icon, title, aside, filters, kpis }: Omit<NightBlueDashboardProps, 'charts'>) {
  return (
    <section
      data-nb="hero"
      className="flex flex-col gap-4 p-5"
      style={{ background: NB_HERO_GRADIENT, borderRadius: 20, color: NB.onBrand }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <IconSquare icon={icon} size={44} />
        {/* h2: the Insights page's own hero holds the page h1 ("Insights"). */}
        <h2 className="font-bold" style={{ fontSize: NB_TEXT.title, color: NB.onBrand }}>
          {title}
        </h2>
        <div className="flex-1" />
        {aside && (
          <div className="flex flex-wrap items-center gap-3" style={{ fontSize: NB_TEXT.body, color: NB.onBrand }}>
            {aside}
          </div>
        )}
      </div>
      <FilterBar {...filters} />
      <div
        className="grid grid-cols-1 [@container(min-width:420px)]:grid-cols-2 [@container(min-width:600px)]:grid-cols-3 [@container(min-width:840px)]:grid-cols-6"
        style={{ gap: NB_GAP }}
      >
        {kpis.map((kpi) => (
          <KpiCard key={kpi.label} {...kpi} />
        ))}
      </div>
    </section>
  );
}

export function NightBlueDashboard({ charts, ...hero }: NightBlueDashboardProps) {
  return (
    <div data-nb="dashboard" className="flex flex-col tabular-nums [container-type:inline-size]" style={{ gap: NB_GAP, color: NB.text }}>
      <HeroBanner {...hero} />
      <div aria-hidden="true" style={{ height: 1, background: NB.silver }} />
      <div className="grid grid-cols-1 [@container(min-width:760px)]:grid-cols-3" style={{ gap: NB_GAP }}>
        {charts.map(({ key, chart, ...card }, i) => (
          <div
            key={key}
            className={`min-w-0 ${i % 2 === 0 ? '[@container(min-width:760px)]:col-span-2' : '[@container(min-width:760px)]:col-span-1'}`}
          >
            <ChartCard {...card}>{chart}</ChartCard>
          </div>
        ))}
      </div>
    </div>
  );
}
