'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, CheckCircle2, Info, Plane, Timer, XCircle } from 'lucide-react';
import { insightsApi, insightsKeys } from '../insights-api';
import type { MonthCloseState, MonthData } from '../insights-types';
import { companyToday, currentMonthKey, dayOfMonth, formatMonthLong, formatNumber, formatOf } from '../format';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows, CountLines } from '../bar-rows';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { OpenMonthBadge } from '../insights-notes';
import { AudienceNote, GridCell, InsightsQueryView, InsightsToolbar, MonthInput, TileRow, VisualGrid } from '../insights-page';
import { TONE, type Tone } from '../tokens';
import { isClosedMonth } from './attendance-bits';
import { MONTH_WORDS as W } from './attendance-words';

export function MonthView() {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const param = month === thisMonth ? null : month;
  const query = useQuery({
    queryKey: insightsKeys.attendanceMonth(param),
    queryFn: () => insightsApi.getAttendanceMonth(param),
  });
  const state = query.data?.data?.close.monthState;

  return (
    <>
      <InsightsToolbar
        controls={<MonthInput label="Month" value={month} max={thisMonth} onChange={setMonth} />}
        notes={
          <>
            {state && !isClosedMonth(state) && <OpenMonthBadge />}
            <AudienceNote audience={query.data?.audience} />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <MonthBody data={data} month={month} />}</InsightsQueryView>
    </>
  );
}

const CLOSE_NOTE: Record<MonthCloseState, { title: string; text: string; tone: Tone }> = {
  OPEN: { title: 'Month is open', text: 'Numbers can still change.', tone: 'info' },
  REVIEWING: { title: 'Month is being checked', text: 'Numbers can still change.', tone: 'info' },
  FINALIZED: { title: 'Month is closed', text: 'Numbers will not change again.', tone: 'success' },
  SENT: { title: 'Month is closed', text: 'Numbers will not change again.', tone: 'success' },
};

function MonthBody({ data, month }: { data: MonthData | undefined; month: string }) {
  const ready = !!data;
  const n = data?.numbers;
  const today = companyToday();
  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatOf(n?.workingDaysDone)} {...W.workingDaysDone} sentence={`${formatMonthLong(data?.month ?? month)} so far`} icon={CalendarDays} tone="accent" />
        <NumberTile loading={!ready} value={formatOf(n?.usualDay)} {...W.usualDay} icon={CheckCircle2} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.late)} {...W.late} icon={Timer} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.leave)} {...W.leave} icon={Plane} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.missed)} {...W.missed} icon={XCircle} tone="danger" />
        <NumberTile loading={!ready} value={formatNumber(n?.toCheck)} {...W.toCheck} icon={AlertTriangle} tone="warning" />
      </TileRow>

      <VisualGrid>
        <GridCell span="full">
          <InsightsCard n={1} title="How did each day go?" subtitle="People in, on leave and not in, day by day" ready={ready}>
            {() =>
              data && data.byDay.length > 0 ? (
                <InsightsChart
                  ariaLabel="People in, on leave and not in, each day of the month"
                  data={data.byDay}
                  xKey="date"
                  xTick={(d) => String(dayOfMonth(d))}
                  marker={data.byDay.some((d) => d.date === today) ? { x: today, label: 'Today' } : null}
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

        <GridCell span="half">
          <InsightsCard n={2} title="Is lateness going up or down?" subtitle="Late arrivals per week, this month and last" ready={ready}>
            {() =>
              data && data.lateByWeek.length > 0 ? (
                <InsightsChart
                  ariaLabel="Late arrivals per week, this month and last month"
                  data={data.lateByWeek.map((w) => ({ ...w, label: `Week ${w.week}` }))}
                  xKey="label"
                  series={[
                    { key: 'thisMonth', label: 'This month', tone: 'accent' },
                    { key: 'lastMonth', label: 'Last month', tone: 'neutral' },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard n={3} title="What kind of leave was taken?" subtitle="Days" ready={ready} emptyText="No leave taken this month">
            {() => {
              const k = data?.leaveKinds;
              if (!k) return null;
              const rows = [
                { key: 'paid', label: 'Paid leave', value: k.paid, tone: 'info' as Tone },
                { key: 'unpaid', label: 'Unpaid leave', value: k.unpaid, tone: 'warning' as Tone },
                { key: 'half', label: 'Half days', value: k.halfDays, tone: 'neutral' as Tone },
              ];
              if (k.unsettled > 0) rows.push({ key: 'unsettled', label: 'Not settled yet', value: k.unsettled, tone: 'neutral' });
              return (
                <BarRows
                  rows={rows.map((r) => ({ ...r, valueText: `${formatNumber(r.value)} of ${formatNumber(k.total)}`, max: k.total }))}
                />
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard n={4} title="How is each department doing?" subtitle="Days, not percentages" ready={ready} emptyText="No departments to show">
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
                    { key: 'missed', header: 'Missed', align: 'right', render: (d) => formatNumber(d.missed) },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard n={5} title="How many days was each person in?" subtitle="A to Z, not a ranking" ready={ready} emptyText="Nobody to show">
            {() =>
              data && data.people.length > 0 ? (
                <PersonList
                  rows={data.people}
                  rowKey={(p) => p.userId}
                  searchText={(p) => `${p.name} ${p.department.name ?? ''}`}
                  columns={[
                    { key: 'name', header: 'Person', render: (p) => <span className="font-semibold">{p.name}</span> },
                    { key: 'department', header: 'Department', render: (p) => <span className="text-apex-muted">{p.department.name ?? '—'}</span> },
                    { key: 'in', header: 'Days in', align: 'right', render: (p) => `${formatNumber(p.daysIn)} of ${formatNumber(p.expectedDays)} working days` },
                    { key: 'late', header: 'Late', align: 'right', render: (p) => formatNumber(p.late) },
                    { key: 'leave', header: 'Leave', align: 'right', render: (p) => formatNumber(p.leave) },
                    { key: 'missed', header: 'Missed', align: 'right', render: (p) => formatNumber(p.missed) },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={6} title="Can we close the month?" subtitle="Everything here must be zero first" ready={ready}>
            {() => {
              if (!data) return null;
              const c = data.close;
              const note = CLOSE_NOTE[c.monthState];
              return (
                <div className="flex flex-col gap-4">
                  <CountLines
                    lines={[
                      { key: 'unchecked', label: 'Days nobody has checked', value: formatNumber(c.daysNobodyChecked) },
                      { key: 'decision', label: 'Days that need a decision', value: formatNumber(c.daysNeedDecision) },
                      { key: 'fix', label: 'Fix requests not answered', value: formatNumber(c.fixRequestsUnanswered) },
                      { key: 'joining', label: 'People with no joining date', value: formatNumber(c.peopleWithNoJoiningDate) },
                    ]}
                  />
                  <div className="flex items-start gap-2 rounded-[12px] p-3 text-sm" style={{ background: TONE[note.tone].bg, color: TONE[note.tone].text }}>
                    <Info size={16} className="mt-0.5 flex-none" aria-hidden="true" />
                    <p>
                      <b>{note.title}</b> · {note.text}
                    </p>
                  </div>
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}
