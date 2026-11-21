# Night Blue kit (insights frontend)

The one UI kit for all ten insights dashboards. It lives in `frontend/components/insights/`. Every dashboard uses the same layout through `NightBlueDashboard`. Do not add a second set of cards or charts; extend this kit.

## Files

| File | What it holds |
|---|---|
| `tokens.ts` | Every Night Blue colour (`NB`), the series colours (`NB_SERIES`, use in order), the hero gradient, the alert shadow, radius, the 12px gap, type sizes (`NB_TEXT`, minimum 11.5px), chart-card height. **The only file with a hex colour or a gradient.** |
| `kit-parts.tsx` | `IconSquare` (white flat icon on a brand square), `cardBoxStyle(flagged)`, `NeedsAttention`, `HiddenTable` (visually hidden table for charts). |
| `kpi-card.tsx` | `KpiCard`. |
| `chart-card.tsx` | `ChartCard`. |
| `charts.tsx` | The six chart components (recharts). |
| `filter-bar.tsx` | `FilterBar`: Business, Department, Account, Period, Person. |
| `dashboard-layout.tsx` | `NightBlueDashboard` (hero + 3 rows of charts), `HeroBanner`, the `Six<T>` tuple type, `ChartSlot`. |
| `insights-nav.ts` | `INSIGHTS_DASHBOARDS`, the registry that drives the switcher; also the app-sidebar items. |
| `dashboard-switcher.tsx`, `insights-shell.tsx` | The insights-only side list of dashboards, mounted by `app/(dashboard)/insights/layout.tsx`. |
| `insights-notes.tsx` | Page states (`NotAvailable`, `ProcessingOff`, `LoadFailed`) and `InsightsQueryView`. |
| `format.ts` | Text formatting only (`DASH`, numbers, minutes, dates). |

## Layout

```
Hero (the only gradient): icon + title ........ aside
                          Business | Department | Account | Period | Person
                          KPI  KPI  KPI  KPI  KPI  KPI
thin silver line
[ slot 1, wide ][ slot 2, narrow ]
[ slot 3, wide ][ slot 4, narrow ]      gap 12px
[ slot 5, wide ][ slot 6, narrow ]
```

`NightBlueDashboard` takes `kpis: Six<KpiCardProps>` and `charts: Six<ChartSlot>`. `Six<T>` is a six-element tuple type, so five or seven does not compile. `scripts/frontend/verify-insights-night-blue.mjs` also checks each dashboard's lists from the source.

## Props

**`NightBlueDashboard`**: `icon`, `title`, `aside?` (chips on the hero's right, such as scope or "As of"), `filters: FilterBarProps`, `kpis`, `charts`.

**`KpiCard`** (`KpiCardProps`):
- `icon`, `label` (short dashboard label).
- `value: string | null`: null shows "—".
- `subLabel?`, `info?` (the tooltip).
- `flagged?`, `loading?`.

**`ChartSlot`** = `ChartCardProps` + `key` + `chart`:
- `title`, `subtitle?` (the span covered).
- `flagged?`.
- `notAvailable?`: an empty frame saying "Not available yet".
- `empty?: string | null`: the data exists but has no rows for this choice.
- `loading?`.

**`FilterBarProps`**: `department`, `period`, `person`, each a `FilterSelect` (`value`, `options`, `onChange?`, `disabled?`). Business and Account are built in, always disabled, with the single option "All".

## Slot to component

| Slot | Width | Component | Data |
|---|---|---|---|
| 1 | wide | `ColumnChart` (`stacked` when parts add up to a whole) | totals by day or by month |
| 2 | narrow | `DonutChart` (`slices`, `centreValue`, `centreLabel`) | a split by category. The legend shows each value and its percentage |
| 3 | wide | `DepartmentColumnChart` (the same component as `ColumnChart`) | by department, side by side or stacked |
| 4 | narrow | `ScatterChart` (`points: {label, x, y}`, `xLabel`, `yLabel`, `xFormat`, `yFormat`) | two measures. Each dot is labelled and has a tooltip |
| 5 | wide | `LineChart` | a rate or level over time |
| 6 | narrow | `HorizontalBarChart` (`stacked?`) | a second comparison by department |

Row shape for the column, line and bar charts: `{ label: string, [seriesKey]: number | null }`, with `series: {key, label}[]`. null is a gap, never 0.

Every chart:
- takes `ariaLabel`;
- renders a visually hidden table of its numbers;
- colours its series from `NB_SERIES` in order;
- draws no text under 11.5px.

## How a dashboard passes flags and "not available"

- **Flags.** The server decides "Needs attention" from rules in that dashboard's definitions file and sends `flags: { <kpiKey | chartKey>: boolean }` in the GET payload. The page passes `flagged: data.flags.<key>` and nothing else. The frontend never compares numbers to decide a flag; the verify script checks that every `flagged:` reads `flags?.<key>`.
- **Not available.** A KPI the stored data cannot give gets `value: null` ("—"). A chart gets `notAvailable: true`, which keeps the card in place. Also add one line to `docs/insights/NOT_AVAILABLE.md`, under the dashboard's own heading.
- **Filters.** Pass Department, Period and Person. One the endpoint cannot honour is passed with `disabled: true`, so the hero looks the same on every dashboard. Department and Person go to the server as GET parameters, and the backend narrows the scope with `InsightsScopeService.narrow` (never wider).

## Adding a dashboard (later branches)

1. Add one entry to `INSIGHTS_DASHBOARDS` (`key`, `number`, `label`, `href`, `icon`) in stack order.
2. Write `components/insights/<name>/<name>-dashboard-screen.tsx` with:
   - one function returning `Six<KpiCardProps>`;
   - one function returning `Six<ChartSlot>`;
   - `<NightBlueDashboard …/>`.
3. Make the route's `page.tsx` a thin adapter.
4. Run `node scripts/frontend/verify-insights-night-blue.mjs` from the repo root.
