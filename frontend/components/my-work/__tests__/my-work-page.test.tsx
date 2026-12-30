// Two React copies in the repo: point the code under test at the root one (same as move-tickets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p, API_BASE_URL: '' }));
const mockUser = { id: 'u1', role: 'EMPLOYEE' };
jest.mock('@apex/core-identity', () => ({ useAuthStore: (pick: any) => pick({ user: mockUser }) }));
jest.mock('@/hooks/useSocket', () => ({ useSocket: () => undefined }));
jest.mock('@/components/layout/DefaultDepartment', () => ({ useActiveViewDepartmentName: () => null }));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import MyWorkPage from '../../../app/(dashboard)/(operations)/my-work/page';

const get = api.get as jest.Mock;
const patch = api.patch as jest.Mock;
const post = api.post as jest.Mock;
const item = (id: string, over: object = {}) => ({
  id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, status: 'OPEN', priority: 'MEDIUM', reworkCount: 0, project: null, canDrop: false,
  due: { state: 'ON_TIME', blocked: false, dueDay: '2027-01-20' }, ...over,
});
const EMPTY = { DO_NOW: [], PLAN: [], HAND_OVER: [], DROP: [], WAITING: [] };
const answer = (boxes: object, counts: object = {}) => ({
  today: '2026-12-30', urgentUntil: '2027-01-01', boxes: { ...EMPTY, ...boxes }, counts: { late: 0, stale: 0, noDueDate: 0, dueThisWeek: 0, ...counts },
});
let mine: unknown;
let stale: unknown;

const open = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MyWorkPage /></QueryClientProvider>);
  await screen.findByRole('region', { name: /Do now/ });
};
const box = (name: RegExp) => within(screen.getByRole('region', { name }));

beforeEach(() => {
  mockUser.role = 'EMPLOYEE';
  mine = answer({}); stale = { count: 0, limitDays: 14, tickets: [] };
  get.mockReset(); patch.mockReset(); post.mockReset();
  get.mockImplementation(async (url: string) => (url === '/my-work' ? mine : stale));
});

describe('My work page', () => {
  it('shows each ticket in its box, linked to the ticket', async () => {
    mine = answer({ DO_NOW: [item('a')], PLAN: [item('b')], HAND_OVER: [item('c')], DROP: [item('d')], WAITING: [item('e', { status: 'REVIEW' })] });
    await open();
    for (const [name, id] of [[/Do now/, 'a'], [/Plan it/, 'b'], [/Hand over/, 'c'], [/Drop/, 'd'], [/Waiting on others/, 'e']] as const) {
      expect(box(name).getByRole('link', { name: new RegExp(`Ticket ${id}`) }).getAttribute('href')).toBe(`/tickets/${id}`);
    }
  });

  it('says late, stale, blocked and no due date in words', async () => {
    mine = answer({
      DO_NOW: [item('late', { due: { state: 'LATE', blocked: true, dueDay: '2026-12-29' } }), item('stale', { due: { state: 'STALE', blocked: false, dueDay: '2026-11-10' } })],
      PLAN: [item('none', { due: { state: 'NO_DUE_DATE', blocked: false, dueDay: null } })],
    });
    await open();
    expect(box(/Do now/).getByText('Late, was due 29 Dec')).toBeTruthy();
    expect(box(/Do now/).getByText('Blocked')).toBeTruthy();
    expect(box(/Do now/).getByText('Stale, was due 10 Nov')).toBeTruthy();
    expect(box(/Plan it/).getByText('No due date')).toBeTruthy();
  });

  it('changes a date from Plan it', async () => {
    mine = answer({ PLAN: [item('b')] });
    patch.mockResolvedValue({});
    await open();
    fireEvent.click(box(/Plan it/).getByRole('button', { name: 'Change date of TKT-b' }));
    const field = screen.getByLabelText('Due date') as HTMLInputElement;
    expect(field.min).toBe('2026-12-30');
    fireEvent.change(field, { target: { value: '2027-01-11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save date' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/tickets/b/plan-date', { dueDate: '2027-01-11' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the pop-up open with the reason when the server refuses', async () => {
    mine = answer({ PLAN: [item('b')] });
    patch.mockRejectedValue({ message: 'This ticket is late. Ask your team lead to change its date.' });
    await open();
    fireEvent.click(box(/Plan it/).getByRole('button', { name: 'Change date of TKT-b' }));
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2027-01-11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save date' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Ask your team lead');
  });

  it('offers Drop only where the person may cancel, and needs a reason', async () => {
    mine = answer({ DROP: [item('mine', { canDrop: true }), item('given')] });
    post.mockResolvedValue({});
    await open();
    const drop = box(/Drop/);
    expect(drop.queryByRole('button', { name: 'Drop TKT-given' })).toBeNull();
    fireEvent.click(drop.getByRole('button', { name: 'Drop TKT-mine' }));
    const dialog = within(screen.getByRole('dialog'));
    const confirm = dialog.getByRole('button', { name: 'Drop ticket' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText('Why is it not needed?'), { target: { value: 'Already done elsewhere' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/tickets/mine/drop', { reason: 'Already done elsewhere' }));
  });

  it('shows the company figure to admins only, and never asks for it otherwise', async () => {
    stale = { count: 1, limitDays: 14, tickets: [{ ...item('x'), waitingDays: 28, assignee: { id: 'u2', name: 'Asha Example' } }] };
    await open();
    expect(get).not.toHaveBeenCalledWith('/my-work/company-stale');
    expect(screen.queryByRole('region', { name: /planned for over 14 days/i })).toBeNull();
  });

  it('lists the company tickets for an admin', async () => {
    mockUser.role = 'ADMIN';
    stale = { count: 1, limitDays: 14, tickets: [{ ...item('x'), waitingDays: 28, assignee: { id: 'u2', name: 'Asha Example' } }] };
    await open();
    const region = within(await screen.findByRole('region', { name: /planned for over 14 days/i }));
    expect(await region.findByText(/28 days/)).toBeTruthy();
    expect(region.getByText(/Asha Example/)).toBeTruthy();
  });

  it('says so when the work cannot be loaded, instead of showing empty boxes', async () => {
    get.mockRejectedValue({ message: 'x' });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MyWorkPage /></QueryClientProvider>);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
    expect(screen.queryByRole('region', { name: /Do now/ })).toBeNull();
  });
});
