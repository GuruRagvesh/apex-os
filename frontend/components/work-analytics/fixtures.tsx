'use client';

// DEV ONLY: the design fixtures of Work and Productivity and Team. Each tab's
// PR registers a component here that renders the real tab fed with made-up
// data shaped like the API, so scripts/frontend/pixel-diff.mjs can compare the
// page with docs/design/work-productivity/*.html and docs/design/team/team.html.
// Served only by app/dev/wp-fixture, which answers 404 in production builds.
// The page sits in the same frame as the design file (an empty sidebar column
// and the same <main> padding), so the content areas compare pixel for pixel.
import { useState, type ComponentType } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WP_TABS } from './work-nav';
import { WorkShellView } from './work-shell';
import type { FixtureKey } from './fixture-keys';
import { TicketsTab } from './tickets/tickets-tab';
import { TICKETS_DESIGN_FIXTURE } from './tickets/tickets-design-fixture';
import { WorkdayTab } from './workday/workday-tab';
import { WORKDAY_DESIGN_FIXTURE } from './workday/workday-design-fixture';
import { TeamTab } from './team/team-tab';
import { TEAM_DESIGN_FIXTURE } from './team/team-design-fixture';
import { TEAM_APPROVALS_DESIGN_FIXTURE, TEAM_FIXTURE_HR_ACCESS } from './team/team-approvals-design-fixture';
import { ProductivityTab } from './productivity/productivity-tab';
import { PRODUCTIVITY_DESIGN_FIXTURE } from './productivity/productivity-design-fixture';

/** Filled in by each tab's PR (PR 2 Tickets, PR 3 Workday, PR 4 Team, PR 5 Productivity). */
export const FIXTURES: Partial<Record<FixtureKey, ComponentType>> = {
  tickets: () => <TicketsTab fixture={TICKETS_DESIGN_FIXTURE} />,
  workday: () => <WorkdayTab fixture={WORKDAY_DESIGN_FIXTURE} />,
  team: () => <TeamTab fixture={{ today: TEAM_DESIGN_FIXTURE, approvals: TEAM_APPROVALS_DESIGN_FIXTURE, hrAccess: TEAM_FIXTURE_HR_ACCESS }} />,
  productivity: () => <ProductivityTab fixture={PRODUCTIVITY_DESIGN_FIXTURE} />,
};

const FRAME = `
.fx-app{display:grid;grid-template-columns:216px 1fr;min-height:100vh;background:#f6f7f3}
.fx-main{padding:16px 22px 40px;min-width:0}
@media (min-width:1600px){.fx-main{max-width:1560px}}
@media (max-width:1024px){.fx-app{grid-template-columns:64px 1fr}}
@media (max-width:720px){.fx-app{grid-template-columns:1fr}.fx-side{display:none}.fx-main{padding:10px 10px 30px}}
`;

export function FixturePage({ tab }: { tab: FixtureKey }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const Body = FIXTURES[tab];
  const team = tab === 'team';
  // ?hide=<css selector> hides elements for the pixel-diff's --page-hide (an approved difference the design draws otherwise).
  const [hide] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('hide') ?? ''));
  const tabs = team ? [] : WP_TABS.map((t) => ({ ...t, href: `/dev/wp-fixture/${t.key}` }));
  return (
    <QueryClientProvider client={client}>
      <div className="fx-app">
        <style>{FRAME + (hide ? `${hide}{display:none!important}` : '')}</style>
        <div className="fx-side" aria-hidden="true" />
        <main className="fx-main">
          <WorkShellView
            crumb={team ? 'Analytics' : 'Work and Productivity'}
            title={team ? 'Team' : WP_TABS.find((t) => t.key === tab)?.label ?? ''}
            tabs={tabs}
            current={team ? null : tab}
            label={team ? 'Team views' : 'Work and Productivity tabs'}
          >
            {Body ? <Body /> : <p style={{ padding: 16 }}>No fixture yet for this tab.</p>}
          </WorkShellView>
        </main>
      </div>
    </QueryClientProvider>
  );
}
