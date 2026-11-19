'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, CheckCircle2, Plane, Timer, Wallet, XCircle } from 'lucide-react';
import { insightsApi, insightsKeys } from '../insights-api';
import type { YearData } from '../insights-types';
import { currentYearKey, formatMonthLong, formatMonthShort, formatNumber, formatOf, formatYearSpan } from '../format';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { OpenMonthBadge } from '../insights-notes';
import { AudienceNote, GridCell, InsightsQueryView, InsightsToolbar, SelectInput, TileRow, VisualGrid } from '../insights-page';
import { INK, TONE } from '../tokens';
import { Badge, MONTH_STATE } from './attendance-bits';
import { YEAR_WORDS as W } from './attendance-words';

function yearOptions(): Array<{ value: string; label: string }> {
  const start = Number(currentYearKey().slice(0, 4));
  return [0, 1, 2, 3].map((back) => {
    const key = `${start - back}-${start - back + 1}`;
    return { value: key, label: formatYearSpan(key) };
  });
}

export function YearView() {
  const thisYear = currentYearKey();
  const [fy, setFy] = useState(thisYear);
  const param = fy === thisYear ? null : fy;
  const query = useQuery({
    queryKey: insightsKeys.attendanceYear(param),
    queryFn: () => insightsApi.getAttendanceYear(param),
  });
  const anyOpen = query.data?.data?.months.some((m) => m.state === 'OPEN' || m.state === 'REVIEWING') ?? false;

  return (
    <>
      <InsightsToolbar
        controls={<SelectInput label="Year" value={fy} options={yearOptions()} onChange={setFy} />}
        notes={
          <>
            {anyOpen && <OpenMonthBadge />}
            <AudienceNote audience={query.data?.audience} />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <YearBody data={data} />}</InsightsQueryView>
    </>
  );
}

function lateSentence(change: number | null | undefined): string {
  if (change == null) return W.late.sentence;
  if (change === 0) return 'Same as the same part of last year';
  return `${formatNumber(Math.abs(change))} ${change > 0 ? 'more' : 'fewer'} than the same part of last year`;
}

