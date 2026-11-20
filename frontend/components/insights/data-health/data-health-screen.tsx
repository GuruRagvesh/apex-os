'use client';

import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck, CheckCircle2, FileWarning, Hourglass, UserX, Wrench } from 'lucide-react';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NotAvailable } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows } from '../bar-rows';
import { PersonList } from '../person-list';
import { AudienceNote, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { DASH, formatDate, formatMonthShort, formatNumber, formatOf, formatYearSpan } from '../format';
import { Badge, MONTH_STATE } from '../attendance/attendance-bits';
import { dataHealthKey, getDataHealth } from './data-health-api';
import type { DataHealthData, MissingPerson } from './data-health-types';
import { BUCKETS, DATA_HEALTH_WORDS as W, FIXER_LABEL, MISSING_LABEL, UPLOAD_STATE } from './data-health-words';

function LoadingTiles() {
  return (
    <TileRow>
      {Array.from({ length: 6 }, (_, i) => (
        <NumberTile key={i} loading value="" label="" sentence="" icon={CheckCircle2} />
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

/** Data health for HR and admins (insights dashboard 10). */
export function DataHealthScreen() {
  return (
    <InsightsPageFrame title="Data health" description="Can I trust the numbers on the other pages?">
      <AvailabilityGate allowed={(a) => a.dashboards.dataHealth === true && a.audience === 'COMPANY'}>
        <DataHealthView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function DataHealthView() {
  const query = useQuery({ queryKey: dataHealthKey, queryFn: getDataHealth });
  const generatedAt = query.data?.generatedAt;
  return (
    <>
      <InsightsToolbar
        notes={
          <>
            <AsOf time={generatedAt ? formatCompanyDate(new Date(generatedAt), 'HH:mm') : null} />
            <AudienceNote audience={query.data?.audience} />
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <DataHealthBody data={data} />}</InsightsQueryView>
    </>
  );
}

const missingBadge = <Badge label="Missing" tone="danger" />;
const fine = <span className="text-[var(--text-tertiary)]">·</span>;

function managerCell(row: MissingPerson): ReactNode {
  if (row.missing.includes('REPORTING_LINE')) return missingBadge;
  if (row.missing.includes('MANAGER_NOT_FOUND')) return <Badge label="Manager not found" tone="warning" />;
  return fine;
}

function DataHealthBody({ data }: { data: DataHealthData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const daysSentence = data?.daysToCheckNote ? data.daysToCheckNote : W.daysToCheck.sentence;

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.peopleMissing)} {...W.peopleMissing} icon={UserX} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.daysToCheck)} {...W.daysToCheck} sentence={daysSentence} icon={Hourglass} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.requestsWaiting)} {...W.requestsWaiting} icon={AlertTriangle} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.uploadErrors)} {...W.uploadErrors} icon={FileWarning} tone="danger" />
        <NumberTile loading={!ready} value={formatOf(n?.monthsOpen)} {...W.monthsOpen} icon={CalendarCheck} tone="accent" />
        <NumberTile loading={!ready} value={formatNumber(n?.setupProblems)} {...W.setupProblems} icon={Wrench} tone="danger" />
      </TileRow>

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard n={1} title="What should we fix first?" subtitle="Problems with the most items first" ready={ready} emptyText="Nothing to fix right now">
            {() =>
              data && data.fixFirst.length > 0 ? (
                <PersonList
                  rows={data.fixFirst}
                  rowKey={(row) => row.key}
                  emptyText="Nothing to fix right now"
                  columns={[
                    { key: 'problem', header: 'Problem', render: (row) => row.problem },
                    { key: 'count', header: 'How many', align: 'right', render: (row) => formatNumber(row.count) },
                    { key: 'fixer', header: 'Who fixes it', render: (row) => FIXER_LABEL[row.fixer] },
                    { key: 'pages', header: 'Which pages it affects', render: (row) => row.pages.join(', ') },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={2} title="How long have things been waiting?" subtitle="Open requests, alerts and setup problems, by age" ready={ready}>
            {() => {
              if (!data) return null;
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
                      <b className="tabular-nums text-apex-text">{formatNumber(data.waiting.undated)}</b> more {data.waiting.undated === 1 ? 'has' : 'have'} no date to count from.
                    </p>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard n={3} title="Who is missing what?" subtitle="People still working here, and people with sign-in off and no end date, A to Z" ready={ready} emptyText="Nobody is missing anything">
            {() =>
              data && data.people.length > 0 ? (
                <PersonList
                  rows={data.people}
                  rowKey={(row) => row.userId}
                  searchText={(row) => `${row.name} ${row.department.name ?? ''}`}
                  columns={[
                    { key: 'name', header: 'Person', render: (row) => row.name },
                    { key: 'dept', header: 'Department', render: (row) => (row.missing.includes('DEPARTMENT') ? missingBadge : row.department.name ?? DASH) },
                    { key: 'joining', header: 'Joining date', render: (row) => (row.missing.includes('JOINING_DATE') ? missingBadge : fine) },
                    { key: 'manager', header: 'Manager', render: managerCell },
                    { key: 'shift', header: 'Shift', render: (row) => (row.missing.includes('SHIFT') ? missingBadge : fine) },
                    { key: 'setup', header: 'Attendance setup', render: (row) => (row.missing.includes('ATTENDANCE_SETUP') ? missingBadge : fine) },
                    {
                      key: 'signIn',
                      header: 'End date',
                      render: (row) => (row.missing.includes('SIGN_IN_OFF_NO_END') ? <Badge label={MISSING_LABEL.SIGN_IN_OFF_NO_END} tone="warning" /> : fine),
                    },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={4} title="Are we fixing faster than new problems come?" subtitle="Open problems at the end of each week" ready={ready}>
            {() =>
              data ? (
                <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 text-center">
                  <p className="text-sm font-semibold text-apex-text">Not tracked yet</p>
                  <p className="max-w-[320px] text-xs text-apex-muted">
                    When a fixed problem comes back, the system clears its old fix date, so past weeks cannot be counted correctly.
                  </p>
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard
            n={5}
            title="Which months are final?"
            subtitle={data ? `Closed months never change. ${formatYearSpan(data.fy)}` : 'Closed months never change'}
            ready={ready}
          >
            {() =>
              data && data.months.length > 0 ? (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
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

        <GridCell span="half">
          <InsightsCard n={6} title="Did the last uploads work?" subtitle="Attendance and asset files, newest first" ready={ready} emptyText="No files uploaded yet">
            {() =>
              data && data.uploads.length > 0 ? (
                <PersonList
                  rows={data.uploads}
                  rowKey={(row) => `${row.kind}-${row.id}`}
                  columns={[
                    { key: 'when', header: 'When', render: (row) => formatDate(formatCompanyDate(new Date(row.at), 'yyyy-MM-dd')) },
                    { key: 'kind', header: 'File', render: (row) => (row.kind === 'ATTENDANCE' ? 'Attendance' : 'Assets') },
                    { key: 'ok', header: 'Rows ok', align: 'right', render: (row) => formatNumber(row.rowsOk) },
                    { key: 'errors', header: 'Rows with errors', align: 'right', render: (row) => formatNumber(row.rowsWithErrors) },
                    { key: 'state', header: 'Status', render: (row) => <Badge {...UPLOAD_STATE[row.state]} /> },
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
