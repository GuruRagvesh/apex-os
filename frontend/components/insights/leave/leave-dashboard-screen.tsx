'use client';

// Dashboard 02, Leave, in the Night Blue layout.
//
// One GET (/insights/leave/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// On Leave Today, Pending Requests and Off Next Week are as of today whatever
// the period. Leave Days, Unpaid Days, Avg Approval Time and the charts follow
// the Period filter; charts 1 and 5 show the whole year that holds the period.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, CalendarDays, CalendarX, Hourglass, Palmtree, Timer } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, HorizontalBarChart, LineChart, ScatterChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { DASH, currentMonthKey, formatDate, formatMonthShort, formatNumber, formatYearSpan } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import { entryFor } from '../insights-nav';
import type { Audience } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { getLeaveDashboard, leaveDashboardKey } from './leave-api';
import { NO_DEPARTMENT_FILTER, type LeaveDashboardData, type LeaveDashboardQuery } from './leave-types';

type PeriodPreset = 'week' | 'month' | 'lastMonth' | 'year';

const PERIODS: FilterOption[] = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'year', label: 'This year' },
];

function previousMonthKey(): string {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function periodQuery(preset: PeriodPreset): LeaveDashboardQuery {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

const pct = (part: number | null | undefined, whole: number | null | undefined) =>
  part == null || whole == null || whole === 0 ? null : Math.round((part / whole) * 100);

const plural = (n: number, word: string) => `${formatNumber(n)} ${n === 1 ? word : `${word}s`}`;
const people = (n: number) => `${formatNumber(n)} ${n === 1 ? 'person' : 'people'}`;

/** Approval time: hours under a day, else days. */
function formatApproval(hours: number | null | undefined): string {
  if (hours == null) return DASH;
  return hours < 24 ? `${formatNumber(Math.round(hours * 10) / 10)}h` : `${formatNumber(Math.round((hours / 24) * 10) / 10)}d`;
}

function spanText(from: string, to: string): string {
  return from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

function scopeText(audience: Audience | undefined, topBarDepartment: string | null): string | null {
  if (!audience) return null;
  if (audience.kind === 'TEAM') return 'My team';
  if (audience.kind === 'SELF') return 'Only me';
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

const NOT_OFFICIAL = 'Attendance records are not official yet';

function kpisOf(data: LeaveDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const counted = data && data.period.until >= data.period.from ? spanText(data.period.from, data.period.until) : undefined;
  const daysSub = data && !data.dayRecordsOfficial ? NOT_OFFICIAL : counted;
  const settled = k?.leaveDays != null && k.unpaidDays != null ? k.leaveDays + k.unpaidDays : null;
  const unpaidPct = pct(k?.unpaidDays, settled);
  return [
    {
      icon: Palmtree,
      label: 'On Leave Today',
      value: k ? formatNumber(k.onLeaveToday.value) : null,
      subLabel: k ? `${pct(k.onLeaveToday.value, k.onLeaveToday.headcount) ?? DASH}% of ${people(k.onLeaveToday.headcount)}` : undefined,
      info: 'People on approved leave today, paid or unpaid. A half day counts as half.',
      flagged: flags?.onLeaveToday,
      loading,
    },
    {
      icon: Hourglass,
      label: 'Pending Requests',
      value: k ? formatNumber(k.pendingRequests.value) : null,
      subLabel: k ? (k.pendingRequests.oldestWaitDays == null ? 'Nothing waiting' : `Oldest waiting ${plural(k.pendingRequests.oldestWaitDays, 'day')}`) : undefined,
      info: 'Leave requests waiting for a decision now.',
      flagged: flags?.pendingRequests,
      loading,
    },
    {
      icon: CalendarDays,
      label: 'Leave Days',
      value: k?.leaveDays == null ? null : formatNumber(k.leaveDays),
      subLabel: daysSub ? (data?.dayRecordsOfficial ? `Paid · ${daysSub}` : daysSub) : undefined,
      info: 'Paid leave days in the period, past days only. A half day counts as half.',
      flagged: flags?.leaveDays,
      loading,
    },
    {
      icon: CalendarX,
      label: 'Unpaid Days',
      value: k?.unpaidDays == null ? null : formatNumber(k.unpaidDays),
      subLabel: data && !data.dayRecordsOfficial ? NOT_OFFICIAL : unpaidPct == null ? undefined : `${unpaidPct}% of leave days`,
      info: 'Unpaid leave days in the period, past days only. A half day counts as half.',
      flagged: flags?.unpaidDays,
      loading,
    },
    {
      icon: CalendarClock,
      label: 'Off Next Week',
      value: k ? formatNumber(k.offNextWeek.value) : null,
      subLabel: data ? spanText(data.nextWeek.from, data.nextWeek.to) : undefined,
      info: 'People with approved leave on any day next week, Monday to Sunday.',
      flagged: flags?.offNextWeek,
      loading,
    },
    {
      icon: Timer,
      label: 'Avg Approval Time',
      value: k?.avgApprovalTime.hours == null ? null : formatApproval(k.avgApprovalTime.hours),
      subLabel: k ? `${plural(k.avgApprovalTime.approvals, 'approval')} in the period` : undefined,
      info: 'Average time from sending a request to its final approval.',
      flagged: flags?.avgApprovalTime,
      loading,
    },
  ];
}

function chartsOf(data: LeaveDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const flags = data?.flags;
  const official = data?.dayRecordsOfficial !== false;
  const year = data ? formatYearSpan(data.fy.label) : undefined;
  const periodSpan = data ? spanText(data.period.from, data.period.to) : undefined;
  const counted = data && data.period.until >= data.period.from ? spanText(data.period.from, data.period.until) : undefined;

  const monthRows = (c?.byMonth ?? []).map((m) => ({ label: formatMonthShort(m.month), paid: m.paid, unpaid: m.unpaid }));
  const slices = (c?.byType.slices ?? []).map((s) => ({ label: s.label, value: s.days }));
  const typeTotal = slices.reduce((t, s) => t + s.value, 0);
  const unmeasured = c?.byType.unmeasured ?? 0;
  const deptRows = (c?.paidVsUnpaidByDepartment ?? []).map((d) => ({ label: d.label, paid: d.paid, unpaid: d.unpaid }));
  const points = (c?.leaveVsHeadcount ?? [])
    .filter((d) => d.leaveDays != null)
    .map((d) => ({ label: d.label, x: d.headcount, y: d.leaveDays as number }));
  const trendRows = (c?.approvalTimeTrend ?? []).map((m) => ({ label: formatMonthShort(m.month), avgHours: m.avgHours }));
  const pendingRows = (c?.pendingByDepartment ?? []).map((d) => ({ label: d.label, manager: d.manager, hr: d.hr, proof: d.proof }));
  const noDays = (empty: boolean) => (!data ? null : !official ? NOT_OFFICIAL : empty ? 'No leave recorded for this choice yet' : null);

  return [
    {
      key: 'byMonth',
      title: 'Leave Days by Month',
      subtitle: year,
      flagged: flags?.byMonth,
      loading,
      empty: noDays(monthRows.every((r) => r.paid == null)),
      chart: (
        <ColumnChart
          stacked
          rows={monthRows}
          series={[{ key: 'paid', label: 'Paid' }, { key: 'unpaid', label: 'Unpaid' }]}
          ariaLabel="Paid and unpaid leave days by month of the year"
        />
      ),
    },
    {
      key: 'byType',
      title: 'Leave Days by Type',
      subtitle: periodSpan && unmeasured > 0 ? `${periodSpan} · ${plural(unmeasured, 'request')} not measured yet` : periodSpan,
      flagged: flags?.byType,
      loading,
      empty: data && typeTotal === 0 ? 'No approved leave starts in this period' : null,
      chart: (
        <DonutChart
          slices={slices}
          centreValue={formatNumber(typeTotal)}
          centreLabel="days"
          ariaLabel="Approved leave days starting in the period, by type"
        />
      ),
    },
    {
      key: 'paidVsUnpaidByDepartment',
      title: 'Paid vs Unpaid Leave Days by Department',
      subtitle: counted,
      flagged: flags?.paidVsUnpaidByDepartment,
      loading,
      empty: noDays(deptRows.length === 0),
      chart: (
        <DepartmentColumnChart
          stacked
          rows={deptRows}
          series={[{ key: 'paid', label: 'Paid' }, { key: 'unpaid', label: 'Unpaid' }]}
          ariaLabel="Paid and unpaid leave days by department"
        />
      ),
    },
    {
      key: 'leaveVsHeadcount',
      title: 'Leave Days vs Headcount by Department',
      subtitle: counted,
      flagged: flags?.leaveVsHeadcount,
      loading,
      empty: noDays(points.length === 0),
      chart: (
        <ScatterChart
          points={points}
          xLabel="Headcount"
          yLabel="Leave days"
          ariaLabel="Leave days, paid and unpaid, against headcount, one dot per department"
        />
      ),
    },
    {
      key: 'approvalTimeTrend',
      title: 'Approval Time Trend',
      subtitle: year,
      flagged: flags?.approvalTimeTrend,
      loading,
      empty: data && trendRows.every((r) => r.avgHours == null) ? 'No approvals this year yet' : null,
      chart: (
        <LineChart
          rows={trendRows}
          series={[{ key: 'avgHours', label: 'Avg approval time' }]}
          valueFormat={formatApproval}
          ariaLabel="Average approval time by month of the year"
        />
      ),
    },
    {
      key: 'pendingByDepartment',
      title: 'Pending Requests by Department',
      subtitle: 'Waiting now',
      flagged: flags?.pendingByDepartment,
      loading,
      empty: data && pendingRows.length === 0 ? 'Nothing is waiting' : null,
      chart: (
        <HorizontalBarChart
          stacked
          rows={pendingRows}
          series={[{ key: 'manager', label: 'Manager' }, { key: 'hr', label: 'HR' }, { key: 'proof', label: 'Proof' }]}
          ariaLabel="Pending leave requests by department and by who they wait for"
        />
      ),
    },
  ];
}

function LeaveDashboard() {
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: LeaveDashboardQuery = useMemo(() => ({ ...periodQuery(preset), departmentId, personId }), [preset, departmentId, personId]);
  const result = useQuery({
    queryKey: leaveDashboardKey(query),
    queryFn: () => getLeaveDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const choices = (data?.filters.people ?? []).filter((p) =>
          !departmentId ? true : departmentId === NO_DEPARTMENT_FILTER ? p.departmentId == null : p.departmentId === departmentId,
        );
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('leave');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={scope ? <Chip>Scope: {scope}</Chip> : undefined}
            filters={{
              department: {
                value: departmentId,
                options: [{ value: '', label: 'All' }, ...(data?.filters.departments ?? [])],
                onChange: (value) => {
                  setDepartmentId(value);
                  setPersonId('');
                },
              },
              period: { value: preset, options: PERIODS, onChange: (value) => setPreset(value as PeriodPreset) },
              person: {
                value: personId,
                options: [{ value: '', label: 'All' }, ...choices.map((p) => ({ value: p.id, label: p.name }))],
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

/** /insights/leave: waits for availability, then shows the dashboard or "Not available yet". */
export function LeaveDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.leave !== true) return <NotAvailable />;
  return <LeaveDashboard />;
}
