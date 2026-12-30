// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FixturePage } from '../fixtures';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WorkShellView } from '../work-shell';
import { TeamTab } from '../team/team-tab';
import { TeamKpis } from '../team/team-kpis';
import { TEAM_DESIGN_FIXTURE as FX } from '../team/team-design-fixture';
import { TEAM_APPROVALS_DESIGN_FIXTURE as AFX, TEAM_FIXTURE_HR_ACCESS } from '../team/team-approvals-design-fixture';
import { TeamApprovals } from '../team/team-approvals';
import { TipProvider } from '@/components/hr-management/people/people-ui';
import { approvalLink } from '../team/team-approvals-links';
import type { TeamApprovalRow, TeamApprovalsData } from '../team/team-approvals-types';
import { leaveWords } from '../team/team-ui';
import type { TeamTodayData } from '../team/team-types';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});
beforeEach(() => window.history.replaceState(null, '', '/dev/wp-fixture/team'));

const DATA = FX.data as TeamTodayData;
const AP = AFX.data as TeamApprovalsData;

describe('Team page, Today (design fixture)', () => {
  it('renders the header, the eight KPI cards, and two views: Today and Approvals (no Weekly overview)', () => {
    render(<FixturePage tab="team" />);
    expect(screen.getByRole('heading', { name: 'Team' })).toBeInTheDocument();
    for (const label of ['Team members', 'In today', 'On leave', 'Active workdays', 'Overdue work', 'Review over 2 days', 'Tickets you can decide', 'My other approvals']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByRole('button', { name: /weekly overview/i })).not.toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Team views' })).getAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('button', { name: /^approvals/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /today/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument();
    // Not an admin: no department line.
    expect(screen.queryByText('Department: use the picker in the top bar.')).not.toBeInTheDocument();
    expect(screen.getByText('QC Team · your team')).toBeInTheDocument();
    expect(screen.getByText('Team today · Mon 30 Nov')).toBeInTheDocument();
    expect(screen.queryByText(/sample/i)).not.toBeInTheDocument();
  });

  it('the team table lists everyone A to Z, and a tile shows only those people', () => {
    render(<FixturePage tab="team" />);
    const [team, work] = screen.getAllByRole('table');
    const names = within(team).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent ?? '');
    expect(names).toHaveLength(8);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^not in yet/i }));
    });
    const left = within(team).getAllByRole('row').slice(1);
    expect(left).toHaveLength(1);
    expect(within(left[0]).getByText('Checking')).toBeInTheDocument();
    expect(within(left[0]).getByText('not in yet, no leave')).toBeInTheDocument();
    // Work needing attention: oldest first, one link per ticket.
    const days = within(work).getAllByRole('row').slice(1).map((r) => Number((within(r).getAllByRole('cell')[4].textContent ?? '').match(/(\d+) days/)?.[1]));
    expect(days).toEqual([...days].sort((a, b) => b - a));
    expect(within(work).getAllByRole('link', { name: /open ticket/i })).toHaveLength(DATA.attention.length);
  });

  it('while loading every value is "—", never 0, the two "Waiting for me" cards too', () => {
    render(<TeamKpis kpis={undefined} scope={undefined} />);
    expect(screen.getAllByText('—')).toHaveLength(8);
  });

  it('attendance not worked out yet: "—" and "Attendance not recorded", never 0', () => {
    render(<TeamKpis kpis={{ ...DATA.kpis, inToday: null, onLeave: null }} scope="TEAM" />);
    expect(screen.getAllByText('Attendance not recorded')).toHaveLength(2);
  });

  it('HR Attendance switched off: says so, never 0 or "Not recorded"', () => {
    render(<TeamKpis kpis={{ ...DATA.kpis, inToday: null, onLeave: null }} scope="TEAM" attendanceOn={false} />);
    expect(screen.getAllByText('Attendance is switched off')).toHaveLength(2);
  });

  it('Next leave in the design’s words', () => {
    expect(leaveWords({ from: '2026-11-30', to: '2026-12-01' }, '2026-11-30')).toBe('On leave till Tue 1 Dec');
    expect(leaveWords({ from: '2026-12-03', to: '2026-12-04' }, '2026-11-30')).toBe('Thu 3 – Fri 4 Dec');
    expect(leaveWords({ from: '2026-12-09', to: '2026-12-09' }, '2026-11-30')).toBe('Wed 9 Dec');
    expect(leaveWords({ from: '2026-11-28', to: '2026-12-02' }, '2026-11-30')).toBe('On leave till Wed 2 Dec');
    expect(leaveWords(null, '2026-11-30')).toBe('—');
  });
});

