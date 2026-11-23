'use client';

// Dashboard 10, Data Health, in the Night Blue layout.
//
// One GET (/insights/data-health/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
// Company view only (HR and admins): anyone else gets "Not available yet".
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarX, FileWarning, Hourglass, ShieldAlert, Timer, UserX } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, HorizontalBarChart, LineChart, ScatterChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { formatDate, formatMonthShort, formatNumber } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import { entryFor } from '../insights-nav';
import type { Audience } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { dataHealthDashboardKey, getDataHealthDashboard } from './data-health-api';
import { NO_DEPARTMENT_FILTER, type DataHealthDashboardData, type DataHealthDashboardQuery } from './data-health-types';

const departmentName = (name: string | null) => name ?? 'No department';

const plural = (n: number, word: string) => `${formatNumber(n)} ${n === 1 ? word : `${word}s`}`;

const pct = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 100));

const ISSUE_SERIES = [
  { key: 'ticketsMissingFields', label: 'Tickets missing fields' },
  { key: 'selfApprovals', label: 'Self-approvals' },
  { key: 'longTimers', label: 'Timers over 10 hours' },
  { key: 'slowReviews', label: 'Reviews over 2 days' },
];

function scopeText(audience: Audience | undefined, topBarDepartment: string | null): string | null {
  if (!audience) return null;
  return audience.departmentId ? topBarDepartment ?? 'One department' : 'Whole company';
}

