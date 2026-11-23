'use client';

// Dashboard 09, Business Overview (was Company today), in the Night Blue layout.
//
// One GET (/insights/company/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// Apex stores no Business, no client Account and no output (deliverable), so
// Businesses, Active Accounts, Outputs Delivered and every chart "by Business"
// or "vs Outputs" stay in place as "—" / "Not available yet"
// (docs/insights/NOT_AVAILABLE.md, 09 Business Overview).
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, Building2, ClipboardCheck, FolderKanban, PackageCheck, Timer } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { HorizontalBarChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { currentMonthKey, formatDate, formatDateWithDay, formatHoursShort, formatMinutes, formatNumber } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import { entryFor } from '../insights-nav';
import { NO_DEPARTMENT_FILTER, type Audience } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { companyDashboardKey, getCompanyDashboard } from './company-api';
import type { CompanyDashboardData, CompanyDashboardQuery } from './company-types';

type PeriodPreset = 'today' | 'week' | 'month' | 'lastMonth' | 'year';

const PERIODS: FilterOption[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'year', label: 'This year' },
];

const NOT_AVAILABLE_SUB = 'Not available yet';

function previousMonthKey(): string {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function periodQuery(preset: PeriodPreset): CompanyDashboardQuery {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

const departmentName = (name: string | null) => name ?? 'No department';

function spanText(from: string, to: string): string {
  return from === to ? formatDateWithDay(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

/** Seconds to "12h 30m"; hours are shown to the minute. */
const hoursText = (seconds: number) => formatMinutes(Math.floor(seconds / 60));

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

function kpisOf(data: CompanyDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const noProject = data?.hoursByProject.find((p) => p.id == null)?.seconds ?? 0;
  const span = data ? spanText(data.period.from, data.period.until) : undefined;
  return [
    {
      icon: Building2,
      label: 'Businesses',
      value: null,
      subLabel: NOT_AVAILABLE_SUB,
      info: 'Apex does not store businesses yet.',
      flagged: flags?.businesses,
      loading,
    },
    {
      icon: Briefcase,
      label: 'Active Accounts',
      value: null,
      subLabel: NOT_AVAILABLE_SUB,
      info: 'Apex does not store client accounts yet.',
      flagged: flags?.activeAccounts,
      loading,
    },
    {
      icon: FolderKanban,
      label: 'Active Projects',
      value: k ? formatNumber(k.activeProjects) : null,
      subLabel: k ? 'Running now' : undefined,
      info: 'Projects with status Active that have started.',
      flagged: flags?.activeProjects,
      loading,
    },
    {
      icon: Timer,
      label: 'Total Hours',
      value: k ? hoursText(k.totalHours.seconds) : null,
      subLabel: k ? k.totalHours.subLabel ?? (noProject > 0 ? `${formatHoursShort(Math.floor(noProject / 60))} on No project` : span) : undefined,
      info: 'Tracked work time on tickets in the period; running timers count to now.',
      flagged: flags?.totalHours,
      loading,
    },
    {
      icon: PackageCheck,
      label: 'Outputs Delivered',
      value: null,
      subLabel: NOT_AVAILABLE_SUB,
      info: 'Apex does not store outputs yet.',
      flagged: flags?.outputsDelivered,
      loading,
    },
    {
      icon: ClipboardCheck,
      label: 'Pending Approval',
      value: k ? formatNumber(k.pendingApproval.value) : null,
      subLabel: k ? `${formatNumber(k.pendingApproval.overWait)} waiting over 2 days` : undefined,
      info: 'Tickets in review with no finished review yet.',
      flagged: flags?.pendingApproval,
      loading,
    },
  ];
}

function chartsOf(data: CompanyDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const flags = data?.flags;
  const span = data ? spanText(data.period.from, data.period.until) : undefined;
  const pendingRows = (data?.charts.pendingByDepartment ?? []).map((d) => ({
    label: departmentName(d.name),
    waiting: d.waiting,
    overWait: d.overWait,
  }));

  return [
    {
      key: 'hoursByMonthAndBusiness',
      title: 'Hours by Month and Business',
      subtitle: span,
      flagged: flags?.hoursByMonthAndBusiness,
      notAvailable: true,
      loading,
      chart: null,
    },
    {
      key: 'hoursByBusiness',
      title: 'Hours by Business',
      subtitle: span,
      flagged: flags?.hoursByBusiness,
      notAvailable: true,
      loading,
      chart: null,
    },
    {
      key: 'hoursByDepartmentAndBusiness',
      title: 'Hours by Department and Business',
      subtitle: span,
      flagged: flags?.hoursByDepartmentAndBusiness,
      notAvailable: true,
      loading,
      chart: null,
    },
    {
      key: 'hoursVsOutputsByDepartment',
      title: 'Hours vs Outputs by Department',
      subtitle: span,
      flagged: flags?.hoursVsOutputsByDepartment,
      notAvailable: true,
      loading,
      chart: null,
    },
    {
      key: 'outputsTrendByBusiness',
      title: 'Outputs Trend by Business',
      subtitle: span,
      flagged: flags?.outputsTrendByBusiness,
      notAvailable: true,
      loading,
      chart: null,
    },
    {
      key: 'pendingByDepartment',
      title: 'Pending Approval by Department',
      subtitle: 'Waiting now',
      flagged: flags?.pendingByDepartment,
      loading,
      empty: data && pendingRows.length === 0 ? 'Nothing is waiting' : null,
      chart: (
        <HorizontalBarChart
          stacked
          rows={pendingRows}
          series={[{ key: 'waiting', label: 'Up to 2 days' }, { key: 'overWait', label: 'Over 2 days' }]}
          ariaLabel="Pending approvals by department: waiting up to 2 days and over 2 days"
        />
      ),
    },
  ];
}

function BusinessOverviewDashboard() {
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: CompanyDashboardQuery = useMemo(() => ({ ...periodQuery(preset), departmentId, personId }), [preset, departmentId, personId]);
  const result = useQuery({
    queryKey: companyDashboardKey(query),
    queryFn: () => getCompanyDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const self = envelope?.audience.kind === 'SELF';
        const departments = data?.filters.departments ?? [];
        const people = (data?.filters.people ?? []).filter((p) =>
          !departmentId ? true : departmentId === NO_DEPARTMENT_FILTER ? p.departmentId == null : p.departmentId === departmentId,
        );
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('company');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={scope ? <Chip>Scope: {scope}</Chip> : undefined}
            filters={{
              department: {
                value: departmentId,
                disabled: self,
                options: [
                  { value: '', label: 'All' },
                  ...departments.map((d) => ({ value: d.id ?? NO_DEPARTMENT_FILTER, label: departmentName(d.name) })),
                ],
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

/** /insights/company: waits for availability, then shows the dashboard or "Not available yet". */
export function BusinessOverviewScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.company !== true) return <NotAvailable />;
  return <BusinessOverviewDashboard />;
}