describe('Team page, Approvals (design fixture)', () => {
  const openApprovals = () => {
    render(<FixturePage tab="team" />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^approvals/i }));
    });
  };
  const card = (label: string) => screen.getAllByText(label)[0].closest('[tabindex]') as HTMLElement;

  it('the two cards equal the tiles: ticket reviews + sign-offs, and leave + corrections + assets', async () => {
    openApprovals();
    expect(screen.getByRole('button', { name: /^approvals/i })).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.hash).toBe('#approvals');
    const tile = (name: string) => Number(within(screen.getByRole('button', { name: new RegExp(`^${name}`) })).getByText(/^\d+$/).textContent);
    const value = (label: string) => card(label).querySelector('.num')!;
    await waitFor(() => expect(value('Tickets you can decide')).toHaveTextContent(/^5$/));
    expect(tile('Reviews in your queue') + tile('Ticket sign-offs')).toBe(5);
    expect(card('Tickets you can decide')).toHaveTextContent('4 reviews · 1 sign-offs');
    await waitFor(() => expect(value('My other approvals')).toHaveTextContent(/^5$/));
    expect(tile('Leave requests') + tile('Attendance corrections') + tile('Asset requests')).toBe(5);
    expect(card('My other approvals')).toHaveTextContent('3 leave · 1 corrections · 1 asset');
    expect(tile('All')).toBe(10);
  });

  it('lists every row oldest first, read-only, each opening where it is decided; a tile shows only its kind', () => {
    openApprovals();
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(AP.rows.length);
    const waits = AP.rows.map((r) => r.waitingDays ?? -1);
    expect(waits).toEqual([...waits].sort((a, b) => b - a));
    // Read-only: no decision control anywhere on the page.
    expect(screen.queryByRole('button', { name: /approve|reject|decide/i })).not.toBeInTheDocument();
    const hrefs = within(table).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(new Set(hrefs)).toEqual(new Set(['/tickets/fx-ticket-T-4263', '/tickets/fx-ticket-T-4254', '/tickets/fx-ticket-T-4209', '/tickets/fx-ticket-T-4236', '/tickets/fx-ticket-T-4406', '/my-assets?tab=waiting', '/leave?tab=pending', '/analytics/hr/attendance#requests']));
    // Over 2 days is red; 0 is "Today".
    expect(within(rows[0]).getByText('4 days').tagName).toBe('B');
    expect(within(table).getByText('Today')).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^leave requests/i }));
    });
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(3);
    expect(within(table).getAllByText('Thu 3 – Fri 4 Dec · 2 days')).toHaveLength(2);
  });

  it('with HR Management on, the corrections tile says the Requests screen may list more; off, it says nothing', () => {
    openApprovals();
    const tile = screen.getByRole('button', { name: /^attendance corrections/i });
    act(() => {
      fireEvent.focus(tile);
    });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Counts what you can decide. The Requests screen may list more.');
    act(() => {
      fireEvent.blur(tile);
      fireEvent.focus(screen.getByRole('button', { name: /^leave requests/i }));
    });
    expect(screen.queryByText('Counts what you can decide. The Requests screen may list more.')).not.toBeInTheDocument();
  });

  it('with HR Management off, the corrections tile has no such note', () => {
    const off = { ...TEAM_FIXTURE_HR_ACCESS, retireOldPages: false };
    render(<TipProvider><TeamApprovals data={AP} hrAccess={off} /></TipProvider>);
    act(() => {
      fireEvent.focus(screen.getByRole('button', { name: /^attendance corrections/i }));
    });
    expect(screen.queryByText('Counts what you can decide. The Requests screen may list more.')).not.toBeInTheDocument();
  });

  it('a shared item says who else can decide it', () => {
    const data: TeamApprovalsData = { ...AP, rows: AP.rows.map((r) => (r.kind === 'correction' ? { ...r, shared: 'reviewers' } : r.kind === 'leave' ? { ...r, shared: 'hr' } : r)) };
    render(<TeamApprovals data={data} hrAccess={TEAM_FIXTURE_HR_ACCESS} />);
    expect(screen.getByText('Other reviewers can decide it too')).toBeInTheDocument();
    expect(screen.getAllByText('Any HR or admin can decide')).toHaveLength(3);
  });

  it('a kind whose module is off is left out: no tile, not counted, named in the footnote', () => {
    const data: TeamApprovalsData = { ...AP, counts: { ...AP.counts, correction: null }, off: ['correction'], rows: AP.rows.filter((r) => r.kind !== 'correction') };
    render(<TeamApprovals data={data} hrAccess={TEAM_FIXTURE_HR_ACCESS} />);
    expect(screen.queryByRole('button', { name: /attendance corrections/i })).not.toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /^all/i })).getByText('9')).toBeInTheDocument();
    expect(screen.getByText(/Not listed: attendance corrections \(their decision route is switched off\)/)).toBeInTheDocument();
    render(<TeamKpis kpis={DATA.kpis} scope="TEAM" approvals={data} />);
    expect(card('My other approvals')).toHaveTextContent(/3 leave · 1 asset$/);
  });

  it('no usable stored date shows "—"', () => {
    const data: TeamApprovalsData = { ...AP, rows: [{ ...AP.rows[0], waitingDays: null, since: null }] };
    render(<TeamApprovals data={data} hrAccess={TEAM_FIXTURE_HR_ACCESS} />);
    const row = within(screen.getByRole('table')).getAllByRole('row')[1];
    expect(within(row).getAllByRole('cell')[4]).toHaveTextContent(/^—$/);
  });

  it('links follow the switches: never an address that redirects', () => {
    const row = (kind: TeamApprovalRow['kind']) => AP.rows.find((r) => r.kind === kind)!;
    const off = { ...TEAM_FIXTURE_HR_ACCESS, retireOldPages: false, retireInventory: false, selfService: { myAssets: false } };
    // HR Management on: Attendance reviews redirects, so the row opens HR Management -> Attendance -> Requests.
    expect(approvalLink(row('correction'), TEAM_FIXTURE_HR_ACCESS)).toEqual({ href: '/analytics/hr/attendance#requests', label: 'HR Management → Attendance → Requests' });
    expect(approvalLink(row('correction'), off)).toEqual({ href: '/attendance/reviews', label: 'Attendance reviews' });
    expect(approvalLink(row('leave'), TEAM_FIXTURE_HR_ACCESS)).toEqual({ href: '/leave?tab=pending', label: 'Leave' });
    expect(approvalLink(row('leave'), off)).toEqual({ href: '/leave?tab=pending', label: 'Leave' });
    expect(approvalLink(row('asset'), TEAM_FIXTURE_HR_ACCESS)).toEqual({ href: '/my-assets?tab=waiting', label: 'Request to HR' });
    expect(approvalLink(row('asset'), off)).toEqual({ href: '/tickets/fx-ticket-asset', label: 'Open ticket' });
    expect(approvalLink(row('review'), off)).toEqual({ href: '/tickets/fx-ticket-T-4263', label: 'Open ticket' });
  });
});

