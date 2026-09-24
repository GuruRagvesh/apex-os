'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { AlertTriangle, Lock } from 'lucide-react';
import { useAuthStore } from '@apex/core-identity';
import { workdayStatusKeys } from '@/lib/workday-status-keys';
import {
  getCompanyAttendanceAnalytics,
  toParams,
  type AnalyticsQuery,
  type AnalyticsEmployeeRow,
} from './analytics-api';
import {
  bucketLabel,
  calendarWarning,
  chartPoints,
  employeeNote,
  formatCount,
  formatDurationMinutes,
  formatPercent,
  kpis,
  metricRows,
  periodBadge,
  qualityItems,
  rangeCaption,
  sampleNote,
  sortEmployees,
  type EmployeeSortKey,
  type KpiTone,
} from './analytics-presentation';

/**
 * Company Attendance Analytics.
 *
 * A fixed analytical screen over one composed read, not a chart builder. Every
 * figure comes from GET /attendance/analytics/company in a single request, so
 * the KPI row, the trend and the table cannot be describing different
 * populations.
 *
 * NOTHING HERE COMPUTES A METRIC. No percentage is derived in this file, no
 * denominator is assembled and no attendance rule is applied. The screen
 * formats server figures and states the population each one was measured
 * against, because "Attendance %" has two plausible denominators and a reader
 * supplying their own gets a different number than the one on screen.
 *
 * SCOPE IS THE SERVER'S. The same endpoint answers HR with the company and a
 * manager with their team. Nothing in this file inspects a role, and the one
 * thing it does with scope is say which one came back.
 */

function toneClass(tone: KpiTone): string {
  if (tone === 'good') return 'text-green-600 dark:text-green-400';
  if (tone === 'warn') return 'text-amber-600 dark:text-amber-400';
  if (tone === 'bad') return 'text-rose-600 dark:text-rose-400';
  return 'apex-text';
}

function defaultRange() {
  // The server decides the company month when nothing is asked for; this only
  // pre-fills the inputs, and an empty value means "let the server choose".
  return { from: '', to: '' };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="apex-text-subtle text-[11px] font-medium">{label}</span>
      {children}
    </label>
  );
}

const INPUT =
  'apex-input rounded-md border border-[var(--border-secondary)] bg-transparent px-2 py-1 text-xs';

