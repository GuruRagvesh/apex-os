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
  id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, status: 'OPEN', priority: 'MEDIUM', reworkCount: 0, project: null, canDrop: false, requests: [],
  due: { state: 'ON_TIME', blocked: false, dueDay: '2027-01-20' }, ...over,
});
const EMPTY = { DO_NOW: [], PLAN: [], HAND_OVER: [], DROP: [], WAITING: [] };
const answer = (boxes: object, counts: object = {}) => ({
  today: '2026-12-30', urgentUntil: '2027-01-01', boxes: { ...EMPTY, ...boxes }, counts: { late: 0, stale: 0, noDueDate: 0, dueThisWeek: 0, ...counts },
});
const PEOPLE = [{ id: 'u2', name: 'Asha Example' }, { id: 'u3', name: 'Ravi Example' }];
let mine: unknown;
let stale: unknown;
let toDecide: unknown[];
let todos: unknown;
const todo = (id: string, over: object = {}) => ({ id, title: `To-do ${id}`, notes: null, important: false, box: 'DROP', due: { state: 'NO_DUE_DATE', blocked: false, dueDay: null }, ...over });

const open = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MyWorkPage /></QueryClientProvider>);
  await screen.findByRole('region', { name: /Do now/ });
};
const box = (name: RegExp) => within(screen.getByRole('region', { name }));

