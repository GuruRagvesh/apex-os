'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { insightsApi, insightsKeys } from '../insights-api';
import type { MyData } from '../insights-types';
import {
  currentMonthKey,
  dayOfMonth,
  formatDate,
  formatDays,
  formatHoursShort,
  formatMinutes,
  formatNumber,
  formatOf,
  formatTime,
  mondayIndex,
  weekdayShort,
} from '../format';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows, CountLines } from '../bar-rows';
import { InsightsChart } from '../insights-chart';
import { AsOf } from '../insights-notes';
import { GridCell, InsightsQueryView, InsightsToolbar, MonthInput, TileRow, VisualGrid } from '../insights-page';
import { TONE } from '../tokens';
import { DAY_STATE, formatLate } from './attendance-bits';
import { MY_CARDS as C, MY_WORDS as W } from './attendance-words';

const LINK_BUTTON =
  'inline-flex h-8 items-center rounded-control border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 text-xs font-semibold text-apex-text hover:bg-[var(--bg-tertiary)]';

export function MyAttendanceView() {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const param = month === thisMonth ? null : month;
  const query = useQuery({
    queryKey: insightsKeys.myAttendance(param),
    queryFn: () => insightsApi.getMyAttendance(param),
  });

  return (
    <>
      <InsightsToolbar
        controls={<MonthInput label="Month" value={month} max={thisMonth} onChange={setMonth} />}
        notes={<AsOf time={query.data?.data?.asOf} />}
      />
      <InsightsQueryView query={query}>{(data) => <MyBody data={data} />}</InsightsQueryView>
    </>
  );
}

function MyBody({ data }: { data: MyData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatTime(n?.cameIn)} {...W.cameIn} tone="neutral" />
        <NumberTile
          loading={!ready}
          value={formatMinutes(n?.workedToday.minutes)}
          {...W.workedToday}
          tone="neutral"
        />
        <NumberTile loading={!ready} value={formatOf(n?.daysIn)} {...W.daysIn} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.late)} {...W.late} tone="warning" />
        <NumberTile loading={!ready} value={formatDays(n?.leaveLeft)} {...W.leaveLeft} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.toFix)} {...W.toFix} tone="warning" />
      </TileRow>

      <VisualGrid>
        <GridCell span="full">
          <InsightsCard
            {...C.today} ready={ready}
            aside={<Link href="/attendance" className={LINK_BUTTON}>Ask for a fix</Link>}
          >
            {() => (data ? <TodayProgress progress={data.todayProgress} /> : null)}
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard {...C.month} ready={ready}>
            {() => (data && data.calendar.length > 0 ? <MonthCalendar data={data} /> : null)}
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <div className="flex h-full flex-col gap-4 [&>section]:flex-1">
            <InsightsCard
              {...C.leave} ready={ready}
              aside={<Link href="/leave" className={LINK_BUTTON}>Apply for leave</Link>}
            >
              {() =>
                data ? (
                  <BarRows
                    labelWidth={96}
                    rows={[
                      {
                        key: 'annual',
                        label: 'Annual leave',
                        valueText: `${formatNumber(data.leave.annual.balance)} of ${formatNumber(data.leave.annual.allocation)}`,
                        value: data.leave.annual.balance,
                        max: data.leave.annual.allocation,
                        tone: 'info',
                      },
                      {
                        key: 'compOff',
                        label: 'Comp off',
                        valueText: formatDays(data.leave.compOff.available),
                        value: null,
                        max: null,
                        tone: 'info',
                      },
                    ]}
                  />
                ) : null
              }
            </InsightsCard>
            <InsightsCard {...C.requests} ready={ready}>
              {() =>
                data ? (
                  <CountLines
                    lines={[
                      { key: 'waiting', label: 'Waiting', value: formatNumber(data.asked.waiting) },
                      { key: 'approved', label: 'Approved', value: formatNumber(data.asked.approvedThisMonth) },
                      { key: 'declined', label: 'Not approved', value: formatNumber(data.asked.notApprovedThisMonth) },
                    ]}
                  />
                ) : null
              }
            </InsightsCard>
          </div>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.week} ready={ready}>
            {() =>
              data && data.week.length > 0 ? (
                <InsightsChart
                  ariaLabel="Hours worked each day this week, with the shift as a line"
                  data={data.week}
                  xKey="date"
                  xTick={(d) => weekdayShort(d)}
                  yFormat={formatHoursShort}
                  series={[
                    { key: 'workedMinutes', label: 'Worked', tone: 'success' },
                    { key: 'shiftMinutes', label: 'Shift', tone: 'neutral', kind: 'line', dashed: true },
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

function TodayProgress({ progress }: { progress: MyData['todayProgress'] }) {
  const { workedMinutes, shiftMinutes } = progress;
  const share = workedMinutes != null && shiftMinutes ? Math.max(0, Math.min(1, workedMinutes / shiftMinutes)) : 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-apex-muted">
        <span>
          Worked <b className="tabular-nums text-apex-text">{formatMinutes(workedMinutes)}</b>
          {' '}of <b className="tabular-nums text-apex-text">{formatHoursShort(shiftMinutes)}</b>
        </span>
        <span className="tabular-nums">
          Shift {formatTime(progress.shiftStart)} to {formatTime(progress.shiftEnd)}
        </span>
      </div>
      <div
        className="h-4 overflow-hidden rounded-full bg-[var(--bg-tertiary)]"
        role="img"
        aria-label={`Worked ${formatMinutes(workedMinutes)} of ${formatHoursShort(shiftMinutes)}`}
      >
        <span className="block h-full w-full origin-left rounded-full" style={{ transform: `scaleX(${share})`, background: TONE.success.fill }} />
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-sm tabular-nums text-apex-muted">
        <span>Came in {formatTime(progress.cameIn)}</span>
        <span>Can leave at {formatTime(progress.shiftEnd)}</span>
      </div>
    </div>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function MonthCalendar({ data }: { data: MyData }) {
  const lead = mondayIndex(data.calendar[0].date);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((d) => (
          <span key={d} className="text-center text-caption font-semibold uppercase text-apex-muted">{d}</span>
        ))}
        {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} aria-hidden="true" />)}
        {data.calendar.map((day) => {
          const s = DAY_STATE[day.state];
          const isToday = day.date === data.today;
          const late = formatLate(day.lateMinutes);
          const future = day.state === 'FUTURE';
          const label = [formatDate(day.date), isToday ? 'Today' : null, s.label || null, late ? `late ${late}` : null].filter(Boolean).join(', ');
          return (
            <div
              key={day.date}
              title={label}
              aria-label={label}
              className="flex min-h-[64px] min-w-0 flex-col gap-1 rounded-[12px] border p-2"
              style={{
                background: future ? 'transparent' : TONE[s.tone].bg,
                borderColor: isToday ? 'var(--accent)' : 'var(--border-subtle)',
                borderWidth: isToday ? 2 : 1,
              }}
            >
              <span className="flex items-center justify-between gap-1 text-xs font-semibold tabular-nums text-apex-text">
                {dayOfMonth(day.date)}
                {isToday && <span className="text-caption font-semibold text-[var(--accent-text)]">Today</span>}
              </span>
              {!future && (
                <span className="truncate text-caption font-medium" style={{ color: TONE[s.tone].text }}>
                  {late ? `Late ${late}` : s.label}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-apex-muted">
        {(['IN', 'IN_LATE', 'LEAVE', 'NOT_IN', 'TO_CHECK', 'OFF'] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-2">
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: TONE[DAY_STATE[k].tone].fill }} />
            {DAY_STATE[k].label}
          </span>
        ))}
      </div>
    </div>
  );
}
