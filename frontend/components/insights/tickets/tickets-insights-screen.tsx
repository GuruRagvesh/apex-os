'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Info } from 'lucide-react';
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
import { companyToday, dayOfMonth, formatDate, formatHoursShort, formatNumber, weekdayShort } from '../format';
import { getTicketsOverview, ticketsOverviewKey } from './tickets-api';
import type { TicketsData } from './tickets-types';
import { NOW_ONLY, STEP_LABELS, TICKET_CARDS as C, TICKET_WORDS as W } from './tickets-words';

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

/** Tickets overview for team leads, managers, HR and admins (insights dashboard 04). */
export function TicketsInsightsScreen() {
  return (
    <InsightsPageFrame title="Tickets">
      <AvailabilityGate allowed={(a) => a.dashboards.tickets === true && a.audience !== 'SELF'}>
        <TicketsView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function TicketsView() {
  const today = companyToday();
  const [date, setDate] = useState(today);
  const param = date === today ? null : date;
  const query = useQuery({ queryKey: ticketsOverviewKey(param), queryFn: () => getTicketsOverview(param) });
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
      <InsightsQueryView query={query}>{(data) => <TicketsBody data={data} />}</InsightsQueryView>
    </>
  );
}

/** 150 → "2h 30m"; 1530 → "1 day 1h 30m". */
function lateBy(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const rest = minutes % 1440;
  if (days === 0) return formatHoursShort(rest);
  const dayText = `${days} ${days === 1 ? 'day' : 'days'}`;
  return rest === 0 ? dayText : `${dayText} ${formatHoursShort(rest)}`;
}

const dayTick = (date: string) => `${weekdayShort(date)} ${dayOfMonth(date)}`;

/** On a past day, Open, Due today, Overdue and In review are shown for today only; says so, and which week the week numbers cover. */
function PastDayNote({ data }: { data: TicketsData | undefined }) {
  if (!data || data.isToday) return null;
  return (
    <p role="note" className="inline-flex items-center gap-2 rounded-control bg-[var(--bg-tertiary)] px-3 py-2 text-sm font-medium text-apex-muted">
      <Info size={14} aria-hidden="true" />
      Open, Due today, Overdue and In review are shown for today only. Completed and Sent back cover {formatDate(data.week.from)} to {formatDate(data.week.to)}.
    </p>
  );
}

function TicketsBody({ data }: { data: TicketsData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const nowOnly = data ? !data.isToday : false;

  return (
    <>
      <PastDayNote data={data} />
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.open)} {...W.open} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.dueToday)} {...W.dueToday} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.overdue)} {...W.overdue} tone="danger" />
        <NumberTile loading={!ready} value={formatNumber(n?.finishedThisWeek)} {...W.finishedThisWeek} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.waitingForReview)} {...W.waitingForReview} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.sentBackThisWeek)} {...W.sentBackThisWeek} tone="warning" />
      </TileRow>

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard {...C.flow} ready={ready} emptyText="No tickets came in or were completed in these 14 days">
            {() =>
              data && data.flow.some((d) => d.created > 0 || d.finished > 0) ? (
                <InsightsChart
                  ariaLabel="New and completed tickets per day"
                  data={data.flow}
                  xKey="date"
                  xTick={dayTick}
                  series={[
                    { key: 'created', label: 'New', tone: 'neutral' },
                    { key: 'finished', label: 'Completed', tone: 'success' },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.steps} ready={ready} emptyText={nowOnly ? NOW_ONLY : 'No open tickets'}>
            {() => {
              if (!data?.steps || !data.numbers.open) return null;
              const s = data.steps;
              const total = data.numbers.open;
              const row = (key: keyof typeof STEP_LABELS, tone: 'neutral' | 'info' | 'warning' | 'danger') => ({
                key,
                label: STEP_LABELS[key],
                value: s[key],
                max: total,
                valueText: formatNumber(s[key]),
                tone,
              });
              return (
                <BarRows
                  labelWidth={136}
                  rows={[row('notStarted', 'neutral'), row('inProgress', 'info'), row('waitingForReview', 'warning'), row('sentBack', 'warning'), row('blocked', 'danger')]}
                />
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.overdue} ready={ready} emptyText={nowOnly ? NOW_ONLY : 'Nothing is overdue'}>
            {() =>
              data?.overdue && data.overdue.length > 0 ? (
                <PersonList
                  rows={data.overdue}
                  rowKey={(row) => row.id}
                  searchLabel="Find a ticket"
                  searchText={(row) => `${row.code} ${row.title} ${row.owner?.name ?? ''} ${row.department.name ?? ''}`}
                  emptyText="No ticket matches"
                  columns={[
                    {
                      key: 'code',
                      header: 'Ticket',
                      render: (row) => (
                        <Link href={`/tickets/${row.id}`} className="font-semibold text-[var(--accent-text)] hover:underline">
                          {row.code}
                        </Link>
                      ),
                    },
                    { key: 'title', header: 'Title', render: (row) => <span className="line-clamp-1">{row.title}</span> },
                    { key: 'owner', header: 'Owner', render: (row) => row.owner?.name ?? 'Nobody yet' },
                    { key: 'dept', header: 'Department', render: (row) => row.department.name ?? 'No department' },
                    { key: 'late', header: 'Overdue by', align: 'right', render: (row) => lateBy(row.overdueMinutes) },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard {...C.departments} ready={ready} emptyText={nowOnly ? NOW_ONLY : 'No departments to show'}>
            {() => {
              if (!data?.departments || data.departments.length === 0) return null;
              const max = Math.max(1, ...data.departments.map((d) => d.open));
              return (
                <div className="flex flex-col gap-3">
                  <BarRows
                    labelWidth={150}
                    rows={data.departments.map((d) => ({
                      key: d.id ?? 'none',
                      label: d.name ?? 'No department',
                      value: d.open,
                      max,
                      valueText: `${formatNumber(d.open)} for ${formatNumber(d.people)}`,
                      tone: 'neutral',
                    }))}
                  />
                  <p className="text-xs text-apex-muted">Each line reads: open tickets owned by the department, for the people in it.</p>
                  {data.unassignedOpen != null && data.unassignedOpen > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(data.unassignedOpen)}</b> open {data.unassignedOpen === 1 ? 'ticket has' : 'tickets have'} no owner yet.
                    </p>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard
            {...C.plan}
            aside={data ? <span className="text-xs text-apex-muted">{formatDate(data.plan.from)} to {formatDate(data.plan.to)}</span> : undefined}
            ready={ready}
            emptyText="No completed tickets with a plan in these weeks"
          >
            {() => {
              if (!data) return null;
              const p = data.plan;
              const notes = (
                <>
                  {p.withoutPlan > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(p.withoutPlan)}</b> completed {p.withoutPlan === 1 ? 'ticket had' : 'tickets had'} no planned time and {p.withoutPlan === 1 ? 'is' : 'are'} not shown.
                    </p>
                  )}
                  {p.unmeasured > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(p.unmeasured)}</b> {p.unmeasured === 1 ? 'ticket has' : 'tickets have'} no recorded time or a timer still running and {p.unmeasured === 1 ? 'is' : 'are'} not shown.
                    </p>
                  )}
                </>
              );
              if (p.rows.length === 0) return p.withoutPlan > 0 || p.unmeasured > 0 ? <div className="flex flex-col gap-2">{notes}</div> : null;
              const rows = p.rows.map((r) => ({ kind: r.name ?? 'No kind set', planned: r.plannedMinutes, real: r.realMinutes }));
              return (
                <div className="flex flex-col gap-3">
                  <InsightsChart
                    ariaLabel="Planned and actual hours by kind of work"
                    data={rows}
                    xKey="kind"
                    yFormat={(v) => formatHoursShort(v)}
                    series={[
                      { key: 'planned', label: 'Planned', tone: 'neutral' },
                      { key: 'real', label: 'Actual', tone: 'success' },
                    ]}
                  />
                  {notes}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.sentBack} ready={ready} emptyText="Nothing was sent back in these 8 weeks">
            {() =>
              data && data.sentBackByWeek.some((w) => w.count > 0) ? (
                <InsightsChart
                  ariaLabel="Times work was sent back per week"
                  data={data.sentBackByWeek}
                  xKey="from"
                  xTick={(from) => `Week of ${formatDate(from)}`}
                  series={[{ key: 'count', label: 'Sent back', tone: 'warning' }]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}
