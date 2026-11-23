'use client';

// Dashboard 04, Work and Output (was Tickets; route /insights/tickets and
// switch key `tickets` unchanged), in the Night Blue layout.
//
// One GET (/insights/tickets/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// Hours are "Elapsed Hours": the worker's ticket timer rows, running timers
// counted to now. Outputs, output quantity and automation rating are not
// recorded anywhere yet, so those cards show "—" or "Not available yet"
// (docs/insights/NOT_AVAILABLE.md, section 04).
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, ClipboardCheck, Clock3, Gauge, PackageCheck, RotateCcw } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, HorizontalBarChart, LineChart, ScatterChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { currentMonthKey, formatDate, formatDateWithDay, formatMonthShort, formatNumber } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import { entryFor } from '../insights-nav';
import { NO_DEPARTMENT_FILTER, type Audience } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { getWorkDashboard, workDashboardKey } from './tickets-api';
import type { WorkDashboardData, WorkDashboardQuery } from './tickets-types';

type PeriodPreset = 'week' | 'month' | 'lastMonth' | 'year';

const PERIODS: FilterOption[] = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'year', label: 'This year' },
];

const NOT_AVAILABLE = 'Not available yet';

function previousMonthKey(): string {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function periodQuery(preset: PeriodPreset): WorkDashboardQuery {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

/** Seconds → hours with one decimal (a number for the axis charts). */
const toHours = (seconds: number) => Math.round(seconds / 360) / 10;
/** Seconds → "12.5h". */
const formatHours = (seconds: number | null | undefined) => (seconds == null ? null : `${formatNumber(toHours(seconds))}h`);

function spanText(from: string, to: string): string {
  return from === to ? formatDateWithDay(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

function scopeText(audience: Audience | undefined, topBarDepartment: string | null): string | null {
  if (!audience) return null;
  if (audience.kind === 'SELF') return 'Only me';
  if (audience.kind === 'TEAM') return 'My team';
  return audience.departmentId ? topBarDepartment ?? 'One department' : 'Whole company';
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span
      className="inline-flex h-8 items-center rounded-full px-3 font-semibold"
      style={{ fontSize: NB_TEXT.min, background: NB.heroControl, border: `1px solid ${NB.heroControlBorder}`, color: NB.onBrand }}
    >
      {children}
    </span>
  );
}

function kpisOf(data: WorkDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const rework = k?.reworkRate;
  return [
    {
      icon: Clock3,
      label: 'Total Hours',
      value: k ? formatHours(k.totalHours.seconds) : null,
      subLabel: k ? k.totalHours.subLabel ?? 'Worker timers on tickets' : undefined,
      info: 'Worker timer hours on tickets started in the period; running timers count to now.',
      flagged: flags?.totalHours,
      loading,
    },
    {
      icon: PackageCheck,
      label: 'Outputs Delivered',
      value: null,
      subLabel: NOT_AVAILABLE,
      info: 'Outputs are not recorded yet (no Deliverable or output quantity).',
      flagged: flags?.outputsDelivered,
      loading,
    },
    {
      icon: Gauge,
      label: 'Avg Hours per Output',
      value: null,
      subLabel: NOT_AVAILABLE,
      info: 'Needs Outputs Delivered, which is not recorded yet.',
      flagged: flags?.avgHoursPerOutput,
      loading,
    },
    {
      icon: ClipboardCheck,
      label: 'Pending Approval',
      value: k ? formatNumber(k.pendingApproval) : null,
      subLabel: k ? 'In review, waiting now' : undefined,
      info: 'Tickets in review with no finished review, right now.',
      flagged: flags?.pendingApproval,
      loading,
    },
    {
      icon: Bot,
      label: 'Automatable Hours',
      value: null,
      subLabel: NOT_AVAILABLE,
      info: 'No automation rating is recorded yet.',
      flagged: flags?.automatableHours,
      loading,
    },
    {
      icon: RotateCcw,
      label: 'Rework Rate',
      value: rework?.percent == null ? null : `${rework.percent}%`,
      subLabel: rework ? `${formatNumber(rework.reworked)} of ${formatNumber(rework.completed)} completed tickets` : undefined,
      info: 'Completed tickets in the period that were sent back at least once.',
      flagged: flags?.reworkRate,
      loading,
    },
  ];
}

function chartsOf(data: WorkDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const flags = data?.flags;
  const periodSpan = data ? spanText(data.period.from, data.period.until) : undefined;
  const monthRows = (c?.hoursByMonth.rows ?? []).map((r) => ({ label: formatMonthShort(r.key), hours: r.seconds == null ? null : toHours(r.seconds) }));
  const typeSlices = (c?.hoursByWorkType ?? []).map((g) => ({ label: g.name, value: g.seconds }));
  const deptRows = (c?.hoursByDepartment ?? []).map((g) => ({ label: g.name, hours: toHours(g.seconds) }));
  const total = data?.kpis.totalHours.seconds ?? 0;
  const noHours = data && total === 0 ? 'No timer hours for this choice yet' : null;
  const hoursAxis = (v: number) => `${formatNumber(v)}h`;

  return [
    {
      key: 'hoursByMonth',
      title: 'Hours by Month',
      subtitle: c ? `Financial year ${c.hoursByMonth.fy}` : undefined,
      flagged: flags?.hoursByMonth,
      loading,
      empty: data && monthRows.every((r) => !r.hours) ? 'No timer hours this financial year yet' : null,
      chart: <ColumnChart rows={monthRows} series={[{ key: 'hours', label: 'Hours' }]} valueFormat={hoursAxis} ariaLabel="Total hours by month of the financial year" />,
    },
    {
      key: 'hoursByWorkType',
      title: 'Hours by Work Type',
      subtitle: periodSpan,
      flagged: flags?.hoursByWorkType,
      loading,
      empty: noHours,
      chart: (
        <DonutChart
          slices={typeSlices}
          centreValue={formatHours(total) ?? '—'}
          centreLabel="total"
          valueFormat={(v) => formatHours(v) ?? '—'}
          ariaLabel="Total hours by work type; tickets with no type are shown as No type"
        />
      ),
    },
    {
      key: 'hoursByDepartment',
      title: 'Hours and Outputs by Department',
      subtitle: periodSpan ? `${periodSpan} · Outputs: not available yet` : undefined,
      flagged: flags?.hoursByDepartment,
      loading,
      empty: noHours,
      chart: (
        <DepartmentColumnChart
          rows={deptRows}
          series={[{ key: 'hours', label: 'Hours' }]}
          valueFormat={hoursAxis}
          ariaLabel="Total hours by department; outputs are not available yet"
        />
      ),
    },
    {
      key: 'hoursVsOutputsByPerson',
      title: 'Hours vs Outputs by Person',
      flagged: flags?.hoursVsOutputsByPerson,
      notAvailable: true,
      loading,
      chart: <ScatterChart points={[]} xLabel="Hours" yLabel="Outputs" ariaLabel="Hours against outputs by person: not available yet" />,
    },
    {
      key: 'hoursPerOutputTrend',
      title: 'Avg Hours per Output Trend',
      flagged: flags?.hoursPerOutputTrend,
      notAvailable: true,
      loading,
      chart: <LineChart rows={[]} series={[{ key: 'hours', label: 'Avg hours per output' }]} ariaLabel="Average hours per output over time: not available yet" />,
    },
    {
      key: 'hoursByAutomationRating',
      title: 'Hours by Automation Rating',
      flagged: flags?.hoursByAutomationRating,
      notAvailable: true,
      loading,
      chart: <HorizontalBarChart rows={[]} series={[{ key: 'hours', label: 'Hours' }]} ariaLabel="Hours by automation rating: not available yet" />,
    },
  ];
}

function WorkDashboard() {
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: WorkDashboardQuery = useMemo(() => ({ ...periodQuery(preset), departmentId, personId }), [preset, departmentId, personId]);
  const result = useQuery({
    queryKey: workDashboardKey(query),
    queryFn: () => getWorkDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const self = envelope?.audience.kind === 'SELF';
        const departments = data?.filters.departments ?? [];
        const people = (data?.filters.people ?? []).filter(
          (p) => !departmentId || (departmentId === NO_DEPARTMENT_FILTER ? p.departmentId == null : p.departmentId === departmentId),
        );
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('tickets');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={scope ? <Chip>Scope: {scope}</Chip> : undefined}
            filters={{
              department: {
                value: departmentId,
                disabled: self,
                options: [{ value: '', label: 'All' }, ...departments.map((d) => ({ value: d.id, label: d.name }))],
                onChange: (value) => {
                  setDepartmentId(value);
                  setPersonId('');
                },
              },
              period: { value: preset, options: PERIODS, onChange: (value) => setPreset(value as PeriodPreset) },
              person: {
                value: personId,
                disabled: self,
                options: [{ value: '', label: self ? 'Me' : 'All' }, ...(self ? [] : people.map((p) => ({ value: p.id, label: p.name })))],
                onChange: setPersonId,
              },
            }}
            kpis={kpisOf(data, loading)}
            charts={chartsOf(data, loading)}
          />
        );
      }}
    </InsightsQueryView>
  );
}

/** /insights/tickets: Work and Output. Waits for availability, then shows the dashboard or "Not available yet". */
export function WorkDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.tickets !== true) return <NotAvailable />;
  return <WorkDashboard />;
}
