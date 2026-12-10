'use client';

// DEV ONLY: the design fixtures of Work and Productivity and Team. Each tab's
// PR registers a component here that renders the real tab fed with the HTML
// design's sample data, so scripts/frontend/pixel-diff.mjs can compare the
// page with docs/design/work-productivity/*.html and docs/design/team/team.html.
// Served only by app/dev/wp-fixture, which answers 404 in production builds.
import type { ComponentType } from 'react';
import { WP_TABS } from './work-nav';
import { WorkShellView } from './work-shell';
import type { FixtureKey } from './fixture-keys';


/** Filled in by each tab's PR (PR 2 Tickets, PR 3 Workday, PR 4 Team, PR 5 Productivity). */
export const FIXTURES: Partial<Record<FixtureKey, ComponentType>> = {};

export function FixturePage({ tab }: { tab: FixtureKey }) {
  const Body = FIXTURES[tab];
  const team = tab === 'team';
  const tabs = team ? [] : WP_TABS.map((t) => ({ ...t, href: `/dev/wp-fixture/${t.key}` }));
  return (
    <WorkShellView
      crumb={team ? 'Analytics' : 'Work and Productivity'}
      title={team ? 'Team' : WP_TABS.find((t) => t.key === tab)?.label ?? ''}
      tabs={tabs}
      current={team ? null : tab}
      label={team ? 'Team views' : 'Work and Productivity tabs'}
    >
      {Body ? <Body /> : <p style={{ padding: 16 }}>No fixture yet for this tab.</p>}
    </WorkShellView>
  );
}
