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
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
const boxes = () => screen.queryAllByRole('checkbox') as HTMLInputElement[];
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;

beforeEach(() => {
  mockQuery = '';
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
