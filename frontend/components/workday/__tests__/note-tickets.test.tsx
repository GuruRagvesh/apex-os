// The repository has two React copies (root: 18, frontend: 19); Testing Library uses the root one, so the code under test does too.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

const createBulk = jest.fn();
const post = jest.fn();
const getWorkspace = jest.fn();
jest.mock('@apex/core-identity', () => ({
  useAuthStore: (pick: any) => pick({ user: { id: 'u1', role: 'EMPLOYEE', department: { id: 'd1', name: 'Engineering' } } }),
}));
jest.mock('@apex/shared-auth', () => ({
  api: { get: (...args: any[]) => getWorkspace(...args), post: (...args: any[]) => post(...args) },
  unwrap: async (p: any) => { const res = await p; return res?.data ?? res; },
}));
jest.mock('@apex/operations-tickets-lifecycle/api', () => ({ ticketsApi: { createBulk: (rows: any) => createBulk(rows), getCreationAssignees: async () => [] } }));
jest.mock('@apex/core-organization-departments/api', () => ({ departmentsApi: { getAll: async () => [{ id: 'd1', name: 'Engineering' }] } }));
jest.mock('@apex/operations-tickets-lifecycle/components/ticket-creation-gate', () => ({ useTicketCreationGate: () => ({ allowed: true }) }));
jest.mock('@/lib/api', () => ({ taskTypesApi: { getByDepartment: async () => [{ id: 'tt1', name: 'Development', subtypes: [] }] } }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
// The house drop-down is a custom list; a plain one is enough to pick values here.
jest.mock('@apex/shared-ui', () => ({
  ...jest.requireActual('@apex/shared-ui'),
  Select: ({ value, onChange, children, 'aria-label': label }: any) => <select aria-label={label} value={value} onChange={onChange}>{children}</select>,
}));

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NoteTicketList, editedLines, noteLines } from '../NoteTickets';

/** Note-to-ticket (owner, 9 Dec 2026): tick points, make one ticket or one each. */
function renderList(text: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><NoteTicketList text={text} source="note:note-1" noteTitle="Sprint check-in" /></QueryClientProvider>);
}

const NOTE = '- Finish the asset workflow\nManagement liked the Home page\n3. Prepare the Gantt chart';

beforeEach(() => {
  createBulk.mockReset();
  post.mockReset();
  post.mockResolvedValue({ data: { ticketLinks: [] } });
  getWorkspace.mockReset();
  getWorkspace.mockResolvedValue({ data: { ticketLinks: [] } });
});

describe('edited lines keep their tickets (owner, 10 Dec 2026)', () => {
  it('pairs a line edited in place with its new wording', () => {
    expect(editedLines('Create asset workflows\nBuy chargers', 'Create asset management workflows\nBuy chargers'))
      .toEqual([{ from: 'Create asset workflows', to: 'Create asset management workflows' }]);
  });
  it('keeps pairing right when other lines are added or moved around it', () => {
    expect(editedLines('A\nCreate asset workflows\nB', 'New first line\nA\nCreate asset management workflows\nB\nC'))
      .toEqual([{ from: 'Create asset workflows', to: 'Create asset management workflows' }]);
  });
  it('a line simply removed has no pair (its ticket stays, listed under Removed lines)', () => {
    expect(editedLines('A\nCreate asset workflows\nB', 'A\nB')).toEqual([]);
  });
});

