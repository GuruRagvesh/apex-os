// The project page (project space): six tabs, what each person sees, and what each action sends. Every name is made up.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockApi = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
jest.mock('@apex/shared-auth', () => ({ api: new Proxy({}, { get: (_t, k: string) => (mockApi as any)[k] }), unwrap: (p: unknown) => p, API_BASE_URL: '', pollWhileHealthy: () => false }));
let mockUser: any;
jest.mock('@apex/core-identity', () => ({ useAuthStore: (pick?: any) => (pick ? pick({ user: mockUser }) : { user: mockUser }) }));
let mockQuery = '';
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'p1' }), usePathname: () => '/projects/p1', useSearchParams: () => new URLSearchParams(mockQuery), useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
}));
jest.mock('@apex/operations-tickets-lifecycle/components/ticket-creation-gate', () => ({ CreateTicketLink: ({ href, children }: any) => <a href={href}>{children}</a> }));

import ProjectDetailScreen from '../screens/ProjectDetailScreen';

const NUMBERS = { dueThisWeek: 2, late: 1, stale: 3, noDueDate: 4, sentBack: 5, waitingForDecision: 6, accepted: 7 };
const ticket = (id: string, over: object = {}) => ({ id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, status: 'OPEN', priority: 'MEDIUM', type: 'TASK', projectStageId: null, createdById: 'x', assignedToId: 'x', createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', ...over });
let project: any;
let answers: Record<string, unknown>;

const open = async (tab = '') => {
  mockQuery = tab ? `tab=${tab}` : '';
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProjectDetailScreen /></QueryClientProvider>);
  await screen.findByRole('heading', { level: 1, name: 'Example rollout' });
};

beforeEach(() => {
  mockUser = { id: 'u1', role: 'EMPLOYEE' };
  mockReplace.mockReset();
  Object.values(mockApi).forEach((f) => f.mockReset().mockResolvedValue({}));
  project = {
    id: 'p1', projectId: 'PRJ-1', name: 'Example rollout', status: 'ACTIVE', priority: 'MEDIUM', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', progress: 0,
    members: [{ id: 'm1', userId: 'u2', role: 'OWNER', user: { id: 'u2', name: 'Asha Example' } }], tickets: [],
  };
  answers = { space: { client: null, deal: null, canEdit: false, canLink: false, numbers: NUMBERS }, activity: [], stages: [], notes: [], files: { files: [], hidden: 0 }, timeline: { items: [], next: null } };
  mockApi.get.mockImplementation(async (url: string) => (url === '/projects/p1' ? project : answers[url.replace('/projects/p1/', '')]));
});

describe('overview', () => {
  it('shows the project\'s own numbers, the client and the owner; no deal means no deal rows', async () => {
    answers.space = { ...(answers.space as object), client: { id: null, name: 'Example Client' } };
    await open();
    for (const [label, value] of [['Due this week', '2'], ['Late', '1'], ['Stale', '3'], ['Sent back', '5'], ['Waiting for a decision', '6'], ['Accepted', '7'], ['No due date', '4']]) {
      await waitFor(() => expect(screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent).toBe(value));
    }
    expect(screen.getByText('Example Client').closest('a')).toBeNull();
    expect(screen.getByText('Asha Example')).toBeTruthy();
    expect(screen.queryByText('Deal value')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Link to client and deal' })).toBeNull();
  });

  it('shows "—", never 0, when the numbers could not be read', async () => {
    mockApi.get.mockImplementation(async (url: string) => { if (url.endsWith('/space')) throw { status: 500 }; return url === '/projects/p1' ? project : []; });
    await open();
    await screen.findByText('The numbers and the client could not be loaded.');
    expect(screen.getByText('Late', { selector: 'dt' }).nextElementSibling?.textContent).toBe('—');
  });

  it('says Hidden, not "Not recorded", for the value and payment a person may not see', async () => {
    answers.space = { client: { id: 'c1', name: 'Example Client' }, deal: { id: 'd1', leadId: 'l1', stage: 'Won', wonAt: null, value: null }, canEdit: false, canLink: false, numbers: NUMBERS };
    await open();
    expect(await screen.findAllByText('Hidden')).toHaveLength(2);
    expect(screen.queryByText('Not recorded')).toBeNull();
  });

  it('shows the deal to a person who may see it, and links a won deal', async () => {
    answers.space = { client: { id: 'c1', name: 'Example Client' }, deal: { id: 'd1', leadId: 'l1', stage: 'Won', wonAt: '2026-12-18T10:00:00Z', paymentStatus: null, value: 125000 }, canEdit: true, canLink: true, numbers: NUMBERS };
    answers['link-options'] = { clients: [], deals: [] };
    await open();
    expect(await screen.findByText('₹1,25,000')).toBeTruthy();
    expect(screen.getByText('Not recorded')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Example Client' }).getAttribute('href')).toBe('/sales-crm/clients/c1');
    fireEvent.click(screen.getByRole('button', { name: 'Link to client and deal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockApi.put).toHaveBeenCalledWith('/projects/p1/links', { dealId: 'd1', clientId: null }));
  });
});

it('keeps the open tab in the address', async () => {
  await open();
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Board', 'Timeline', 'Notes and decisions', 'Files', 'People']);
  fireEvent.click(screen.getByRole('tab', { name: 'Files' }));
  expect(mockReplace).toHaveBeenCalledWith('/projects/p1?tab=files', { scroll: false });
});

describe('board', () => {
  it('by status: a move goes through the ticket\'s own rules', async () => {
    mockUser = { id: 'u1', role: 'EMPLOYEE' };
    project.tickets = [ticket('a', { assignedToId: 'u1' }), ticket('b', { status: 'CLOSED' })];
    await open('board');
    const lane = (name: string) => within(screen.getByRole('list', { name: `${name} tickets` }));
    expect(lane('Open').getByText('Ticket a')).toBeTruthy();
    expect(lane('Done').getByText('Ticket b')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'In progress' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Move TKT-a to another lane' }));
    const menu = within(screen.getByRole('group', { name: 'Move TKT-a to' }));
    expect(menu.getAllByRole('button').map((b) => b.textContent)).toEqual(['In progress', 'Under review', 'Done']);
    fireEvent.click(menu.getByRole('button', { name: 'In progress' }));
    await waitFor(() => expect(mockApi.patch.mock.calls[0]).toEqual(['/tickets/a/status', expect.objectContaining({ status: 'IN_PROGRESS' })]));
  });

  it('by stage: a ticket moves into a stage of the project', async () => {
    project.tickets = [ticket('a', { assignedToId: 'u1' })];
    answers.stages = [{ id: 's1', name: 'Design', _count: { tickets: 0 } }];
    await open('board');
    fireEvent.click(screen.getByRole('tab', { name: 'By stage' }));
    await screen.findByRole('heading', { name: 'Design' });
    fireEvent.click(screen.getByRole('button', { name: 'Move TKT-a to another lane' }));
    fireEvent.click(screen.getByRole('button', { name: 'Design' }));
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalledWith('/projects/p1/tickets/a/stage', { stageId: 's1' }));
  });

  it('Escape closes the move menu without moving', async () => {
    project.tickets = [ticket('a', { assignedToId: 'u1' })];
    await open('board');
    const opener = screen.getByRole('button', { name: 'Move TKT-a to another lane' });
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Done' }), { key: 'Escape' });
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(opener);
    expect(mockApi.patch).not.toHaveBeenCalled();
  });

  it('a ticket in review has no move menu: it is decided on its own page', async () => {
    project.tickets = [ticket('a', { assignedToId: 'u1', status: 'REVIEW' })];
    await open('board');
    expect(screen.queryByRole('button', { name: /Move TKT-a/ })).toBeNull();
  });

  it('offers no move on somebody else\'s ticket', async () => {
    project.tickets = [ticket('a')];
    await open('board');
    expect(screen.queryByRole('button', { name: /Move TKT-a/ })).toBeNull();
  });
});

it('timeline: sales entries are marked, tickets are linked, and older entries load on request', async () => {
  mockApi.get.mockImplementation(async (url: string, config?: any) => {
    if (url === '/projects/p1') return project;
    if (!url.endsWith('/timeline')) return answers[url.replace('/projects/p1/', '')];
    return config.params.before
      ? { items: [{ id: 'p', kind: 'PROJECT', at: '2026-12-01T10:00:00Z', actor: null, text: 'Project created' }], next: null }
      : { items: [
        { id: 'e', kind: 'EVENT', at: '2026-12-20T10:00:00Z', actor: 'Asha Example', event: { action: 'TICKET_CREATED', entityType: 'Ticket', entityId: 'a', metadata: { ticketId: 'TKT-a' } } },
        { id: 's', kind: 'SALES', at: '2026-12-18T10:00:00Z', actor: null, text: 'Deal won' },
      ], next: '2026-12-18T10:00:00.000Z' };
  });
  await open('timeline');
  expect((await screen.findByRole('link', { name: 'TKT-a' })).getAttribute('href')).toBe('/tickets/a');
  expect(screen.getByText(/Deal won/).textContent).toBe('Sales Deal won');
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
  expect(await screen.findByText('Project created')).toBeTruthy();
});

describe('notes and decisions', () => {
  const note = (over: object) => ({ id: 'n1', kind: 'DECISION', body: 'We go with plan B', pinned: false, createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', author: { id: 'u2', name: 'Asha Example' }, canEdit: false, canPin: false, canDelete: false, ...over });

  it('records a decision and pins one', async () => {
    answers.notes = [note({ canPin: true })];
    await open('notes');
    fireEvent.click(await screen.findByRole('button', { name: 'Pin' }));
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalledWith('/projects/p1/notes/n1', { pinned: true }));
    fireEvent.change(screen.getByLabelText('New note or decision'), { target: { value: 'Launch in May' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Decision' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith('/projects/p1/notes', { body: 'Launch in May', kind: 'DECISION' }));
  });

  it('an archived project offers no writing', async () => {
    project.status = 'ARCHIVED';
    answers.notes = [note({ canPin: true, canDelete: true })];
    await open('notes');
    await screen.findByText('We go with plan B');
    expect(screen.queryByLabelText('New note or decision')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pin' })).toBeNull();
  });
});

it('files: project files and ticket attachments together, with what is hidden said in words', async () => {
  const file = { size: 2048, createdAt: '2026-12-20T10:00:00Z', uploadedBy: null, ticket: null, canDelete: false };
  answers.files = { files: [{ ...file, id: 'f1', source: 'PROJECT', filename: 'plan.pdf', canDelete: true }, { ...file, id: 'f2', source: 'TICKET', filename: 'proof.png', ticket: { id: 'a', ticketId: 'TKT-a', title: 'Ticket a' } }], hidden: 2 };
  await open('files');
  expect(await screen.findByText('plan.pdf')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'TKT-a' })).toBeTruthy();
  expect(screen.getByText('2 more on tickets you cannot open.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Delete proof.png' })).toBeNull();
  const input = screen.getByLabelText(/Add file/);
  fireEvent.change(input, { target: { files: [new File(['x'], 'new.txt', { type: 'text/plain' })] } });
  await waitFor(() => expect(mockApi.post.mock.calls[0]?.[0]).toBe('/projects/p1/files'));
});
