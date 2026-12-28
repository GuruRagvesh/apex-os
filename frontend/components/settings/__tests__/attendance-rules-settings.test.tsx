// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AttendanceRulesSettings } from '../AttendanceRulesSettings';
import type { AttendanceRuleSet, RulesOverview } from '../../hr-management/attendance/attendance-rules-api';

const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const RULES: AttendanceRuleSet = {
  arrival: { standardUntil: '09:30', flexibleUntil: '10:30', lateUntil: '11:00', halfDayUntil: '14:00' },
  hours: { fullDay: 540, secondHalf: 300, reducedAt: 300, wholeDayBelow: 240 },
  cuts: { late: '1/2', halfDay: '1/2', shortHours: '1/3', reducedHours: '1/2', absent: '1', dailyMaximum: '1' },
  leave: { casualDays: 12, emergencyDays: 2, proRataCasual: true, proRataEmergency: false, joinMonthCountsUntilDay: 15, internMonthlyDays: 1 },
  fundingOrder: ['CASUAL', 'EMERGENCY', 'SALARY'],
};
const overview = (over: Partial<RulesOverview> = {}): RulesOverview => ({
  started: false, current: null, defaults: RULES, suggestedStart: '2026-04-01', year: { from: '2026-04-01', to: '2027-03-31' }, can: { change: true, recalculate: true }, versions: [], ...over,
});
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AttendanceRulesSettings /></QueryClientProvider>);
const VERSION = { id: 'v1', version: 1, effectiveFrom: '2026-04-01', rules: RULES, reason: 'The rulebook', by: 'Test HR', at: '2026-12-26T10:00:00.000Z' };
const started = () => overview({ started: true, current: VERSION, versions: [VERSION] });

beforeEach(() => jest.clearAllMocks());

describe('Attendance rules settings', () => {
  it('offers the rulebook and starts it from 1 April with a reason', async () => {
    get.mockResolvedValue(overview());
    post.mockResolvedValue({ id: 'v1', version: 1 });
    show();
    expect(await screen.findByText(/not in use yet/)).toBeInTheDocument();
    expect(screen.queryByText('Apply to past days')).toBeNull();
    const button = screen.getByRole('button', { name: 'Start these rules' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'The rulebook' } });
    fireEvent.click(button);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/attendance/rules', { rules: RULES, effectiveFrom: '2026-04-01', reason: 'The rulebook' }));
  });

  it('keeps hours in minutes and saves nothing until something changes', async () => {
    get.mockResolvedValue(started());
    post.mockResolvedValue({ id: 'v2', version: 2 });
    show();
    fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Shorter day' } });
    expect((screen.getByRole('button', { name: 'Save new version' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Full day \(hours\)/), { target: { value: '8.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save new version' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1].rules.hours.fullDay).toBe(510);
  });

  it('shows each person before anything is applied', async () => {
    get.mockImplementation((url: string) => Promise.resolve(
      url.endsWith('/recalculation') ? { year: 2026, people: [{ id: 'u1', name: 'Test One', employeeId: 'E1' }] }
        : url.includes('/recalculation/') ? { userId: 'u1', year: 2026, changedDays: 2, closedDays: 3, before: { leave: '1', salary: '0' }, after: { leave: '1 5/6', salary: '0', left: '12 1/6' }, days: [] }
          : started()));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Check past days' }));
    expect(await screen.findByText('1 → 1 5/6')).toBeInTheDocument();
    expect(screen.getByText('3 in closed months')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply to 1 person' })).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});
