'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NotAvailable } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows } from '../bar-rows';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { AudienceNote, DateInput, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { companyToday, dayOfMonth, formatDate, formatDateWithDay, formatHoursShort, formatMinutes, formatNumber, formatTime, weekdayShort } from '../format';
import { getWorkdayOverview, workdayOverviewKey } from './workday-api';
import type { WorkdayData } from './workday-types';
import { FORGOT_HOW, NOW_ONLY, PERSON_NOTE, WORKDAY_CARDS as C, WORKDAY_WORDS as W } from './workday-words';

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

/** Workday overview for team leads, managers, HR and admins (insights dashboard 03). */
export function WorkdayInsightsScreen() {
  return (
    <InsightsPageFrame title="Workday">
      <AvailabilityGate allowed={(a) => a.dashboards.workday === true && a.audience !== 'SELF'}>
        <WorkdayView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function WorkdayView() {
  const today = companyToday();
  const [date, setDate] = useState(today);
  const param = date === today ? null : date;
  const query = useQuery({ queryKey: workdayOverviewKey(param), queryFn: () => getWorkdayOverview(param) });
  const generatedAt = query.data?.generatedAt;
  return (
    <>
      <InsightsToolbar
        controls={<DateInput label="Day" value={date} max={today} onChange={setDate} />}
        notes={
          <>
            <AsOf time={generatedAt ? formatCompanyDate(new Date(generatedAt), 'HH:mm') : null} />
            <AudienceNote audience={query.data?.audience} />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <WorkdayBody data={data} />}</InsightsQueryView>
    </>
  );
}

const dayTick = (date: string) => `${weekdayShort(date)} ${dayOfMonth(date)}`;

/** 'yyyy-MM-dd' one day earlier (calendar arithmetic only, for wording). */
function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const people = (n: number) => `${formatNumber(n)} ${n === 1 ? 'person' : 'people'}`;

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-apex-muted">{children}</p>;
}

function WorkdayBody({ data }: { data: WorkdayData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const nowOnly = data ? !data.isToday : false;
  const nowInfo = (info: string) => (nowOnly ? 'Shown for today only.' : info);
  const isYesterday = data ? data.isToday && data.day === dayBefore(data.today) : true;
  const dayWords = data ? (isYesterday ? 'yesterday' : `on ${formatDate(data.day)}`) : 'yesterday';
  const weekWords = data && !data.isToday ? `${formatDate(data.week.from)} to ${formatDate(data.date)}` : 'this week';
  const leftOut = n?.workedAverage.leftOut ?? 0;
  const workedInfo = `Average work time per person ${dayWords}, meetings included.${leftOut > 0 ? ` ${formatNumber(leftOut)} left out.` : ''}`;

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.workingNow)} {...W.workingNow} info={nowInfo(W.workingNow.info)} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.onBreakNow)} {...W.onBreakNow} info={nowInfo(W.onBreakNow.info)} tone="warning" />
        <NumberTile loading={!ready} value={formatMinutes(n?.workedAverage.minutes)} {...W.workedAverage} info={workedInfo} tone="neutral" />
        <NumberTile loading={!ready} value={formatMinutes(n?.breakAverage.minutes)} {...W.breakAverage} info={`Average break time per person ${dayWords}.`} tone="neutral" />
        <NumberTile loading={!ready} value={formatNumber(n?.forgotThisWeek)} {...W.forgotThisWeek} info={`Days ${weekWords} the system ended because nobody ended them.`} tone="warning" />
        <NumberTile loading={!ready} value={formatHoursShort(n?.meetingMinutesThisWeek)} {...W.meetingsThisWeek} info={`Time in finished meetings ${weekWords}, everyone together.`} tone="neutral" />
      </TileRow>

      <VisualGrid>
        <GridCell span="narrow">
          <InsightsCard {...C.now} ready={ready} emptyText={nowOnly ? NOW_ONLY : 'Nobody has started work yet today'}>
            {() => {
              const now = data?.now;
              if (!now || now.started === 0) return null;
              const row = (key: string, label: string, value: number, tone: 'success' | 'info' | 'warning' | 'neutral') => ({
                key,
                label,
                value,
                max: now.started,
                valueText: formatNumber(value),
                tone,
              });
              return (
                <div className="flex flex-col gap-3">
                  <BarRows
                    labelWidth={128}
                    rows={[
                      row('working', 'Working', now.working, 'success'),
                      row('meeting', 'In a meeting', now.inMeeting, 'info'),
                      row('break', 'On a break', now.onBreak, 'warning'),
                      row('away', 'Away', now.away, 'neutral'),
                      row('done', 'Done for the day', now.done, 'neutral'),
                    ]}
                  />
                  <Note>Away means the workday is running but nothing has happened for a while.</Note>
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard {...C.startStop} info={`People who started and stopped work per half hour ${dayWords}.`} ready={ready} emptyText="Nobody started work on this day">
            {() => {
              if (!data || data.startStop.buckets.length === 0) return null;
              return (
                <div className="flex flex-col gap-3">
                  <InsightsChart
                    ariaLabel="People who started and stopped work per half hour"
                    data={data.startStop.buckets}
                    xKey="from"
                    series={[
                      { key: 'started', label: 'Started', tone: 'success' },
                      { key: 'stopped', label: 'Stopped', tone: 'neutral' },
                    ]}
                  />
                  {data.startStop.stopsLeftOut > 0 && (
                    <Note>
                      <b className="tabular-nums text-apex-text">{people(data.startStop.stopsLeftOut)}</b> not shown under Stopped: their day was still open or was closed by the system.
                    </Note>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard {...C.split} ready={ready} emptyText="No finished workdays this week yet">
            {() => {
              if (!data || !data.weekDays.some((d) => (d.people ?? 0) > 0)) return null;
              const leftOutWeek = data.weekDays.reduce((s, d) => s + d.leftOut, 0);
              return (
                <div className="flex flex-col gap-3">
                  <InsightsChart
                    ariaLabel="Average work, meeting and break time per person per day"
                    data={data.weekDays}
                    xKey="date"
                    xTick={dayTick}
                    yFormat={(v) => formatHoursShort(v)}
                    series={[
                      { key: 'workMinutes', label: 'Work', tone: 'success', stackId: 'day' },
                      { key: 'meetingMinutes', label: 'Meetings', tone: 'info', stackId: 'day' },
                      { key: 'breakMinutes', label: 'Breaks', tone: 'warning', stackId: 'day' },
                    ]}
                  />
                  <Note>Counts people whose day ended normally. Work here leaves meetings out; the worked number above includes them.</Note>
                  {leftOutWeek > 0 && (
                    <Note>
                      <b className="tabular-nums text-apex-text">{formatNumber(leftOutWeek)}</b> {leftOutWeek === 1 ? 'workday is' : 'workdays are'} not counted: still open or closed by the system.
                    </Note>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard {...C.breaks} info={`Planned and actual break minutes by kind of break, ${weekWords}.`} ready={ready} emptyText="No finished breaks with a planned length this week">
            {() => {
              if (!data) return null;
              const b = data.breaks;
              const notes = (
                <>
                  {b.rows.map((r) => (
                    <Note key={r.type}>
                      {r.label}: <b className="tabular-nums text-apex-text">{formatNumber(r.ranOver)} of {formatNumber(r.breaks)}</b> ran over.
                    </Note>
                  ))}
                  {b.withoutPlan > 0 && (
                    <Note>
                      <b className="tabular-nums text-apex-text">{formatNumber(b.withoutPlan)}</b> {b.withoutPlan === 1 ? 'break had' : 'breaks had'} no planned length and {b.withoutPlan === 1 ? 'is' : 'are'} not shown.
                    </Note>
                  )}
                  {b.leftOut > 0 && (
                    <Note>
                      <b className="tabular-nums text-apex-text">{formatNumber(b.leftOut)}</b> {b.leftOut === 1 ? 'break is' : 'breaks are'} not shown: still running or in a day the system closed.
                    </Note>
                  )}
                </>
              );
              if (b.rows.length === 0) return b.withoutPlan > 0 || b.leftOut > 0 ? <div className="flex flex-col gap-2">{notes}</div> : null;
              return (
                <div className="flex flex-col gap-3">
                  <InsightsChart
                    ariaLabel="Planned and actual break minutes by kind of break"
                    data={b.rows.map((r) => ({ kind: r.label, planned: r.plannedMinutes, real: r.realMinutes }))}
                    xKey="kind"
                    yFormat={(v) => formatHoursShort(v)}
                    series={[
                      { key: 'planned', label: 'Planned', tone: 'neutral' },
                      { key: 'real', label: 'Actual', tone: 'warning' },
                    ]}
                  />
                  <div className="flex flex-col gap-1">{notes}</div>
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.people} info={`Each employee’s day ${dayWords}, A to Z. Worked includes meetings.`} ready={ready} emptyText="Nobody started work on this day">
            {() =>
              data && data.people.length > 0 ? (
                <PersonList
                  rows={data.people}
                  rowKey={(row) => row.userId}
                  searchText={(row) => `${row.name} ${row.department.name ?? ''}`}
                  columns={[
                    { key: 'name', header: 'Employee', render: (row) => <span className="font-semibold">{row.name}</span> },
                    { key: 'dept', header: 'Department', render: (row) => row.department.name ?? 'No department' },
                    { key: 'started', header: 'Start', align: 'right', render: (row) => <span className="tabular-nums">{formatTime(row.started)}</span> },
                    { key: 'stopped', header: 'End', align: 'right', render: (row) => <span className="tabular-nums">{formatTime(row.stopped)}</span> },
                    { key: 'worked', header: 'Worked', align: 'right', render: (row) => <span className="tabular-nums">{formatMinutes(row.workedMinutes)}</span> },
                    { key: 'breaks', header: 'Breaks', align: 'right', render: (row) => <span className="tabular-nums">{formatMinutes(row.breakMinutes)}</span> },
                    { key: 'meetings', header: 'Meetings', align: 'right', render: (row) => <span className="tabular-nums">{formatMinutes(row.meetingMinutes)}</span> },
                    { key: 'note', header: 'Note', render: (row) => (row.note ? <span className="text-apex-muted">{PERSON_NOTE[row.note]}</span> : null) },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.forgot} info={`Days the system ended ${weekWords}, A to Z. Their hours need a check.`} ready={ready} emptyText="Everyone ended their own day this week">
            {() =>
              data && data.forgot.length > 0 ? (
                <PersonList
                  rows={data.forgot}
                  rowKey={(row) => `${row.userId}-${row.date}`}
                  searchText={(row) => `${row.name} ${row.department.name ?? ''}`}
                  columns={[
                    { key: 'name', header: 'Employee', render: (row) => <span className="font-semibold">{row.name}</span> },
                    { key: 'dept', header: 'Department', render: (row) => row.department.name ?? 'No department' },
                    { key: 'date', header: 'Day', render: (row) => formatDateWithDay(row.date) },
                    { key: 'closed', header: 'Closed at', align: 'right', render: (row) => <span className="tabular-nums">{formatTime(row.closedAt)}</span> },
                    { key: 'how', header: 'How', render: (row) => FORGOT_HOW[row.how] },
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
