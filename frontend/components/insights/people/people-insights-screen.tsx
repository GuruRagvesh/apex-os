'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, CircleAlert, Hourglass, LogIn, LogOut, Users } from 'lucide-react';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NotAvailable } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows, CountLines } from '../bar-rows';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { AudienceNote, DateInput, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { companyToday, formatDate, formatMonthShort, formatNumber } from '../format';
import { TONE, type Tone } from '../tokens';
import { getPeopleOverview, peopleOverviewKey } from './people-api';
import type { FinalPayState, PeopleData, StepState } from './people-types';
import { COMING_WORDS, FINAL_PAY_WORDS, NOW_ONLY, PEOPLE_WORDS as W, STEP_WORDS } from './people-words';

function LoadingTiles() {
  return (
    <TileRow>
      {Array.from({ length: 6 }, (_, i) => (
        <NumberTile key={i} loading value="" label="" sentence="" icon={Users} />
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

/** People overview for HR and admins (insights dashboard 06). */
export function PeopleInsightsScreen() {
  return (
    <InsightsPageFrame title="People" description="How many people we have, who joined, and who is leaving.">
      <AvailabilityGate allowed={(a) => a.dashboards.people === true && a.audience === 'COMPANY'}>
        <PeopleView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function PeopleView() {
  const today = companyToday();
  const [date, setDate] = useState(today);
  const param = date === today ? null : date;
  const query = useQuery({ queryKey: peopleOverviewKey(param), queryFn: () => getPeopleOverview(param) });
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
      <InsightsQueryView query={query}>{(data) => <PeopleBody data={data} />}</InsightsQueryView>
    </>
  );
}

/** A status word in a pill; colour never carries the meaning alone. */
function Pill({ text, tone }: { text: string; tone: Tone }) {
  const c = TONE[tone];
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: c.bg, color: c.text }}>
      {text}
    </span>
  );
}

const STEP_TONE: Record<StepState, Tone> = { DONE: 'success', OPEN: 'warning', NONE: 'neutral' };
const PAY_TONE: Record<FinalPayState, Tone> = { NOT_STARTED: 'neutral', ON_HOLD: 'danger', READY: 'info', RELEASED: 'success', CANCELLED: 'neutral', NONE: 'neutral' };
const COMING_TONE = { JOINING: 'success', LEAVING: 'warning', MOVING: 'info' } as const;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function PeopleBody({ data }: { data: PeopleData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const nowOnly = data ? !data.isToday : false;
  const nowSentence = (sentence: string) => (nowOnly ? 'Shown for today only' : sentence);
  const leftOut = data?.leftOutNoDates ?? 0;
  const worksSentence = leftOut > 0 ? `${formatNumber(leftOut)} ${plural(leftOut, 'person', 'people')} left out: no dates` : W.worksHere.sentence;
  const monthSentence = (sentence: string) => (data && !data.isToday ? `${formatDate(data.month.from)} to ${formatDate(data.date)}` : sentence);

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.worksHere)} {...W.worksHere} label={data && !data.isToday ? 'people worked here that day' : W.worksHere.label} sentence={worksSentence} icon={Users} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.joinedThisMonth)} {...W.joinedThisMonth} sentence={monthSentence(W.joinedThisMonth.sentence)} icon={LogIn} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.leftThisMonth)} {...W.leftThisMonth} sentence={monthSentence(W.leftThisMonth.sentence)} icon={LogOut} tone="neutral" />
        <NumberTile loading={!ready} value={formatNumber(n?.servingNotice)} {...W.servingNotice} sentence={nowSentence(W.servingNotice.sentence)} icon={Hourglass} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.onProbation)} {...W.onProbation} sentence={nowSentence(W.onProbation.sentence)} icon={BadgeCheck} tone="accent" />
        <NumberTile loading={!ready} value={formatNumber(n?.exitsNotFinished)} {...W.exitsNotFinished} sentence={nowSentence(W.exitsNotFinished.sentence)} icon={CircleAlert} tone="danger" />
      </TileRow>

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard
            n={1}
            title="Are we growing or shrinking?"
            subtitle="People at the end of each month, and who joined and left that month"
            ready={ready}
            emptyText="Nobody worked here this year"
          >
            {() =>
              data && data.months.some((m) => (m.people ?? 0) > 0 || (m.joined ?? 0) > 0 || (m.left ?? 0) > 0) ? (
                <div className="flex flex-col gap-2">
                  <InsightsChart
                    ariaLabel="People at the end of each month, joined and left"
                    data={data.months}
                    xKey="month"
                    xTick={(m) => formatMonthShort(m)}
                    series={[
                      { key: 'people', label: 'People', tone: 'info', kind: 'line' },
                      { key: 'joined', label: 'Joined', tone: 'success' },
                      { key: 'left', label: 'Left', tone: 'neutral' },
                    ]}
                  />
                  <p className="text-xs text-apex-muted">The month we are in is counted up to {formatDate(data.date)}. Months still ahead are empty.</p>
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={2} title="How many people in each department?" subtitle="Today" ready={ready} emptyText={nowOnly ? NOW_ONLY : 'Nobody works here today'}>
            {() => {
              if (!data?.departments || data.departments.length === 0) return null;
              const max = Math.max(1, ...data.departments.map((d) => d.people));
              const off = data.countedButSwitchedOff ?? 0;
              return (
                <div className="flex flex-col gap-3">
                  <BarRows
                    labelWidth={136}
                    rows={data.departments.map((d) => ({
                      key: d.id ?? 'none',
                      label: d.name ?? 'No department',
                      value: d.people,
                      max,
                      valueText: formatNumber(d.people),
                      tone: 'info',
                    }))}
                  />
                  {off > 0 && (
                    <p className="text-xs text-apex-muted">
                      Includes <b className="tabular-nums text-apex-text">{formatNumber(off)}</b> {plural(off, 'person whose sign-in is', 'people whose sign-in is')} switched off but whose employment is still open.
                    </p>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard
            n={3}
            title="Who is joining and who is leaving?"
            subtitle={data?.coming ? `${formatDate(data.coming.from)} to ${formatDate(data.coming.to)}` : 'Next 30 days'}
            ready={ready}
            emptyText={nowOnly ? NOW_ONLY : 'Nobody joins, leaves or moves in the next 30 days'}
          >
            {() =>
              data?.coming && data.coming.rows.length > 0 ? (
                <PersonList
                  rows={data.coming.rows}
                  rowKey={(row) => `${row.userId}-${row.kind}-${row.date}`}
                  searchText={(row) => `${row.name} ${row.department.name ?? ''} ${row.toDepartment?.name ?? ''}`}
                  emptyText="Nobody matches"
                  columns={[
                    { key: 'name', header: 'Person', render: (row) => <span className="font-semibold">{row.name}</span> },
                    { key: 'dept', header: 'Department', render: (row) => row.department.name ?? 'No department' },
                    {
                      key: 'what',
                      header: 'What',
                      render: (row) => (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <Pill text={COMING_WORDS[row.kind]} tone={COMING_TONE[row.kind]} />
                          {row.kind === 'MOVING' && <span className="text-xs text-apex-muted">to {row.toDepartment?.name ?? 'No department'}</span>}
                        </span>
                      ),
                    },
                    { key: 'date', header: 'Date', align: 'right', render: (row) => formatDate(row.date) },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={4} title="Whose probation ends soon?" subtitle="Next 30 days" ready={ready} emptyText={nowOnly ? NOW_ONLY : undefined}>
            {() => {
              if (!data) return null;
              const notRecorded = data.probationNotRecorded ?? 0;
              return (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-apex-text">{data.probationEndingNote}</p>
                  {data.isToday && notRecorded > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(notRecorded)}</b> {plural(notRecorded, 'person working today has', 'people working today have')} no probation status recorded.
                    </p>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard n={5} title="Where is each exit stuck?" subtitle="People who have resigned and whose exit is still open" ready={ready} emptyText={nowOnly ? NOW_ONLY : 'No open exits'}>
            {() =>
              data?.exits && data.exits.length > 0 ? (
                <PersonList
                  rows={data.exits}
                  rowKey={(row) => row.exitCaseId}
                  searchText={(row) => `${row.name} ${row.department.name ?? ''}`}
                  emptyText="Nobody matches"
                  columns={[
                    {
                      key: 'name',
                      header: 'Person',
                      render: (row) => (
                        <span className="flex flex-col">
                          <span className="font-semibold">{row.name}</span>
                          <span className="text-xs text-apex-muted">{row.department.name ?? 'No department'}</span>
                        </span>
                      ),
                    },
                    {
                      key: 'lwd',
                      header: 'Last day',
                      render: (row) => (
                        <span className="flex flex-col">
                          <span className="tabular-nums">{formatDate(row.lastWorkingDay)}</span>
                          {row.servingNotice && <span className="text-xs text-apex-muted">Still working</span>}
                        </span>
                      ),
                    },
                    { key: 'handover', header: 'Handover', render: (row) => <Pill text={STEP_WORDS[row.handover]} tone={STEP_TONE[row.handover]} /> },
                    { key: 'assets', header: 'Assets returned', render: (row) => <Pill text={STEP_WORDS[row.assetsReturned]} tone={STEP_TONE[row.assetsReturned]} /> },
                    {
                      key: 'other',
                      header: 'Other checks',
                      render: (row) => (row.otherChecks.of === 0 ? <Pill text={STEP_WORDS.NONE} tone="neutral" /> : <span className="tabular-nums">{row.otherChecks.done} of {row.otherChecks.of} done</span>),
                    },
                    { key: 'pay', header: 'Final pay', render: (row) => <Pill text={FINAL_PAY_WORDS[row.finalPay]} tone={PAY_TONE[row.finalPay]} /> },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={6} title="What kind of staff do we have?" subtitle="Today, by employment type" ready={ready} emptyText={nowOnly ? NOW_ONLY : 'Nobody works here today'}>
            {() =>
              data?.staffKinds && data.staffKinds.length > 0 ? (
                <CountLines lines={data.staffKinds.map((k) => ({ key: k.kind ?? 'none', label: k.kind ?? 'Not set', value: formatNumber(k.people) }))} />
              ) : null
            }
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}
