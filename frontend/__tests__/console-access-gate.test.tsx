/**
 * The attendance console's access check. On staging (25 Nov 2026) every failed
 * request (a 502 while the backend restarted) showed "No team to show" with no
 * retry. A failed check must show an error with Retry; "No team to show" only
 * when the server really answers that the reader has no team.
 */
// Two React copies in the repository: point the code under test at the root one (see notification-bell.test.tsx).
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('../components/attendance/console-api', () => ({ getConsoleAccess: jest.fn() }));

import { ConsoleAccessGate, CONSOLE_ACCESS_RETRY } from '../components/attendance/ConsoleAccessGate';
import { getConsoleAccess } from '../components/attendance/console-api';

const access = getConsoleAccess as jest.Mock;

function renderGate() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ConsoleAccessGate noTeam={<p>No team to show</p>}>{(a) => <p>Console for {a.isHr ? 'HR' : 'team'}</p>}</ConsoleAccessGate>
    </QueryClientProvider>,
  );
}

beforeEach(() => access.mockReset());

describe('attendance console access gate', () => {
  it('retries a failed check before giving up', () => {
    expect(CONSOLE_ACCESS_RETRY.retry).toBe(2);
  });

  it('a failed check shows an error with Retry, never "No team to show"; Retry loads the console', async () => {
    access.mockRejectedValue(Object.assign(new Error('Bad Gateway'), { status: 502 }));
    renderGate();
    await screen.findByText('Access could not be checked', undefined, { timeout: 15000 });
    expect(screen.queryByText('No team to show')).toBeNull();
    expect(access).toHaveBeenCalledTimes(1 + CONSOLE_ACCESS_RETRY.retry);

    access.mockResolvedValue({ isHr: true, hasTeam: true });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('Console for HR');
    expect(screen.queryByText('Access could not be checked')).toBeNull();
  }, 30000);

  it('shows "No team to show" only when the server answers that there is no team', async () => {
    access.mockResolvedValue({ isHr: false, hasTeam: false });
    renderGate();
    await screen.findByText('No team to show');
    expect(screen.queryByText('Access could not be checked')).toBeNull();
  });

  it('shows the console when the reader has a team', async () => {
    access.mockResolvedValue({ isHr: false, hasTeam: true });
    renderGate();
    await screen.findByText('Console for team');
  });

  it('Analytics and Team Attendance both use the gate (no retry:false access check left)', () => {
    const root = join(__dirname, '..', 'components', 'attendance');
    for (const file of ['analytics/AttendanceAnalytics.tsx', 'AttendanceConsole.tsx', 'ImportWorkspace.tsx']) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toMatch(/queryKey:\s*\['console-access'\][\s\S]{0,120}retry:\s*false/);
    }
    expect(readFileSync(join(root, 'analytics/AttendanceAnalytics.tsx'), 'utf8')).toContain('<ConsoleAccessGate');
    expect(readFileSync(join(root, 'AttendanceConsole.tsx'), 'utf8')).toContain('<ConsoleAccessGate');
  });
});

describe('Home', () => {
  it('no longer fetches /home/summary, which it never showed, nor its error banner', () => {
    const screenFile = readFileSync(
      join(__dirname, '..', '..', 'platforms', 'intelligence', 'dashboard', 'overview', 'frontend', 'screens', 'DashboardScreen.tsx'),
      'utf8',
    );
    expect(screenFile).not.toContain('getHomeSummary');
    expect(screenFile).not.toContain("'home-summary'");
    expect(screenFile).not.toContain('Dashboard data could not be loaded');
  });
});
