// Same React pinning as team-page.test.tsx. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { act, fireEvent, render, screen } from '@testing-library/react';
import { FixturePage } from '../fixtures';
import { TeamToday } from '../team/team-today';
import { TEAM_DESIGN_FIXTURE as FX } from '../team/team-design-fixture';
import { personFromUrl, ticketsParams } from '../tickets/tickets-query';
import type { TeamTodayData } from '../team/team-types';

// Owner, 15 Dec: Team "Open work" opens Tickets filtered to that one person.
const data = FX.data as TeamTodayData;

describe('Team "Open work" opens Tickets for that one person', () => {
  it('each row links to Tickets · Work by person with its own person id', () => {
    render(<TeamToday data={data} snapshotAt="2026-12-15T05:00:00.000Z" peopleInScope={data.rows.length} canOpenWork />);
    const links = screen.getAllByRole('link', { name: /Open work/ });
    expect(links).toHaveLength(data.rows.length);
    links.forEach((a, i) => expect(a.getAttribute('href')).toBe(`/analytics/work/tickets?person=${encodeURIComponent(data.rows[i].userId)}#people`));
  });

  it('Tickets reads ?person= (a user id only) and sends it as personId', () => {
    expect(personFromUrl('?person=cmabc123_x-y')).toBe('cmabc123_x-y');
    expect(personFromUrl('?person=a%22%3E%3Cscript%3E')).toBe('');
    expect(personFromUrl('')).toBe('');
    expect(ticketsParams({ personId: 'cmabc123' })).toEqual({ personId: 'cmabc123' });
  });

  it('Tickets shows "Showing one person" for ?person=, and the × shows everyone again', () => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} };
    window.history.replaceState(null, '', '/dev/wp-fixture/tickets?person=p-1#people');
    render(<FixturePage tab="tickets" />);
    expect(screen.getByRole('status')).toHaveTextContent('Showing one person');
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Show everyone again' }));
    });
    expect(screen.queryByText(/Showing one person/)).toBeNull();
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('#people');
  });
});
