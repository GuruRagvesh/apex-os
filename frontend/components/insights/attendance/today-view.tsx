'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, Plane, Timer, XCircle } from 'lucide-react';
import { insightsApi, insightsKeys } from '../insights-api';
import type { TodayData, TodayPerson } from '../insights-types';
import { companyToday, formatMinutes, formatNumber, formatOf, formatTime, weekdayShort } from '../format';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows, CountLines } from '../bar-rows';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { AsOf } from '../insights-notes';
import { AudienceNote, DateInput, GridCell, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { TONE, type Tone } from '../tokens';
import { Badge, TodayStateBadge } from './attendance-bits';
import { TODAY_WORDS as W } from './attendance-words';

const CONSOLE = '/attendance/admin';

export function TodayView() {
  const today = companyToday();
  const [date, setDate] = useState(today);
  const param = date === today ? null : date;
  const query = useQuery({
    queryKey: insightsKeys.attendanceToday(param),
    queryFn: () => insightsApi.getAttendanceToday(param),
  });

  return (
    <>
      <InsightsToolbar
        controls={<DateInput label="Day" value={date} max={today} onChange={setDate} />}
        notes={
          <>
            <AsOf time={query.data?.data?.asOf} />
            <AudienceNote audience={query.data?.audience} />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <TodayBody data={data} />}</InsightsQueryView>
    </>
  );
}

function TodayBody({ data }: { data: TodayData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatOf(n?.in)} {...W.in} icon={CheckCircle2} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.late)} {...W.late} icon={Timer} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.leave)} {...W.leave} icon={Plane} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.notIn)} {...W.notIn} icon={XCircle} tone="danger" />
        <NumberTile loading={!ready} value={formatNumber(n?.needOk)} {...W.needOk} icon={AlertTriangle} tone="warning" />
        <NumberTile loading={!ready} value={formatMinutes(n?.workedYesterday.minutes)} {...W.workedYesterday} icon={Clock} tone="accent" />
      </TileRow>

      <VisualGrid>
        <GridCell span="full">
          <InsightsCard n={1} title="Where is everyone right now?" subtitle="Everyone expected today adds up to one bar" ready={ready} emptyText="Nobody is expected on this day">
            {() => (data?.whereNow ? <WhereNow where={data.whereNow} /> : null)}
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard n={2} title="When did people arrive?" subtitle="People per half hour" ready={ready} emptyText="Nobody has punched in yet">
            {() => {
              if (!data || data.arrivals.buckets.length === 0) return null;
              const { buckets, startTime } = data.arrivals;
              const startBucket = startTime ? [...buckets].reverse().find((b) => b.from <= startTime)?.from ?? null : null;
              return (
                <InsightsChart
                  ariaLabel="People who arrived in each half hour"
                  data={buckets}
                  xKey="from"
                  series={[{ key: 'count', label: 'Arrived', tone: 'accent' }]}
                  marker={startBucket && startTime ? { x: startBucket, label: `Start time ${startTime}` } : null}
                />
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard n={3} title="Which department is short today?" subtitle="People in, out of people expected" ready={ready} emptyText="No departments to show">
            {() =>
              data && data.departments.length > 0 ? (
                <BarRows
                  rows={data.departments.map((d, i) => ({
                    key: d.id ?? `none-${i}`,
                    label: d.name ?? 'No department',
                    valueText: `${formatNumber(d.in)} of ${formatNumber(d.expected)}`,
                    value: d.in,
                    max: d.expected,
                    tone: 'success' as Tone,
                  }))}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard n={4} title="How has this week been?" subtitle="Monday to Sunday" ready={ready}>
            {() =>
              data && data.week.length > 0 ? (
                <InsightsChart
                  ariaLabel="People in, on leave and not in, each day this week"
                  data={data.week}
                  xKey="date"
                  xTick={(d) => weekdayShort(d)}
                  series={[
                    { key: 'in', label: 'In', tone: 'success', stackId: 'day' },
                    { key: 'leave', label: 'On leave', tone: 'info', stackId: 'day' },
                    { key: 'notIn', label: 'Not in', tone: 'danger', stackId: 'day' },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard n={5} title="Who is in, and since when?" subtitle="A to Z. Open a name to go to the Attendance Console" ready={ready} emptyText="Nobody is expected on this day">
            {() => (data && data.people.length > 0 ? <PeopleToday people={data.people} /> : null)}
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={6} title="What is waiting for me?" subtitle="Click a line to open it" ready={ready}>
            {() =>
              data ? (
                <CountLines
                  lines={[
                    { key: 'fix', label: 'Fix requests to approve', value: formatNumber(data.waiting.fixRequests), href: CONSOLE },
                    { key: 'out', label: 'Forgot to punch out', value: formatNumber(data.waiting.forgotPunchOut), href: CONSOLE },
                    { key: 'outside', label: 'Punched from outside the office', value: formatNumber(data.waiting.outsideOffice), href: CONSOLE },
                    { key: 'shift', label: 'People with no shift set', value: formatNumber(data.waiting.noShift), href: CONSOLE },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}

function WhereNow({ where }: { where: NonNullable<TodayData['whereNow']> }) {
  const parts: Array<{ key: string; label: string; count: number; tone: Tone }> = [
    { key: 'in', label: 'In', count: where.in, tone: 'success' },
    { key: 'inLate', label: 'In, came late', count: where.inLate, tone: 'warning' },
    { key: 'leave', label: 'On leave', count: where.leave, tone: 'info' },
    { key: 'notIn', label: 'Not in', count: where.notIn, tone: 'danger' },
  ];
  if (where.toCheck > 0) parts.push({ key: 'toCheck', label: 'Still to check', count: where.toCheck, tone: 'neutral' });
  const drawn = parts.filter((p) => p.count > 0);
  const summary = parts.map((p) => `${p.label} ${formatNumber(p.count)}`).join(', ');
  return (
    <div className="flex flex-col gap-3">
      <div role="img" aria-label={`Everyone expected today, ${formatNumber(where.expected)} people: ${summary}`} className="flex h-12 gap-0.5 overflow-hidden rounded-control bg-[var(--bg-tertiary)]">
        {drawn.map((p) => (
          <span
            key={p.key}
            title={`${p.label} · ${formatNumber(p.count)}`}
            className="grid min-w-0 place-items-center overflow-hidden whitespace-nowrap px-1 text-xs font-semibold"
            style={{ flexGrow: p.count, flexBasis: 0, background: TONE[p.tone].bg, borderTop: `4px solid ${TONE[p.tone].fill}`, color: TONE[p.tone].text }}
          >
            <span className="truncate">{p.label} · {formatNumber(p.count)}</span>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 text-xs font-medium text-apex-muted">
        {parts.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-2">
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: TONE[p.tone].fill }} />
            {p.label} · <b className="tabular-nums text-apex-text">{formatNumber(p.count)}</b>
          </span>
        ))}
        <span className="inline-flex items-center gap-2">
          Expected · <b className="tabular-nums text-apex-text">{formatNumber(where.expected)}</b>
        </span>
      </div>
    </div>
  );
}

function PeopleToday({ people }: { people: TodayPerson[] }) {
  return (
    <PersonList
      rows={people}
      rowKey={(p) => p.userId}
      searchText={(p) => `${p.name} ${p.department.name ?? ''}`}
      columns={[
        {
          key: 'name',
          header: 'Person',
          render: (p) => (
            <Link href={CONSOLE} className="font-semibold text-apex-text hover:text-[var(--accent-text)] hover:underline">
              {p.name}
            </Link>
          ),
        },
        { key: 'department', header: 'Department', render: (p) => <span className="text-apex-muted">{p.department.name ?? '—'}</span> },
        {
          key: 'state',
          header: 'Today',
          render: (p) => (
            <span className="inline-flex flex-wrap gap-1">
              <TodayStateBadge state={p.state} />
              {p.forgotPunchOut && <Badge label="Forgot to punch out" tone="warning" />}
            </span>
          ),
        },
        { key: 'in', header: 'Came in', align: 'right', render: (p) => formatTime(p.cameIn) },
        { key: 'left', header: 'Left', align: 'right', render: (p) => formatTime(p.left) },
        { key: 'worked', header: 'Worked', align: 'right', render: (p) => formatMinutes(p.workedMinutes) },
      ]}
    />
  );
}

