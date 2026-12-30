// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({
  api: { get: jest.fn(), post: jest.fn() }, unwrap: (p: unknown) => p, pollWhileHealthy: () => false, API_BASE_URL: '',
}));
const mockUser = { id: 'u1', role: 'EMPLOYEE' };
jest.mock('@apex/core-identity', () => ({ useAuthStore: (pick: any) => pick({ user: mockUser }) }));
jest.mock('@/hooks/useSocket', () => ({ useSocket: () => undefined }));
jest.mock('@/components/layout/DefaultDepartment', () => ({ useActiveViewDepartment: () => null, useActiveViewDepartmentName: () => null }));
let mockQuery = '';
jest.mock('next/navigation', () => ({
  usePathname: () => '/tickets',
  useRouter: () => ({ replace: (url: string) => { mockQuery = url.split('?')[1] ?? ''; } }),
  useSearchParams: () => new URLSearchParams(mockQuery),
}));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import TicketsPage from '../../../app/(dashboard)/(operations)/tickets/page';

const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const ticket = (n: number, project: object | null = null) => ({
  id: `t${n}`, ticketId: `TKT-${n}`, title: `Ticket ${n}`, status: 'OPEN', priority: 'MEDIUM', type: 'TASK', project,
});
const PROJECTS = [
  { id: 'p1', projectId: 'PRJ-1', name: 'Alpha launch', status: 'ACTIVE', department: { id: 'd1', name: 'Content' } },
  { id: 'p2', projectId: 'PRJ-2', name: 'Beta clean-up', status: 'ON_HOLD', department: { id: 'd1', name: 'Content' } },
];

const open = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TicketsPage />
    </QueryClientProvider>,
  );
  await screen.findByText('Ticket 1');
};
/** The row checkboxes; the bar's own is `allBox`. */
const boxes = () => (screen.queryAllByRole('checkbox') as HTMLInputElement[]).filter((b) => !/on this page/.test(b.getAttribute('aria-label') ?? ''));
const allBox = () => screen.getByRole('checkbox', { name: 'Select all tickets on this page' }) as HTMLInputElement;
const inPopUp = (name: RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;

beforeEach(() => {
  mockQuery = '';
  mockUser.role = 'EMPLOYEE';
  get.mockReset(); post.mockReset();
  get.mockImplementation(async (url: string) => {
    if (url === '/tickets') return { tickets: [ticket(1), ticket(2, { id: 'p2', projectId: 'PRJ-2' }), ticket(3)], total: 3 };
    if (url === '/tickets/move-projects') return PROJECTS;
    if (url === '/tickets/stats') return { byStatus: [], overdue: 0 };
    return [];
  });
});

describe('Tickets page: Select, then Move to', () => {
  it('shows no checkbox until Select is pressed, and then none is ticked', async () => {
    await open();
    expect(boxes()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Move to/ })).toBeNull();
    fireEvent.click(button('Select'));
    expect(boxes()).toHaveLength(3);
    expect(boxes().every((b) => !b.checked)).toBe(true);
    expect(button('Select')).toBeTruthy();
  });

  it('turns Select into Move to with the first tick, and back when nothing is ticked', async () => {
    await open();
    fireEvent.click(button('Select'));
    fireEvent.click(boxes()[0]);
    expect(button('Move to (1)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Select' })).toBeNull();
    fireEvent.click(boxes()[2]);
    expect(button('Move to (2)')).toBeTruthy();
    fireEvent.click(boxes()[0]);
    fireEvent.click(boxes()[2]);
    expect(button('Select')).toBeTruthy();
    fireEvent.click(boxes()[0]);
    fireEvent.click(button('Cancel selection'));
    expect(boxes()).toHaveLength(0);
  });

  it('enables Confirm only once a project is chosen, moves the ticked tickets and ends the selection', async () => {
    post.mockResolvedValue({ project: PROJECTS[0], moved: 2, alreadyThere: 0, notMoved: [] });
    await open();
    fireEvent.click(button('Select'));
    fireEvent.click(boxes()[0]);
    fireEvent.click(boxes()[1]);
    fireEvent.click(button('Move to (2)'));
    await screen.findByText('Alpha launch');
    expect(screen.getByText('PRJ-2 · Content · On hold')).toBeTruthy();
    expect(button('Confirm').disabled).toBe(true);
    fireEvent.click(button('Confirm'));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: /Alpha launch/ }));
    expect(screen.getByText('1 of these tickets is in another project and will leave it.')).toBeTruthy();
    expect(button('Confirm').disabled).toBe(false);
    fireEvent.click(button('Confirm'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).toHaveBeenCalledWith('/tickets/move-to-project', { ticketIds: ['t1', 't2'], projectId: 'p1' });
    expect(boxes()).toHaveLength(0);
    expect(button('Select')).toBeTruthy();
  });

  it('says which tickets did not move, and why', async () => {
    post.mockResolvedValue({ project: PROJECTS[0], moved: 1, alreadyThere: 0, notMoved: [{ id: 't3', ticketId: 'TKT-3', title: 'Ticket 3', reason: 'Closed tickets cannot be changed.' }] });
    await open();
    fireEvent.click(button('Select'));
    fireEvent.click(boxes()[0]);
    fireEvent.click(boxes()[2]);
    fireEvent.click(button('Move to (2)'));
    fireEvent.click(await screen.findByRole('radio', { name: /Alpha launch/ }));
    fireEvent.click(button('Confirm'));
    expect(await screen.findByText('Some tickets were not moved')).toBeTruthy();
    expect(screen.getByText('TKT-3 · Ticket 3')).toBeTruthy();
    expect(screen.getByText('Closed tickets cannot be changed.')).toBeTruthy();
  });

  it('clears the ticks when the filters change', async () => {
    await open();
    fireEvent.click(button('Select'));
    fireEvent.click(boxes()[0]);
    fireEvent.click(button('My tickets'));
    await waitFor(() => expect(button('Select')).toBeTruthy());
    expect(boxes().every((b) => !b.checked)).toBe(true);
  });
});

