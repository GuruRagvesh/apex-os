'use client';

// Dashboard 01, Attendance, in the Night Blue layout.
//
// One GET (/insights/attendance/dashboard) per filter choice. Every number and
// every "Needs attention" flag comes from the server; this file only formats
// them and maps them onto the kit's six KPI cards and six chart cards.
//
// Period folds the old Today / This month / This year pages into one layout:
// Today counts people on the day; a week, month or year counts person-days.
// `mode="me"` (route /insights/attendance/me) is My attendance: the same
// layout about the reader only, whatever their role.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, Clock3, Palmtree, Timer, UserCheck, UserX } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, HorizontalBarChart, LineChart, ScatterChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import {
  currentMonthKey,
  dayOfMonth,
  formatDate,
  formatCoverage,
  formatDateWithDay,
  formatMinutes,
  formatMonthShort,
  formatNumber,
  weekdayShort,
} from '../format';
import { insightsApi, insightsKeys } from '../insights-api';
import { InsightsQueryView } from '../insights-notes';
import { NO_DEPARTMENT_FILTER, type AttendanceDashboardData, type AttendanceDashboardQuery, type Audience, type SeriesBucket } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { entryFor } from '../insights-nav';
import { NB, NB_TEXT } from '../tokens';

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

function periodQuery(preset: PeriodPreset): AttendanceDashboardQuery {
  if (preset === 'lastMonth') return { period: 'month', month: previousMonthKey() };
  return { period: preset };
}

const plural = (n: number, word: string) => `${formatNumber(n)} ${n === 1 ? word : `${word}s`}`;

const departmentName = (name: string | null) => name ?? 'No department';

