'use client';

import { type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NOT_SWITCHED_ON, NotAvailable, NotSwitchedOn, OpenMonthBadge } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows, CountLines } from '../bar-rows';
import { InsightsChart } from '../insights-chart';
import { AudienceNote, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { DASH, formatDate, formatNumber, formatOf } from '../format';
import { TONE, type Tone } from '../tokens';
import { companyTodayKey, getCompanyToday } from './company-api';
import type { CompanyData, SourceKey } from './company-types';
import { BUCKETS, COMPANY_CARDS as C, COMPANY_WORDS as W, SOURCE_FAILED, SOURCE_FAILED_TILES } from './company-words';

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

/** Company today for admins (insights dashboard 09). Departments only, never named people. */
export function CompanyTodayScreen() {
  return (
    <InsightsPageFrame title="Company today">
      {/* The availability flag is true only for admins (readers: ADMIN); HR sees "Not available yet". */}
      <AvailabilityGate allowed={(a) => a.dashboards.company === true && a.audience === 'COMPANY'}>
        <CompanyView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function CompanyView() {
  const query = useQuery({ queryKey: companyTodayKey(), queryFn: getCompanyToday });
  const asOf = query.data?.data?.asOf ?? query.data?.generatedAt;
  return (
    <>
      <InsightsToolbar
        notes={
          <>
            <AsOf time={asOf ? formatCompanyDate(new Date(asOf), 'HH:mm') : null} />
            <AudienceNote audience={query.data?.audience} />
            <OpenMonthBadge />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <CompanyBody data={data} />}</InsightsQueryView>
    </>
  );
}

/** One clear sentence in place of a card whose source is off or could not be read. */
function Missing({ text }: { text: string }) {
  return (
    <div className="flex min-h-[160px] items-center justify-center rounded-[12px] bg-[var(--bg-tertiary)] p-4 text-center">
      <span className="max-w-[360px] text-sm font-semibold text-apex-text">{text}</span>
    </div>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** "+2 −1"; "—" for a part that cannot be worked out. */
function joinedLeft(joined: number | null, left: number | null): string {
  return `+${joined == null ? DASH : formatNumber(joined)} −${left == null ? DASH : formatNumber(left)}`;
}

const STATE_PARTS: Array<{ key: 'in' | 'inLate' | 'leave' | 'notIn' | 'toCheck'; label: string; tone: Tone }> = [
  { key: 'in', label: 'Present', tone: 'success' },
  { key: 'inLate', label: 'Late', tone: 'warning' },
  { key: 'leave', label: 'Leave', tone: 'info' },
  { key: 'notIn', label: 'Absent', tone: 'danger' },
  { key: 'toCheck', label: 'Needs review', tone: 'neutral' },
];

/** One bar split by where everyone expected today is now, each part named with its count. */
function TodayBar({ states }: { states: NonNullable<CompanyData['todayStates']> }) {
  const parts = STATE_PARTS.map((p) => ({ ...p, value: states[p.key] }));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-6 w-full overflow-hidden rounded-full bg-[var(--bg-tertiary)]" role="img" aria-label="Where everyone expected today is now">
        {parts.filter((p) => p.value > 0).map((p) => (
          <span key={p.key} style={{ flexGrow: p.value, flexBasis: 0, background: TONE[p.tone].fill }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {parts.map((p) => (
          <li key={p.key} className="inline-flex items-center gap-2 text-sm text-apex-text">
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: TONE[p.tone].fill }} aria-hidden="true" />
            {p.label} · <b className="tabular-nums">{formatNumber(p.value)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CompanyBody({ data }: { data: CompanyData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const switchedOff = (key: SourceKey) => data?.sources[key] === 'SWITCHED_OFF';
  const failed = (key: SourceKey) => data?.sources[key] === 'FAILED';
  /** A tile's "i" line: "Not switched on yet", the failure sentence, or how the number is counted. */
  const info = (key: SourceKey, text: string) => (switchedOff(key) ? `${NOT_SWITCHED_ON}.` : failed(key) ? SOURCE_FAILED : text);
  /** Tiles whose source is off or failed are also named under the tiles, so the reason is on screen. */
  const tileSources: Array<{ key: SourceKey; label: string }> = [
    { key: 'attendance', label: W.inToday.label },
    { key: 'leave', label: W.onLeaveToday.label },
    { key: 'tickets', label: W.ticketsOverdue.label },
    { key: 'projects', label: W.projectsBehind.label },
    { key: 'people', label: W.joinedLeft.label },
    { key: 'dataHealth', label: W.waitingForDecision.label },
  ];
  const offTiles = tileSources.filter((t) => switchedOff(t.key)).map((t) => t.label);
  const failedTiles = tileSources.filter((t) => failed(t.key)).map((t) => t.label);
  /** A tile's value: just the dash when its dashboard is switched off. */
  const value = (key: SourceKey, text: string) => (switchedOff(key) ? DASH : text);
  /** Card body for a source that sent nothing. */
  const missing = (key: SourceKey, text = SOURCE_FAILED) => (switchedOff(key) ? <NotSwitchedOn /> : <Missing text={text} />);
  const departmentSources: SourceKey[] = ['attendance', 'leave', 'tickets', 'dataHealth'];
  const attendanceOff = data?.sources.attendance === 'PROCESSING_OFF';
  const attendanceSentence = data?.attendanceNote ?? SOURCE_FAILED;

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={value('attendance', formatOf(n?.inToday))} {...W.inToday} info={info('attendance', W.inToday.info)} tone="success" />
        <NumberTile loading={!ready} value={value('leave', formatNumber(n?.onLeaveToday))} {...W.onLeaveToday} info={info('leave', W.onLeaveToday.info)} tone="info" />
        <NumberTile loading={!ready} value={value('tickets', formatNumber(n?.ticketsOverdue))} {...W.ticketsOverdue} info={info('tickets', W.ticketsOverdue.info)} tone="danger" />
        <NumberTile loading={!ready} value={value('projects', formatNumber(n?.projectsBehind))} {...W.projectsBehind} info={info('projects', W.projectsBehind.info)} tone="warning" />
        <NumberTile loading={!ready} value={value('people', joinedLeft(n?.joinedThisMonth ?? null, n?.leftThisMonth ?? null))} {...W.joinedLeft} info={info('people', W.joinedLeft.info)} tone="neutral" />
        <NumberTile loading={!ready} value={value('dataHealth', formatNumber(n?.waitingForDecision))} {...W.waitingForDecision} info={info('dataHealth', W.waitingForDecision.info)} tone="warning" />
      </TileRow>

      {offTiles.length > 0 && <p className="text-xs text-apex-muted">{NOT_SWITCHED_ON}: {offTiles.join(', ')}.</p>}
      {failedTiles.length > 0 && <p className="text-xs text-apex-muted">{SOURCE_FAILED_TILES}: {failedTiles.join(', ')}.</p>}
      {attendanceOff && <p className="text-xs text-apex-muted">{data?.attendanceNote}</p>}

      <VisualGrid>
        <GridCell span="full">
          <InsightsCard
            {...C.today}
            info={data?.todayStates ? `Everyone expected today (${formatNumber(data.todayStates.expected)}), split by where they are now.` : C.today.info}
            ready={ready}
          >
            {() =>
              data?.todayStates ? (
                data.todayStates.expected > 0 ? (
                  <div className="flex flex-col gap-3">
                    <TodayBar states={data.todayStates} />
                    {data.usualDay && (
                      <p className="text-xs text-apex-muted">
                        Avg. present this month: <b className="tabular-nums text-apex-text">{formatOf(data.usualDay)}</b>.
                      </p>
                    )}
                    <p className="text-xs text-apex-muted">
                      &quot;Leave&quot; here is what today&apos;s attendance records show; the On leave number above comes from approved leave and counts half days as half.
                    </p>
                  </div>
                ) : (
                  <Missing text="Nobody is expected today." />
                )
              ) : (
                missing('attendance', attendanceSentence)
              )
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard {...C.departments} ready={ready} emptyText="No department has anything to show today">
            {() => {
              if (!data) return null;
              if (!data.departments) return departmentSources.every(switchedOff) ? <NotSwitchedOn /> : <Missing text={SOURCE_FAILED} />;
              if (data.departments.length === 0) return null;
              return <DepartmentTable rows={data.departments} attendanceText={attendanceOff ? DASH : null} off={departmentSources.filter(switchedOff)} />;
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.waiting} ready={ready}>
            {() => {
              if (!data) return null;
              if (!data.waiting) return missing('dataHealth');
              const b = data.waiting.buckets;
              const max = Math.max(0, ...BUCKETS.map((x) => b[x.key]));
              return (
                <div className="flex flex-col gap-3">
                  <BarRows
                    labelWidth={128}
                    rows={BUCKETS.map((x) => ({ key: x.key, label: x.label, value: b[x.key], max: max || null, valueText: formatNumber(b[x.key]), tone: x.tone }))}
                  />
                  {data.waiting.undated > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(data.waiting.undated)}</b> more {plural(data.waiting.undated, 'has', 'have')} no date to count from.
                    </p>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.tickets} ready={ready} emptyText="No whole week of tickets to show yet">
            {() => {
              if (!data) return null;
              if (!data.ticketWeeks) return missing('tickets');
              if (data.ticketWeeks.length === 0) return null;
              return (
                <div className="flex flex-col gap-2">
                  <InsightsChart
                    ariaLabel="New and completed tickets per week"
                    data={data.ticketWeeks.map((w) => ({ week: w.from, created: w.created, finished: w.finished }))}
                    xKey="week"
                    xTick={(from) => formatDate(from)}
                    yFormat={(v) => formatNumber(v)}
                    series={[
                      { key: 'created', label: 'New', tone: 'neutral' },
                      { key: 'finished', label: 'Completed', tone: 'success' },
                    ]}
                  />
                  <p className="text-xs text-apex-muted">
                    Each pair of bars is the week starting that Monday.{data.ticketWeeks.some((w) => w.soFar) ? ' This week is still going.' : ''}
                  </p>
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.projects} ready={ready} emptyText="No project is running">
            {() => {
              if (!data) return null;
              if (!data.projects) return missing('projects');
              const p = data.projects;
              const notCounted = p.onHold + p.notStartedYet;
              if (p.running === 0 && notCounted === 0) return null;
              return (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-apex-text">
                    <b className="text-2xl font-extrabold tabular-nums">{formatNumber(p.running)}</b> {plural(p.running, 'project is', 'projects are')} running
                  </p>
                  <BarRows
                    rows={[
                      { key: 'onTrack', label: 'On track', value: p.onTrack, max: p.running || null, valueText: `${formatNumber(p.onTrack)} of ${formatNumber(p.running)}`, tone: 'success' },
                      { key: 'behind', label: 'Delayed', value: p.behind, max: p.running || null, valueText: `${formatNumber(p.behind)} of ${formatNumber(p.running)}`, tone: 'danger' },
                    ]}
                  />
                  {notCounted > 0 && (
                    <p className="text-xs text-apex-muted">
                      Not counted: {formatNumber(p.onHold)} on hold, {formatNumber(p.notStartedYet)} not started yet.
                    </p>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard
            {...C.trust}
            ready={ready}
            aside={
              <Link href="/insights/data-health" className="text-sm font-semibold text-[var(--accent-text)] hover:underline">
                Open Data health
              </Link>
            }
          >
            {() => {
              if (!data) return null;
              if (!data.trust) return missing('dataHealth');
              return (
                <div className="flex flex-col gap-3">
                  <CountLines
                    lines={[
                      { key: 'missing', label: 'Employees with missing details', value: formatNumber(data.trust.peopleMissing) },
                      { key: 'days', label: 'Attendance days to check', value: formatNumber(data.trust.daysToCheck) },
                    ]}
                  />
                  {data.trust.daysToCheckNote && <p className="text-xs text-apex-muted">{data.trust.daysToCheckNote}</p>}
                  <p className="text-xs text-apex-muted">Both should be zero before the numbers on this page are relied on.</p>
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}

const COLUMN_OF: Partial<Record<SourceKey, string>> = { attendance: 'Present', leave: 'On leave', tickets: 'Overdue tickets', dataHealth: 'Missing details' };

function DepartmentTable({ rows, attendanceText, off }: { rows: NonNullable<CompanyData['departments']>; attendanceText: string | null; off: SourceKey[] }) {
  const cell = 'px-3 py-2 text-right tabular-nums';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm text-apex-text">
        <thead>
          <tr className="border-b border-[var(--border-subtle)] text-xs text-apex-muted">
            <th scope="col" className="px-3 py-2 text-left font-semibold">Department</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Present</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">On leave</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Overdue tickets</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Missing details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id ?? 'none'} className="border-b border-[var(--border-subtle)] last:border-0">
              <th scope="row" className="px-3 py-2 text-left font-semibold">{r.name ?? 'No department'}</th>
              <td className={cell}>{attendanceText ?? (r.expectedToday == null ? DASH : `${formatNumber(r.inToday)} of ${formatNumber(r.expectedToday)}`)}</td>
              <td className={cell}>{formatNumber(r.onLeave)}</td>
              <td className={cell}>{formatNumber(r.overdueTickets)}</td>
              <td className={cell}>{formatNumber(r.missingDetails)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-apex-muted">
        Present: Attendance, by each employee&apos;s department. On leave: approved leave covering today. Overdue tickets: by the ticket&apos;s department. Missing details: Data health.
      </p>
      {off.length > 0 && (
        <p className="mt-1 text-xs text-apex-muted">
          {NOT_SWITCHED_ON}: {off.map((key) => COLUMN_OF[key]).join(', ')}.
        </p>
      )}
    </div>
  );
}