describe('Tickets page: Select all', () => {
  it('shows the bar only while selecting, ticks the page with a count, and shows a partly ticked state', async () => {
    await open();
    expect(screen.queryByRole('group', { name: 'Selection' })).toBeNull();
    fireEvent.click(button('Select'));
    expect(allBox().checked).toBe(false);
    expect(screen.getByText('0 selected')).toBeTruthy();
    fireEvent.click(boxes()[0]);
    expect(allBox().indeterminate).toBe(true);
    fireEvent.click(allBox());
    expect(screen.getByText('3 selected')).toBeTruthy();
    expect(boxes().every((b) => b.checked)).toBe(true);
    fireEvent.click(allBox());
    expect(screen.getByText('0 selected')).toBeTruthy();
    expect(boxes().every((b) => !b.checked)).toBe(true);
  });

  it('selects every ticket of the filters, on all pages', async () => {
    const base = get.getMockImplementation()!;
    get.mockImplementation(async (url: string, opts: any) => {
      if (url === '/tickets') return { tickets: [ticket(1), ticket(2), ticket(3)], total: 7, totalPages: 3 };
      if (url === '/tickets/select-ids') return { tickets: Array.from({ length: 7 }, (_, n) => ({ id: `t${n + 1}`, projectId: null })) };
      return base(url, opts);
    });
    await open();
    fireEvent.click(button('Select'));
    fireEvent.click(allBox());
    fireEvent.click(button('Select all 7 tickets'));
    expect(await screen.findByText('All 7 tickets selected')).toBeTruthy();
    expect(button('Move to (7)')).toBeTruthy();
    fireEvent.click(button('Clear selection'));
    expect(screen.getByText('0 selected')).toBeTruthy();
  });
});

