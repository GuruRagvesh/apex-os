# Night Blue kit (insights frontend)

The one UI kit for all ten insights dashboards. It lives in `frontend/components/insights/`. Every dashboard uses the same layout through `NightBlueDashboard`. Do not add a second set of cards or charts; extend this kit.

## Files

| File | What it holds |
|---|---|
| `tokens.ts` | Every Night Blue colour (`NB`), the series colours (`NB_SERIES`, use in order), the hero gradient, the alert shadow, radius, the 12px gap, type sizes (`NB_TEXT`, minimum 11.5px; `axisFloor` 10px for department axis labels only), chart-card height. **The only file with a hex colour or a gradient.** |
| `kit-parts.tsx` | `IconSquare` (white flat icon on a brand square), `cardBoxStyle(flagged)`, `NeedsAttention`, `HiddenTable` (visually hidden table for charts). |
| `kpi-card.tsx` | `KpiCard`. |
| `chart-card.tsx` | `ChartCard`. |
| `charts.tsx` | The six chart components (recharts). |
| `chart-layout.ts` | Text fitting, no React: `textWidth`, `kpiValueFontSize`, `valueAxisWidth`, `wrapCategoryLabel`, `placeScatterLabels`. |
| `filter-bar.tsx` | `FilterBar`: Business, Department, Account, Period, Person. |
| `dashboard-layout.tsx` | `NightBlueDashboard` (hero + 3 rows of charts), `HeroBanner`, the `Six<T>` tuple type, `ChartSlot`. |
| `insights-nav.ts` | `INSIGHTS_DASHBOARDS`, the registry that drives the switcher; also the app-sidebar items. |
| `dashboard-switcher.tsx`, `insights-shell.tsx` | The insights-only side list of dashboards, mounted by `app/(dashboard)/insights/layout.tsx`. |
| `insights-notes.tsx` | Page states (`NotAvailable`, `ProcessingOff`, `LoadFailed`) and `InsightsQueryView`. |
| `format.ts` | Text formatting only (`DASH`, numbers, minutes, dates). |
| `switches/` | The Super Admin switches screen at `/insights/switches` (not a dashboard; see `docs/insights/SWITCHES.md`). Uses the kit's tokens, `cardBoxStyle`, `IconSquare` and `NotAvailable`. |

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

Columns follow the dashboard's own width (a CSS container on `[data-nb="dashboard"]`), not the window's, because the app sidebar and the dashboard list take a varying share of the window: six KPIs in a row from 840px of dashboard width (three from 600px, two from 420px); charts wide-plus-narrow from 760px, otherwise one per row.

## Text never cut

- **KPI number**: drawn on one line; a number too wide for its card is drawn smaller (`kpiValueFontSize`, down to 16px), never clipped.
- **Needs attention** label: wraps onto two lines in a narrow card.
- **Chart title and subtitle**: wrap; no ellipsis or line clamp anywhere in the kit (the static check fails on `truncate`, `line-clamp` or `text-ellipsis`).
- **Department axes** (`DepartmentColumnChart` x axis, `HorizontalBarChart` y axis): every category keeps its label (`interval={0}`), broken only between words to fit its column or label width. A label whose single word is still too wide is drawn smaller, in 0.5px steps down to 10px (`NB_TEXT.axisFloor`, the one exception to the 11.5px minimum, owner's instruction; the static check allows it only here); only a word that does not fit even at 10px is split with a hyphen.
- **Date axes** (`ColumnChart` slot 1, `LineChart` slot 5): recharts thins the dates when they would collide; the first date is padded clear of the value axis.
- **Value axes**: as wide as their longest tick (`valueAxisWidth`), so "₹16,000" is not cut at the card edge.
- **Scatter names**: each dot's name sits above, below, right or left of it where it touches no other name, dot or edge (`placeScatterLabels`); a dot with no free spot shows no name on the chart but keeps it in the tooltip and the hidden table. The axes are padded so outer dots stay inside.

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
| 3 | wide | `DepartmentColumnChart` (`ColumnChart` keeping every department label) | by department, side by side or stacked |
| 4 | narrow | `ScatterChart` (`points: {label, x, y}`, `xLabel`, `yLabel`, `xFormat`, `yFormat`) | two measures. Each dot has a tooltip and is labelled where the name fits |
| 5 | wide | `LineChart` | a rate or level over time |
| 6 | narrow | `HorizontalBarChart` (`stacked?`) | a second comparison by department |

Row shape for the column, line and bar charts: `{ label: string, [seriesKey]: number | null }`, with `series: {key, label}[]`. null is a gap, never 0.

Every chart:
- takes `ariaLabel`;
- renders a visually hidden table of its numbers;
- colours its series from `NB_SERIES` in order;
- draws no text under 11.5px, except a department axis label that needs it to avoid splitting a word (down to 10px).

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
5. Run the rendered layout check (below) at the four widths.

## Rendered layout check

`scripts/frontend/verify-insights-layout.mjs` opens every dashboard in headless Chrome (DevTools protocol over a websocket from Node; no npm dependency) at 1440, 1100, 900 and 390px wide, and fails on:

- (a) a visible text element whose content is wider or taller than its box (`scrollWidth`/`scrollHeight` over `clientWidth`/`clientHeight`), including text cut by an ellipsis or a line clamp;
- (b) text, or a chart's SVG, reaching outside its card's content box (the card minus border and padding);
- (c) chart text (SVG `<text>`: ticks, dot names) overlapping other chart text, or outside its SVG;
- (d) a department axis showing fewer tick labels than categories (the chart marks itself with `data-nb-category-axis` and `data-nb-categories`);
- (e) horizontal scrolling of the window or of any box around the dashboard.
- (f) a department axis label split inside a word (hyphen) at more than 10px.

It prints every violation as `<dashboard> @<width>px  <kind>  <where>: <text>` and exits 1 on any (2 when it cannot run).

Not checked, on purpose: the visually hidden chart tables (`.sr-only`, for screen readers), inactive chart tooltips (hidden until hovered), the date axes of slots 1 and 5 for dropped labels (they thin on purpose; (c) still checks them for collisions), and the text inside native `<select>` boxes.

It needs a running local stack: the backend and `next start` (built with `NEXT_PUBLIC_API_URL` pointing at that backend), the insights switches on, attendance processing official (otherwise Attendance shows no numbers and is reported as not loaded), and a user who can open every dashboard. Use a throwaway database with invented data only.

```
INSIGHTS_WEB=http://localhost:3117 INSIGHTS_API=http://localhost:3011/api INSIGHTS_EMAIL=<admin email> INSIGHTS_PASSWORD_FILE=<file holding the password> node scripts/frontend/verify-insights-layout.mjs [--widths=1440,1100,900,390] [assets workday ...]
```

`CHROME_PATH` overrides the Chrome binary; `CHROME_DEBUG_PORT` the debugging port (default 9351).

The name `switches` adds the switches screen (`/insights/switches`) to the run; sign in as a Super Admin. It passes with every switch off.
