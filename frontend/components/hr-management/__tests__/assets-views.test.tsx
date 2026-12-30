// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
const handoff = () => JSON.parse(window.sessionStorage.getItem('apex:new-asset-forms') ?? '{}');
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { ADMIN_ONLY, AssetsRegister, holderTag, rowActions } from '../assets/assets-register';
import { AssetsRequests, stageLabel, FORM_STATUS, WAITING_FORM_STATUSES, decideLock } from '../assets/assets-requests';
import type { AssetRequestRow, AssetsCan, AssetsRegisterData, AssetsRequestsData, RegisterAssetRow } from '../assets/assets-types';

const ADMIN: AssetsCan = { register: true, stockActions: true, adminActions: true };
const HR: AssetsCan = { register: true, stockActions: true, adminActions: false };
const LOCKED: AssetsCan = { register: true, stockActions: false, adminActions: false };

const row = (over: Partial<RegisterAssetRow> = {}): RegisterAssetRow => ({
  id: 'a-1', code: 'L001', typeId: 't-1', type: 'LAPTOP', hasSpecs: false, brandModel: 'Dell 5420', brand: null, model: null, specification: null, specs: null, serial: null,
  warrantyEndsOn: null, condition: null, entityName: null, ownership: 'OWNED', vendor: null,
  acquiredOn: null, cost: null, rent: null, status: 'AVAILABLE', state: 'SPARE', holder: null, since: null, allocationId: null, openRepairId: null,
  unclear: false, attention: false, chargerIncluded: false, notes: null, ...over,
});
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const kinds = (r: RegisterAssetRow, can: AssetsCan) => rowActions(r, can).map((a) => `${a.kind}${a.locked ? '!' : ''}`);

describe('register row actions', () => {
  // Mark missing / Found and Retire (Block 7 item 2) come last; Retire is greyed out ("Return it first") while someone holds the item.
  it('offers what fits the item state', () => {
    expect(kinds(row(), ADMIN)).toEqual(['story', 'edit', 'issue', 'repair', 'missing', 'retire']);
    expect(kinds(row({ state: 'IN_USE', allocationId: 'al-1', holder: { id: 'u-1', name: 'Asha Test', department: null } }), ADMIN)).toEqual(['story', 'edit', 'return', 'repair', 'missing', 'retire!']);
    expect(kinds(row({ state: 'WITH_LEAVER', allocationId: 'al-1' }), ADMIN)).toEqual(['story', 'edit', 'return', 'missing', 'retire!']);
    expect(kinds(row({ state: 'IN_REPAIR', openRepairId: 'r-1' }), ADMIN)).toEqual(['story', 'edit', 'back', 'missing', 'retire']);
    expect(kinds(row({ state: 'IN_USE', allocationId: 'al-1', unclear: true }), ADMIN)).toEqual(['story', 'edit', 'resolve', 'repair', 'missing', 'retire!']);
    expect(kinds(row({ state: 'LEFT' }), ADMIN)).toEqual(['story']);
  });
  it('HR without admin rights: issue, return and repair are open (question 7)', () => {
    expect(kinds(row(), HR)).toEqual(['story', 'edit', 'issue', 'repair', 'missing', 'retire']);
    expect(kinds(row({ state: 'IN_USE', allocationId: 'al-1', unclear: true }), HR)).toEqual(['story', 'edit', 'resolve', 'repair', 'missing', 'retire!']);
  });
  it('without stock rights the actions are greyed out with the reason, not hidden', () => {
    expect(kinds(row(), LOCKED)).toEqual(['story', 'edit', 'issue!', 'repair!', 'missing', 'retire']);
    expect(rowActions(row(), LOCKED).find((a) => a.kind === 'issue')?.locked).toBe('HR or admins only');
  });
});

