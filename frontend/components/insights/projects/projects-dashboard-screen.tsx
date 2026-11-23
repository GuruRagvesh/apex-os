'use client';

// Dashboard 05, Accounts and Projects (switch key `projects`), in the Night Blue layout.
//
// One GET (/insights/projects/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// Apex has no accounts and no outputs: those cards show "—" or "Not available
// yet" (docs/insights/NOT_AVAILABLE.md). Hours on tickets with no project are
// the "No project" group, and people or projects with no department the
// "No department" group, in every chart: never dropped.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, FolderKanban, FolderX, Hourglass, PackageCheck, Timer } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, HorizontalBarChart, LineChart, ScatterChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { currentMonthKey, dayOfMonth, formatDate, formatDateWithDay, formatHoursShort, formatMonthShort, formatNumber, weekdayShort } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import { NO_DEPARTMENT_FILTER, type Audience, type SeriesBucket } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { entryFor } from '../insights-nav';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { getProjectsDashboard, projectsDashboardKey } from './projects-api';
import type { ProjectsDashboardData, ProjectsDashboardQuery } from './projects-types';

type PeriodPreset = 'year' | 'month' | 'lastMonth' | 'week' | 'today';

const PERIODS: FilterOption[] = [
  { value: 'year', label: 'This year' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'week', label: 'This week' },
  { value: 'today', label: 'Today' },
];

/** The empty-group label for hours on tickets with no project (backend EMPTY_GROUP_LABEL.project). */
const NO_PROJECT = 'No project';