describe('Tickets page: Move to a status', () => {
  const row = (n: number, over: object = {}) => ({
    id: `t${n}`, ticketId: `TKT-${n}`, title: `Ticket ${n}`, status: 'IN_PROGRESS', person: { id: 'a', name: 'Asha' }, overdue: false, openFirst: false, reason: null, ...over,
  });
  /** Answers each check with the next set of rows, and each move as fully moved. */
  const server = (...checks: object[][]) => {
    let n = 0;
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/tickets/move-to-status/check') return { tickets: checks[Math.min(n++, checks.length - 1)].filter((t: any) => body.ticketIds.includes(t.id)) };
      return { moved: body.ticketIds, notMoved: [] };
    });
  };
  const moves = () => post.mock.calls.filter(([url]) => url === '/tickets/move-to-status').map(([, body]) => body);
  const start = async (choice: RegExp) => {
    mockUser.role = 'TEAM_LEAD';
    await open();
    fireEvent.click(button('Select'));
    fireEvent.click(allBox());
    fireEvent.click(button('Move to (3)'));
    fireEvent.click(inPopUp(choice));
  };

  it('asks which move for a lead, and goes straight to the projects for an employee', async () => {
    await open();
    fireEvent.click(button('Select'));
    fireEvent.click(boxes()[0]);
    fireEvent.click(button('Move to (1)'));
    expect(screen.queryByText('Where do you want to move them?')).toBeNull();
    expect(await screen.findByText('Alpha launch')).toBeTruthy();
  });

  it('offers Deselect and Move to In progress when Open tickets are sent to Under review', async () => {
    server([row(1, { status: 'OPEN', openFirst: true }), row(2), row(3)], [row(1), row(2), row(3)]);
    await start(/^Under review/);
    expect(await screen.findByText('Open tickets cannot move to Under review')).toBeTruthy();
    expect(screen.getByText('TKT-1 · Ticket 1')).toBeTruthy();
    fireEvent.click(button('Move to In progress'));
    expect(await screen.findByText('3 tickets to move')).toBeTruthy();
    expect(moves()).toEqual([{ ticketIds: ['t1'], status: 'IN_PROGRESS', note: undefined }]);
    fireEvent.click(button('Confirm'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(moves()[1]).toEqual({ ticketIds: ['t1', 't2', 't3'], status: 'REVIEW', note: undefined });
    expect(boxes()).toHaveLength(0);
  });

  it('Deselect unticks only the Open tickets and goes on with the rest', async () => {
    server([row(1, { status: 'OPEN', openFirst: true }), row(2), row(3)]);
    await start(/^Under review/);
    fireEvent.click(await screen.findByRole('button', { name: 'Deselect' }));
    expect(await screen.findByText('2 tickets to move')).toBeTruthy();
    expect(moves()).toEqual([]);
    fireEvent.click(button('Edit'));
    expect(boxes().map((b) => b.checked)).toEqual([false, true, true]);
  });

  it('puts mixed statuses, different people and overdue on one pop-up, and needs the note for Done', async () => {
    server([row(1, { status: 'OPEN' }), row(2, { person: { id: 'b', name: 'Bala' }, overdue: true }), row(3, { overdue: true })]);
    await start(/^Done/);
    const part = async (name: string) => (await screen.findByRole('region', { name })).textContent;
    expect(await part('Mixed statuses')).toContain('In progress2 tickets · 2 people');
    expect(await part('Mixed statuses')).toContain('Open1 ticket · 1 person');
    expect(await part('Tickets of different people')).toContain('Asha2 tickets');
    expect(await part('Overdue tickets')).toContain('In progress overdue2 tickets · 2 people');
    expect(await part('Overdue tickets')).not.toContain('Bala');
    fireEvent.click(button('Show more: In progress overdue'));
    expect(await part('Overdue tickets')).toContain('Bala');
    expect(screen.getAllByRole('button', { name: 'Confirm' })).toHaveLength(1);
    expect(button('Confirm').disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: /Note/ }), { target: { value: '  ' } });
    expect(button('Confirm').disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: /Note/ }), { target: { value: 'Checked' } });
    fireEvent.click(button('Confirm'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(moves()).toEqual([{ ticketIds: ['t1', 't2', 't3'], status: 'DONE', note: 'Checked' }]);
  });

  it('Edit keeps the ticks, closing the pop-up cancels the move', async () => {
    server([row(1), row(2), row(3)]);
    await start(/^Under review/);
    await screen.findByText('3 tickets to move');
    fireEvent.click(button('Edit'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(boxes().every((b) => b.checked)).toBe(true);
    fireEvent.click(button('Move to (3)'));
    fireEvent.click(inPopUp(/^Under review/));
    await screen.findByText('3 tickets to move');
    fireEvent.click(button('Close'));
    expect(boxes()).toHaveLength(0);
    expect(moves()).toEqual([]);
  });

  it('moves the ones that can move and lists the others with the reason', async () => {
    server([row(1), row(2, { reason: 'Already Under review.' }), row(3)]);
    await start(/^Under review/);
    expect(await screen.findByText('1 ticket cannot move and will stay')).toBeTruthy();
    fireEvent.click(button('Confirm'));
    expect(await screen.findByText('Some tickets were not moved')).toBeTruthy();
    expect(moves()[0].ticketIds).toEqual(['t1', 't3']);
    expect(screen.getByText('Already Under review.')).toBeTruthy();
  });
});