describe('holder confirmation (owner, 14 Dec 2026)', () => {
  const held = (holderState: RegisterAssetRow['holderState'], id: string | null = 'u-1') =>
    row({ state: 'IN_USE', allocationId: 'al-1', holder: { id, name: 'Asha Test', department: null }, holderState });
  it('a name suggestion offers Confirm and Set holder; not confirmed offers Set holder only', () => {
    expect(kinds(held('NAME_SUGGESTED'), HR)).toEqual(['story', 'edit', 'confirm', 'holder', 'return', 'repair', 'missing', 'retire!']);
    expect(kinds(held('NOT_CONFIRMED', null), HR)).toEqual(['story', 'edit', 'holder', 'return', 'repair', 'missing', 'retire!']);
    expect(kinds(held('ID_MATCH'), HR)).not.toContain('confirm');
    expect(kinds(held('CONFIRMED'), HR)).not.toContain('holder');
  });
  it('tags the holder: suggested, or Holder not confirmed', () => {
    expect(holderTag(held('NAME_SUGGESTED'))).toBe('suggested');
    expect(holderTag(held('NOT_CONFIRMED', null))).toBe('Holder not confirmed');
    expect(holderTag(held('ID_MATCH'))).toBeNull();
    expect(holderTag(row())).toBeNull();
  });
});

const REG: AssetsRegisterData = {
  view: 'asset', assets: [row(), row({ id: 'a-2', code: 'L002', state: 'IN_USE', allocationId: 'al-2', holder: { id: 'u-2', name: 'Ravi Test', department: 'Ops' }, since: '2026-11-02' })],
  people: [], attentionCount: 0, total: 2, can: LOCKED, types: [{ id: 't-1', label: 'LAPTOP', codePrefix: 'L', hasSpecs: false }],
};
const noop = () => undefined;

