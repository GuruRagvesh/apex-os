'use client';

// Dashboard 08, Sales, in the Night Blue layout.
//
// One GET (/insights/sales/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// Only leads and follow-ups stored in Apex are counted. Deals are not saved
// from any Sales screen and no deal stores whether or when it was won, so
// every deal KPI shows "—" and the deal charts show "Not available yet"
// (docs/insights/NOT_AVAILABLE.md, 08 Sales). No sample numbers are shown.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, IndianRupee, PhoneCall, PhoneMissed, Trophy, UserPlus } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { currentMonthKey, formatDate, formatDateWithDay, formatMonthLong, formatMonthShort, formatNumber } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import { NO_DEPARTMENT_FILTER, type Audience } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { entryFor } from '../insights-nav';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { getSalesDashboard, salesDashboardKey } from './sales-api';
import type { SalesDashboardData, SalesDashboardQuery } from './sales-types';

type PeriodPreset = 'today' | 'week' | 'month' | 'lastMonth' | 'year';

const PERIODS: FilterOption[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'year', label: 'This year' },
];

const NOT_AVAILABLE_YET = 'Not available yet';

function previousMonthKey(): string {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function periodQuery(preset: PeriodPreset): Pick<SalesDashboardQuery, 'period' | 'month'> {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

function spanText(from: string, to: string): string {
  return from === to ? formatDateWithDay(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

function scopeText(audience: Audience | undefined, topBarDepartment: string | null): string | null {
  if (!audience) return null;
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

function kpisOf(data: SalesDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const span = data ? spanText(data.period.from, data.period.until) : undefined;
  return [
    {
      icon: UserPlus,
      label: 'New Leads',
      value: k == null ? null : formatNumber(k.newLeads),
      subLabel: span,
      info: 'Leads saved in Apex in the period, whatever their step now.',
      flagged: flags?.newLeads,
      loading,
    },
    {
      icon: PhoneCall,
      label: 'Follow-ups Due',
      value: k == null ? null : formatNumber(k.followupsDue),
      subLabel: k == null ? undefined : 'Set for today',
      info: 'Follow-ups set for today. Ones already made today still count.',
      flagged: flags?.followupsDue,
      loading,
    },
    {
      icon: PhoneMissed,
      label: 'Follow-ups Missed',
      value: null,
      subLabel: NOT_AVAILABLE_YET,
      info: 'Not available yet: a follow-up cannot be marked done in Apex.',
      flagged: flags?.followupsMissed,
      loading,
    },
    {
      icon: Briefcase,
      label: 'Open Deals',
      value: null,
      subLabel: NOT_AVAILABLE_YET,
      info: 'Not available yet: no stored deal stage says a deal is open, won or lost.',
      flagged: flags?.openDeals,
      loading,
    },
    {
      icon: Trophy,
      label: 'Deals Won',
      value: null,
      subLabel: NOT_AVAILABLE_YET,
      info: 'Not available yet: no deal stores when it was won.',
      flagged: flags?.dealsWon,
      loading,
    },
    {
      icon: IndianRupee,
      label: 'Value Won',
      value: null,
      subLabel: NOT_AVAILABLE_YET,
      info: 'Not available yet: no deal stores when it was won.',
      flagged: flags?.valueWon,
      loading,
    },
  ];
}

function chartsOf(data: SalesDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const flags = data?.flags;
  const span = data ? spanText(data.period.from, data.period.until) : undefined;
  const monthRows = (c?.leadsByMonth.rows ?? []).map((r) => ({ label: formatMonthShort(r.key), leads: r.leads }));
  const sourceSlices = (c?.leadsBySource ?? []).map((s) => ({ label: s.label, value: s.leads }));
  const ownerRows = (c?.leadsAndWonByOwner ?? []).map((o) => ({ label: o.hasLeft ? `${o.name} (left)` : o.name, leads: o.leads }));
  const noLeads = 'No leads saved in this period';
  const year = c ? `${formatMonthLong(c.leadsByMonth.from.slice(0, 7))} – ${formatMonthLong(c.leadsByMonth.to.slice(0, 7))}` : undefined;
  const noSource = data?.shares.noSource;

  return [
    {
      key: 'leadsByMonth',
      title: 'Leads by Month',
      subtitle: year,
      flagged: flags?.leadsByMonth,
      loading,
      empty: data && monthRows.every((r) => !r.leads) ? 'No leads saved this year' : null,
      chart: <ColumnChart rows={monthRows} series={[{ key: 'leads', label: 'Leads' }]} ariaLabel={`Leads saved in Apex by month, ${year ?? 'financial year'}`} />,
    },
    {
      key: 'leadsBySource',
      title: 'Leads by Source',
      subtitle: span && noSource ? `${span} · No source: ${noSource}%` : span,
      flagged: flags?.leadsBySource,
      loading,
      empty: data && sourceSlices.length === 0 ? noLeads : null,
      chart: (
        <DonutChart
          slices={sourceSlices}
          centreValue={formatNumber(data?.kpis.newLeads ?? 0)}
          centreLabel="new leads"
          ariaLabel="New leads in the period by source, with No source as its own slice"
        />
      ),
    },
    {
      key: 'leadsAndWonByOwner',
      title: 'Leads and Deals Won by Owner',
      subtitle: span ? `${span} · Deals won: ${NOT_AVAILABLE_YET.toLowerCase()}` : undefined,
      flagged: flags?.leadsAndWonByOwner,
      loading,
      empty: data && ownerRows.length === 0 ? noLeads : null,
      chart: (
        <DepartmentColumnChart
          rows={ownerRows}
          series={[{ key: 'leads', label: 'New leads' }]}
          ariaLabel="New leads in the period per owner, A to Z. Deals won are not available yet."
        />
      ),
    },
    {
      key: 'followupsVsWonByOwner',
      title: 'Follow-ups vs Deals Won by Owner',
      flagged: flags?.followupsVsWonByOwner,
      loading,
      notAvailable: true,
      chart: null,
    },
    {
      key: 'valueWonTrend',
      title: 'Value Won Trend',
      flagged: flags?.valueWonTrend,
      loading,
      notAvailable: true,
      chart: null,
    },
    {
      key: 'openDealsByStage',
      title: 'Open Deals by Stage',
      flagged: flags?.openDealsByStage,
      loading,
      notAvailable: true,
      chart: null,
    },
  ];
}

function SalesDashboard() {
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: SalesDashboardQuery = useMemo(() => ({ ...periodQuery(preset), departmentId, personId }), [preset, departmentId, personId]);
  const result = useQuery({
    queryKey: salesDashboardKey(query),
    queryFn: () => getSalesDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const departments = data?.filters.departments ?? [];
        const people = (data?.filters.people ?? []).filter(
          (p) => !departmentId || (departmentId === NO_DEPARTMENT_FILTER ? p.departmentId == null : p.departmentId === departmentId),
        );
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('sales');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={
              <>
                {scope && <Chip>Scope: {scope}</Chip>}
                <Chip>Leads saved in Apex only</Chip>
              </>
            }
            filters={{
              department: {
                value: departmentId,
                options: [{ value: '', label: 'All' }, ...departments.map((d) => ({ value: d.id, label: d.name }))],
                onChange: (value) => {
                  setDepartmentId(value);
                  setPersonId('');
                },
              },
              period: { value: preset, options: PERIODS, onChange: (value) => setPreset(value as PeriodPreset) },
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

/** /insights/sales: admins only. Waits for availability, then shows the dashboard or "Not available yet". */
export function SalesDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.sales !== true) return <NotAvailable />;
  return <SalesDashboard />;
}
