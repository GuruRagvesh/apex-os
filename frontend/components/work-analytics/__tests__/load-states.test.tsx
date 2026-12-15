// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('../use-work-access', () => ({ useWorkAccess: () => ({ data: undefined }) }));
jest.mock('../work-api', () => ({
  ...jest.requireActual('../work-api'),
  workApi: { getTeamToday: jest.fn(), getTicketsView: jest.fn(), getWorkdayView: jest.fn(), getProductivityView: jest.fn() },
}));

// A page must never sit on "Loading…": it shows only while the request is in flight.
// A server that answers without data (an older backend answers state "not_built")
// says so in words; 403/404 show the "not available" screen; other errors say
// "Could not load …".
import type { ComponentType } from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { workApi } from '../work-api';
import { TeamTab } from '../team/team-tab';
import { TicketsTab } from '../tickets/tickets-tab';
import { WorkdayTab } from '../workday/workday-tab';
import { ProductivityTab } from '../productivity/productivity-tab';
import { TEAM_DESIGN_FIXTURE } from '../team/team-design-fixture';
import { TICKETS_DESIGN_FIXTURE } from '../tickets/tickets-design-fixture';
import { WORKDAY_DESIGN_FIXTURE } from '../workday/workday-design-fixture';
import { PRODUCTIVITY_DESIGN_FIXTURE } from '../productivity/productivity-design-fixture';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

const frame = (page: string, view: string) => ({
  page,
  view,
  scope: { kind: 'COMPANY', description: 'Company', peopleInScope: 3 },
  timeZone: 'Asia/Kolkata',
  snapshotAt: '2026-12-15T05:00:00.000Z',
  definitionsVersion: 'test',
  state: 'not_built',
  kpis: [],
  charts: [],
  rows: [],
});
const failWith = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

type Page = {
  name: string;
  Tab: ComponentType;
  call: jest.Mock;
  /** The server's ready answer for the view asked for. */
  ready: (view: string) => unknown;
  /** Text that only a ready page shows. */
  readyText: RegExp;
};
const PAGES: Page[] = [
  { name: 'Team', Tab: TeamTab, call: workApi.getTeamToday as jest.Mock, ready: () => TEAM_DESIGN_FIXTURE, readyText: /Team today ·/ },
  { name: 'Tickets', Tab: TicketsTab, call: workApi.getTicketsView as jest.Mock, ready: (v) => TICKETS_DESIGN_FIXTURE[v as keyof typeof TICKETS_DESIGN_FIXTURE], readyText: /Hours tracked by month/i },
  { name: 'Workday', Tab: WorkdayTab, call: workApi.getWorkdayView as jest.Mock, ready: (v) => WORKDAY_DESIGN_FIXTURE[v as keyof typeof WORKDAY_DESIGN_FIXTURE], readyText: /Recorded hours by month/i },
  { name: 'Productivity', Tab: ProductivityTab, call: workApi.getProductivityView as jest.Mock, ready: (v) => PRODUCTIVITY_DESIGN_FIXTURE[v as keyof typeof PRODUCTIVITY_DESIGN_FIXTURE], readyText: /Coverage by month/i },
];

function show(Tab: ComponentType) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Tab />
    </QueryClientProvider>,
  );
}

describe.each(PAGES)('$name page: what shows while loading and when the server cannot answer', ({ name, Tab, call, ready, readyText }) => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/analytics/work');
    call.mockReset();
  });

  it('in flight: "Loading…"', () => {
    call.mockReturnValue(new Promise(() => {}));
    show(Tab);
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0);
  });

  it('not_built (an older backend): says so in words, never "Loading…"', async () => {
    call.mockImplementation((view?: string) => Promise.resolve(frame(name.toLowerCase(), view ?? 'today')));
    show(Tab);
    expect(await screen.findByText(`${name} is not available on this server yet.`)).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('ready but without data: says so in words, never "Loading…"', async () => {
    call.mockImplementation((view?: string) => Promise.resolve({ ...frame(name.toLowerCase(), view ?? 'today'), state: 'ready' }));
    show(Tab);
    expect(await screen.findByText(`${name} is not available on this server yet.`)).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it.each([403, 404])('%i: the "not available" screen', async (status) => {
    call.mockRejectedValue(failWith(status));
    show(Tab);
    expect(await screen.findByText('This page is not available')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('500: "Could not load … Try again later."', async () => {
    call.mockRejectedValue(failWith(500));
    show(Tab);
    expect(await screen.findByText(`Could not load ${name}. Try again later.`)).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('ready: the page, with no loading or unavailable note', async () => {
    call.mockImplementation((view?: string) => Promise.resolve(ready(view ?? 'today')));
    show(Tab);
    expect((await screen.findAllByText(readyText)).length).toBeGreaterThan(0);
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    expect(screen.queryByText(/not available on this server/)).not.toBeInTheDocument();
  });
});
