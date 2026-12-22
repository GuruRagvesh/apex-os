// The repository has two React copies (root: 18, frontend: 19); Testing Library uses the root one, so the code under test does too.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

let mockToday: any = {};
const mockStartBreak = jest.fn(async (_body: any) => ({}));
jest.mock('@/lib/api', () => ({ workdayApi: { getToday: async () => mockToday, startBreak: (body: any) => mockStartBreak(body) } }));
jest.mock('@apex/shared-auth', () => ({ pollWhileHealthy: () => false }));
jest.mock('react-hot-toast', () => { const t: any = jest.fn(); t.success = jest.fn(); t.error = jest.fn(); return { __esModule: true, default: t }; });
jest.mock('../meeting-button-kit', () => ({
  MeetingChooser: () => <div>meeting chooser</div>,
  QuickMeetingCountBadge: () => null,
  useQuickMeetingAttention: () => ({ count: 0, pulseClass: '' }),
}));

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WorkdayActionButtons } from '../WorkdayActionButtons';

/** Sales dashboard (owner, 19 Dec 2026): only Meeting and Call, unlocked once the workday is started on the Apex Home page. */
function renderButtons() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><WorkdayActionButtons /></QueryClientProvider>);
}
const names = () => screen.getAllByRole('button').map((b) => b.textContent);
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const now = new Date().toISOString();

beforeEach(() => { jest.clearAllMocks(); });

it('shows only Call and Meeting, both locked until the person punches in', async () => {
  mockToday = { session: null };
  renderButtons();
  await waitFor(() => expect(names()).toEqual(['Call', 'Meeting']));
  expect(button('Meeting').disabled).toBe(true);
  expect(button('Call').disabled).toBe(true);
  expect(button('Call').title).toBe('Punch in from the Apex Home page first');
});

it('once the workday is running, Meeting and Call work, with no timings shown', async () => {
  mockToday = { session: { status: 'WORKING', startWorkAt: now, breakLogs: [] }, firstStartTime: now, focusedWorkMinutes: 125 };
  const { container } = renderButtons();
  await waitFor(() => expect(button('Call').disabled).toBe(false));
  expect(names()).toEqual(['Call', 'Meeting']);
  expect(container.textContent).not.toMatch(/\d+h|\d+m\b|min/);
  fireEvent.click(button('Meeting'));
  expect(screen.getByText('meeting chooser')).toBeTruthy();
  fireEvent.click(button('Call'));
  await waitFor(() => expect(mockStartBreak).toHaveBeenCalledWith({ breakType: 'CALL' }));
});

it('locks both again after the day ends', async () => {
  mockToday = { session: { status: 'LOGGED_OUT', startWorkAt: now, logoutAt: now, breakLogs: [] }, firstStartTime: now };
  renderButtons();
  await waitFor(() => expect(names()).toEqual(['Call', 'Meeting']));
  expect(button('Meeting').disabled).toBe(true);
  expect(button('Call').disabled).toBe(true);
});