function previousMonthKey(): string {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function periodQuery(preset: PeriodPreset): ProjectsDashboardQuery {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

/** A server percentage (percentOf, one decimal) as text; "—" when there is nothing to divide by. */
const percentText = (percent: number | null) => (percent == null ? '—' : `${percent.toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`);
/** Seconds → hours with one decimal, for chart values. */
const hours = (seconds: number | null) => (seconds == null ? null : Math.round((seconds / 3600) * 10) / 10);
const hoursText = (value: number) => `${value.toLocaleString('en-IN', { maximumFractionDigits: 1 })}h`;
const secondsText = (seconds: number) => formatHoursShort(seconds / 60);

function bucketLabel(key: string, bucket: SeriesBucket, kind: ProjectsDashboardData['period']['kind']): string {
  if (bucket === 'month') return formatMonthShort(key);
  return kind === 'month' ? String(dayOfMonth(key)) : `${weekdayShort(key)} ${dayOfMonth(key)}`;
}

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

function kpisOf(data: ProjectsDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const periodText = data ? spanText(data.period.from, data.period.until) : undefined;
  return [
    {
      icon: Building2,
      label: 'Active Accounts',
      value: null,
      subLabel: 'Not available yet',
      info: 'Apex has no accounts yet.',
      flagged: flags?.activeAccounts,
      loading,
    },
    {
      icon: FolderKanban,
      label: 'Active Projects',
      value: k ? formatNumber(k.activeProjects) : null,
      subLabel: k ? 'Started, not paused, now' : undefined,
      info: 'Active projects that have started. On hold and finished are not counted.',
      flagged: flags?.activeProjects,
      loading,
    },
    {
      icon: Timer,
      label: 'Total Hours',
      value: k ? secondsText(k.totalHours.seconds) : null,
      subLabel: k ? k.totalHours.subLabel ?? periodText : undefined,
      info: 'Tracked ticket time (Elapsed Hours) started in the period. Running timers count to now.',
      flagged: flags?.totalHours,
      loading,
    },
    {
      icon: PackageCheck,
      label: 'Outputs Delivered',
      value: null,
      subLabel: 'Not available yet',
      info: 'Apex records no outputs yet.',
      flagged: flags?.outputsDelivered,
      loading,
    },
    {
      icon: Hourglass,
      label: 'Projects Behind',
      value: k ? formatNumber(k.projectsBehind.value) : null,
      subLabel: k ? `${percentText(k.projectsBehind.percent)} of ${formatNumber(k.projectsBehind.of)} active` : undefined,
      info: 'Active projects with an overdue ticket, or past their planned end.',
      flagged: flags?.projectsBehind,
      loading,
    },
    {
      icon: FolderX,
      label: 'Unassigned Hours',
      value: k ? secondsText(k.unassignedHours.seconds) : null,
      subLabel: k ? `${percentText(k.unassignedHours.percent)} of total hours` : undefined,
      info: 'Total Hours on tickets that have no project ("No project").',
      flagged: flags?.unassignedHours,
      loading,
    },
  ];
}

function chartsOf(data: ProjectsDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const kind = data?.period.kind ?? 'year';
  const flags = data?.flags;
  const keys = c?.hoursByMonth.rows.map((r) => r.key) ?? [];
  const seriesSpan = !data || !keys.length
    ? undefined
    : c!.hoursByMonth.bucket === 'month'
      ? spanText(data.period.from, data.period.to)
      : spanText(keys[0], keys[keys.length - 1]);
  const periodSpan = data ? spanText(data.period.from, data.period.until) : undefined;
  const nowText = data ? `Now · ${formatDateWithDay(data.today)}` : undefined;
  const bucketWord = c?.hoursByMonth.bucket === 'month' ? 'month' : 'day';

  const hoursRows = (c?.hoursByMonth.rows ?? []).map((r) => ({
    label: bucketLabel(r.key, c!.hoursByMonth.bucket, kind),
    project: hours(r.projectSeconds),
    noProject: hours(r.noProjectSeconds),
  }));
  const deptRows = (c?.hoursByDepartment ?? []).map((d) => ({ label: d.label, project: hours(d.projectSeconds), noProject: hours(d.noProjectSeconds) }));
  const trendRows = (c?.activeProjectsTrend.rows ?? []).map((r) => ({ label: bucketLabel(r.key, c!.activeProjectsTrend.bucket, kind), active: r.active }));
  const behindRows = (c?.projectsBehindByDepartment ?? []).map((d) => ({ label: d.label, behind: d.behind, onTrack: d.onTrack }));
  const hoursSeries = [
    { key: 'project', label: 'In a project' },
    { key: 'noProject', label: NO_PROJECT },
  ];

  return [
    {
      key: 'hoursByMonth',
      title: 'Hours by Month and Account',
      subtitle: seriesSpan ? `${seriesSpan} · accounts not available yet` : undefined,
      flagged: flags?.hoursByMonth,
      loading,
      empty: data && hoursRows.every((r) => !r.project && !r.noProject) ? 'No hours recorded for this choice yet' : null,
      chart: (
        <ColumnChart
          stacked
          rows={hoursRows}
          series={hoursSeries}
          valueFormat={hoursText}
          ariaLabel={`Hours by ${bucketWord}: hours on tickets in a project and on tickets with no project`}
        />
      ),
    },
    {
      key: 'hoursByAccount',
      title: 'Hours by Account',
      flagged: flags?.hoursByAccount,
      notAvailable: true,
      loading,
      chart: <DonutChart slices={[]} centreValue="—" centreLabel="hours" ariaLabel="Hours by account: not available yet" />,
    },
    {
      key: 'hoursByDepartment',
      title: 'Hours by Department and Account',
      subtitle: periodSpan ? `${periodSpan} · accounts not available yet` : undefined,
      flagged: flags?.hoursByDepartment,
      loading,
      empty: data && deptRows.length === 0 ? 'No hours recorded for this choice yet' : null,
      chart: (
        <DepartmentColumnChart
          stacked
          rows={deptRows}
          series={hoursSeries}
          valueFormat={hoursText}
          ariaLabel="Hours by department of the person who worked them: in a project and no project"
        />
      ),
    },
    {
      key: 'hoursVsOutputs',
      title: 'Hours vs Outputs by Account',
      flagged: flags?.hoursVsOutputs,
      notAvailable: true,
      loading,
      chart: <ScatterChart points={[]} xLabel="Hours" yLabel="Outputs" ariaLabel="Hours against outputs by account: not available yet" />,
    },
    {
      key: 'activeProjectsTrend',
      title: 'Active Projects Trend',
      subtitle: seriesSpan,
      flagged: flags?.activeProjectsTrend,
      loading,
      empty: data && trendRows.every((r) => r.active == null) ? 'No projects for this choice yet' : null,
      chart: <LineChart rows={trendRows} series={[{ key: 'active', label: 'Active projects' }]} ariaLabel={`Active projects by ${bucketWord}`} />,
    },
    {
      key: 'projectsBehindByDepartment',
      title: 'Projects Behind by Department',
      subtitle: nowText,
      flagged: flags?.projectsBehindByDepartment,
      loading,
      empty: data && behindRows.length === 0 ? 'No active projects' : null,
      chart: (
        <HorizontalBarChart
          stacked
          rows={behindRows}
          series={[{ key: 'behind', label: 'Behind' }, { key: 'onTrack', label: 'On track' }]}
          ariaLabel="Active projects by department: behind and on track"
        />
      ),
    },
  ];
}

function ProjectsDashboard() {
  const [preset, setPreset] = useState<PeriodPreset>('year');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: ProjectsDashboardQuery = useMemo(() => ({ ...periodQuery(preset), departmentId, personId }), [preset, departmentId, personId]);
  const result = useQuery({
    queryKey: projectsDashboardKey(query),
    queryFn: () => getProjectsDashboard(query),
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
        const entry = entryFor('projects');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={scope ? <Chip>Scope: {scope}</Chip> : undefined}
            filters={{
              department: {
                value: departmentId,
                disabled: self,
                options: [{ value: '', label: 'All' }, ...departments.map((d) => ({ value: d.id ?? NO_DEPARTMENT_FILTER, label: d.name ?? 'No department' }))],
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

/** /insights/projects: waits for availability, then shows the dashboard or "Not available yet". */
export function ProjectsDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.projects !== true) return <NotAvailable />;
  return <ProjectsDashboard />;
}