describe('asset register', () => {
  it('shows greyed actions with the reason instead of hiding them, and "—" for no value', () => {
    withQuery(<AssetsRegister data={REG} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    // Every action sits behind the row's "⋯" button (owner, 17 Dec 2026).
    fireEvent.click(screen.getByRole('button', { name: 'Actions for L001' }));
    expect(screen.getByRole('menuitem', { name: 'Issue (HR or admins only)' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeEnabled();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for L002' }));
    expect(screen.getByRole('menuitem', { name: 'Return (HR or admins only)' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(within(screen.getByText('L001').closest('tr')!).getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText(/₹0/)).not.toBeInTheDocument();
  });
  it('admins get live buttons', () => {
    withQuery(<AssetsRegister data={{ ...REG, can: ADMIN }} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for L001' }));
    expect(screen.getByRole('menuitem', { name: 'Issue' })).toBeEnabled();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for L002' }));
    expect(screen.getByRole('menuitem', { name: 'Return' })).toBeEnabled();
  });
});

const req = (over: Partial<AssetRequestRow> = {}): AssetRequestRow => ({
  id: 'rq-1', code: 'AR-1', kind: 'New asset', person: { id: 'u-1', name: 'Asha Test', department: 'Ops' }, items: 'LAPTOP × 1', reason: 'Joining',
  raisedOn: '2026-11-28', waitingDays: 7, status: 'SUBMITTED', decision: null, via: 'ticket', open: true, ...over,
});

describe('requests', () => {
  it('tickets can be decided by HR; old-style rows need an admin', () => {
    expect(decideLock(req(), HR)).toBeUndefined();
    expect(decideLock(req({ via: 'legacy' }), HR)).toBe(ADMIN_ONLY);
    expect(decideLock(req({ via: 'legacy' }), ADMIN)).toBeUndefined();
    expect(decideLock(req({ open: false }), ADMIN)).toBe('Already decided');
  });
  it('asset forms: the stored statuses get their labels (PRINTED, SIGNED_COPY_RECEIVED); open ones are counted', () => {
    expect(Object.keys(FORM_STATUS)).toEqual(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED', 'COMPLETED', 'CANCELLED']);
    expect([...WAITING_FORM_STATUSES]).toEqual(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED']);
    const form = (id: string, status: string) => ({ id, code: id, purpose: 'ASSIGN', status, recipient: 'Asha Testname', sentOn: '2026-12-01', items: 1 });
    const data: AssetsRequestsData = { requests: [], forms: [form('AF-1', 'PRINTED'), form('AF-2', 'SIGNED_COPY_RECEIVED'), form('AF-3', 'COMPLETED')], movements: [], can: HR, alertDays: 3 };
    render(<AssetsRequests data={data} onDone={noop} />);
    expect(screen.getByText('Printed · waiting for signatures').closest('tr')!.textContent).toContain('AF-1');
    expect(screen.getByText('Signed copy uploaded').closest('tr')!.textContent).toContain('AF-2');
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '2 still open')).toBeInTheDocument();
  });
  it('a click on a row opens its ticket; its buttons and old Inventory rows do not', () => {
    mockRouter.push.mockClear();
    const data: AssetsRequestsData = { requests: [req({ ticketId: 't-1' }), req({ id: 'rq-2', code: 'AR-2', via: 'legacy', ticketId: null })], forms: [], movements: [], can: HR, alertDays: 3 };
    render(<AssetsRequests data={data} onDone={noop} />);
    expect(screen.getByRole('link', { name: 'AR-1' })).toHaveAttribute('href', '/tickets/t-1');
    fireEvent.click(screen.getByText('AR-2'));
    fireEvent.click(screen.getByRole('button', { name: 'Approve AR-1' }));
    expect(mockRouter.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText('Joining')[0]);
    expect(mockRouter.push).toHaveBeenCalledWith('/tickets/t-1');
  });
  it('waiting past the limit shows in red', () => {
    const data: AssetsRequestsData = { requests: [req(), req({ id: 'rq-2', code: 'AR-2', via: 'legacy', waitingDays: 1 })], forms: [], movements: [], can: HR, alertDays: 3 };
    render(<AssetsRequests data={data} onDone={noop} />);
    expect(screen.getByText('7 days').tagName).toBe('B');
    expect(screen.getByRole('button', { name: 'Approve AR-1' })).toBeEnabled();
    expect(screen.getAllByRole('button', { name: `Approve (${ADMIN_ONLY})` })[0]).toBeDisabled();
  });
  it('waiting for the manager (Block 7 item 8): HR cannot skip the step; Approve and Reject wait, with who on hover and under the buttons; never red', () => {
    const data: AssetsRequestsData = {
      requests: [req({ id: 'rq-m', code: 'AR-M', next: null, waitingForManager: 'Mira Testname', waitingDays: 9 })],
      counts: { waiting: 0, toHandOver: 0 }, forms: [], movements: [], can: HR, alertDays: 3,
    };
    render(<AssetsRequests data={data} onDone={jest.fn()} />);
    const why = 'Waiting for Mira Testname';
    expect(screen.getByRole('button', { name: `Approve (${why})` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `Reject (${why})` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `Approve (${why})` })).toHaveAttribute('title', why);
    // Visible, not only on hover.
    expect(screen.getByText(why, { selector: 'div' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /on behalf/ })).not.toBeInTheDocument();
    expect(screen.getByText('Waiting for manager')).toBeInTheDocument();
    expect(screen.getByText('9 days').tagName).not.toBe('B');
  });
  it('waiting for the manager: an admin approves or rejects ON BEHALF of the manager, and must give a reason', async () => {
    const post = api.post as jest.Mock;
    post.mockReset().mockResolvedValue({});
    const done = jest.fn();
    const data: AssetsRequestsData = {
      requests: [req({ id: 'rq-m', code: 'AR-M', next: null, waitingForManager: 'Mira Testname' })],
      counts: { waiting: 0, toHandOver: 0 }, forms: [], movements: [], can: ADMIN, alertDays: 3,
    };
    render(<AssetsRequests data={data} onDone={done} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve AR-M on behalf of Mira Testname' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Approve AR-M on behalf of Mira Testname/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve on behalf' }));
    expect(await within(dialog).findByText('Give the reason for deciding on behalf of Mira Testname.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Manager on long leave' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve on behalf' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('Approved AR-M on behalf of Mira Testname. It is with HR now.'));
    expect(post).toHaveBeenLastCalledWith('/asset-tickets/rq-m/manager-decision', { decision: 'APPROVED', reason: 'Manager on long leave' });
    expect(screen.getByRole('button', { name: 'Reject AR-M on behalf of Mira Testname' })).toBeEnabled();
  });
  it('the Form button: opens the linked form, sends one when it fits, or says why not', async () => {
    const data: AssetsRequestsData = {
      requests: [
        req({ id: 'rq-o', code: 'AR-O', open: false, decision: 'ACCEPTED', next: null, form: { kind: 'open', id: 'form-1', code: 'AF-7', status: 'SENT' } }),
        req({ id: 'rq-s', code: 'AR-S', open: false, decision: 'ACCEPTED', next: null, form: { kind: 'send', purposes: ['ASSIGN'] } }),
        req({ id: 'rq-n', code: 'AR-N', form: { kind: 'none', why: 'Approve the request first' } }),
      ],
      forms: [], movements: [], can: HR, alertDays: 3,
    };
    withQuery(<AssetsRequests data={data} onDone={noop} />);
    expect(screen.getByRole('link', { name: 'Form AF-7 for AR-O' })).toHaveAttribute('href', '/asset-forms/form-1');
    expect(screen.getByRole('button', { name: 'Form (Approve the request first)' })).toBeDisabled();
    // The request cannot be read: the page still opens, for that person and request.
    (api.get as jest.Mock).mockReset().mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Send a form for AR-S' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/analytics/hr/assets/forms/new'));
    expect(handoff().preset).toMatchObject({ recipientName: 'Asha Test', purposes: ['ASSIGN'], assetRequestId: 'rq-s' });
  });
  it('the Form button opens a return with the assets on the request already ticked', async () => {
    mockRouter.push.mockClear();
    (api.get as jest.Mock).mockReset().mockResolvedValue({ id: 'rq-s', kind: 'RETURN', decision: 'ACCEPTED', requester: { id: 'u-1', name: 'Asha Test' }, items: [{ assetId: 'a-2', assetCode: 'M-05', given: true }] });
    withQuery(<AssetsRequests data={{ requests: [req({ id: 'rq-s', code: 'AR-S', open: false, decision: 'ACCEPTED', next: null, form: { kind: 'send', purposes: ['HANDOVER'] } })], forms: [], movements: [], can: HR, alertDays: 3 }} onDone={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send a form for AR-S' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
    expect(api.get).toHaveBeenCalledWith('/asset-tickets/by-ticket/AR-S');
    expect(handoff().preset).toMatchObject({ purposes: ['HANDOVER'], returns: [{ id: 'a-2', code: 'M-05' }] });
  });
  it('+ New asset forms opens the New asset forms page', () => {
    (api.get as jest.Mock).mockReset().mockResolvedValue([]);
    const data: AssetsRequestsData = { requests: [], forms: [{ id: 'form-9', code: 'AF-9', purpose: 'ASSIGN', status: 'SENT', recipient: 'Asha Testname', sentOn: '2026-12-01', items: 1 }], movements: [], can: HR, alertDays: 3 };
    withQuery(<AssetsRequests data={data} onDone={noop} />);
    expect(screen.getByRole('link', { name: 'AF-9' })).toHaveAttribute('href', '/asset-forms/form-9');
    const open = screen.getByRole('button', { name: '+ New asset forms' });
    expect(open).toBeEnabled();
    fireEvent.click(open);
    expect(mockRouter.push).toHaveBeenCalledWith('/analytics/hr/assets/forms/new');
    expect(handoff()).not.toHaveProperty('preset');
    expect(handoff()).not.toHaveProperty('prefill');
  });
  it('a request with photos shows a "Photo" tag; one without does not (Block 7 item 3b)', () => {
    const data: AssetsRequestsData = {
      requests: [req({ id: 'rq-p', code: 'AR-P', photos: 2 }), req({ id: 'rq-n', code: 'AR-N', photos: 0 })],
      counts: { waiting: 2, toHandOver: 0 }, forms: [], movements: [], can: HR, alertDays: 3,
    };
    render(<AssetsRequests data={data} onDone={jest.fn()} />);
    expect(screen.getAllByText('Photo')).toHaveLength(1);
    expect(screen.getByText('Photo').closest('tr')!.textContent).toContain('AR-P');
  });
  it('office supplies: handed over waits for the employee, then Done', () => {
    const row = req({ kind: 'OFFICE_SUPPLY', open: false, decision: 'ACCEPTED', status: 'ACCEPTED', next: null, readyOn: '2026-12-02', handedOverOn: '2026-12-02' });
    expect(stageLabel(row)).toBe('Waiting for the employee to confirm');
    expect(stageLabel({ ...row, status: 'COMPLETED' })).toBe('Done');
    expect(stageLabel({ ...row, kind: 'ASSET_REQUEST' })).toBe('Handed over');
  });
  it('after approval: Ready to collect, then Handed over, with the design toasts; a transfer shows who it goes to', async () => {
    const post = api.post as jest.Mock;
    post.mockReset().mockResolvedValue({});
    const done = jest.fn();
    const data: AssetsRequestsData = {
      requests: [
        req({ next: 'decide', kindLabel: 'New item' }),
        req({ id: 'rq-3', code: 'AR-3', kind: 'GIVE_TO_COLLEAGUE', kindLabel: 'Give to a colleague', open: false, decision: 'ACCEPTED', status: 'ACCEPTED', next: null, form: { kind: 'send', purposes: ['HANDOVER', 'ASSIGN'], together: true }, transferTo: 'Ravi Test' }),
        req({ id: 'rq-4', code: 'AR-4', kind: 'ASSET_REQUEST', kindLabel: 'New item', open: false, decision: 'ACCEPTED', status: 'ACCEPTED', next: 'handover', readyOn: '2026-12-02' }),
        req({ id: 'rq-5', code: 'AR-5', kind: 'LOST_OR_STOLEN', kindLabel: 'Lost or stolen', open: false, decision: null, status: 'CANCELLED', next: null, lostOn: '2026-11-30', lostPlace: null, cancelledOn: '2026-12-01', cancelReason: 'Found it' }),
      ],
      counts: { waiting: 1, toHandOver: 1 },
      forms: [], movements: [], can: HR, alertDays: 3,
    };
    render(<AssetsRequests data={data} onDone={done} />);
    const head = screen.getByText(/waiting for a decision/).closest('span')!;
    expect(head.textContent).toBe('1 waiting for a decision · 1 to hand over');
    expect(screen.getByText('Give to a colleague')).toBeInTheDocument();
    expect(screen.queryByText('GIVE_TO_COLLEAGUE')).not.toBeInTheDocument();
    expect(screen.getByText('to Ravi Test')).toBeInTheDocument();
    expect(screen.getByText(/Last seen/)).toBeInTheDocument();
    expect(screen.getByText('Cancelled: Found it')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ready to collect AR-4' })).not.toBeInTheDocument();
    // New items reach the person's record through their asset form; Handed over says so.
    expect(screen.getByRole('button', { name: 'Handed over AR-4' })).toHaveAttribute('title', expect.stringContaining('asset form'));
    // Give to a colleague: one press sends each person their own form.
    post.mockResolvedValueOnce({ sent: [{ recipientName: 'Sana Test' }, { recipientName: 'Ravi Test' }] });
    const both = screen.getByRole('button', { name: 'Send forms for AR-3' });
    expect(both).toHaveTextContent('Send both forms');
    fireEvent.click(both);
    await waitFor(() => expect(done).toHaveBeenCalledWith('AR-3: forms sent to Sana Test and Ravi Test'));
    expect(post).toHaveBeenLastCalledWith('/asset-forms/transfer', { assetRequestId: 'rq-3' });
    fireEvent.click(screen.getByRole('button', { name: 'Handed over AR-4' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('AR-4 handed over · done'));
    expect(post).toHaveBeenLastCalledWith('/asset-tickets/rq-4/handed-over', {});
  });
  it('a failed step says why and keeps the button', async () => {
    (api.post as jest.Mock).mockReset().mockRejectedValue(Object.assign(new Error('Mark it ready first.'), { status: 409 }));
    const data: AssetsRequestsData = { requests: [req({ id: 'rq-4', code: 'AR-4', open: false, decision: 'ACCEPTED', next: 'handover' })], forms: [], movements: [], can: HR, alertDays: 3 };
    render(<AssetsRequests data={data} onDone={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Handed over AR-4' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Mark it ready first.');
    expect(screen.getByRole('button', { name: 'Handed over AR-4' })).toBeEnabled();
  });
});
