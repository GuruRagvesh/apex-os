// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AbsentDays } from '../attendance/absent-days';
import type { AbsentDaysData } from '../attendance/absent-days-api';

const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

// Synthetic people only.
const DATA = (decide: boolean): AbsentDaysData => ({
  startsAfter: '2026-11-30', today: '2026-12-14', can: { decide },
  open: [
    { userId: 'u1', name: 'Test One', employeeId: 'E1', department: 'Ops', date: '2026-12-04', status: 'ABSENT', why: 'No punch on a working day', paidLeft: 1.5, blocked: null },
    { userId: 'u2', name: 'Test Two', employeeId: 'E2', department: null, date: '2026-12-02', status: 'LWP', why: 'No punch; unpaid after 3 days unreported', paidLeft: -2, blocked: null },
  ],
  answered: [{ id: 'c1', userId: 'u3', name: 'Test Three', employeeId: 'E3', date: '2026-12-01', decision: 'ABSENT', leaveType: null, paidDays: null, unpaidDays: null, note: null, by: 'Test HR', at: '2026-12-12T10:00:00Z', canUndo: true }],
});

beforeEach(() => jest.clearAllMocks());

describe('Absent days to check', () => {
  it('lists the days after the last imported data with why and paid leave left', async () => {
    get.mockResolvedValue(DATA(true));
    withQuery(<AbsentDays onToast={() => undefined} />);
    await screen.findByText('Test One');
    expect(get).toHaveBeenCalledWith('/hr-analytics/absent-days', expect.anything());
    expect(screen.getByText('After 30 Nov 2026, the last imported data')).toBeInTheDocument();
    expect(screen.getByText('To answer · 2')).toBeInTheDocument();
    expect(screen.getByText('Fri, 04 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('No punch; unpaid after 3 days unreported')).toBeInTheDocument();
  });

  it('nothing before the first import', async () => {
    get.mockResolvedValue({ ...DATA(true), startsAfter: null, open: [], answered: [] });
    withQuery(<AbsentDays onToast={() => undefined} />);
    expect(await screen.findByText('Starts after the first leave balance or attendance sheet import.')).toBeInTheDocument();
  });

  it('HR to review: leave approved after the month closed has its own list, even before the first import', async () => {
    const late = { ...DATA(true).open[0], userId: 'u7', name: 'Test Seven', date: '2026-07-03', why: 'Leave approved after the day was recorded', blocked: 'The month was already closed for payroll, so nothing was changed.', review: true };
    get.mockResolvedValue({ ...DATA(true), startsAfter: null, open: [late], answered: [] });
    post.mockResolvedValue({ done: 1, failed: 0, results: [{ userId: 'u7', date: '2026-07-03', ok: true, message: 'Kept as recorded.' }] });
    const toast = jest.fn();
    withQuery(<AbsentDays onToast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'HR to review · 1' }));
    expect(screen.getByText('The month was already closed for payroll, so nothing was changed.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Test Seven.*as leave/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Test Seven, Fri, 03 Jul 2026 as recorded' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('1 day kept as recorded'));
  });

  it('team leads see the days but no answer buttons', async () => {
    get.mockResolvedValue(DATA(false));
    withQuery(<AbsentDays onToast={() => undefined} />);
    await screen.findByText('Test One');
    expect(screen.queryByRole('button', { name: /as leave/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /absent$/ })).toBeNull();
  });

  it('HR marks a day as leave (paid or unpaid, with a note); the window asks first', async () => {
    get.mockResolvedValue(DATA(true));
    post.mockResolvedValue({ done: 1, failed: 0, results: [{ userId: 'u1', date: '2026-12-04', ok: true, message: 'Leave: paid.' }] });
    const toast = jest.fn();
    withQuery(<AbsentDays onToast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark Test One, Fri, 04 Dec 2026 as leave' }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText('Paid leave left: 1.5. Beyond that the day is unpaid.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Unpaid leave' }));
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Family function' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as leave' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('1 day marked as leave'));
    expect(post).toHaveBeenCalledWith('/hr-analytics/absent-days/decide', { items: [{ userId: 'u1', date: '2026-12-04' }], decision: 'LEAVE', leaveType: 'UNPAID', note: 'Family function' }, expect.anything());
  });

  it('HR picks several days and keeps them absent; a refused day is listed with the reason', async () => {
    get.mockResolvedValue(DATA(true));
    post.mockResolvedValue({ done: 1, failed: 1, results: [{ userId: 'u1', date: '2026-12-04', ok: true, message: 'Kept as absent.' }, { userId: 'u2', date: '2026-12-02', ok: false, message: 'This day is no longer absent.' }] });
    const toast = jest.fn();
    withQuery(<AbsentDays onToast={toast} />);
    expect(await screen.findByRole('button', { name: 'Keep absent' })).toBeDisabled();
    fireEvent.click(await screen.findByLabelText('Pick every day'));
    fireEvent.click(screen.getByRole('button', { name: 'Keep 2 absent' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('1 day kept as absent'));
    expect(post.mock.calls[0][1]).toMatchObject({ decision: 'ABSENT', items: [{ userId: 'u1', date: '2026-12-04' }, { userId: 'u2', date: '2026-12-02' }] });
    expect(screen.getByText('Test Two · Wed, 02 Dec 2026: This day is no longer absent.')).toBeInTheDocument();
  });

  it('answered days show who answered; an Absent answer can be undone', async () => {
    get.mockResolvedValue(DATA(true));
    post.mockResolvedValue({ ok: true });
    const toast = jest.fn();
    withQuery(<AbsentDays onToast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Answered · 1' }));
    expect(screen.getByText('Test HR')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo Test Three, Tue, 01 Dec 2026' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Answer taken back; the day is listed again'));
    expect(post).toHaveBeenCalledWith('/hr-analytics/absent-days/c1/undo');
  });
});