beforeEach(() => {
  mockUser.role = 'EMPLOYEE';
  mine = answer({}); stale = { count: 0, limitDays: 14, tickets: [] }; toDecide = []; todos = { todos: [] };
  get.mockReset(); patch.mockReset(); post.mockReset();
  get.mockImplementation(async (url: string) => (url === '/my-work' ? mine : url === '/todos' ? todos : url === '/ticket-requests' ? { requests: toDecide } : url === '/tickets/assignable-people' ? PEOPLE : stale));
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

  it.each([
    ['HAND_OVER', /Hand over/, 'Ask to hand over TKT-x', 'REASSIGN'],
    ['DROP', /Drop/, 'Ask to cancel TKT-x', 'CANCEL'],
  ])('asks the team lead from %s, with a reason', async (key, name, button, kind) => {
    mine = answer({ [key]: [item('x')] });
    post.mockResolvedValue({});
    await open();
    fireEvent.click(box(name).getByRole('button', { name: button }));
    const dialog = within(screen.getByRole('dialog'));
    const send = dialog.getByRole('button', { name: 'Send request' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText('Why?'), { target: { value: ' Another job came first ' } });
    fireEvent.click(send);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/tickets/x/requests', { kind, reason: 'Another job came first' }));
  });

  it('asks for a new date on a late ticket only, and needs the date', async () => {
    mine = answer({ DO_NOW: [item('late', { due: { state: 'LATE', blocked: false, dueDay: '2026-12-28' } }), item('soon')] });
    post.mockResolvedValue({});
    await open();
    expect(box(/Do now/).queryByRole('button', { name: 'Ask for a new date for TKT-soon' })).toBeNull();
    fireEvent.click(box(/Do now/).getByRole('button', { name: 'Ask for a new date for TKT-late' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Why?'), { target: { value: 'Waiting for parts' } });
    expect((dialog.getByRole('button', { name: 'Send request' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText('New date'), { target: { value: '2027-01-11' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/tickets/late/requests', { kind: 'DUE_DATE', reason: 'Waiting for parts', dueDate: '2027-01-11' }));
  });

  it('shows a waiting request instead of asking again, and takes it back', async () => {
    mine = answer({ DROP: [item('x', { requests: [{ id: 'r1', kind: 'CANCEL' }] })] });
    post.mockResolvedValue({});
    await open();
    expect(box(/Drop/).getByText('Asked to cancel')).toBeTruthy();
    expect(box(/Drop/).queryByRole('button', { name: 'Ask to cancel TKT-x' })).toBeNull();
    fireEvent.click(box(/Drop/).getByRole('button', { name: 'Take back the request on TKT-x' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/ticket-requests/r1/withdraw'));
  });

  describe('requests to decide', () => {
    const ask = (over: object = {}) => ({
      id: 'r1', kind: 'REASSIGN', reason: 'Another job came first', createdAt: '2026-12-30T06:00:00.000Z', proposedDay: null,
      requestedBy: { id: 'u2', name: 'Asha Example' }, ticket: { id: 'x', ticketId: 'TKT-x', title: 'Ticket x', priority: 'LOW', dueDay: '2026-12-31' }, ...over,
    });

    it('are never loaded for an employee', async () => {
      toDecide = [ask()];
      await open();
      expect(get).not.toHaveBeenCalledWith('/ticket-requests');
    });

    it('let a team lead hand the ticket to someone else than the asker', async () => {
      mockUser.role = 'TEAM_LEAD'; toDecide = [ask()];
      post.mockResolvedValue({});
      await open();
      const region = within(await screen.findByRole('region', { name: /Requests for you/ }));
      expect(region.getByText(/Asha Example asks to hand over/)).toBeTruthy();
      expect(region.getByText(/Another job came first/)).toBeTruthy();
      fireEvent.click(region.getByRole('button', { name: 'Approve the request on TKT-x' }));
      const dialog = within(screen.getByRole('dialog'));
      await dialog.findByRole('option', { name: 'Ravi Example' });
      expect(dialog.queryByRole('option', { name: 'Asha Example' })).toBeNull();
      expect((dialog.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(dialog.getByLabelText('Give it to'), { target: { value: 'u3' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
      await waitFor(() => expect(post).toHaveBeenCalledWith('/ticket-requests/r1/decide', { approve: true, assigneeId: 'u3' }));
    });

    it('need a reason to be declined', async () => {
      mockUser.role = 'TEAM_LEAD'; toDecide = [ask({ kind: 'DUE_DATE', proposedDay: '2027-01-11' })];
      post.mockResolvedValue({});
      await open();
      const region = within(await screen.findByRole('region', { name: /Requests for you/ }));
      expect(region.getByText(/asks to move the date to 11 Jan 2027/)).toBeTruthy();
      fireEvent.click(region.getByRole('button', { name: 'Decline the request on TKT-x' }));
      const dialog = within(screen.getByRole('dialog'));
      expect((dialog.getByRole('button', { name: 'Decline' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(dialog.getByLabelText('Why do you decline?'), { target: { value: 'Too late' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Decline' }));
      await waitFor(() => expect(post).toHaveBeenCalledWith('/ticket-requests/r1/decide', { approve: false, note: 'Too late' }));
    });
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

  describe('personal to-dos', () => {
    it('sit next to the tickets in their box, earliest date first, and count there', async () => {
      mine = answer({ DO_NOW: [item('a', { due: { state: 'ON_TIME', blocked: false, dueDay: '2027-01-01' } })] });
      todos = { todos: [todo('late', { box: 'DO_NOW', important: true, due: { state: 'LATE', blocked: false, dueDay: '2026-12-29' } })] };
      await open();
      await box(/Do now/).findByText('To-do late');
      expect(box(/Do now/).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringMatching(/To-do late.*Late, was due 29 Dec/), expect.stringContaining('Ticket a')]);
      expect(screen.getByRole('heading', { name: /Do now/ }).textContent).toBe('Do now2');
    });

    it('are added with a title, a date and the person\'s own mark', async () => {
      post.mockResolvedValue({ id: 'n' });
      await open();
      fireEvent.click(screen.getByRole('button', { name: 'Add to-do' }));
      const dialog = within(screen.getByRole('dialog'));
      const save = dialog.getByRole('button', { name: 'Add to-do' }) as HTMLButtonElement;
      expect(save.disabled).toBe(true);
      fireEvent.change(dialog.getByLabelText('What needs doing?'), { target: { value: ' Call the printer ' } });
      fireEvent.change(dialog.getByLabelText('Due date (optional)'), { target: { value: '2027-01-11' } });
      fireEvent.click(dialog.getByRole('checkbox', { name: /Important/ }));
      fireEvent.click(save);
      await waitFor(() => expect(post).toHaveBeenCalledWith('/todos', { title: 'Call the printer', notes: null, dueDate: '2027-01-11', important: true }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('can be marked important, finished, and brought back', async () => {
      todos = { todos: [todo('x')] };
      patch.mockResolvedValue({ id: 'x' });
      await open();
      fireEvent.click(await screen.findByRole('button', { name: 'Mark To-do x important' }));
      await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/todos/x', { important: true }));
      await waitFor(() => expect((screen.getByRole('button', { name: 'Finish To-do x' }) as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(screen.getByRole('button', { name: 'Finish To-do x' }));
      await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/todos/x', { status: 'DONE' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/todos/x', { status: 'OPEN' }));
    });

    it('open to be edited or removed', async () => {
      todos = { todos: [todo('x', { notes: 'Ask twice' })] };
      patch.mockResolvedValue({ id: 'x' });
      await open();
      fireEvent.click(await screen.findByRole('button', { name: 'To-do x' }));
      const dialog = within(screen.getByRole('dialog'));
      expect((dialog.getByLabelText('Notes (optional)') as HTMLTextAreaElement).value).toBe('Ask twice');
      fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(patch).toHaveBeenCalledWith('/todos/x', { status: 'CANCELLED' }));
    });

    it('become a ticket in one tap, with a link to it', async () => {
      todos = { todos: [todo('x')] };
      post.mockResolvedValue({ id: 't9', ticketId: 'TKT-9' });
      await open();
      fireEvent.click(await screen.findByRole('button', { name: 'Make To-do x a ticket' }));
      expect((await screen.findByRole('link', { name: 'Open TKT-9' })).getAttribute('href')).toBe('/tickets/t9');
      expect(post).toHaveBeenCalledWith('/todos/x/to-ticket');
    });

    it('say why when a ticket cannot be made', async () => {
      todos = { todos: [todo('x')] };
      post.mockRejectedValue({ message: 'Punch In before creating a ticket.' });
      await open();
      fireEvent.click(await screen.findByRole('button', { name: 'Make To-do x a ticket' }));
      expect((await screen.findByRole('alert')).textContent).toContain('Punch In');
    });

    it('failing to load leaves the tickets on the page', async () => {
      const usual = get.getMockImplementation()!;
      get.mockImplementation(async (url: string) => { if (url === '/todos') throw { message: 'x' }; return usual(url); });
      mine = answer({ DROP: [item('d')] });
      await open();
      expect((await screen.findByRole('alert')).textContent).toContain('to-dos could not be loaded');
      expect(box(/Drop/).getByText('Ticket d')).toBeTruthy();
    });
  });

  it('says so when the work cannot be loaded, instead of showing empty boxes', async () => {
    get.mockRejectedValue({ message: 'x' });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MyWorkPage /></QueryClientProvider>);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
    expect(screen.queryByRole('region', { name: /Do now/ })).toBeNull();
  });
});