describe('Team page, search box (design fixture)', () => {
  const search = () => screen.getByRole('searchbox', { name: 'Search by person' });
  const type = (text: string) =>
    act(() => {
      fireEvent.change(search(), { target: { value: text } });
    });
  const bodyRows = () => within(screen.getAllByRole('table')[0]).getAllByRole('row').slice(1);

  it('narrows the Today table by part of a name, any case, and keeps the tile counts', () => {
    render(<FixturePage tab="team" />);
    const all = bodyRows().length;
    const allTile = within(screen.getByRole('button', { name: /^everyone/i })).getByText(/^\d+$/).textContent;
    type('jaya');
    expect(bodyRows()).toHaveLength(1);
    expect(bodyRows()[0]).toHaveTextContent('Jaya L.');
    expect(within(screen.getByRole('button', { name: /^everyone/i })).getByText(/^\d+$/).textContent).toBe(allTile);
    type('  ');
    expect(bodyRows()).toHaveLength(all);
  });

  it('works together with the tiles, and says "No one matches" when nothing is left', () => {
    render(<FixturePage tab="team" />);
    type('Zzz');
    expect(within(screen.getAllByRole('table')[0]).getByText('No one matches')).toBeInTheDocument();
  });

  it('the same box narrows the Approvals table, with its tiles', () => {
    render(<FixturePage tab="team" />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^approvals/i }));
    });
    type('IMRAN');
    expect(bodyRows().map((r) => within(r).getAllByRole('cell')[1].textContent)).toEqual(['IQImran Q.', 'IQImran Q.']);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^reviews in your queue/i }));
    });
    expect(bodyRows()).toHaveLength(1);
    type('nobody');
    expect(screen.getByText('No one matches')).toBeInTheDocument();
    // The tiles still show the server's counts, equal to the cards.
    expect(within(screen.getByRole('button', { name: /^all/i })).getByText('10')).toBeInTheDocument();
  });

  it('an admin sees where the department is picked', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WorkShellView crumb="Analytics" title="Team" tabs={[]} current={null} label="Team views">
          <TeamTab fixture={{ today: FX, approvals: AFX, hrAccess: TEAM_FIXTURE_HR_ACCESS, admin: true }} />
        </WorkShellView>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Department: use the picker in the top bar.')).toBeInTheDocument();
  });
});