function YearBody({ data }: { data: YearData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const span = data ? `${formatMonthLong(data.from)} to ${formatMonthLong(data.to)}` : W.monthsClosed.sentence;
  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatOf(n?.monthsClosed)} {...W.monthsClosed} sentence={span} icon={CalendarCheck} tone="accent" />
        <NumberTile loading={!ready} value={formatOf(n?.usualDay)} {...W.usualDay} icon={CheckCircle2} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.late.value)} {...W.late} sentence={lateSentence(n?.late.change)} icon={Timer} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.paidLeave)} {...W.paidLeave} icon={Plane} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.unpaidLeave)} {...W.unpaidLeave} icon={Wallet} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.missed)} {...W.missed} icon={XCircle} tone="danger" />
      </TileRow>

      <VisualGrid>
        <GridCell span="full">
          <InsightsCard n={1} title="How did each month go?" subtitle="Days in, on leave and missed, month by month. Months not reached yet stay empty" ready={ready}>
            {() =>
              data && data.byMonth.length > 0 ? (
                <InsightsChart
                  ariaLabel="Days in, on leave and missed, each month"
                  data={data.byMonth}
                  xKey="month"
                  xTick={formatMonthShort}
                  series={[
                    { key: 'in', label: 'In', tone: 'success', stackId: 'month' },
                    { key: 'leave', label: 'On leave', tone: 'info', stackId: 'month' },
                    { key: 'missed', label: 'Missed', tone: 'danger', stackId: 'month' },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard n={2} title="Are we later than last year?" subtitle="Late arrivals per month" ready={ready}>
            {() =>
              data && data.lateByMonth.length > 0 ? (
                <InsightsChart
                  ariaLabel="Late arrivals per month, this year and last year"
                  data={data.lateByMonth}
                  xKey="month"
                  xTick={formatMonthShort}
                  series={[
                    { key: 'thisYear', label: 'This year', tone: 'accent' },
                    { key: 'lastYear', label: 'Last year', tone: 'neutral' },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard n={3} title="When do people take leave?" subtitle="Leave days per month" ready={ready}>
            {() =>
              data && data.leaveByMonth.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <InsightsChart
                    ariaLabel="Paid and unpaid leave days per month"
                    data={data.leaveByMonth}
                    xKey="month"
                    xTick={formatMonthShort}
                    series={[
                      { key: 'paid', label: 'Paid', tone: 'info', stackId: 'leave' },
                      { key: 'unpaid', label: 'Unpaid', tone: 'warning', stackId: 'leave' },
                    ]}
                  />
                  {data.numbers.unsettledLeave != null && data.numbers.unsettledLeave > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(data.numbers.unsettledLeave)}</b> approved leave days are not yet settled as paid or unpaid, so they are in neither.
                    </p>
                  )}
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard n={4} title="Which department missed the most days, and when?" subtitle="Darker means more days missed" ready={ready} emptyText="No departments to show">
            {() => (data && data.missedHeatmap.length > 0 ? <MissedHeatmap data={data} /> : null)}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard n={5} title="How does each department compare?" subtitle="Totals for the year" ready={ready} emptyText="No departments to show">
            {() =>
              data && data.departments.length > 0 ? (
                <PersonList
                  rows={data.departments}
                  rowKey={(d) => d.id ?? 'none'}
                  columns={[
                    { key: 'name', header: 'Department', render: (d) => <span className="font-semibold">{d.name ?? 'No department'}</span> },
                    { key: 'people', header: 'People', align: 'right', render: (d) => formatNumber(d.people) },
                    { key: 'in', header: 'Days in', align: 'right', render: (d) => formatNumber(d.daysIn) },
                    { key: 'late', header: 'Late', align: 'right', render: (d) => formatNumber(d.late) },
                    { key: 'leave', header: 'Leave', align: 'right', render: (d) => formatNumber(d.leave) },
                    { key: 'unpaid', header: 'Unpaid', align: 'right', render: (d) => formatNumber(d.unpaid) },
                    { key: 'missed', header: 'Missed', align: 'right', render: (d) => formatNumber(d.missed) },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard n={6} title="Which months are final?" subtitle="Closed months never change. Open months can." ready={ready}>
            {() =>
              data && data.months.length > 0 ? (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12">
                  {data.months.map((m) => {
                    const s = MONTH_STATE[m.state];
                    return (
                      <li key={m.month} className="flex flex-col items-start gap-2 rounded-[12px] border border-[var(--border-primary)] p-3">
                        <span className="text-sm font-semibold text-apex-text">{formatMonthShort(m.month)}</span>
                        <Badge label={s.label} tone={s.tone} />
                      </li>
                    );
                  })}
                </ul>
              ) : null
            }
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}

const SHADES = [0.12, 0.3, 0.5, 0.75, 1];

/** Departments by month. Shade only places a cell on a five-step scale; the number itself is the server's. */
function MissedHeatmap({ data }: { data: YearData }) {
  const months = data.months.map((m) => m.month);
  const values = data.missedHeatmap.flatMap((row) => row.months).filter((v): v is number => v != null);
  const top = values.length ? Math.max(...values) : 0;
  const level = (v: number) => (v <= 0 || top <= 0 ? 0 : Math.min(4, Math.ceil((v / top) * 4)));
  const columns = `120px repeat(${months.length}, minmax(32px, 1fr))`;
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <div className="grid min-w-[560px] gap-1" style={{ gridTemplateColumns: columns }} role="table" aria-label="Days missed by department and month">
          <span role="columnheader" />
          {months.map((m) => (
            <span key={m} role="columnheader" className="text-center text-xs font-medium text-apex-muted">{formatMonthShort(m)}</span>
          ))}
          {data.missedHeatmap.map((row, r) => (
            <div key={row.id ?? `none-${r}`} role="row" className="contents">
              <span role="rowheader" className="truncate pr-2 text-sm text-apex-text">{row.name ?? 'No department'}</span>
              {months.map((m, i) => {
                const v = row.months[i] ?? null;
                const l = v == null ? -1 : level(v);
                return (
                  <span
                    key={m}
                    role="cell"
                    title={`${row.name ?? 'No department'}, ${formatMonthShort(m)}: ${formatNumber(v)}`}
                    className="relative grid h-8 place-items-center overflow-hidden rounded-control text-xs font-semibold tabular-nums"
                    style={{ background: INK.sunken, color: l >= 3 ? 'var(--text-inverse)' : INK.primary }}
                  >
                    {l >= 0 && <span aria-hidden="true" className="absolute inset-0" style={{ background: TONE.info.fill, opacity: SHADES[l] }} />}
                    <span className="relative">{formatNumber(v)}</span>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1 text-xs text-apex-muted">
        Fewer
        {SHADES.map((o) => (
          <i key={o} className="relative inline-block h-3 w-6 overflow-hidden rounded-[2px]" style={{ background: INK.sunken }}>
            <i className="absolute inset-0" style={{ background: TONE.info.fill, opacity: o }} />
          </i>
        ))}
        More
      </div>
    </div>
  );
}