it('warns before making a ticket again for a line that already has one', async () => {
  getWorkspace.mockResolvedValue({ data: { ticketLinks: [{ source: 'note:note-1', line: 'Finish the asset workflow', ticketId: 't9', code: 'TKT-1201' }] } });
  renderList(NOTE);
  await screen.findByText('TKT-1201');
  fireEvent.click(screen.getByRole('button', { name: 'Make tickets' }));
  fireEvent.click(await screen.findByLabelText('Select Finish the asset workflow'));
  fireEvent.click(screen.getByRole('button', { name: 'One ticket' }));
  expect(await screen.findByText('This line already has a ticket')).toBeTruthy();
  expect(screen.queryByLabelText('Task type')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Make anyway' }));
  expect(await screen.findByLabelText('Task type')).toBeTruthy();
});

it('shows the ticket of a line taken out of the note under Removed lines', async () => {
  getWorkspace.mockResolvedValue({ data: { ticketLinks: [{ source: 'note:note-1', line: 'An old point', ticketId: 't9', code: 'TKT-1300' }] } });
  renderList(NOTE);
  expect(await screen.findByText('Removed lines')).toBeTruthy();
  expect(screen.getByText('TKT-1300').getAttribute('href')).toBe('/tickets/t9');
});

it('reads one point per line, without bullets or numbers', () => {
  expect(noteLines(NOTE)).toEqual(['Finish the asset workflow', 'Management liked the Home page', 'Prepare the Gantt chart']);
});

async function fillRequired() {
  await screen.findByRole('option', { name: 'Development' });
  fireEvent.change(screen.getByLabelText('Task type'), { target: { value: 'tt1' } });
  fireEvent.change(screen.getByLabelText('Due date *'), { target: { value: '2099-12-11' } });
}

it('makes a separate ticket for each ticked point and links each line to its ticket', async () => {
  createBulk.mockResolvedValue([{ id: 't1', ticketId: 'TKT-1110' }, { id: 't2', ticketId: 'TKT-1111' }]);
  renderList(NOTE);
  fireEvent.click(screen.getByRole('button', { name: 'Make tickets' }));
  await screen.findByLabelText('Select Finish the asset workflow');
  fireEvent.click(screen.getByLabelText('Select Finish the asset workflow'));
  fireEvent.click(screen.getByLabelText('Select Prepare the Gantt chart'));
  fireEvent.click(screen.getByRole('button', { name: '2 tickets' }));
  await fillRequired();
  fireEvent.click(screen.getByRole('button', { name: 'Create 2 tickets' }));

  await waitFor(() => expect(post).toHaveBeenCalled());
  const rows = createBulk.mock.calls[0][0];
  expect(rows.map((r: any) => r.title)).toEqual(['Finish the asset workflow', 'Prepare the Gantt chart']);
  expect(rows[0]).toMatchObject({ type: 'TASK', departmentId: 'd1', taskTypeId: 'tt1', assigneeIds: ['u1'], priority: 'MEDIUM' });
  expect(post).toHaveBeenCalledWith('/home/workspace/ticket-links', {
    source: 'note:note-1',
    links: [{ line: 'Finish the asset workflow', ticketId: 't1' }, { line: 'Prepare the Gantt chart', ticketId: 't2' }],
  });
});

it('puts several ticked points into one ticket', async () => {
  createBulk.mockResolvedValue([{ id: 't9', ticketId: 'TKT-1200' }]);
  renderList(NOTE);
  fireEvent.click(screen.getByRole('button', { name: 'Make tickets' }));
  await screen.findByLabelText('Select Finish the asset workflow');
  fireEvent.click(screen.getByLabelText('Select Finish the asset workflow'));
  fireEvent.click(screen.getByLabelText('Select Prepare the Gantt chart'));
  fireEvent.click(screen.getByRole('button', { name: 'One ticket' }));
  await fillRequired();
  fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

  await waitFor(() => expect(post).toHaveBeenCalled());
  const rows = createBulk.mock.calls[0][0];
  expect(rows).toHaveLength(1);
  expect(rows[0].title).toBe('Finish the asset workflow');
  expect(rows[0].description).toBe('• Finish the asset workflow\n• Prepare the Gantt chart');
  expect(post.mock.calls[0][1].links).toEqual([{ line: 'Finish the asset workflow', ticketId: 't9' }, { line: 'Prepare the Gantt chart', ticketId: 't9' }]);
});

it('creates nothing until task type and due date are chosen', async () => {
  renderList(NOTE);
  fireEvent.click(screen.getByRole('button', { name: 'Make tickets' }));
  await screen.findByLabelText('Select Finish the asset workflow');
  fireEvent.click(screen.getByLabelText('Select Finish the asset workflow'));
  fireEvent.click(screen.getByRole('button', { name: 'One ticket' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Create ticket' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Task type is required');
  expect(screen.getByRole('alert')).toHaveTextContent('Due date is required');
  expect(createBulk).not.toHaveBeenCalled();
});
