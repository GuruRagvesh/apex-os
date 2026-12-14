// Sidebar v3 tab split (owner, 14 Dec 2026): the People, Attendance and Assets pages show only the views of
// the sidebar section they were opened from. No hash or #analytics: APEX INTELLIGENCE (analytics only);
// any other view: APEX WORKFORCE (the rest). Synthetic data only (the pages' design fixtures).
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(() => new Promise(() => undefined)), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('@apex/core-identity', () => ({ useAuthStore: () => ({ user: state.user }) }));
// The hero is a portal into the HR shell; render it in place here.
jest.mock('../hr-shell', () => ({ HrHero: ({ children }: { children: unknown }) => children }));

const state: { user: unknown } = { user: { id: 'u-1', role: { name: 'ADMIN' } } };

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { AttendanceTab } from '../attendance/attendance-tab';
import { ATTENDANCE_DESIGN_FIXTURE } from '../attendance/attendance-design-fixture';
import { AssetsTab } from '../assets/assets-tab';
import { ASSETS_DESIGN_FIXTURE } from '../assets/assets-design-fixture';
import { PeopleTab } from '../people/people-tab';
import { PEOPLE_DESIGN_FIXTURE } from '../people/people-design-fixture';
import { sectionForHash, viewFor } from '../hr-view-mode';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const at = (hash: string, ui: ReactElement) => {
  window.history.replaceState(null, '', `/analytics/hr/x${hash}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};
const cards = (name: string) => within(screen.getByRole('navigation', { name })).getAllByRole('button').map((b) => b.querySelector('b')?.textContent);

describe('hr-view-mode', () => {
  it.each([['', 'intelligence'], ['#analytics', 'intelligence'], ['#daily', 'workforce'], ['#directory', 'workforce'], ['register', 'workforce']])('%s -> %s', (hash, section) => {
    expect(sectionForHash(hash)).toBe(section);
  });
  it('the People / Attendance / Assets switch keeps the section', () => {
    expect(viewFor('people', 'workforce')).toBe('directory');
    expect(viewFor('attendance', 'workforce')).toBe('daily');
    expect(viewFor('assets', 'workforce')).toBe('register');
    expect(viewFor('assets', 'intelligence')).toBe('analytics');
  });
});

describe('Attendance', () => {
  it('from APEX INTELLIGENCE: the analytics only, no view strip', () => {
    at('', <AttendanceTab fixture={ATTENDANCE_DESIGN_FIXTURE} />);
    expect(screen.queryByRole('navigation', { name: 'Attendance views' })).not.toBeInTheDocument();
  });
  it('from APEX WORKFORCE: the registers, requests and import, no analytics', () => {
    at('#daily', <AttendanceTab fixture={ATTENDANCE_DESIGN_FIXTURE} />);
    const shown = cards('Attendance views');
    expect(shown).not.toContain('Attendance analytics');
    expect(shown).toEqual(expect.arrayContaining(['Daily register', 'Requests', 'Monthly register', 'Import sheet']));
  });
  it('#import shows the daily register and settles the address on #daily', async () => {
    at('#import', <AttendanceTab fixture={ATTENDANCE_DESIGN_FIXTURE} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(window.location.hash).toBe('#daily');
    expect(screen.getByRole('navigation', { name: 'Attendance views' })).toBeInTheDocument();
  });
});

describe('Assets', () => {
  it('from APEX INTELLIGENCE: analytics and the summary only', () => {
    at('#analytics', <AssetsTab fixture={ASSETS_DESIGN_FIXTURE} />);
    expect(cards('Asset views')).toEqual(['Asset analytics', 'Asset summary']);
  });
  it('from APEX WORKFORCE: the register, requests and the actions, no analytics', () => {
    at('#register', <AssetsTab fixture={ASSETS_DESIGN_FIXTURE} />);
    expect(cards('Asset views')).toEqual(['Asset register', 'Requests and movements', 'Add asset', 'Import sheet']);
  });
});

describe('People', () => {
  it('from APEX INTELLIGENCE: the charts, not the list', () => {
    at('', <PeopleTab fixture={PEOPLE_DESIGN_FIXTURE} />);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText(/drive every card and chart/)).toBeInTheDocument();
  });
  it('from APEX WORKFORCE (#directory, Employees): the people list only', () => {
    at('#directory', <PeopleTab fixture={PEOPLE_DESIGN_FIXTURE} />);
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByText('The date picker, department and type filters drive the list.')).toBeInTheDocument();
  });
});
