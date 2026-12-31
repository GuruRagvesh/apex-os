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
jest.mock('../../../assets/waiting-form-dialog', () => ({ OpenAssetForm: ({ className, children }: any) => <div data-testid="form-row" className={className}>{children}</div> }));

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

describe('asset ticket panel: office supplies handed over', () => {
  beforeEach(() => post.mockReset().mockResolvedValue({}));
  const supply: AssetTicket = { ...DATA, kind: 'SUPPLY', kindLabel: 'Office supplies', manager: null, decision: 'ACCEPTED', status: 'ACCEPTED' };

  it.each([['I have received it', 'collected'], ['Not received', 'not-received']])('the employee answers: %s', async (name, path) => {
    show({ ...supply, canCollect: true, canNotReceived: true });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
    expect(post).toHaveBeenCalledWith(`/asset-tickets/rq-1/${path}`, {});
  });

  it('HR has nothing to press while it waits for the employee', () => {
    show({ ...supply, canCollect: false, canNotReceived: false, canHandOver: false });
    for (const name of ['I have received it', 'Not received', 'Handed over']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});

describe('asset ticket panel: on hold, and HR cancels', () => {
  const held: AssetTicket = { ...DATA, kind: 'RETURN', kindLabel: 'Return', manager: null, canDecide: true, hrCancel: 'ALL', reasons: { DUPLICATE: 'Duplicate request', OTHER: 'Other' }, formPurposes: ['HANDOVER'],
    items: [{ assetType: 'USB', assetId: 'a-1', assetCode: 'OTH-05' }], hold: { text: 'OTH-05 is on TKT-9.', ticketCode: 'TKT-9', ticketId: 't-9' } };
  beforeEach(() => post.mockReset().mockResolvedValue({}));

  it('says why it waits, links the other ticket, and cannot be approved; Reject stays', () => {
    show(held);
    expect(screen.getByRole('status')).toHaveTextContent('On hold. OTH-05 is on TKT-9.');
    expect(screen.getByRole('link', { name: 'Open TKT-9' })).toHaveAttribute('href', '/tickets/t-9');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
  });

  it('HR cancels it with a reason', async () => {
    show(held);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Cancel request' }).at(-1)!); });
    expect(post).toHaveBeenCalledWith('/asset-tickets/rq-1/hr-cancel', { reason: 'DUPLICATE', note: undefined });
  });

  it('the employee sees the wait but gets no link and no cancel', () => {
    show({ ...held, canDecide: false, hrCancel: null, hold: { ...held.hold!, ticketId: null } });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).not.toBeInTheDocument();
  });
});

describe('asset ticket panel: an item left off the last form', () => {
  const approved = { ...DATA, decision: 'ACCEPTED' as const, manager: null, canSendForms: true, reasons: { NOT_IN_STOCK: 'Not in stock', OTHER: 'Other' }, needs: [{ key: 'DESKTOP', label: 'DESKTOP', approved: 1, picked: 0, remaining: 1 }] };
  beforeEach(() => post.mockReset().mockResolvedValue({}));

  it('HR can close the request without it, with a reason', async () => {
    show({ ...approved, leftToGive: ['DESKTOP'] });
    fireEvent.click(screen.getByRole('button', { name: 'Close without Desktop' }));
    expect(post).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close without it' })); });
    expect(post).toHaveBeenCalledWith('/asset-tickets/rq-1/close-left', { reason: 'NOT_IN_STOCK', note: undefined });
  });

  it('nothing was left off: only Assign assets', () => {
    show(approved);
    expect(screen.getByRole('button', { name: 'Assign assets' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Close without/ })).not.toBeInTheDocument();
  });
});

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

describe('asset ticket panel: what HR clicks next', () => {
  const form = (status: string) => ({ id: 'f-1', formCode: 'AF-1', purpose: 'HANDOVER', status, isRecipient: false }) as any;
  const repair = { ...DATA, kind: 'REPAIR' as const, decision: 'ACCEPTED' as const, manager: null, formPurposes: ['HANDOVER'] as any, canSendForms: true };

  it('only a filled handover form pulses and says Check in assets', () => {
    const { unmount } = show({ ...repair, forms: [form('SUBMITTED')] });
    expect(screen.getByTestId('form-row')).toHaveClass('apex-next-step');
    expect(screen.getByText('Check in assets')).toBeInTheDocument();
    unmount();
    for (const status of ['SENT', 'COMPLETED', 'CANCELLED']) {
      const view = show({ ...repair, forms: [form(status)] });
      expect(screen.getByTestId('form-row')).not.toHaveClass('apex-next-step');
      expect(screen.queryByText('Check in assets')).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('give to a colleague: both forms go from one button, each row names its person, a reported problem pulses', () => {
    const give = { ...DATA, kind: 'TRANSFER' as const, decision: 'ACCEPTED' as const, manager: null, formPurposes: [], canSendForms: false, forms: [], transferForms: ['HANDOVER', 'ASSIGN'] as any };
    const first = show(give);
    expect(screen.getByRole('button', { name: 'Send both forms' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close without giving it' })).toBeInTheDocument();
    first.unmount();
    const forms = [{ ...form('COMPLETED'), recipientName: 'Sana Test' }, { id: 'f-2', formCode: 'AF-2', purpose: 'ASSIGN', status: 'SUBMITTED', recipientName: 'Ravi Test' }] as any;
    const second = show({ ...give, forms, transferForms: [] });
    expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument();
    const rows = screen.getAllByTestId('form-row');
    expect(rows[0]).toHaveTextContent('Handover form · Sana Test');
    expect(rows[0]).not.toHaveClass('apex-next-step');
    expect(rows[1]).toHaveTextContent('Issuance form · Ravi Test');
    expect(rows[1]).toHaveClass('apex-next-step');
    expect(screen.getByText('Check the problem')).toBeInTheDocument();
    second.unmount();
    // The employee has neither button.
    show({ ...give, transferForms: null });
    expect(screen.queryByRole('button', { name: /Send|Close/ })).not.toBeInTheDocument();
  });

  it('Change asset shows only while the employee may still change it; the item says what it was', () => {
    const give = { ...DATA, kind: 'TRANSFER' as const, manager: null, items: [{ assetType: 'USB', assetCode: 'OTH-05', assetId: 'a' }] };
    const first = show({ ...give, canChangeAsset: true });
    expect(screen.getByRole('button', { name: 'Change asset' })).toBeInTheDocument();
    first.unmount();
    show({ ...give, canChangeAsset: false, items: [{ assetType: 'MOUSE', assetCode: 'M-05', assetId: 'b', changedFrom: { assetCode: 'OTH-05', assetType: 'USB' } }] });
    expect(screen.queryByRole('button', { name: 'Change asset' })).not.toBeInTheDocument();
    expect(screen.getByText('Changed from OTH-05 · Usb')).toBeInTheDocument();
  });

  it('the employee sees no pulse on a form HR has to check in', () => {
    show({ ...repair, canSendForms: false, forms: [{ ...form('SUBMITTED'), isRecipient: true }] });
    expect(screen.getByTestId('form-row')).not.toHaveClass('apex-next-step');
    expect(screen.queryByText('Check in assets')).not.toBeInTheDocument();
  });
});