function bucketLabel(key: string, bucket: SeriesBucket, kind: AttendanceDashboardData['period']['kind']): string {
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

function kpisOf(data: AttendanceDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const isToday = data?.period.kind === 'today';
  const unit = isToday ? 'people' : 'days';
  // Percentages come from the server (one decimal), so the card and its flag agree.
  // Every card built from stored day records shows its record coverage next to it.
  const covered = formatCoverage(data?.coverage.kpis, isToday ? 'people' : 'days');
  return [
    {
      icon: UserCheck,
      label: 'Present',
      value: k?.present.value == null ? null : formatNumber(k.present.value),
      subLabel:
        k?.present.of == null
          ? undefined
          : [
              `${k.present.percent ?? '—'}% of ${formatNumber(k.present.of)} expected ${unit}`,
              k.present.workedOff ? `incl. ${formatNumber(k.present.workedOff)} worked on a day off` : null,
              covered,
            ].filter(Boolean).join(' · '),
      info: 'Punched in, out of expected. Expected includes working days with no record (not evaluated, never absent).',
      flagged: flags?.present,
      loading,
    },
    {
      icon: Clock3,
      label: 'Late',
      value: k?.late == null ? null : formatNumber(k.late),
      subLabel: k?.latePercent == null ? undefined : `${k.latePercent}% of present · ${covered}`,
      info: 'Punched in after start time plus grace.',
      flagged: flags?.late,
      loading,
    },
    {
      icon: Palmtree,
      label: 'On Leave',
      value: k?.onLeave == null ? null : formatNumber(k.onLeave),
      subLabel: k?.onLeave == null ? undefined : `${isToday ? 'Approved, today' : 'Approved leave days'} · ${covered}`,
      info: 'Approved leave, paid or unpaid. A half day counts as half.',
      flagged: flags?.onLeave,
      loading,
    },
    {
      icon: UserX,
      label: 'Absent',
      value: k?.absent == null ? null : formatNumber(k.absent),
      subLabel: k?.absent == null ? undefined : `${isToday ? 'No punch, no leave' : 'Checked days missed'} · ${covered}`,
      info: 'Expected, no punch and no approved leave.',
      flagged: flags?.absent,
      loading,
    },
    {
      icon: ClipboardCheck,
      label: 'Pending Approvals',
      value: k?.pendingApprovals.value == null ? null : formatNumber(k.pendingApprovals.value),
      subLabel: k ? `${plural(k.pendingApprovals.fixRequests, 'request')} · ${plural(k.pendingApprovals.forgotPunchOut, 'punch-out')}` : undefined,
      info: 'Fix requests waiting, plus missing punch-outs to check.',
      flagged: flags?.pendingApprovals,
      loading,
    },
    {
      icon: Timer,
      label: 'Avg Hours Worked',
      value: k?.avgHours.minutes == null ? null : formatMinutes(k.avgHours.minutes),
      subLabel: k ? `${isToday ? 'Yesterday, closed days' : `${formatNumber(k.avgHours.days)} closed days`} · ${formatCoverage(data?.coverage.avgHours)}` : undefined,
      info: 'Average worked time per closed day.',
      flagged: flags?.avgHours,
      loading,
    },
  ];
}

function chartsOf(data: AttendanceDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const kind = data?.period.kind ?? 'today';
  const flags = data?.flags;
  const keys = c?.byDay.rows.map((r) => r.key) ?? [];
  const seriesSpan = !data || !keys.length
    ? undefined
    : c!.byDay.bucket === 'month'
      ? spanText(data.period.from, data.period.to)
      : spanText(keys[0], keys[keys.length - 1]);
  const periodSpan = data ? (kind === 'today' ? formatDateWithDay(data.period.until) : spanText(data.period.from, data.period.until)) : undefined;

  const byDayRows = (c?.byDay.rows ?? []).map((r) => ({ label: bucketLabel(r.key, c!.byDay.bucket, kind), present: r.present, leave: r.leave, absent: r.absent, notEvaluated: r.notEvaluated }));
  const withCoverage = (span: string | undefined, coverage: Parameters<typeof formatCoverage>[0], unit: 'days' | 'people' = 'days') =>
    data ? [span, formatCoverage(coverage, unit)].filter(Boolean).join(' · ') : undefined;
  const status = c?.todayByStatus.status;
  const deptRows = (c?.presentVsExpected ?? []).map((d) => ({ label: departmentName(d.name), present: d.present, expected: d.expected }));
  const points = (c?.hoursVsLate.rows ?? [])
    .filter((d) => d.avgMinutes != null)
    .map((d) => ({ label: departmentName(d.name), x: Math.round(((d.avgMinutes as number) / 60) * 10) / 10, y: d.late }));
  const lateRows = (c?.lateTrend.rows ?? []).map((r) => ({ label: bucketLabel(r.key, c!.lateTrend.bucket, kind), late: r.late }));
  const pendingRows = (c?.pendingByDepartment ?? []).map((d) => ({ label: departmentName(d.name), fixRequests: d.fixRequests, forgotPunchOut: d.forgotPunchOut }));
  const noRows = (rows: unknown[]) => (data && rows.length === 0 ? 'No records for this choice yet' : null);

  return [
    {
      key: 'byDay',
      title: 'Attendance by Day',
      subtitle: withCoverage(seriesSpan, data?.coverage.series),
      flagged: flags?.byDay,
      loading,
      empty: data && byDayRows.every((r) => r.present == null && r.notEvaluated == null) ? 'No records for this choice yet' : null,
      chart: (
        <ColumnChart
          stacked
          rows={byDayRows}
          series={[{ key: 'present', label: 'Present' }, { key: 'leave', label: 'On Leave' }, { key: 'absent', label: 'Absent' }, { key: 'notEvaluated', label: 'Not evaluated' }]}
          ariaLabel={`Attendance by ${c?.byDay.bucket === 'month' ? 'month' : 'day'}: present, on leave, absent and not evaluated`}
        />
      ),
    },
    {
      key: 'todayByStatus',
      title: 'Today by Status',
      subtitle: c ? withCoverage(formatDateWithDay(c.todayByStatus.date), data?.coverage.lastDay, 'people') : undefined,
      flagged: flags?.todayByStatus,
      loading,
      empty: data && !status ? 'No records for this day yet' : null,
      chart: status ? (
        <DonutChart
          slices={[
            { label: 'On time', value: status.in },
            { label: 'Late', value: status.inLate },
            { label: 'On leave', value: status.leave },
            { label: 'Half day', value: status.halfDay },
            { label: 'Absent', value: status.notIn },
            { label: 'To review', value: status.toCheck },
            { label: 'Not evaluated', value: status.notEvaluated },
          ]}
          centreValue={formatNumber(status.expected)}
          centreLabel="expected"
          ariaLabel="People by attendance status on the day"
        />
      ) : null,
    },
    {
      key: 'presentVsExpected',
      title: 'Present vs Expected by Department',
      subtitle: withCoverage(periodSpan, data?.coverage.kpis, kind === 'today' ? 'people' : 'days'),
      flagged: flags?.presentVsExpected,
      loading,
      empty: noRows(deptRows),
      chart: (
        <DepartmentColumnChart
          rows={deptRows}
          series={[{ key: 'present', label: 'Present' }, { key: 'expected', label: 'Expected' }]}
          ariaLabel="Present and expected by department"
        />
      ),
    },
    {
      key: 'hoursVsLate',
      title: 'Avg Hours vs Late Arrivals by Department',
      subtitle: c ? withCoverage(spanText(c.hoursVsLate.span.from, c.hoursVsLate.span.to), data?.coverage.scatter) : undefined,
      flagged: flags?.hoursVsLate,
      loading,
      empty: noRows(points),
      chart: (
        <ScatterChart
          points={points}
          xLabel="Avg hours"
          yLabel="Late arrivals"
          xFormat={(v) => `${v.toFixed(1)}h`}
          ariaLabel="Average hours worked against late arrivals, one dot per department"
        />
      ),
    },
    {
      key: 'lateTrend',
      title: 'Late Arrivals Trend',
      subtitle: withCoverage(seriesSpan, data?.coverage.series),
      flagged: flags?.lateTrend,
      loading,
      empty: data && lateRows.every((r) => r.late == null) ? 'No records for this choice yet' : null,
      chart: <LineChart rows={lateRows} series={[{ key: 'late', label: 'Late arrivals' }]} ariaLabel={`Late arrivals by ${c?.lateTrend.bucket === 'month' ? 'month' : 'day'}`} />,
    },
    {
      key: 'pendingByDepartment',
      title: 'Pending Approvals by Department',
      subtitle: 'Waiting now',
      flagged: flags?.pendingByDepartment,
      loading,
      empty: data && pendingRows.length === 0 ? 'Nothing is waiting' : null,
      chart: (
        <HorizontalBarChart
          stacked
          rows={pendingRows}
          series={[{ key: 'fixRequests', label: 'Fix requests' }, { key: 'forgotPunchOut', label: 'Missing punch-outs' }]}
          ariaLabel="Pending approvals by department: fix requests and missing punch-outs"
        />
      ),
    },
  ];
}

function AttendanceDashboard({ mode }: { mode: 'team' | 'me' }) {
  const [preset, setPreset] = useState<PeriodPreset>('today');
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: AttendanceDashboardQuery = useMemo(
    () => ({ ...periodQuery(preset), departmentId, personId, ...(mode === 'me' ? { view: 'me' as const } : {}) }),
    [preset, departmentId, personId, mode],
  );
  const result = useQuery({
    queryKey: insightsKeys.attendanceDashboard(query),
    queryFn: () => insightsApi.getAttendanceDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const self = mode === 'me' || envelope?.audience.kind === 'SELF';
        const departments = data?.filters.departments ?? [];
        const people = (data?.filters.people ?? []).filter((p) =>
          !departmentId ? true : departmentId === NO_DEPARTMENT_FILTER ? p.departmentId == null : p.departmentId === departmentId,
        );
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('attendance');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={mode === 'me' ? 'My Attendance' : entry.label}
            aside={
              <>
                {scope && <Chip>Scope: {scope}</Chip>}
                {data?.asOf && <Chip>As of {data.asOf}</Chip>}
                {envelope && !envelope.processing.official && <Chip>Stored records · not official</Chip>}
              </>
            }
            filters={{
              department: {
                value: departmentId,
                disabled: self,
                options: [
                  { value: '', label: 'All' },
                  ...departments.map((d) => ({ value: d.id ?? '', label: departmentName(d.name) })),
                  ...(data?.filters.noDepartment ? [{ value: NO_DEPARTMENT_FILTER, label: departmentName(null) }] : []),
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

/** The Attendance tab, in the team view or "me" view. */
function Gate({ mode }: { mode: 'team' | 'me' }) {
  return <AttendanceDashboard mode={mode} />;
}

/** /insights/attendance: the reader's whole scope (employees see only themselves). */
export function AttendanceDashboardScreen() {
  return <Gate mode="team" />;
}

/** /insights/attendance/me: My attendance, about the reader only. */
export function MyAttendanceDashboardScreen() {
  return <Gate mode="me" />;
}
