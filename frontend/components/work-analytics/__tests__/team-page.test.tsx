// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FixturePage } from '../fixtures';
import { TeamKpis } from '../team/team-kpis';
import { TEAM_DESIGN_FIXTURE as FX } from '../team/team-design-fixture';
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

describe('Team page, Today (design fixture)', () => {
  it('renders the header, the eight KPI cards, and Weekly overview and Approvals disabled with "Coming soon"', () => {
    render(<FixturePage tab="team" />);
    expect(screen.getByRole('heading', { name: 'Team' })).toBeInTheDocument();
    for (const label of ['Team members', 'In today', 'On leave', 'Active workdays', 'Overdue work', 'Review over 2 days', 'My ticket decisions', 'My other approvals']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole('button', { name: /weekly overview/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /approvals/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /today/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Coming soon')).toHaveLength(4);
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

  it('while loading every value is "—", never 0; "Waiting for me" stays "—"', () => {
    render(<TeamKpis kpis={undefined} scope={undefined} />);
    expect(screen.getAllByText('—')).toHaveLength(8);
  });

  it('attendance not worked out yet: "—" and "Not recorded yet today", never 0', () => {
    render(<TeamKpis kpis={{ ...DATA.kpis, inToday: null, onLeave: null }} scope="TEAM" />);
    expect(screen.getAllByText('Not recorded yet today')).toHaveLength(2);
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
