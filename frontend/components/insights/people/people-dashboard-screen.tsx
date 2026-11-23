'use client';

// Dashboard 06, People, in the Night Blue layout.
//
// One GET (/insights/people/dashboard) per filter choice. Every number, every
// group label (the empty "No department" / "No type" groups included) and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// HR and admins only (the server answers 403/404 to anyone else).
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Briefcase, DoorOpen, Hourglass, UserPlus, Users } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, LineChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { currentMonthKey, formatDate, formatDateWithDay, formatMonthShort, formatNumber, formatYearSpan } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import type { Audience } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { entryFor } from '../insights-nav';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { getPeopleDashboard, peopleDashboardKey } from './people-api';
import type { PeopleDashboardData, PeopleDashboardQuery } from './people-types';

type PeriodPreset = 'today' | 'week' | 'month' | 'lastMonth' | 'year';

const PERIODS: FilterOption[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'year', label: 'This year' },
];

/** Cards that need data only stored as it is now. */
const TODAY_ONLY = 'Today only: this history is not stored';

function previousMonthKey(): string {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function periodQuery(preset: PeriodPreset): PeopleDashboardQuery {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

const pct = (part: number | null | undefined, whole: number | null | undefined) =>
  part == null || whole == null || whole === 0 ? null : Math.round((part / whole) * 100);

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

function leftOutText(noDates: number, signInOff: number): string | null {
  const parts = [
    noDates ? `${formatNumber(noDates)} no dates` : null,
    signInOff ? `${formatNumber(signInOff)} sign-in off, no end date` : null,
  ].filter(Boolean);
  return parts.length ? `Left out: ${parts.join(' · ')}` : null;
}

function kpisOf(data: PeopleDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const span = data ? spanText(data.period.from, data.period.until) : undefined;
  const noticePct = pct(k?.servingNotice, k?.headcount.value);
  return [
    {
      icon: Users,
      label: 'Headcount',
      value: k ? formatNumber(k.headcount.value) : null,
      subLabel: k ? leftOutText(k.headcount.leftOutNoDates, k.headcount.leftOutSignInOff) ?? `On ${formatDate(data!.period.until)}` : undefined,
      info: 'People employed on the last day counted in the period.',
      flagged: flags?.headcount,
      loading,
    },
    {
      icon: UserPlus,
      label: 'Joined',
      value: k ? formatNumber(k.joined) : null,
      subLabel: span,
      info: 'Employment that started in the period, up to the last day counted.',
      flagged: flags?.joined,
      loading,
    },
    {
      icon: DoorOpen,
      label: 'Left',
      value: k ? formatNumber(k.left) : null,
      subLabel: data ? (data.reachesToday ? 'Last working day before today' : span) : undefined,
      info: 'Last working days in the period; today is not counted yet.',
      flagged: flags?.left,
      loading,
    },
    {
      icon: Hourglass,
      label: 'On Probation',
      value: k?.onProbation ? formatNumber(k.onProbation.value) : null,
      subLabel: data ? (k?.onProbation ? `${formatNumber(k.onProbation.notRecorded)} not recorded` : 'Today only') : undefined,
      info: 'People working today whose record says probation. Today only.',
      flagged: flags?.onProbation,
      loading,
    },
    {
      icon: BadgeCheck,
      label: 'Serving Notice',
      value: k?.servingNotice == null ? null : formatNumber(k.servingNotice),
      subLabel: data ? (k?.servingNotice == null ? 'Today only' : `${noticePct ?? '—'}% of headcount`) : undefined,
      info: 'Open resignations, last working day today or later. Today only.',
      flagged: flags?.servingNotice,
      loading,
    },
    {
      icon: Briefcase,
      label: 'People on 3+ Accounts',
      value: null,
      subLabel: 'Not available yet',
      info: 'Not available yet: no client account is stored.',
      flagged: flags?.peopleOnThreePlusAccounts,
      loading,
    },
  ];
}

function chartsOf(data: PeopleDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const flags = data?.flags;
  const yearSpan = c ? formatYearSpan(c.joinersLeaversByMonth.year.label) : undefined;
  const todaySpan = data ? formatDateWithDay(data.today) : undefined;

  const monthRows = (c?.joinersLeaversByMonth.rows ?? []).map((r) => ({ label: formatMonthShort(r.month), joined: r.joined, left: r.left }));
  const departments = c?.headcountByDepartment;
  const staff = c?.staffTypeByDepartment;
  const staffRows = (staff?.rows ?? []).map((r) => ({ label: r.label, ...r.byType }));
  const trendRows = (c?.headcountTrend.rows ?? []).map((r) => ({ label: formatMonthShort(r.month), people: r.people }));

  return [
    {
      key: 'joinersLeaversByMonth',
      title: 'Joiners and Leavers by Month',
      subtitle: yearSpan,
      flagged: flags?.joinersLeaversByMonth,
      loading,
      empty: data && monthRows.every((r) => r.joined == null) ? 'No records for this choice yet' : null,
      chart: (
        <ColumnChart
          rows={monthRows}
          series={[{ key: 'joined', label: 'Joined' }, { key: 'left', label: 'Left' }]}
          ariaLabel="People who joined and people who left, by month of the year"
        />
      ),
    },
    {
      key: 'headcountByDepartment',
      title: 'Headcount by Department',
      subtitle: departments ? todaySpan : undefined,
      flagged: flags?.headcountByDepartment,
      loading,
      empty: data && !departments ? TODAY_ONLY : data && departments?.total === 0 ? 'Nobody is counted for this choice' : null,
      chart: departments ? (
        <DonutChart
          slices={departments.rows.map((r) => ({ label: r.label, value: r.people }))}
          centreValue={formatNumber(departments.total)}
          centreLabel="people"
          ariaLabel="Headcount by department"
        />
      ) : null,
    },
    {
      key: 'staffTypeByDepartment',
      title: 'Staff Type by Department',
      subtitle: staff ? todaySpan : undefined,
      flagged: flags?.staffTypeByDepartment,
      loading,
      empty: data && !staff ? TODAY_ONLY : data && staffRows.length === 0 ? 'Nobody is counted for this choice' : null,
      chart: (
        <DepartmentColumnChart
          stacked
          rows={staffRows}
          series={(staff?.types ?? []).map((t) => ({ key: t.key, label: t.label }))}
          ariaLabel="Headcount by department, split by employment type"
        />
      ),
    },
    {
      key: 'accountsVsHoursByPerson',
      title: 'Accounts vs Hours by Person',
      flagged: flags?.accountsVsHoursByPerson,
      notAvailable: true,
      chart: null,
    },
    {
      key: 'headcountTrend',
      title: 'Headcount Trend',
      subtitle: yearSpan,
      flagged: flags?.headcountTrend,
      loading,
      empty: data && trendRows.every((r) => r.people == null) ? 'No records for this choice yet' : null,
      chart: <LineChart rows={trendRows} series={[{ key: 'people', label: 'Headcount' }]} ariaLabel="Headcount at the end of each month of the year" />,
    },
    {
      key: 'probationEndingByDepartment',
      title: 'Probation Ending by Department',
      flagged: flags?.probationEndingByDepartment,
      notAvailable: true,
      chart: null,
    },
  ];
}

function PeopleDashboard() {
  const [preset, setPreset] = useState<PeriodPreset>('today');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: PeopleDashboardQuery = useMemo(() => ({ ...periodQuery(preset), departmentId, personId }), [preset, departmentId, personId]);
  const result = useQuery({
    queryKey: peopleDashboardKey(query),
    queryFn: () => getPeopleDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const departments = data?.filters.departments ?? [];
        const people = (data?.filters.people ?? []).filter((p) => !departmentId || p.departmentId === departmentId);
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('people');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={
              <>
                {scope && <Chip>Scope: {scope}</Chip>}
                {data && <Chip>Counted to {formatDate(data.period.until)}</Chip>}
              </>
            }
            filters={{
              department: {
                value: departmentId,
                options: [{ value: '', label: 'All' }, ...departments.map((d) => ({ value: d.id, label: d.label }))],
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

/** /insights/people: waits for availability, then shows the dashboard or "Not available yet". */
export function PeopleDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.people !== true) return <NotAvailable />;
  return <PeopleDashboard />;
}