function yearSpan(data: DataHealthDashboardData | undefined): string | undefined {
  return data ? `${formatDate(data.period.from)} – ${formatDate(data.period.until)}` : undefined;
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

function kpisOf(data: DataHealthDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const missingPct = k ? pct(k.ticketsMissingFields.value, k.ticketsMissingFields.of) : null;
  return [
    {
      icon: FileWarning,
      label: 'Tickets Missing Fields',
      value: k ? formatNumber(k.ticketsMissingFields.value) : null,
      subLabel: k ? `${missingPct ?? '—'}% of ${plural(k.ticketsMissingFields.of, 'open ticket')}` : undefined,
      info: 'Open tickets with no assignee, department, work type or estimate.',
      flagged: flags?.ticketsMissingFields,
      loading,
    },
    {
      icon: ShieldAlert,
      label: 'Self-approvals',
      value: k ? formatNumber(k.selfApprovals) : null,
      subLabel: k ? 'Latest review by the assignee' : undefined,
      info: 'Tickets whose latest review was done by the assignee.',
      flagged: flags?.selfApprovals,
      loading,
    },
    {
      icon: Timer,
      label: 'Timers Over 10 Hours',
      value: k ? formatNumber(k.longTimers) : null,
      subLabel: k ? 'Running now' : undefined,
      info: 'Work timers running now for more than 10 hours.',
      flagged: flags?.longTimers,
      loading,
    },
    {
      icon: Hourglass,
      label: 'Reviews Over 2 Days',
      value: k ? formatNumber(k.slowReviews) : null,
      subLabel: k ? 'Waiting for a decision' : undefined,
      info: 'Tickets waiting for review for more than 2 days.',
      flagged: flags?.slowReviews,
      loading,
    },
    {
      icon: UserX,
      label: 'People Missing Details',
      value: k ? formatNumber(k.peopleMissing) : null,
      subLabel: k ? 'Joining date, department, manager, shift or setup' : undefined,
      info: 'Active people missing a joining date, department, manager, shift or setup.',
      flagged: flags?.peopleMissing,
      loading,
    },
    {
      icon: CalendarX,
      label: 'Months Not Closed',
      value: k?.monthsNotClosed.value == null ? null : formatNumber(k.monthsNotClosed.value),
      subLabel: k?.monthsNotClosed.of == null ? undefined : `of ${plural(k.monthsNotClosed.of, 'ended month')}`,
      info: 'Ended months of the year that HR has not closed.',
      flagged: flags?.monthsNotClosed,
      loading,
    },
  ];
}

function chartsOf(data: DataHealthDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const flags = data?.flags;
  const span = yearSpan(data);
  const noRows = (rows: unknown[], text = 'No issues for this choice') => (data && rows.length === 0 ? text : null);

  const monthRows = (c?.issuesByMonth ?? []).map((r) => ({
    label: formatMonthShort(r.month),
    ticketsMissingFields: r.ticketsMissingFields,
    selfApprovals: r.selfApprovals,
    longTimers: r.longTimers,
    slowReviews: r.slowReviews,
  }));
  const t = c?.issuesByType;
  const slices = t
    ? [
        { label: 'Tickets missing fields', value: t.ticketsMissingFields ?? 0 },
        { label: 'Self-approvals', value: t.selfApprovals ?? 0 },
        { label: 'Timers over 10 hours', value: t.longTimers ?? 0 },
        { label: 'Reviews over 2 days', value: t.slowReviews ?? 0 },
        { label: 'People missing details', value: t.peopleMissing ?? 0 },
        { label: 'Months not closed', value: t.monthsNotClosed ?? 0 },
      ]
    : [];
  const sliceTotal = slices.reduce((n, s) => n + s.value, 0);
  const deptRows = (c?.issuesByDepartment ?? []).map((d) => ({
    label: departmentName(d.name),
    ticketsMissingFields: d.ticketsMissingFields,
    selfApprovals: d.selfApprovals,
    longTimers: d.longTimers,
    slowReviews: d.slowReviews,
    peopleMissing: d.peopleMissing,
  }));
  const points = (c?.ticketsVsIssues ?? []).map((d) => ({ label: departmentName(d.name), x: d.openTickets, y: d.issues }));
  const trendRows = (c?.openIssuesTrend ?? []).map((r) => ({ label: formatMonthShort(r.month), longTimers: r.longTimers, slowReviews: r.slowReviews }));
  const selfRows = (c?.selfApprovalsByDepartment ?? []).map((d) => ({ label: departmentName(d.name), selfApprovals: d.selfApprovals }));

  return [
    {
      key: 'issuesByMonth',
      title: 'New Data Issues by Month',
      subtitle: span,
      flagged: flags?.issuesByMonth,
      loading,
      empty: data && monthRows.every((r) => !r.ticketsMissingFields && !r.selfApprovals && !r.longTimers && !r.slowReviews) ? 'No new issues this year' : null,
      chart: (
        <ColumnChart
          stacked
          rows={monthRows}
          series={ISSUE_SERIES}
          ariaLabel="New ticket and timer issues by the month they began: tickets missing fields, self-approvals, timers over 10 hours, reviews over 2 days"
        />
      ),
    },
    {
      key: 'issuesByType',
      title: 'Issues by Type',
      subtitle: 'Now, and self-approvals this year',
      flagged: flags?.issuesByType,
      loading,
      empty: data && sliceTotal === 0 ? 'No issues for this choice' : null,
      chart: <DonutChart slices={slices} centreValue={formatNumber(sliceTotal)} centreLabel="issues" ariaLabel="Data issues by type" />,
    },
    {
      key: 'issuesByDepartment',
      title: 'Issues by Department and Type',
      subtitle: 'People and their tickets',
      flagged: flags?.issuesByDepartment,
      loading,
      empty: noRows(deptRows),
      chart: (
        <DepartmentColumnChart
          stacked
          rows={deptRows}
          series={[...ISSUE_SERIES, { key: 'peopleMissing', label: 'People missing details' }]}
          ariaLabel="Data issues by department, stacked by type"
        />
      ),
    },
    {
      key: 'ticketsVsIssues',
      title: 'Tickets vs Issues by Department',
      subtitle: 'Open tickets now',
      flagged: flags?.ticketsVsIssues,
      loading,
      empty: noRows(points, 'No open tickets or issues'),
      chart: <ScatterChart points={points} xLabel="Open tickets" yLabel="Issues" ariaLabel="Open tickets against data issues, one dot per department" />,
    },
    {
      key: 'openIssuesTrend',
      title: 'Open Issues Trend',
      subtitle: 'At each month end',
      flagged: flags?.openIssuesTrend,
      loading,
      empty: data && trendRows.every((r) => r.longTimers == null) ? 'No months reached yet' : null,
      chart: (
        <LineChart
          rows={trendRows}
          series={[{ key: 'longTimers', label: 'Timers over 10 hours' }, { key: 'slowReviews', label: 'Reviews over 2 days' }]}
          ariaLabel="Timers over 10 hours and reviews over 2 days open at each month end"
        />
      ),
    },
    {
      key: 'selfApprovalsByDepartment',
      title: 'Self-approvals by Department',
      subtitle: span,
      flagged: flags?.selfApprovalsByDepartment,
      loading,
      empty: noRows(selfRows, 'No self-approvals this year'),
      chart: (
        <HorizontalBarChart rows={selfRows} series={[{ key: 'selfApprovals', label: 'Self-approvals' }]} ariaLabel="Self-approvals by department" />
      ),
    },
  ];
}

function DataHealthDashboard() {
  const [fy, setFy] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: DataHealthDashboardQuery = useMemo(() => ({ fy, departmentId, personId }), [fy, departmentId, personId]);
  const result = useQuery({
    queryKey: dataHealthDashboardKey(query),
    queryFn: () => getDataHealthDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const departments = data?.filters.departments ?? [];
        const noDepartment = departmentId === NO_DEPARTMENT_FILTER;
        const people = (data?.filters.people ?? []).filter(
          (p) => !departmentId || (noDepartment ? p.departmentId == null : p.departmentId === departmentId),
        );
        const years: FilterOption[] = (data?.filters.years ?? []).map((y, i) => ({ value: y, label: i === 0 ? 'This year' : 'Last year' }));
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('dataHealth');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={scope && <Chip>Scope: {scope}</Chip>}
            filters={{
              department: {
                value: departmentId,
                options: [
                  { value: '', label: 'All' },
                  ...departments.map((d) => ({ value: d.id ?? NO_DEPARTMENT_FILTER, label: departmentName(d.name) })),
                ],
                onChange: (value) => {
                  setDepartmentId(value);
                  setPersonId('');
                },
              },
              period: { value: fy || data?.filters.fy || '', options: years, onChange: setFy },
              person: {
                value: personId,
                options: [{ value: '', label: 'All' }, ...people.map((p) => ({ value: p.id, label: p.name }))],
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

/** /insights/data-health: waits for availability, then shows the dashboard or "Not available yet". */
export function DataHealthDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.dataHealth !== true) return <NotAvailable />;
  return <DataHealthDashboard />;
}
