'use client';

// Analytics -> Team (docs/design/team/team.html). Today only for now: Weekly
// overview and Approvals are shown disabled with "Coming soon". Today is read
// from GET /team-analytics/today; every number is worked out on the server by
// the service that owns it (HR Management -> Attendance, Workday, Tickets).
// The KPI cards sit in the green header, as on Tickets and Workday.
import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { httpStatus } from '@/components/hr-management/http-error';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { TipProvider } from '@/components/hr-management/people/people-ui';
import { WpHero } from '../work-shell';
import { noDataNote } from '../no-data-note';
import { useWorkAccess } from '../use-work-access';
import { workApi, workKeys, type TeamTodayView } from '../work-api';
import { TeamKpis } from './team-kpis';
import { TeamToday } from './team-today';
import { tm } from './team-ui';

const ICON_TODAY = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" /></svg>
);
const ICON_WEEK = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
);
const ICON_TICK = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>;

const VIEW_CARDS = [
  { key: 'today', title: 'Today', text: 'Who is in and what needs you', icon: ICON_TODAY, ready: true },
  { key: 'week', title: 'Weekly overview', text: 'Coming soon', icon: ICON_WEEK, ready: false },
  { key: 'approvals', title: 'Approvals', text: 'Coming soon', icon: ICON_TICK, ready: false },
];

function Note({ text }: { text: string }) {
  return <section className={tm('card', 'mt')}><p className={tm('sub')} style={{ padding: '16px 0 0' }}>{text}</p></section>;
}

const noSubscribe = () => () => {};

/**
 * Rendered only in the browser, as Tickets and Workday are (the shared tooltip
 * adds its element only where `document` exists). Until then the green header
 * (from the shell) and a loading note show, never an empty area.
 *
 * `fixture` (dev only): render this response instead of calling the server, to compare the page with the design.
 */
export function TeamTab(props: { fixture?: TeamTodayView } = {}) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  return inBrowser ? <TeamTabView {...props} /> : <Note text="Loading…" />;
}

function TeamTabView({ fixture }: { fixture?: TeamTodayView }) {
  const access = useWorkAccess();
  const query = useQuery({
    queryKey: workKeys.teamView('today'),
    queryFn: () => workApi.getTeamToday(),
    enabled: !fixture,
    retry: false,
    staleTime: 60_000,
    refetchInterval: 60_000,
    // Person-level data: never kept in the browser's saved cache.
    meta: { persist: false },
  });
  const res = fixture ?? query.data;

  if (query.isError && !res) {
    const status = httpStatus(query.error);
    if (status === 403 || status === 404) return <HrNotAvailable />;
    return <Note text="Could not load Team. Try again later." />;
  }
  const data = res?.state === 'ready' ? res.data : undefined;
  const canOpenWork = fixture ? true : access.data?.workProductivity.tabs.tickets === true;

  return (
    <TipProvider>
      <WpHero>
        <TeamKpis kpis={data?.kpis} scope={res?.scope.kind} attendanceOn={data?.attendanceOn ?? true} />
      </WpHero>

      <div className={tm('calm')} aria-busy={query.isFetching}>
        <nav className={tm('vsw', 'v3')} aria-label="Team views">
          {VIEW_CARDS.map((v) => (
            <button
              key={v.key}
              type="button"
              data-v={v.key}
              className={tm(v.ready && 'on', !v.ready && 'soon')}
              aria-pressed={v.ready}
              disabled={!v.ready}
              title={v.ready ? undefined : 'Coming soon'}
            >
              <i>{v.icon}</i>
              <span><b>{v.title}</b><small>{v.text}</small></span>
            </button>
          ))}
        </nav>

        {data && res ? (
          <TeamToday data={data} snapshotAt={res.snapshotAt} timeZone={res.timeZone} peopleInScope={res.scope.peopleInScope} canOpenWork={canOpenWork} />
        ) : (
          <Note text={noDataNote('Team', query)} />
        )}

        <div className={tm('foot')}>
          Team counts nothing itself: attendance and leave come from HR Management → Attendance, workday state from Workday, tickets and reviews from Tickets. A manager sees only the people below them; an admin sees the company or the department picked in the top bar. A manager with no team sees “No team is assigned to you”. Attendance today shows the stored attendance status; the late rule is the attendance policy’s. Every number on this page is live for today. Approving, rejecting and reassigning stay in the linked screens.
        </div>
      </div>
    </TipProvider>
  );
}
