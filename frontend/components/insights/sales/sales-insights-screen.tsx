'use client';

import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, CalendarX, Handshake, IndianRupee, PhoneCall, UserPlus } from 'lucide-react';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NotAvailable, OpenMonthBadge } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows } from '../bar-rows';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { AudienceNote, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { DASH, formatDate, formatMonthLong, formatNumber } from '../format';
import { TONE, type Tone } from '../tokens';
import { getSalesOverview, salesOverviewKey } from './sales-api';
import type { SalesData } from './sales-types';
import { NOT_AVAILABLE_YET, ONLY_SAVED_LEADS, SALES_WORDS as W } from './sales-words';

function LoadingTiles() {
  return (
    <TileRow>
      {Array.from({ length: 6 }, (_, i) => (
        <NumberTile key={i} loading value="" label="" sentence="" icon={UserPlus} />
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

/** Sales overview for admins (insights dashboard 08). */
export function SalesInsightsScreen() {
  return (
    <InsightsPageFrame title="Sales" description="How many leads, how many follow-ups due, how many deals won.">
      {/* The availability flag is true only for admins (readers: ADMIN); HR sees "Not available yet". */}
      <AvailabilityGate allowed={(a) => a.dashboards.sales === true && a.audience === 'COMPANY'}>
        <SalesView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function SalesView() {
  const query = useQuery({ queryKey: salesOverviewKey(), queryFn: getSalesOverview });
  const generatedAt = query.data?.generatedAt;
  return (
    <>
      <InsightsToolbar
        notes={
          <>
            <AsOf time={generatedAt ? formatCompanyDate(new Date(generatedAt), 'HH:mm') : null} />
            <AudienceNote audience={query.data?.audience} />
            <OpenMonthBadge />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <SalesBody data={data} />}</InsightsQueryView>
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

/** One clear sentence in place of a visual whose data is not stored yet. */
function NotYet({ reason }: { reason: string }) {
  return (
    <div className="flex min-h-[160px] flex-col items-center justify-center gap-1 rounded-[12px] bg-[var(--bg-tertiary)] p-4 text-center">
      <span className="text-sm font-semibold text-apex-text">{NOT_AVAILABLE_YET}</span>
      <span className="max-w-[360px] text-xs text-apex-muted">{reason}</span>
    </div>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function SalesBody({ data }: { data: SalesData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const dealsReason = data?.notAvailable.deals ?? '';
  const stepMax = data ? Math.max(1, ...data.steps.map((s) => s.leads)) : 1;
  const sourceMax = data ? Math.max(1, ...data.sources.map((s) => s.leads)) : 1;
  const leftOut = data?.leftOutFollowups ?? 0;
  const other = data?.steps.find((s) => s.step === 'Other');

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.newLeadsThisMonth)} {...W.newLeadsThisMonth} icon={UserPlus} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.followupsDueToday)} {...W.followupsDueToday} icon={PhoneCall} tone="accent" />
        <NumberTile loading={!ready} value={DASH} {...W.followupsMissed} sentence={NOT_AVAILABLE_YET} icon={CalendarX} tone="neutral" />
        <NumberTile loading={!ready} value={DASH} {...W.dealsOpen} sentence={NOT_AVAILABLE_YET} icon={Briefcase} tone="neutral" />
        <NumberTile loading={!ready} value={DASH} {...W.dealsWonThisMonth} sentence={NOT_AVAILABLE_YET} icon={Handshake} tone="neutral" />
        <NumberTile loading={!ready} value={DASH} {...W.wonValueThisMonth} sentence={NOT_AVAILABLE_YET} icon={IndianRupee} tone="neutral" />
      </TileRow>

      <p className="text-xs text-apex-muted">{ONLY_SAVED_LEADS}</p>
      {data?.notes.department && <p className="text-xs text-apex-muted">{data.notes.department}</p>}

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard
            n={1}
            title="How many leads make it to a deal?"
            subtitle={data ? `Leads at each step right now, ${formatNumber(data.totalLeads)} in all` : 'Leads at each step right now'}
            ready={ready}
            emptyText="No leads are saved in Apex"
          >
            {() =>
              data && data.totalLeads > 0 ? (
                <div className="flex flex-col gap-3">
                  <BarRows rows={data.steps.map((s) => ({ key: s.step, label: s.step, valueText: formatNumber(s.leads), value: s.leads, max: stepMax, tone: s.step === 'Other' ? 'neutral' : 'info' }))} />
                  {other && (
                    <p className="text-xs text-apex-muted">
                      {data.notes.otherStep} {formatNumber(other.leads)} {plural(other.leads, 'lead', 'leads')}, {formatNumber(data.otherStageTexts)} different {plural(data.otherStageTexts, 'step name', 'step names')}.
                    </p>
                  )}
                  <p className="text-xs text-apex-muted">Which leads became a deal cannot be shown yet: deals are not saved.</p>
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={2} title="Who needs a call today?" subtitle="Follow-ups set for today, by time" ready={ready} emptyText="No follow-ups are set for today">
            {() =>
              data && (data.callsToday.length > 0 || leftOut > 0) ? (
                <div className="flex flex-col gap-3">
                  {data.callsToday.length > 0 && (
                    <PersonList
                      rows={data.callsToday}
                      rowKey={(row) => row.followupId}
                      searchText={(row) => `${row.company} ${row.owner.name}`}
                      searchLabel="Find a company or person"
                      emptyText="Nothing matches"
                      columns={[
                        { key: 'time', header: 'Time', render: (row) => <span className="tabular-nums">{row.time ?? 'No time set'}</span> },
                        {
                          key: 'company',
                          header: 'Company',
                          render: (row) => (
                            <span className="flex flex-col">
                              <span className="font-semibold">{row.company}</span>
                              <span className="text-xs text-apex-muted">{row.type}</span>
                            </span>
                          ),
                        },
                        { key: 'owner', header: 'Person', render: (row) => row.owner.name },
                      ]}
                    />
                  )}
                  {leftOut > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(leftOut)}</b> {plural(leftOut, 'follow-up has', 'follow-ups have')} a date that is not written as a plain date. {data.notes.leftOutDates}
                    </p>
                  )}
                  <p className="text-xs text-apex-muted">Missed follow-ups are not shown: {data.notAvailable.followupsMissed}</p>
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard
            n={3}
            title="Where do our leads come from?"
            subtitle={data ? `New leads in ${formatMonthLong(data.month.key)}, by source` : 'New leads this month, by source'}
            ready={ready}
            emptyText="No new leads this month"
          >
            {() =>
              data && data.sources.length > 0 ? (
                <BarRows rows={data.sources.map((s) => ({ key: s.source ?? '—none', label: s.source ?? 'Not set', valueText: formatNumber(s.leads), value: s.leads, max: sourceMax, tone: s.source === null ? 'neutral' : 'accent' }))} />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard n={4} title="Are we getting more leads?" subtitle="New leads per week, Monday to Sunday, last 8 weeks" ready={ready} emptyText="No leads are saved in Apex">
            {() =>
              data ? (
                <div className="flex flex-col gap-2">
                  <InsightsChart
                    ariaLabel="New leads per week"
                    data={data.weeks.map((w) => ({ week: w.from, leads: w.leads }))}
                    xKey="week"
                    xTick={(from) => formatDate(from)}
                    yFormat={(v) => formatNumber(v)}
                    series={[{ key: 'leads', label: 'New leads', tone: 'info' }]}
                  />
                  <p className="text-xs text-apex-muted">Each bar is the week starting that Monday. This week is still going.</p>
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard n={5} title="Which deals are open?" subtitle="Biggest first" ready={ready}>
            {() => <NotYet reason={dealsReason} />}
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard n={6} title="How many leads does each person look after?" subtitle="A to Z, every lead whatever its step" ready={ready} emptyText="No leads are saved in Apex">
            {() =>
              data && data.owners.length > 0 ? (
                <PersonList
                  rows={data.owners}
                  rowKey={(row) => row.userId}
                  searchText={(row) => `${row.name} ${row.department?.name ?? ''}`}
                  emptyText="Nobody matches"
                  columns={[
                    {
                      key: 'name',
                      header: 'Person',
                      render: (row) => (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{row.name}</span>
                          {row.hasLeft && <Pill text="Has left" tone="danger" />}
                        </span>
                      ),
                    },
                    { key: 'dept', header: 'Department', render: (row) => row.department?.name ?? 'No department' },
                    { key: 'leads', header: 'Leads', align: 'right', render: (row) => <span className="tabular-nums">{formatNumber(row.leads)}</span> },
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