export function AttendanceAnalytics() {
  const viewerId = useAuthStore((s) => s.user?.id) ?? null;
  const [range, setRange] = useState(defaultRange);
  const [departmentId, setDepartmentId] = useState('');
  const [employmentCategory, setEmploymentCategory] = useState('');
  const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('day');
  const [dayFilters, setDayFilters] = useState({
    late: false, shortfall: false, missingPunch: false, needsReview: false,
  });
  const [sort, setSort] = useState<{ key: EmployeeSortKey; direction: 'asc' | 'desc' }>({
    key: 'name', direction: 'asc',
  });

  const query: AnalyticsQuery = {
    from: range.from || undefined,
    to: range.to || undefined,
    departmentId: departmentId || undefined,
    employmentCategory: employmentCategory || undefined,
    granularity,
    ...dayFilters,
  };
  // The same serialization the request uses, so a cache entry cannot be shared
  // between two filter sets that happen to stringify differently.
  const filterKey = JSON.stringify(toParams(query));

  const { data, isLoading, isError, error } = useQuery({
    queryKey: workdayStatusKeys.companyAnalytics(viewerId, filterKey),
    queryFn: () => getCompanyAttendanceAnalytics(query),
    enabled: Boolean(viewerId),
    staleTime: 60_000,
    retry: false,
  });

  const employees = useMemo(
    () => (data ? sortEmployees(data.employees, sort.key, sort.direction) : []),
    [data, sort],
  );

  const toggleSort = (key: EmployeeSortKey) =>
    setSort((s) => ({
      key,
      direction: s.key === key && s.direction === 'desc' ? 'asc' : 'desc',
    }));

  if (isLoading) {
    return <div className="apex-card apex-text-muted text-sm">Loading attendance analytics…</div>;
  }

  if (isError || !data) {
    const status = (error as any)?.response?.status;
    return (
      <div className="apex-card">
        <p className="apex-text text-sm font-medium">
          {status === 403
            ? 'You do not have access to attendance analytics.'
            : 'Attendance analytics could not be loaded.'}
        </p>
        <p className="apex-text-muted mt-1 text-xs">
          {status === 403
            ? 'This screen is for HR, administrators, and managers or team leads with reporting employees.'
            : 'No attendance record was changed — only this view failed. Try again shortly.'}
        </p>
      </div>
    );
  }

  const calendarNote = calendarWarning(data.dataQuality);
  const points = chartPoints(data.trend).map((p) => ({ ...p, label: bucketLabel(p.bucket) }));

  return (
    <div className="space-y-3">
      {/* ── Period and filters ───────────────────────────────────────────── */}
      <section className="apex-card space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="apex-text-muted text-xs">{rangeCaption(data)}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {data.periodState.map((period) => {
                const badge = periodBadge(period);
                return (
                  <span
                    key={badge.month}
                    title={badge.detail}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                      badge.tone === 'sealed'
                        ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                        : badge.tone === 'conflict'
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
                          : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                    }`}
                  >
                    {badge.tone === 'sealed' && <Lock size={10} />}
                    {badge.month} · {badge.label}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <Field label="From">
            <input
              type="date" className={INPUT} value={range.from}
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
            />
          </Field>
          <Field label="To">
            <input
              type="date" className={INPUT} value={range.to}
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
            />
          </Field>
          <Field label="Department">
            <select
              className={INPUT} value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
            >
              <option value="">All departments</option>
              {data.filterOptions.departments
                .filter((d) => d.id)
                .map((d) => (
                  <option key={d.id as string} value={d.id as string}>{d.name}</option>
                ))}
            </select>
          </Field>
          <Field label="Employment">
            <select
              className={INPUT} value={employmentCategory}
              onChange={(e) => setEmploymentCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {data.filterOptions.categories.map((c) => (
                <option key={c} value={c}>{c.replaceAll('_', ' ').toLowerCase()}</option>
              ))}
            </select>
          </Field>
          <Field label="Trend by">
            <select
              className={INPUT} value={granularity}
              onChange={(e) => setGranularity(e.target.value as 'day' | 'week' | 'month')}
            >
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border-secondary)] pt-2">
          <span className="apex-text-subtle text-[11px] font-medium">Focus on days that were</span>
          {([
            ['late', 'Late'],
            ['shortfall', 'Short of required hours'],
            ['missingPunch', 'Missing a punch'],
            ['needsReview', 'Needing review'],
          ] as const).map(([key, label]) => (
            <label key={key} className="apex-text-muted flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={dayFilters[key]}
                onChange={(e) => setDayFilters((f) => ({ ...f, [key]: e.target.checked }))}
              />
              {label}
            </label>
          ))}
          {data.dayFilter.applied && (
            <span className="apex-text-subtle text-[11px]">
              {data.dayFilter.matchedDays} matching employee-days. The rates below still describe
              the whole period for these employees, not only the matching days.
            </span>
          )}
        </div>

        {calendarNote && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
            <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />
            {calendarNote}
          </p>
        )}
      </section>

      {/* ── KPI row ──────────────────────────────────────────────────────── */}
      <section className="apex-card">
        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
          {kpis(data.summary).map((kpi) => (
            <div key={kpi.key}>
              <dt className="apex-text-subtle text-[11px] font-medium">{kpi.label}</dt>
              <dd className={`mt-0.5 text-xl font-semibold tabular-nums ${toneClass(kpi.tone)}`}>
                {kpi.value}
              </dd>
              {/* The population, always. A rate without one invites the reader
                  to assume a different denominator than the server used. */}
              <p className="apex-text-subtle mt-0.5 text-[10px] leading-tight">{kpi.denominator}</p>
            </div>
          ))}
        </dl>
        <p className="apex-text-subtle mt-3 border-t border-[var(--border-secondary)] pt-2 text-[11px]">
          {data.summary.employees} employees in scope
          {data.summary.employeesNotApplicable > 0 &&
            `, ${data.summary.employeesNotApplicable} exempt from attendance`}
          {data.summary.employeesEmploymentUnresolved > 0 &&
            `, ${data.summary.employeesEmploymentUnresolved} with no joining date and therefore not measurable`}
          .
        </p>
      </section>

      {/* ── Attendance trend ─────────────────────────────────────────────── */}
      <section className="apex-card">
        <h3 className="apex-text mb-2 text-sm font-semibold">Attendance and punctuality</h3>
        {points.length === 0 ? (
          <p className="apex-text-muted text-xs">No elapsed working days in this range.</p>
        ) : (
          <ResponsiveContainer width="100%" height={190}>
            <AreaChart data={points} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-secondary)" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis
                tick={{ fontSize: 11 }} tickLine={false} axisLine={false}
                domain={[0, 100]} unit="%"
              />
              <Tooltip
                contentStyle={{ fontSize: 12, borderRadius: 8 }}
                formatter={(value: any, name: string) => [value === null ? '—' : `${value}%`, name]}
              />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
              <Area
                type="monotone" dataKey="attendance" name="Attendance %"
                stroke="#3b82f6" strokeWidth={2} fill="#3b82f6" fillOpacity={0.12}
                connectNulls={false}
              />
              <Area
                type="monotone" dataKey="onTime" name="On-Time %"
                stroke="#10b981" strokeWidth={2} fill="#10b981" fillOpacity={0.1}
                connectNulls={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
        <p className="apex-text-subtle mt-1 text-[11px]">
          Each point is measured against that period’s own eligible employee-days. A gap means no
          eligible days, which is not the same as nobody attending.
        </p>
      </section>

      {/* ── Exceptions trend ─────────────────────────────────────────────── */}
      <section className="apex-card">
        <h3 className="apex-text mb-2 text-sm font-semibold">Shortfalls and missing punches</h3>
        {points.length === 0 ? (
          <p className="apex-text-muted text-xs">Nothing to plot for this range.</p>
        ) : (
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={points} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-secondary)" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="shortfall" name="Short of required hours" fill="#f59e0b" />
              <Bar dataKey="missingPunch" name="Missing a punch" fill="#ef4444" />
            </BarChart>
          </ResponsiveContainer>
        )}
      </section>

      {/* ── Hours ────────────────────────────────────────────────────────── */}
      <section className="apex-card">
        <h3 className="apex-text mb-2 text-sm font-semibold">Hours</h3>
        <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          {metricRows(data.timeMetrics).map((row) => (
            <div key={row.key} className="flex items-baseline justify-between gap-3">
              <span className="apex-text-muted text-xs">
                {row.label}
                {row.hint && <span className="apex-text-subtle ml-1.5 text-[10px]">{row.hint}</span>}
              </span>
              <span className="apex-text text-xs font-semibold tabular-nums">{row.value}</span>
            </div>
          ))}
        </div>
        <p className="apex-text-subtle mt-2 text-[11px]">{sampleNote(data.timeMetrics)}</p>
      </section>

      {/* ── Departments ──────────────────────────────────────────────────── */}
      <section className="apex-card">
        <h3 className="apex-text mb-2 text-sm font-semibold">By department</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem]">
            <thead>
              <tr className="apex-text-subtle text-left text-[11px]">
                <th className="pb-1 pr-3 font-medium">Department</th>
                <th className="pb-1 pr-3 font-medium">People</th>
                <th className="pb-1 pr-3 font-medium">Eligible days</th>
                <th className="pb-1 pr-3 font-medium">Attendance</th>
                <th className="pb-1 pr-3 font-medium">On time</th>
                <th className="pb-1 pr-3 font-medium">Required hours</th>
                <th className="pb-1 font-medium">Missing punches</th>
              </tr>
            </thead>
            <tbody>
              {data.departments.map((dept) => (
                <tr
                  key={dept.departmentId ?? 'none'}
                  className="border-t border-[var(--border-secondary)]"
                >
                  <td className="apex-text py-1.5 pr-3 text-xs">{dept.departmentName}</td>
                  <td className="apex-text-muted py-1.5 pr-3 text-xs tabular-nums">{dept.employees}</td>
                  <td className="apex-text-muted py-1.5 pr-3 text-xs tabular-nums">
                    {dept.attendanceDenominator}
                  </td>
                  <td className="apex-text py-1.5 pr-3 text-xs tabular-nums">
                    {formatPercent(dept.attendancePercent)}
                  </td>
                  <td className="apex-text py-1.5 pr-3 text-xs tabular-nums">
                    {formatPercent(dept.onTimePercent)}
                  </td>
                  <td className="apex-text py-1.5 pr-3 text-xs tabular-nums">
                    {formatPercent(dept.requiredHoursCompletionPercent)}
                  </td>
                  <td className="apex-text-muted py-1.5 text-xs tabular-nums">
                    {dept.missingPunchInDays + dept.missingPunchOutDays}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="apex-text-subtle mt-2 text-[11px]">
          Listed by name, not by score. Each department’s figures are computed from its own days.
        </p>
      </section>

      {/* ── Data quality ─────────────────────────────────────────────────── */}
      <section className="apex-card">
        <h3 className="apex-text mb-2 text-sm font-semibold">Data quality</h3>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-5">
          {qualityItems(data.dataQuality).map((item) => (
            <div key={item.key}>
              <dt className="apex-text-subtle text-[11px] font-medium">{item.label}</dt>
              <dd className={`mt-0.5 text-base font-semibold tabular-nums ${toneClass(item.tone)}`}>
                {formatCount(item.value)}
              </dd>
              <p className="apex-text-subtle mt-0.5 text-[10px] leading-tight">{item.detail}</p>
            </div>
          ))}
        </dl>
      </section>

      {/* ── Employees ────────────────────────────────────────────────────── */}
      <section className="apex-card">
        <h3 className="apex-text mb-2 text-sm font-semibold">Employees</h3>
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full min-w-[62rem]">
            <thead className="sticky top-0 bg-[var(--bg-primary)]">
              <tr className="apex-text-subtle text-left text-[11px]">
                {([
                  ['name', 'Employee'],
                  ['attendancePercent', 'Attendance'],
                  ['onTimePercent', 'On time'],
                  ['lateDays', 'Late'],
                  ['shortfallDays', 'Short hours'],
                  ['absentDays', 'Absent'],
                  ['needsReviewDays', 'Needs review'],
                  ['averageOfficePresenceMinutes', 'Avg presence'],
                ] as Array<[EmployeeSortKey, string]>).map(([key, label]) => (
                  <th key={key} className="pb-1 pr-3 font-medium">
                    <button
                      type="button"
                      className="hover:apex-text"
                      onClick={() => toggleSort(key)}
                    >
                      {label}
                      {sort.key === key && (sort.direction === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  </th>
                ))}
                <th className="pb-1 pr-3 font-medium">Avg work</th>
                <th className="pb-1 font-medium">Leave</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((row: AnalyticsEmployeeRow) => {
                const note = employeeNote(row);
                return (
                  <tr key={row.userId} className="border-t border-[var(--border-secondary)]">
                    <td className="py-1.5 pr-3">
                      {/* Links to the employee's OWN dashboard rather than
                          rebuilding it here: one screen owns that view. */}
                      <a
                        href={`/users/${row.userId}/profile`}
                        className="apex-text text-xs font-medium hover:underline"
                      >
                        {row.name}
                      </a>
                      <span className="apex-text-subtle block text-[10px]">
                        {[row.employeeId, row.departmentName].filter(Boolean).join(' · ')}
                      </span>
                      {note && <span className="apex-text-subtle block text-[10px]">{note}</span>}
                    </td>
                    <td className="apex-text py-1.5 pr-3 text-xs tabular-nums">
                      {formatPercent(row.attendancePercent)}
                    </td>
                    <td className="apex-text py-1.5 pr-3 text-xs tabular-nums">
                      {formatPercent(row.onTimePercent)}
                    </td>
                    <td className="apex-text-muted py-1.5 pr-3 text-xs tabular-nums">{row.lateDays}</td>
                    <td className="apex-text-muted py-1.5 pr-3 text-xs tabular-nums">
                      {row.shortfallDays}
                    </td>
                    <td className="apex-text-muted py-1.5 pr-3 text-xs tabular-nums">
                      {row.absentDays}
                    </td>
                    <td className="apex-text-muted py-1.5 pr-3 text-xs tabular-nums">
                      {row.needsReviewDays}
                    </td>
                    <td className="apex-text py-1.5 pr-3 text-xs tabular-nums">
                      {formatDurationMinutes(row.averageOfficePresenceMinutes)}
                    </td>
                    <td className="apex-text-muted py-1.5 pr-3 text-xs tabular-nums">
                      {formatDurationMinutes(row.averageEffectiveWorkMinutes)}
                    </td>
                    <td className="apex-text-muted py-1.5 text-xs tabular-nums">
                      {row.leaveDays}
                      {row.lwpDays > 0 && (
                        <span className="apex-text-subtle"> · {row.lwpDays} unpaid</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {employees.length === 0 && (
          <p className="apex-text-muted text-xs">No employees match these filters.</p>
        )}
        <p className="apex-text-subtle mt-2 text-[11px]">
          Average presence is punch out minus punch in; breaks are not deducted. Average work is
          Workday’s own measure and is a different figure. Arrival times are shown on each
          employee’s own attendance page.
        </p>
      </section>
    </div>
  );
}
