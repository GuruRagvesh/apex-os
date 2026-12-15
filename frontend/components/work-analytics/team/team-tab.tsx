'use client';

// Analytics -> Team (docs/design/team/team.html). Two views, Today and Approvals
// (owner, 15 Dec: no Weekly overview; it repeats Tickets, Workday and HR
// Management -> Attendance). One search box in the header narrows both tables by
// person name, in the browser, together with the tiles. Today is read from
// GET /team-analytics/today, Approvals and the two "Waiting for me" cards from
// GET /team-analytics/approvals; every number is worked out on the server by
// the service that owns it. The KPI cards sit in the green header, as on
// Tickets and Workday. The view follows the address hash (#approvals), as in the design.
import { useState, useSyncExternalStore } from 'react';
import { IconSearch } from '@/components/hr-management/people/people-ui';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { httpStatus } from '@/components/hr-management/http-error';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { useHrAccess } from '@/components/hr-management/use-hr-access';
import { TipProvider } from '@/components/hr-management/people/people-ui';
import { WpHero } from '../work-shell';
import { noDataNote } from '../no-data-note';
import { useWorkAccess } from '../use-work-access';
import { workApi, workKeys, type TeamApprovalsView, type TeamTodayView } from '../work-api';
import { TeamApprovals } from './team-approvals';
import { TeamKpis } from './team-kpis';
import { TeamToday } from './team-today';
import { tm } from './team-ui';

const ICON_TODAY = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" /></svg>
);
const ICON_TICK = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>;

const VIEW_CARDS = [
  { key: 'today', title: 'Today', text: 'Who is in and what needs you', icon: ICON_TODAY },
  { key: 'approvals', title: 'Approvals', text: 'What is waiting for your decision', icon: ICON_TICK },
] as const;
type ViewKey = 'today' | 'approvals';

/** DEV ONLY (the fixture route): the responses and the HR access to render instead of calling the server. */
export interface TeamFixture {
  today: TeamTodayView;
  approvals: TeamApprovalsView;
  hrAccess: HrAccess;
  /** Show the page as an admin sees it (the department line). */
  admin?: boolean;
}

/** Admins and Super Admins: the only viewers the top-bar department picker narrows (view-scope.ts). Same rule as DefaultDepartment's useIsAdmin. */
function useIsAdmin(): boolean {
  const { user } = useAuthStore();
  const role = (user?.role as { name?: string } | undefined)?.name ?? (user?.role as unknown as string) ?? '';
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

const viewFromHash = (): ViewKey => (typeof window !== 'undefined' && window.location.hash.slice(1) === 'approvals' ? 'approvals' : 'today');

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
export function TeamTab(props: { fixture?: TeamFixture } = {}) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  return inBrowser ? <TeamTabView {...props} /> : <Note text="Loading…" />;
}

function TeamTabView({ fixture }: { fixture?: TeamFixture }) {
  const access = useWorkAccess();
  const hr = useHrAccess();
  const [view, setView] = useState<ViewKey>(viewFromHash);
  const [q, setQ] = useState('');
  const signedInAdmin = useIsAdmin();
  const isAdmin = fixture ? fixture.admin === true : signedInAdmin;
  const open = (v: ViewKey) => {
    setView(v);
    try {
      window.history.replaceState(null, '', `#${v}`);
    } catch {
      /* the view still changes */
    }
  };
  const approvalsQuery = useQuery({
    queryKey: workKeys.teamView('approvals'),
    queryFn: () => workApi.getTeamApprovals(),
    enabled: !fixture,
    retry: false,
    staleTime: 60_000,
    refetchInterval: 60_000,
    meta: { persist: false },
  });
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
  const res = fixture?.today ?? query.data;
  const apRes = fixture?.approvals ?? approvalsQuery.data;
  const approvals = apRes?.state === 'ready' ? apRes.data : undefined;
  const hrAccess = fixture ? fixture.hrAccess : hr.data;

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
        {isAdmin && <div className={tm('dpl')}>Department: use the picker in the top bar.</div>}
        <div className={tm('fr')}>
          <div className={tm('search')}>
            <IconSearch />
            <input type="search" placeholder="Search person" aria-label="Search by person" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <TeamKpis kpis={data?.kpis} scope={res?.scope.kind} attendanceOn={data?.attendanceOn ?? true} approvals={approvals} />
      </WpHero>

      <div className={tm('calm')} aria-busy={view === 'today' ? query.isFetching : approvalsQuery.isFetching}>
        <nav className={tm('vsw', 'v2')} aria-label="Team views">
          {VIEW_CARDS.map((v) => (
            <button
              key={v.key}
              type="button"
              data-v={v.key}
              className={tm(v.key === view && 'on')}
              aria-pressed={v.key === view}
              onClick={() => open(v.key)}
            >
              <i>{v.icon}</i>
              <span><b>{v.title}</b><small>{v.text}</small></span>
            </button>
          ))}
        </nav>

        {view === 'today' &&
          (data && res ? (
            <TeamToday data={data} snapshotAt={res.snapshotAt} timeZone={res.timeZone} peopleInScope={res.scope.peopleInScope} canOpenWork={canOpenWork} q={q} />
          ) : (
            <Note text={noDataNote('Team', query)} />
          ))}
        {view === 'approvals' &&
          (approvals ? <TeamApprovals data={approvals} hrAccess={hrAccess} q={q} /> : <Note text={noDataNote('Approvals', approvalsQuery)} />)}

        <div className={tm('foot')}>
          Team counts nothing itself: attendance and leave come from HR Management → Attendance, workday state from Workday, tickets and reviews from Tickets. A manager sees only the people below them; an admin sees the company or the department picked in the top bar. A manager with no team sees “No team is assigned to you”. Attendance today shows the stored attendance status; the late rule is the attendance policy’s. Every number on this page is live for today. Waiting for me and Approvals show what you can decide now, as the screen where you decide it lists it. Approving, rejecting and reassigning stay in the linked screens.
        </div>
      </div>
    </TipProvider>
  );
}
