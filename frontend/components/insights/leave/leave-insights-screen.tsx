'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NotAvailable, OpenMonthBadge } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows, CountLines } from '../bar-rows';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { AudienceNote, DateInput, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { companyToday, dayOfMonth, formatDate, formatDays, formatMonthShort, formatNumber, weekdayShort } from '../format';
import { Badge } from '../attendance/attendance-bits';
import { getLeaveOverview, leaveOverviewKey } from './leave-api';
import type { DayLeave, LeaveData, WaitingLine } from './leave-types';
import { KIND_LABELS, LEAVE_CARDS as C, LEAVE_WORDS as W } from './leave-words';

const DAY_RECORDS_OFF = 'Attendance processing is not switched on, so day records give no leave numbers yet.';

function LoadingTiles() {
  return (
    <TileRow>
      {Array.from({ length: 6 }, (_, i) => (
        <NumberTile key={i} loading value="" label="" />
      ))}
    </TileRow>
  );
}

function AvailabilityGate({ allowed, children }: { allowed: (a: Availability) => boolean; children: ReactNode }) {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return <LoadingTiles />;
  if (!allowed(availability.data)) return <NotAvailable />;
  return <>{children}</>;
}

/** Leave overview for team leads, managers, HR and admins (insights dashboard 02). */
export function LeaveInsightsScreen() {
  return (
    <InsightsPageFrame title="Leave">
      <AvailabilityGate allowed={(a) => a.dashboards.leave === true && a.audience !== 'SELF'}>
        <LeaveView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function LeaveView() {
  const today = companyToday();
  const [date, setDate] = useState(today);
  const param = date === today ? null : date;
  const query = useQuery({ queryKey: leaveOverviewKey(param), queryFn: () => getLeaveOverview(param) });
  const generatedAt = query.data?.generatedAt;
  return (
    <>
      <InsightsToolbar
        controls={<DateInput label="Day" value={date} max={today} onChange={setDate} />}
        notes={
          <>
            {date.slice(0, 7) === today.slice(0, 7) && <OpenMonthBadge />}
            <AsOf time={generatedAt ? formatCompanyDate(new Date(generatedAt), 'HH:mm') : null} />
            <AudienceNote audience={query.data?.audience} />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <LeaveBody data={data} />}</InsightsQueryView>
    </>
  );
}

/**
 * Leave counts every approved request; the attendance record counts a day as
 * leave only once the approval step is finished (FU6). Shown only when some
 * approved requests are still at a review step.
 */
function ReviewStepNote({ count }: { count: number | undefined }) {
  if (!count) return null;
  const text =
    count === 1
      ? '1 approved request is still at a review step and may not show in Attendance yet'
      : `${formatNumber(count)} approved requests are still at a review step and may not show in Attendance yet`;
  return (
    <p role="note" className="inline-flex items-center gap-2 rounded-control bg-[var(--warning-bg)] px-3 py-2 text-sm font-medium text-[var(--warning-text)]">
      <Info size={14} aria-hidden="true" />
      {text}
    </p>
  );
}

function waitLineText(line: WaitingLine): string {
  if (line.count === 0) return '0';
  return `${formatNumber(line.count)} · oldest ${formatDays(line.oldestWaitDays)}`;
}

const DAY_CELL: Record<Exclude<DayLeave, null>, { label: string; tone: 'info' | 'warning' }> = {
  FULL: { label: 'Leave', tone: 'info' },
  HALF: { label: 'Half day', tone: 'warning' },
};

function LeaveBody({ data }: { data: LeaveData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const official = data?.dayRecordsOfficial ?? true;
  const weekDays = data?.whoIsOff.days ?? [];

  return (
    <>
      <ReviewStepNote count={data?.approvedAtReviewStep} />
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.onLeaveToday)} {...W.onLeaveToday} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.needAnswer.count)} {...W.needAnswer} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.leaveDaysThisMonth)} {...W.leaveDaysThisMonth} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.unpaidDaysThisMonth)} {...W.unpaidDaysThisMonth} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.offNextWeek)} {...W.offNextWeek} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.owesProof.count)} {...W.owesProof} tone="danger" />
      </TileRow>

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard {...C.week} ready={ready} emptyText="Nobody has approved leave this week">
            {() =>
              data && data.whoIsOff.people.length > 0 ? (
                <div className="flex flex-col gap-3">
                  <ul className="grid grid-cols-7 gap-2" aria-label="People off each day">
                    {weekDays.map((d) => (
                      <li key={d.date} aria-current={d.date === data.date ? 'date' : undefined} className={`rounded-control bg-[var(--bg-tertiary)] px-2 py-1 text-center text-xs ${d.date === data.date ? 'text-apex-text ring-1 ring-[var(--text-tertiary)]' : 'text-apex-muted'}`}>
                        <span className="block font-semibold">{weekdayShort(d.date)} {dayOfMonth(d.date)}</span>
                        <b className="block text-sm tabular-nums text-apex-text">{formatNumber(d.people)}</b>
                      </li>
                    ))}
                  </ul>
                  <PersonList
                    rows={data.whoIsOff.people}
                    rowKey={(row) => row.userId}
                    searchText={(row) => `${row.name} ${row.department.name ?? ''}`}
                    columns={[
                      { key: 'name', header: 'Employee', render: (row) => row.name },
                      { key: 'dept', header: 'Department', render: (row) => row.department.name ?? 'No department' },
                      ...weekDays.map((d, i) => ({
                        key: d.date,
                        header: weekdayShort(d.date),
                        render: (row: LeaveData['whoIsOff']['people'][number]) => {
                          const cell = row.days[i];
                          return cell ? <Badge {...DAY_CELL[cell]} /> : <span className="text-[var(--text-tertiary)]">·</span>;
                        },
                      })),
                    ]}
                  />
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.pending} ready={ready}>
            {() =>
              data ? (
                <CountLines
                  lines={[
                    { key: 'manager', label: 'Waiting for the manager', value: waitLineText(data.waiting.manager), href: '/leave' },
                    { key: 'hr', label: 'Waiting for HR', value: waitLineText(data.waiting.hr), href: '/leave' },
                    { key: 'proof', label: 'Waiting for proof', value: waitLineText(data.waiting.proof), href: '/leave' },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard {...C.byMonth} ready={ready} emptyText={official ? 'No leave on the day records yet' : DAY_RECORDS_OFF}>
            {() =>
              data && data.byMonth && data.byMonth.some((m) => m.paid != null || m.unpaid != null) ? (
                <InsightsChart
                  ariaLabel="Paid and unpaid leave days per month"
                  data={data.byMonth}
                  xKey="month"
                  xTick={formatMonthShort}
                  series={[
                    { key: 'paid', label: 'Paid', tone: 'info', stackId: 'leave' },
                    { key: 'unpaid', label: 'Unpaid', tone: 'warning', stackId: 'leave' },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard {...C.byType} ready={ready}>
            {() => {
              if (!data) return null;
              const k = data.kinds;
              const values = [k.planned, k.emergency, k.halfDays, k.compOff, k.unpaid];
              const max = Math.max(0, ...values.filter((v): v is number => v != null));
              const row = (key: keyof typeof KIND_LABELS, value: number | null, tone: 'info' | 'warning' | 'neutral') => ({
                key,
                label: KIND_LABELS[key],
                value,
                max: max || null,
                valueText: formatDays(value),
                tone,
              });
              return (
                <div className="flex flex-col gap-3">
                  <BarRows
                    labelWidth={132}
                    rows={[
                      row('planned', k.planned, 'info'),
                      row('emergency', k.emergency, 'warning'),
                      row('halfDays', k.halfDays, 'neutral'),
                      row('compOff', k.compOff, 'neutral'),
                      row('unpaid', k.unpaid, 'warning'),
                    ]}
                  />
                  {k.unmeasured > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(k.unmeasured)}</b> approved {k.unmeasured === 1 ? 'request' : 'requests'} cannot be measured until leave setup is finished, so {k.unmeasured === 1 ? 'its kind shows' : 'their kinds show'} —.
                    </p>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.balance} ready={ready} emptyText="Nobody to show">
            {() =>
              data && data.balances.length > 0 ? (
                <PersonList
                  rows={data.balances}
                  rowKey={(row) => row.userId}
                  searchText={(row) => `${row.name} ${row.department.name ?? ''}`}
                  columns={[
                    { key: 'name', header: 'Employee', render: (row) => row.name },
                    { key: 'dept', header: 'Department', render: (row) => row.department.name ?? 'No department' },
                    {
                      key: 'left',
                      header: 'Leave left',
                      align: 'right',
                      render: (row) => (row.left.value == null ? '—' : `${formatNumber(row.left.value)} of ${formatDays(row.left.of)}`),
                    },
                    { key: 'taken', header: 'Taken this year', align: 'right', render: (row) => formatNumber(row.taken) },
                    { key: 'compOff', header: 'Comp off left', align: 'right', render: (row) => formatNumber(row.compOffLeft) },
                    { key: 'unpaid', header: 'Unpaid days', align: 'right', render: (row) => formatNumber(row.unpaidDays) },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard
            {...C.nextWeek}
            aside={data ? <span className="text-xs text-apex-muted">{formatDate(data.nextWeek.from)} to {formatDate(data.nextWeek.to)}</span> : undefined}
            ready={ready}
            emptyText="No departments to show"
          >
            {() =>
              data && data.departmentsNextWeek.length > 0 ? (
                <BarRows
                  labelWidth={160}
                  rows={data.departmentsNextWeek.map((d) => ({
                    key: d.id ?? 'none',
                    label: d.name ?? 'No department',
                    value: d.off,
                    max: d.people,
                    valueText: `${formatNumber(d.off)} of ${formatNumber(d.people)}`,
                    tone: d.off > 0 ? 'warning' : 'neutral',
                  }))}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}
