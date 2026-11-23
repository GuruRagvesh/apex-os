'use client';

// Dashboard 03, Workday, in the Night Blue layout.
//
// One GET (/insights/workday/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// Present = workday time (sessions, meetings included, breaks not). Tracked =
// ticket timer time (Elapsed Hours). Both are counted on the same "counted
// days" (days the person ended themself), so they compare like for like.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Coffee, DoorOpen, Hourglass, PlayCircle, Timer, TimerOff } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, HorizontalBarChart, LineChart, ScatterChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { currentMonthKey, dayOfMonth, formatDate, formatDateWithDay, formatMinutes, formatMonthShort, formatNumber, weekdayShort } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import type { Audience, SeriesBucket } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { entryFor } from '../insights-nav';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { getWorkdayDashboard, workdayDashboardKey } from './workday-api';
import { NO_DEPARTMENT_FILTER, type WorkdayDashboardData, type WorkdayDashboardQuery } from './workday-types';

type PeriodPreset = 'today' | 'week' | 'month' | 'lastMonth' | 'year';

const PERIODS: FilterOption[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'year', label: 'This year' },
];

function previousMonthKey(): string {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function periodQuery(preset: PeriodPreset): WorkdayDashboardQuery {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

/** Minutes to hours with one decimal, for chart axes. null stays a gap. */
const hours = (minutes: number | null | undefined) => (minutes == null ? null : Math.round(minutes / 6) / 10);
const hoursText = (v: number) => `${v}h`;
const pct = (part: number | null | undefined, whole: number | null | undefined) =>
  part == null || whole == null || whole === 0 ? null : Math.round((part / whole) * 100);
const plural = (n: number, word: string) => `${formatNumber(n)} ${n === 1 ? word : `${word}s`}`;
const groupName = (name: string | null) => name ?? 'No department';

function bucketLabel(key: string, bucket: SeriesBucket, kind: WorkdayDashboardData['period']['kind']): string {
  if (bucket === 'month') return formatMonthShort(key);
  return kind === 'month' ? String(dayOfMonth(key)) : `${weekdayShort(key)} ${dayOfMonth(key)}`;
}

function spanText(span: { from: string; to: string } | undefined): string | undefined {
  if (!span) return undefined;
  return span.from === span.to ? formatDateWithDay(span.from) : `${formatDate(span.from)} – ${formatDate(span.to)}`;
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

function kpisOf(data: WorkdayDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const isToday = data?.period.kind === 'today';
  const nowSub = k ? (k.startedToday == null ? 'Today only' : `of ${plural(k.startedToday, 'person')} started today`) : undefined;
  const daysSub = (days: number | undefined) => (k ? `${isToday ? 'Last full day · ' : ''}${plural(days ?? 0, 'counted day')}` : undefined);
  const untrackedPct = pct(k?.untrackedHours.minutes, k?.untrackedHours.presentMinutes);
  return [
    {
      icon: PlayCircle,
      label: 'Working Now',
      value: k?.workingNow == null ? null : formatNumber(k.workingNow),
      subLabel: nowSub,
      info: 'Workday running, not on a break, in a meeting or away.',
      flagged: flags?.workingNow,
      loading,
    },
    {
      icon: Coffee,
      label: 'On Break',
      value: k?.onBreak == null ? null : formatNumber(k.onBreak),
      subLabel: k ? (k.onBreak == null ? 'Today only' : 'Right now; meetings are not breaks') : undefined,
      info: 'On a break right now. Meetings are not breaks.',
      flagged: flags?.onBreak,
      loading,
    },
    {
      icon: Timer,
      label: 'Avg Hours Present',
      value: k?.avgHoursPresent.minutes == null ? null : formatMinutes(k.avgHoursPresent.minutes),
      subLabel: daysSub(k?.avgHoursPresent.days),
      info: 'Average work time per counted day, meetings included.',
      flagged: flags?.avgHoursPresent,
      loading,
    },
    {
      icon: Hourglass,
      label: 'Avg Hours Tracked',
      value: k?.avgHoursTracked.minutes == null ? null : formatMinutes(k.avgHoursTracked.minutes),
      // The server words the long-running timer note ("includes N long-running timers").
      subLabel: k ? k.avgHoursTracked.subLabel ?? 'Ticket timers, per counted day' : undefined,
      info: 'Average ticket timer time per counted day. A running timer counts to now.',
      flagged: flags?.avgHoursTracked,
      loading,
    },
    {
      icon: TimerOff,
      label: 'Untracked Hours',
      value: k?.untrackedHours.minutes == null ? null : formatMinutes(k.untrackedHours.minutes),
      subLabel: untrackedPct == null ? undefined : `${untrackedPct}% of present hours`,
      info: 'Work time with no ticket timer, all counted days added up.',
      flagged: flags?.untrackedHours,
      loading,
    },
    {
      icon: DoorOpen,
      label: 'Sessions Not Closed',
      value: k ? formatNumber(k.sessionsNotClosed.value) : null,
      subLabel: k ? `of ${plural(k.sessionsNotClosed.daysStarted, 'day')} started${isToday ? ' this week' : ''}` : undefined,
      info: 'Days the system ended because nobody ended them.',
      flagged: flags?.sessionsNotClosed,
      loading,
    },
  ];
}

function chartsOf(data: WorkdayDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const kind = data?.period.kind ?? 'today';
  const flags = data?.flags;
  const keys = c?.hoursByDay.rows.map((r) => r.key) ?? [];
  const seriesSpan = !data || !keys.length
    ? undefined
    : c!.hoursByDay.bucket === 'month'
      ? spanText({ from: data.period.from, to: data.period.to })
      : spanText({ from: keys[0], to: keys[keys.length - 1] });
  const noRows = (rows: unknown[]) => (data && rows.length === 0 ? 'No counted days for this choice yet' : null);

  const byDayRows = (c?.hoursByDay.rows ?? []).map((r) => ({
    label: bucketLabel(r.key, c!.hoursByDay.bucket, kind),
    present: hours(r.presentMinutes),
    tracked: hours(r.trackedMinutes),
  }));
  const split = c?.whereTheDayGoes.split;
  const splitTotal = split ? split.trackedMinutes + split.meetingMinutes + split.otherUntrackedMinutes + split.breakMinutes : null;
  const deptRows = (c?.hoursByDepartment.rows ?? []).map((d) => ({ label: groupName(d.name), present: hours(d.presentMinutes), tracked: hours(d.trackedMinutes) }));
  const points = (c?.hoursByPerson.rows ?? []).map((p) => ({ label: p.name, x: hours(p.presentMinutes) as number, y: hours(p.trackedMinutes) as number }));
  const trendRows = (c?.untrackedTrend.rows ?? []).map((r) => ({ label: bucketLabel(r.key, c!.untrackedTrend.bucket, kind), untracked: hours(r.untrackedMinutes) }));
  const notClosedRows = (c?.notClosedByDepartment.rows ?? []).map((d) => ({ label: groupName(d.name), dayEnd: d.dayEnd, stopTime: d.stopTime, other: d.other }));

  return [
    {
      key: 'hoursByDay',
      title: 'Present vs Tracked Hours by Day',
      subtitle: seriesSpan,
      flagged: flags?.hoursByDay,
      loading,
      empty: data && byDayRows.every((r) => r.present == null) ? 'No counted days for this choice yet' : null,
      chart: (
        <ColumnChart
          rows={byDayRows}
          series={[{ key: 'present', label: 'Avg hours present' }, { key: 'tracked', label: 'Avg hours tracked' }]}
          valueFormat={hoursText}
          ariaLabel={`Average present and tracked hours per counted day, by ${c?.hoursByDay.bucket === 'month' ? 'month' : 'day'}`}
        />
      ),
    },
    {
      key: 'whereTheDayGoes',
      title: 'Where the Day Goes',
      subtitle: spanText(c?.whereTheDayGoes.span),
      flagged: flags?.whereTheDayGoes,
      loading,
      empty: data && !split ? 'No counted days for this choice yet' : null,
      chart: split ? (
        <DonutChart
          slices={[
            { label: 'Tracked on tickets', value: split.trackedMinutes },
            { label: 'Meetings', value: split.meetingMinutes },
            { label: 'Other untracked', value: split.otherUntrackedMinutes },
            { label: 'Breaks', value: split.breakMinutes },
          ]}
          centreValue={formatMinutes(splitTotal)}
          centreLabel="at work"
          valueFormat={formatMinutes}
          ariaLabel="Counted days split into tracked time, meetings, other untracked time and breaks"
        />
      ) : null,
    },
    {
      key: 'hoursByDepartment',
      title: 'Present vs Tracked Hours by Department',
      subtitle: spanText(c?.hoursByDepartment.span),
      flagged: flags?.hoursByDepartment,
      loading,
      empty: noRows(deptRows),
      chart: (
        <DepartmentColumnChart
          rows={deptRows}
          series={[{ key: 'present', label: 'Avg hours present' }, { key: 'tracked', label: 'Avg hours tracked' }]}
          valueFormat={hoursText}
          ariaLabel="Average present and tracked hours per counted day, by department"
        />
      ),
    },
    {
      key: 'hoursByPerson',
      title: 'Hours Present vs Tracked by Person',
      subtitle: spanText(c?.hoursByPerson.span),
      flagged: flags?.hoursByPerson,
      loading,
      empty: noRows(points),
      chart: (
        <ScatterChart
          points={points}
          xLabel="Avg hours present"
          yLabel="Avg hours tracked"
          xFormat={(v) => `${v.toFixed(1)}h`}
          yFormat={(v) => `${v.toFixed(1)}h`}
          ariaLabel="Average present hours against average tracked hours, one dot per person"
        />
      ),
    },
    {
      key: 'untrackedTrend',
      title: 'Untracked Hours Trend',
      subtitle: seriesSpan,
      flagged: flags?.untrackedTrend,
      loading,
      empty: data && trendRows.every((r) => r.untracked == null) ? 'No counted days for this choice yet' : null,
      chart: (
        <LineChart
          rows={trendRows}
          series={[{ key: 'untracked', label: 'Avg untracked hours per counted day' }]}
          valueFormat={hoursText}
          ariaLabel={`Average untracked hours per counted day, by ${c?.untrackedTrend.bucket === 'month' ? 'month' : 'day'}`}
        />
      ),
    },
    {
      key: 'notClosedByDepartment',
      title: 'Sessions Not Closed by Department',
      subtitle: spanText(c?.notClosedByDepartment.span),
      flagged: flags?.notClosedByDepartment,
      loading,
      empty: data && notClosedRows.length === 0 ? 'Every session was closed' : null,
      chart: (
        <HorizontalBarChart
          stacked
          rows={notClosedRows}
          series={[{ key: 'dayEnd', label: 'At the end of the day' }, { key: 'stopTime', label: 'At the company stop time' }, { key: 'other', label: 'By the system' }]}
          ariaLabel="Sessions closed by the system, by department and how"
        />
      ),
    },
  ];
}

function WorkdayDashboard() {
  const [preset, setPreset] = useState<PeriodPreset>('today');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: WorkdayDashboardQuery = useMemo(() => ({ ...periodQuery(preset), departmentId, personId }), [preset, departmentId, personId]);
  const result = useQuery({
    queryKey: workdayDashboardKey(query),
    queryFn: () => getWorkdayDashboard(query),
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
        const entry = entryFor('workday');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={scope ? <Chip>Scope: {scope}</Chip> : undefined}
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

/** /insights/workday: team leads, managers, HR and admins (employees see "Not available yet"). */
export function WorkdayDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.workday !== true || availability.data.audience === 'SELF') return <NotAvailable />;
  return <WorkdayDashboard />;
}
