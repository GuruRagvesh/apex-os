'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NotAvailable } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { BarRows, CountLines } from '../bar-rows';
import { PersonList } from '../person-list';
import { AudienceNote, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, TileRow, VisualGrid } from '../insights-page';
import { formatDate, formatDays, formatNumber } from '../format';
import { TONE } from '../tokens';
import { getProjectsOverview, projectsOverviewKey } from './projects-api';
import type { ProjectRef, ProjectsData } from './projects-types';
import { PROJECT_CARDS as C, PROJECT_WORDS as W, ROLE_LABELS, TEAM_VIEW_NOTE } from './projects-words';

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

/** Projects overview for team leads, managers, HR and admins (insights dashboard 05). */
export function ProjectsInsightsScreen() {
  return (
    <InsightsPageFrame title="Projects">
      <AvailabilityGate allowed={(a) => a.dashboards.projects === true && a.audience !== 'SELF'}>
        <ProjectsView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function ProjectsView() {
  const query = useQuery({ queryKey: projectsOverviewKey(), queryFn: getProjectsOverview });
  const generatedAt = query.data?.generatedAt;
  const audience = query.data?.audience;
  return (
    <>
      <InsightsToolbar
        notes={
          <>
            <AsOf time={generatedAt ? formatCompanyDate(new Date(generatedAt), 'HH:mm') : null} />
            {audience?.kind === 'TEAM' ? (
              <span className="inline-flex h-9 items-center rounded-control border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 text-sm font-semibold text-apex-muted">
                {TEAM_VIEW_NOTE}
              </span>
            ) : (
              <AudienceNote audience={audience} />
            )}
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <ProjectsBody data={data} />}</InsightsQueryView>
    </>
  );
}

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;

function ProjectLink({ project }: { project: ProjectRef }) {
  return (
    <Link href={`/projects/${project.id}`} className="font-semibold text-[var(--accent-text)] hover:underline">
      {project.name}
    </Link>
  );
}

function StateWord({ behind }: { behind: boolean }) {
  const tone = TONE[behind ? 'danger' : 'success'];
  return (
    <span className="inline-flex h-6 items-center rounded-full px-2 text-xs font-semibold" style={{ background: tone.bg, color: tone.text }}>
      {behind ? 'Delayed' : 'On track'}
    </span>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-apex-muted">{children}</p>;
}

function ProjectsBody({ data }: { data: ProjectsData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.running)} {...W.running} tone="neutral" />
        <NumberTile loading={!ready} value={formatNumber(n?.onTrack)} {...W.onTrack} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.behind)} {...W.behind} tone="danger" />
        <NumberTile loading={!ready} value={formatNumber(n?.endThisMonth)} {...W.endThisMonth} tone="neutral" />
        <NumberTile loading={!ready} value={formatNumber(n?.openTickets)} {...W.openTickets} tone="neutral" />
        <NumberTile loading={!ready} value={formatNumber(n?.finishedThisYear)} {...W.finishedThisYear} tone="success" />
      </TileRow>
      {data && n?.finishedThisYear == null && <Note>Completed shows “—”: {data.finishedThisYearReason}</Note>}

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard {...C.progress} ready={ready} emptyText="No projects are active">
            {() => {
              if (!data || data.progress.length === 0) return null;
              return (
                <div className="flex flex-col gap-3">
                  <PersonList
                    rows={data.progress}
                    rowKey={(row) => row.id}
                    searchLabel="Find a project"
                    searchText={(row) => `${row.name} ${row.code}`}
                    emptyText="No project matches"
                    columns={[
                      { key: 'name', header: 'Project', render: (row) => <ProjectLink project={row} /> },
                      {
                        key: 'bar',
                        header: '',
                        render: (row) => (
                          <span className="block h-3 w-full min-w-[80px] overflow-hidden rounded-full bg-[var(--bg-tertiary)]" aria-hidden="true">
                            <span
                              className="block h-full w-full origin-left rounded-full"
                              style={{ transform: `scaleX(${row.of ? row.done / row.of : 0})`, background: TONE.success.fill }}
                            />
                          </span>
                        ),
                      },
                      {
                        key: 'done',
                        header: 'Completed',
                        align: 'right',
                        render: (row) => <span className="tabular-nums">{row.of ? `${formatNumber(row.done)} of ${formatNumber(row.of)}` : 'No tickets yet'}</span>,
                      },
                    ]}
                  />
                  {data.ticketsLeftOut > 0 && (
                    <Note>
                      {plural(data.ticketsLeftOut, 'ticket is', 'tickets are')} not counted: still waiting for approval, refused, or closed without being done.
                    </Note>
                  )}
                  {(data.notRunning.onHold > 0 || data.notRunning.notStartedYet > 0) && (
                    <Note>
                      Not shown: {plural(data.notRunning.onHold, 'project', 'projects')} on hold and {plural(data.notRunning.notStartedYet, 'project', 'projects')} not started yet.
                    </Note>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.dueSoon} ready={ready} emptyText="No active project ends in the next 30 days">
            {() => {
              if (!data || data.dueSoon.rows.length === 0) return null;
              const d = data.dueSoon;
              const groups = [
                { key: 'week', title: 'Due this week', rows: d.rows.filter((r) => r.endDate <= d.weekTo) },
                { key: 'next', title: 'Due next week', rows: d.rows.filter((r) => r.endDate > d.weekTo && r.endDate <= d.nextWeekTo) },
                { key: 'later', title: 'Due later', rows: d.rows.filter((r) => r.endDate > d.nextWeekTo) },
              ];
              return (
                <div className="flex flex-col gap-4">
                  {groups.map((g) => (
                    <section key={g.key} className="flex flex-col gap-1">
                      <h3 className="flex items-center justify-between text-xs font-semibold text-apex-muted">
                        <span>{g.title}</span>
                        <b className="tabular-nums text-apex-text">{formatNumber(g.rows.length)}</b>
                      </h3>
                      {g.rows.length === 0 ? (
                        <p className="text-sm text-apex-muted">None</p>
                      ) : (
                        <ul className="flex flex-col">
                          {g.rows.map((r) => (
                            <li key={r.id} className="flex min-h-[36px] items-center justify-between gap-2 border-t border-[var(--border-subtle)] text-sm">
                              <span className="min-w-0 truncate">
                                <ProjectLink project={r} />
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                <span className="tabular-nums text-apex-muted">{formatDate(r.endDate)}</span>
                                {r.behind && <StateWord behind />}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  ))}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.stage} ready={ready} emptyText="No projects are active">
            {() =>
              data && data.stages.length > 0 ? (
                <PersonList
                  rows={data.stages}
                  rowKey={(row) => row.id}
                  searchLabel="Find a project"
                  searchText={(row) => `${row.name} ${row.code} ${row.department.name ?? ''} ${row.stage?.name ?? ''}`}
                  emptyText="No project matches"
                  columns={[
                    { key: 'name', header: 'Project', render: (row) => <ProjectLink project={row} /> },
                    { key: 'dept', header: 'Department', render: (row) => row.department.name ?? 'No department' },
                    {
                      key: 'stage',
                      header: 'Stage',
                      render: (row) =>
                        row.steps === 0 ? (
                          <span className="text-apex-muted">No stages set</span>
                        ) : row.stage ? (
                          `${row.stage.name} (${formatNumber(row.stepsDone)} of ${formatNumber(row.steps)} done)`
                        ) : (
                          <span className="text-apex-muted">No stage in progress ({formatNumber(row.stepsDone)} of {formatNumber(row.steps)} done)</span>
                        ),
                    },
                    { key: 'stageEnd', header: 'Stage ends', render: (row) => <span className="tabular-nums">{formatDate(row.stage?.endDate)}</span> },
                    { key: 'end', header: 'Project ends', render: (row) => <span className="tabular-nums">{row.endDate ? formatDate(row.endDate) : 'No end date'}</span> },
                    { key: 'state', header: 'Status', render: (row) => <StateWord behind={row.behind} /> },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard {...C.overdue} ready={ready} emptyText="No active project has overdue work">
            {() => {
              if (!data || data.overdueWork.length === 0) return null;
              const max = Math.max(1, ...data.overdueWork.map((p) => p.overdue));
              return (
                <BarRows
                  labelWidth={160}
                  rows={data.overdueWork.map((p) => ({
                    key: p.id,
                    label: <ProjectLink project={p} />,
                    value: p.overdue,
                    max,
                    valueText: `${formatNumber(p.overdue)} of ${formatNumber(p.open)} open`,
                    tone: 'danger',
                  }))}
                />
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="half">
          <InsightsCard {...C.planned} ready={ready} emptyText="No projects are active">
            {() => {
              if (!data) return null;
              const l = data.late;
              const running = l.pastEnd.length + l.notPast + l.noEndDate;
              if (running === 0 && l.finished === 0) return null;
              return (
                <div className="flex flex-col gap-3">
                  <CountLines
                    lines={[
                      { key: 'past', label: 'Past their planned end', value: formatNumber(l.pastEnd.length) },
                      { key: 'within', label: 'Still within their planned end', value: formatNumber(l.notPast) },
                      { key: 'none', label: 'No planned end date', value: formatNumber(l.noEndDate) },
                    ]}
                  />
                  {l.pastEnd.length > 0 && (
                    <PersonList
                      rows={l.pastEnd}
                      rowKey={(row) => row.id}
                      maxHeight={280}
                      columns={[
                        { key: 'name', header: 'Project', render: (row) => <ProjectLink project={row} /> },
                        { key: 'end', header: 'Planned end', render: (row) => <span className="tabular-nums">{formatDate(row.endDate)}</span> },
                        { key: 'past', header: 'Past by', align: 'right', render: (row) => <span className="tabular-nums">{formatDays(row.daysPast)}</span> },
                      ]}
                    />
                  )}
                  {l.finished > 0 && (
                    <Note>
                      {plural(l.finished, 'finished project is', 'finished projects are')} not compared: {l.finishedReason.charAt(0).toLowerCase() + l.finishedReason.slice(1)}
                    </Note>
                  )}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>

        <GridCell span="full">
          <InsightsCard {...C.members} ready={ready} emptyText="No projects are active">
            {() => {
              if (!data || data.members.length === 0) return null;
              return (
                <div className="flex flex-col gap-3">
                  <PersonList
                    rows={data.members}
                    rowKey={(row) => row.id}
                    searchLabel="Find a project or an employee"
                    searchText={(row) => `${row.name} ${row.code} ${row.people.map((p) => p.name).join(' ')}`}
                    emptyText="No project or employee matches"
                    columns={[
                      { key: 'name', header: 'Project', render: (row) => <ProjectLink project={row} /> },
                      {
                        key: 'people',
                        header: 'Employees',
                        render: (row) =>
                          row.people.length === 0 ? (
                            <span className="text-apex-muted">Nobody yet</span>
                          ) : (
                            row.people.map((p) => `${p.name}${ROLE_LABELS[p.role] && p.role !== 'MEMBER' ? ` (${ROLE_LABELS[p.role]})` : ''}`).join(', ')
                          ),
                      },
                      { key: 'count', header: 'Count', align: 'right', render: (row) => <span className="tabular-nums">{formatNumber(row.people.length)}</span> },
                    ]}
                  />
                  {data.membersLeftOut > 0 && <Note>{plural(data.membersLeftOut, 'member is', 'members are')} not shown: they have left the company or are system accounts.</Note>}
                </div>
              );
            }}
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}
