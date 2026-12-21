// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * The ticket page's asset panel and the manager step (Block 7 item 8): only the stored
 * manager gets Approve / Not approve (the server decides who that is); HR sees who it is
 * waiting for and no HR buttons yet. Synthetic data only.
 */
const post = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: (...a: unknown[]) => post(...a), patch: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../../../assets/new-asset-forms', () => ({ openNewAssetForms: jest.fn() }));
jest.mock('../../../assets/waiting-form-dialog', () => ({ OpenAssetForm: () => null }));

jest.mock('../asset-ticket-photos', () => ({ AssetTicketPhotos: () => null }));
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AssetTicketView, type AssetTicket } from '../asset-ticket-panel';

const DATA: AssetTicket = {
  id: 'rq-1', kind: 'NEW', kindLabel: 'New asset', status: 'SUBMITTED', createdAt: '2026-12-08T05:00:00.000Z',
  items: [{ assetType: 'LAPTOP', quantity: 1 }], returnReason: null, lastWorkingDay: null, handlerName: 'Hema Testname',
  requester: { id: 'emp-1', name: 'Asha Testname', department: 'Ops' },
  decision: null, decisionNote: null, decidedByName: null, decidedAt: null,
  stages: [
    { key: 'REQUESTED', label: 'Requested', state: 'done', at: '2026-12-08T05:00:00.000Z' },
    { key: 'MANAGER', label: 'Manager approval', state: 'current', at: null, hint: 'Waiting for Mira Testname', by: 'Mira Testname' },
    { key: 'DECISION', label: 'HR approved', state: 'todo', at: null },
  ],
  completed: false, forms: [], reasons: {}, canDecide: false, canSendForms: false, formPurposes: ['ASSIGN'],
  manager: { name: 'Mira Testname', decision: null, decidedAt: null, note: null, skipped: false },
};
const show = (data: AssetTicket) => render(
  <QueryClientProvider client={new QueryClient()}>
    <AssetTicketView ticket={{ id: 't-1', ticketId: 'TKT-1', title: 'Laptop', priority: 'MEDIUM' }} data={data} activity={null} />
  </QueryClientProvider>,
);

describe('asset ticket panel: manager step', () => {
  beforeEach(() => post.mockReset().mockResolvedValue({}));

  it('the stored manager approves or does not approve, with an optional note', async () => {
    show({ ...DATA, canManagerDecide: true });
    expect(screen.queryByRole('button', { name: 'Partially approve' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Note for the employee and HR'), { target: { value: 'Fine by me' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Approve' })); });
    expect(post).toHaveBeenCalledWith('/asset-tickets/rq-1/manager-decision', { decision: 'APPROVED', note: 'Fine by me' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Not approve' })); });
    expect(post).toHaveBeenLastCalledWith('/asset-tickets/rq-1/manager-decision', { decision: 'REJECTED' });
  });

  it('anyone else (HR included) sees who it waits for, and no decision buttons', () => {
    show({ ...DATA, canManagerDecide: false });
    expect(screen.getByText('Waiting for the manager (Mira Testname)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Waiting for HR/)).not.toBeInTheDocument();
  });

  it('after the manager approved: who, when and the note, then HR', () => {
    show({
      ...DATA,
      manager: { name: 'Mira Testname', decision: 'APPROVED', decidedAt: '2026-12-08T06:00:00.000Z', note: 'Fine by me', skipped: false },
      stages: [DATA.stages[0], { key: 'MANAGER', label: 'Manager approved', state: 'done', at: '2026-12-08T06:00:00.000Z', by: 'Mira Testname', note: 'Fine by me' }, { ...DATA.stages[2], state: 'current', hint: 'Waiting for HR' }],
    });
    expect(screen.getByText(/^Manager approved · Mira Testname · .* · Fine by me$/)).toBeInTheDocument();
    expect(screen.getByText('Waiting for HR (Hema Testname)')).toBeInTheDocument();
    // The progress has a wide and a phone layout (one hidden by CSS), so the step shows twice.
    expect(screen.getAllByText(/^Mira Testname · /).length).toBeGreaterThan(0);
  });
});
