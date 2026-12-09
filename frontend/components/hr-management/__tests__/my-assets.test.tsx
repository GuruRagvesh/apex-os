// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('@apex/core-identity', () => ({ useAuthStore: () => ({ user: null, hasHydrated: false }) }));
import { act, fireEvent, render, screen } from '@testing-library/react';
import { chooseOption, selectedLabel } from '@/__tests__/helpers/select-helpers';
import { IN_REPAIR_NOTE, initialMyAssetsTab, MyAssetsView, NO_FORM_NOTE, SIGN_NOTE, ticketBody, toMyReqs, trackerSteps, typeName, type MyAssetsData, type MyReq } from '../assets/my-assets';

const DATA: MyAssetsData = {
  me: { name: 'Asha Test', designation: 'Trainer', department: 'Ops', employeeCode: 'E-1', manager: null },
  items: [{ assetId: 'a1', tag: 'L-1', type: 'LAPTOP', brandModel: 'Dell 5420', spec: 'i5', since: '13 Jan 2026', inRepair: false }],
  types: ['LAPTOP', 'MONITOR'], handler: 'Hana HR', requests: [],
};

describe('My assets page', () => {
  it('shows the person, every request kind is open, and never a "Preview as"', () => {
    render(<MyAssetsView data={DATA} onSend={jest.fn()} />);
    expect(screen.getByText('Asha Test')).toBeInTheDocument();
    expect(screen.getByText('Manager: —')).toBeInTheDocument();
    expect(screen.queryByText(/preview as/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/HR view/)).not.toBeInTheDocument();
    for (const n of [/New item/, /Replacement/, /Repair or damage/, /Return/, /Give to a colleague/, /Lost or stolen/]) expect(screen.getByRole('button', { name: n })).toBeEnabled();
    expect(screen.queryByText(/Repair opens later/)).not.toBeInTheDocument();
  });
  it('repair or damage: what is wrong (one or more), a note, then the ticket body', async () => {
    const onSend = jest.fn().mockResolvedValue({ ticketCode: 'TKT-3' });
    render(<MyAssetsView data={DATA} onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: /Repair or damage/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('What’s wrong?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    // A disabled Next says why (owner rule: every disabled control shows its reason).
    expect(screen.getByRole('button', { name: 'Next' })).toHaveAttribute('title', expect.stringMatching(/what is wrong/i));
    fireEvent.click(screen.getByRole('button', { name: 'Battery' }));
    fireEvent.click(screen.getByRole('button', { name: 'Screen' }));
    fireEvent.change(screen.getByPlaceholderText(/shuts down/), { target: { value: 'Drains in an hour' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Problem')).toBeInTheDocument();
    expect(screen.getByText('Battery, Screen')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText('Request TKT-3 sent to HR');
    expect(onSend).toHaveBeenCalledWith({ title: 'Repair or damage', description: 'Problem: Battery, Screen. Drains in an hour', priority: 'MEDIUM', kind: 'REPAIR', items: [{ assetId: 'a1', problem: 'Battery, Screen — Drains in an hour' }] });
  });
  it('needed by is a working date on new items, sent with the request and shown on the check step', async () => {
    const onSend = jest.fn().mockResolvedValue({ ticketCode: 'TKT-4' });
    render(<MyAssetsView data={DATA} onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: /New item/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByText('Laptop'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    const by = screen.getByLabelText('Needed by');
    expect(by).toBeEnabled();
    expect(screen.queryByText(/schema change/)).not.toBeInTheDocument();
    fireEvent.change(by, { target: { value: '2099-01-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Work needs it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(/Normal · by 15 Jan 2099/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText('Request TKT-4 sent to HR');
    expect(onSend.mock.calls[0][0]).toMatchObject({ kind: 'NEW', neededBy: '2099-01-15' });
  });
  it('give to a colleague: one item, the reason and the colleague, then the ticket body', async () => {
    const onSend = jest.fn().mockResolvedValue({ ticketCode: 'TKT-2' });
    render(<MyAssetsView data={{ ...DATA, colleagues: [{ id: 'u-9', name: 'Person One', department: 'Sales' }] }} onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: /Give to a colleague/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Changing teams' }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    chooseOption('Give to', 'Person One · Sales');
    expect(selectedLabel('Give to')).toBe('Person One · Sales');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Person One · Sales')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText('Request TKT-2 sent to HR');
    expect(onSend).toHaveBeenCalledWith({ title: 'Give to a colleague', description: 'Why: Changing teams', priority: 'MEDIUM', kind: 'TRANSFER', items: [{ assetId: 'a1' }], transferToUserId: 'u-9' });
  });
  it('lost or stolen asks when it was last seen (required) and where (optional)', () => {
    render(<MyAssetsView data={DATA} onSend={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Lost or stolen/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stolen' }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByPlaceholderText('e.g. Client office')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('When did you last see it?'), { target: { value: '2026-12-01' } });
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });
  it('My requests: Cancel only while waiting, with a required reason', async () => {
    const onCancel = jest.fn().mockResolvedValue(undefined);
    const reqs = [
      { id: 'TKT-5', rowId: 'r5', kind: 'New', items: ['Laptop'], daysAgo: 1, urgent: false, state: 'p' as const, reason: 'Why: Work', hrNote: null, canCancel: true },
      { id: 'TKT-6', rowId: 'r6', kind: 'Give to a colleague', items: ['Laptop'], to: 'Person One', daysAgo: 2, urgent: false, state: 'y' as const, reason: '', hrNote: null, canCancel: false },
    ];
    render(<MyAssetsView data={{ ...DATA, requests: reqs }} onSend={jest.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: /My requests/ }));
    expect(screen.getAllByRole('button', { name: /^Cancel/ })).toHaveLength(1);
    expect(screen.getByText('to Person One')).toBeInTheDocument();
    expect(screen.getAllByText('Ready to collect').length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel TKT-5' }));
    const confirm = screen.getByRole('button', { name: 'Cancel request' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Why are you cancelling?'), { target: { value: 'Got one from my team' } });
    fireEvent.click(confirm);
    await screen.findByText('Request cancelled');
    expect(onCancel).toHaveBeenCalledWith('r5', 'Got one from my team');
  });
  it('a new-item request walks the four steps and sends the ticket body', async () => {
    const onSend = jest.fn().mockResolvedValue({ ticketCode: 'TKT-1' });
    render(<MyAssetsView data={DATA} onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: /New item/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByText('Laptop'));
    fireEvent.click(screen.getByRole('button', { name: 'One more Laptop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Work needs it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Urgent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: 'Draw' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Draw' })).toHaveAttribute('title', SIGN_NOTE);
    expect(screen.getByText('Your manager, then HR (Hana HR)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText('Request TKT-1 sent to HR');
    expect(onSend).toHaveBeenCalledWith({ title: 'New asset request', description: 'Why: Work needs it', priority: 'URGENT', kind: 'NEW', items: [{ assetType: 'LAPTOP', quantity: 2 }] });
  });
  describe('photos (Block 7 item 3b)', () => {
    const img = (name: string, type = 'image/jpeg', size = 10) => new File([new Uint8Array(size)], name, { type });
    const toDetails = () => {
      fireEvent.click(screen.getByRole('button', { name: /Lost or stolen/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      fireEvent.click(screen.getByRole('button', { name: 'Stolen' }));
      fireEvent.change(screen.getByLabelText('When did you last see it?'), { target: { value: '2026-12-01' } });
    };

    it('no picker when photos cannot be uploaded (dev fixture)', () => {
      render(<MyAssetsView data={DATA} onSend={jest.fn()} />);
      toDetails();
      expect(screen.queryByLabelText('Photo (optional)')).not.toBeInTheDocument();
    });

    it('refuses a wrong type, an oversize file and a sixth photo, with a line each', () => {
      render(<MyAssetsView data={DATA} onSend={jest.fn()} onPhotos={jest.fn()} />);
      toDetails();
      const input = screen.getByLabelText('Photo (optional)');
      expect(input).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
      fireEvent.change(input, { target: { files: [img('a.jpg'), img('doc.pdf', 'application/pdf'), img('big.png', 'image/png', 5 * 1024 * 1024 + 1)] } });
      expect(screen.getByText('a.jpg')).toBeInTheDocument();
      expect(screen.getByText(/doc\.pdf: Photos must be JPEG, PNG or WebP/)).toBeInTheDocument();
      expect(screen.getByText(/big\.png: .*5 MB/)).toBeInTheDocument();
      fireEvent.change(input, { target: { files: [img('b.jpg'), img('c.jpg'), img('d.jpg'), img('e.jpg'), img('f.jpg')] } });
      expect(screen.getByText(/f\.jpg: At most 5 photos/)).toBeInTheDocument();
      expect(screen.queryByText('f.jpg')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Remove a.jpg' }));
      expect(screen.queryByText('a.jpg')).not.toBeInTheDocument();
    });

    it('uploads after the ticket is created; a failed photo is shown per file and the ticket is kept', async () => {
      const onSend = jest.fn().mockResolvedValue({ ticketCode: 'TKT-7', requestId: 'rq-7' });
      const onPhotos = jest.fn().mockResolvedValue(['b.jpg: This photo is already on the request.']);
      render(<MyAssetsView data={DATA} onSend={onSend} onPhotos={onPhotos} />);
      toDetails();
      const a = img('a.jpg');
      const b = img('b.jpg');
      fireEvent.change(screen.getByLabelText('Photo (optional)'), { target: { files: [a, b] } });
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByText('2 photos')).toBeInTheDocument();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send request' })); });
      expect(onSend).toHaveBeenCalledTimes(1);
      expect(onPhotos).toHaveBeenCalledWith('rq-7', [a, b]);
      expect(onSend.mock.invocationCallOrder[0]).toBeLessThan(onPhotos.mock.invocationCallOrder[0]);
      expect(await screen.findByText('Request TKT-7 sent to HR')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Request TKT-7 was sent, but some photos were not added');
      expect(screen.getByRole('alert')).toHaveTextContent('b.jpg: This photo is already on the request.');
    });

    it('a request without photos never calls the photo upload', async () => {
      const onSend = jest.fn().mockResolvedValue({ ticketCode: 'TKT-8', requestId: 'rq-8' });
      const onPhotos = jest.fn();
      render(<MyAssetsView data={DATA} onSend={onSend} onPhotos={onPhotos} />);
      toDetails();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send request' })); });
      expect(await screen.findByText('Request TKT-8 sent to HR')).toBeInTheDocument();
      expect(onPhotos).not.toHaveBeenCalled();
    });
  });
  it('What I have: Report problem opens the repair details for that item; Return opens the return details', () => {
    render(<MyAssetsView data={DATA} onSend={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'What I have' }));
    fireEvent.click(screen.getByRole('button', { name: 'Report problem' }));
    expect(screen.getByText('What’s wrong?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What I have' }));
    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    expect(screen.getByText('Condition of Laptop L-1')).toBeInTheDocument();
  });
  it('What I have: an item already in repair cannot be reported, replaced or returned, and says why', () => {
    render(<MyAssetsView data={{ ...DATA, items: [{ ...DATA.items[0], inRepair: true }] }} onSend={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'What I have' }));
    for (const name of ['Report problem', 'Replace', 'Return']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
      expect(screen.getByRole('button', { name })).toHaveAttribute('title', IN_REPAIR_NOTE);
    }
  });
});

describe('request bodies and rows', () => {
  it('return: condition per item; leaving needs the last working day', () => {
    expect(ticketBody('return', ['a1'], {}, { why: 'Leaving the company', lwd: '2026-12-31', cond: { a1: 'DAMAGED' } }))
      .toEqual({ title: 'Asset return', description: 'Why: Leaving the company', priority: 'MEDIUM', kind: 'RETURN', items: [{ assetId: 'a1', condition: 'DAMAGED' }], returnReason: 'LEAVING', lastWorkingDay: '2026-12-31' });
    expect(ticketBody('replace', ['a1'], {}, { why: 'Too slow for my work', txt: 'Freezes' }).items).toEqual([{ assetId: 'a1', problem: 'Too slow for my work — Freezes' }]);
  });
  it('stored requests map to the steps; type names read as words', () => {
    const [q] = toMyReqs([{ id: 'x', requestCode: 'TKT-9', requestType: 'ASSET_REQUEST', requestedAssetType: 'LAPTOP', requestedItems: [{ assetType: 'LAPTOP', quantity: 2 }], reason: 'Why: Work', status: 'REJECTED', priority: 'HIGH', adminRemark: 'Not in stock', createdAt: '2026-12-01T00:00:00Z' }], Date.parse('2026-12-05T06:00:00Z'));
    expect(q).toEqual({ id: 'TKT-9', rowId: 'x', kind: 'New', items: ['2 × Laptop'], daysAgo: 4, urgent: true, state: 'r', reason: 'Why: Work', hrNote: 'Not in stock', canCancel: false, to: null, detail: null, formId: null, signed: null, neededBy: null, manager: null });
    expect([typeName('DESKTOP PC'), typeName('SIM'), typeName('Monitor')]).toEqual(['Desktop PC', 'SIM', 'Monitor']);
  });
  it('transfer, lost, ready and cancelled rows read from the new steps', () => {
    const base = { requestedAssetType: null, reason: '', priority: 'MEDIUM', adminRemark: null, createdAt: '2026-12-01T00:00:00Z', ticketId: 't' };
    const rows = toMyReqs([
      { ...base, id: 'a', requestCode: 'TKT-1', requestType: 'ASSET_REQUEST', requestedItems: [{ assetType: 'LAPTOP' }], status: 'SUBMITTED', decision: null },
      { ...base, id: 'b', requestCode: 'TKT-2', requestType: 'GIVE_TO_COLLEAGUE', requestedItems: [{ assetCode: 'L-1', assetType: 'LAPTOP' }], status: 'ACCEPTED', decision: 'ACCEPTED', readyAt: '2026-12-02T05:00:00Z', transferToUserId: 'u-9' },
      { ...base, id: 'c', requestCode: 'TKT-3', requestType: 'LOST_OR_STOLEN', requestedItems: [{ assetCode: 'L-2', assetType: 'LAPTOP' }], status: 'SUBMITTED', decision: null, lostOn: '2026-11-30', lostPlace: 'Client office' },
      { ...base, id: 'd', requestCode: 'TKT-4', requestType: 'ASSET_REPLACEMENT', requestedItems: [], status: 'CANCELLED', decision: null, cancelledAt: '2026-12-02T05:00:00Z', cancelReason: 'Not needed' },
      { ...base, id: 'e', requestCode: 'TKT-5', requestType: 'GIVE_TO_COLLEAGUE', requestedItems: [], status: 'COMPLETED', decision: 'ACCEPTED', readyAt: '2026-12-02T05:00:00Z', handedOverAt: '2026-12-03T05:00:00Z', transferToUserId: 'u-gone' },
      { ...base, id: 'f', requestCode: 'TKT-6', requestType: 'ASSET_REQUEST', requestedItems: [], status: 'SUBMITTED', decision: null, ticketId: null },
    ], Date.parse('2026-12-05T06:00:00Z'), [{ id: 'u-9', name: 'Person One', department: null }]);
    expect(rows.map((r) => [r.id, r.kind, r.state, r.canCancel])).toEqual([
      ['TKT-1', 'New', 'p', true], ['TKT-2', 'Give to a colleague', 'y', false], ['TKT-3', 'Lost or stolen', 'p', true],
      ['TKT-4', 'Replacement', 'c', false], ['TKT-5', 'Give to a colleague', 'd', false], ['TKT-6', 'New', 'p', false],
    ]);
    expect(rows[1].to).toBe('Person One');
    expect(rows[4].to).toBe('Not recorded');
    expect(rows[2].detail).toBe('Last seen 30 Nov 2026 · Client office');
    expect(rows[3].detail).toBe('You cancelled: Not needed');
  });
  it('request bodies for give to a colleague and lost or stolen', () => {
    expect(ticketBody('transfer', ['a1'], {}, { why: 'Shared item', to: 'u-9', txt: 'For the demo' }))
      .toEqual({ title: 'Give to a colleague', description: 'Why: Shared item. For the demo', priority: 'MEDIUM', kind: 'TRANSFER', items: [{ assetId: 'a1' }], transferToUserId: 'u-9' });
    expect(ticketBody('lost', ['a1'], {}, { why: 'Stolen', when: '2026-12-01', where: ' Client office ' }))
      .toEqual({ title: 'Lost or stolen', description: 'Why: Stolen', priority: 'MEDIUM', kind: 'LOST', items: [{ assetId: 'a1' }], lostOn: '2026-12-01', lostPlace: 'Client office' });
    expect(ticketBody('lost', ['a1'], {}, { why: 'Stolen', when: '2026-12-01' })).not.toHaveProperty('lostPlace', expect.anything());
  });
});

describe('My requests: the form HR sent (Block 7 item 4)', () => {
  const req = (over: Record<string, unknown> = {}) => ({ id: 'TKT-7', rowId: 'r7', kind: 'New', items: ['Laptop'], daysAgo: 1, urgent: false, state: 'a' as const, reason: '', hrNote: null, ...over });
  it('Download form opens the form; Upload signed form sends the file; without a form both wait', async () => {
    const onOpenForm = jest.fn();
    const onUploadSigned = jest.fn().mockResolvedValue({});
    const { rerender } = render(<MyAssetsView data={{ ...DATA, requests: [req({ formId: 'f-7' })] }} onSend={jest.fn()} onOpenForm={onOpenForm} onUploadSigned={onUploadSigned} />);
    fireEvent.click(screen.getByRole('button', { name: /My requests/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Download form' }));
    expect(onOpenForm).toHaveBeenCalledWith('f-7');
    const file = new File(['%PDF-1.7'], 'signed.pdf', { type: 'application/pdf' });
    await act(async () => { fireEvent.change(screen.getByLabelText('Upload signed form'), { target: { files: [file] } }); });
    expect(onUploadSigned).toHaveBeenCalledWith('f-7', file);
    expect(await screen.findByText('Signed form uploaded')).toBeInTheDocument();

    rerender(<MyAssetsView data={{ ...DATA, requests: [req({ formId: 'f-7', signed: 'online' })] }} onSend={jest.fn()} onOpenForm={onOpenForm} onUploadSigned={onUploadSigned} />);
    expect(screen.getByText('Signed in Apex')).toBeInTheDocument();
    expect(screen.queryByLabelText('Upload signed form')).not.toBeInTheDocument();

    rerender(<MyAssetsView data={{ ...DATA, requests: [req()] }} onSend={jest.fn()} onOpenForm={onOpenForm} onUploadSigned={onUploadSigned} />);
    expect(screen.getByRole('button', { name: 'Download form' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download form' })).toHaveAttribute('title', NO_FORM_NOTE);
  });
  it('toMyReqs links the newest live form for the request and how it was signed', () => {
    const row = { id: 'q1', requestCode: 'TKT-1', requestType: 'ASSET_REQUEST', requestedAssetType: null, requestedItems: [], reason: '', status: 'ACCEPTED', priority: 'MEDIUM', adminRemark: null, createdAt: '2026-12-01T00:00:00Z', ticketId: 't', decision: 'ACCEPTED' };
    const form = (over: Record<string, unknown>) => ({ id: 'f', assetRequestId: 'q1', status: 'SENT', signedAt: null, signatureMethod: null, ...over }) as any;
    expect(toMyReqs([row], 0, [], [form({ id: 'f-c', status: 'CANCELLED' }), form({ id: 'f-2' })])[0]).toMatchObject({ formId: 'f-2', signed: null });
    expect(toMyReqs([row], 0, [], [form({ id: 'f-3', signedAt: '2026-12-02T00:00:00Z', signatureMethod: 'UPLOADED_COPY' })])[0]).toMatchObject({ formId: 'f-3', signed: 'copy' });
    expect(toMyReqs([row], 0, [], [form({ id: 'f-4', signedAt: '2026-12-02T00:00:00Z', signatureMethod: 'DRAWN' })])[0]).toMatchObject({ signed: 'online' });
    expect(toMyReqs([row], 0, [], [form({ id: 'f-5', assetRequestId: 'other' })])[0]).toMatchObject({ formId: null });
  });
});

describe('My requests tracker (Block 7 item 5): stages from real data', () => {
  const q = (over: Partial<MyReq>): MyReq => ({ id: 'TKT-1', kind: 'New', items: ['Laptop'], daysAgo: 0, urgent: false, state: 'p', reason: '', hrNote: null, ...over });
  const show = (r: MyReq) => trackerSteps(r).map((x) => `${x.label}:${x.state}`);
  it('kinds HR hands over: Submitted, HR approved, Ready to collect, Done; no manager stage yet', () => {
    expect(show(q({ state: 'a' }))).toEqual(['Submitted:on', 'HR approved:on', 'Ready to collect:', 'Done:']);
    expect(show(q({ kind: 'Give to a colleague', state: 'y' }))).toEqual(['Submitted:on', 'HR approved:on', 'Ready to collect:on', 'Done:']);
  });
  it('return, repair and lost have no Ready to collect', () => {
    expect(show(q({ kind: 'Return', state: 'p' }))).toEqual(['Submitted:on', 'HR approved:', 'Done:']);
    expect(show(q({ kind: 'Repair or damage', state: 'd' }))).toEqual(['Submitted:on', 'HR approved:on', 'Done:on']);
    expect(show(q({ kind: 'Lost or stolen', state: 'r' }))).toEqual(['Submitted:on', 'HR approved:x', 'Done:x']);
  });
  it('the page never shows a Manager approved stage before the manager step exists', () => {
    render(<MyAssetsView data={{ ...DATA, requests: [q({ state: 'p' }), q({ id: 'TKT-2', kind: 'Return', state: 'a' })] }} onSend={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /My requests/ }));
    expect(screen.queryByText('Manager approved')).not.toBeInTheDocument();
    expect(screen.getAllByText('Ready to collect')).toHaveLength(1);
  });
  it('stored repair rows read as Repair or damage; needed by shows on the row', () => {
    const base = { requestedAssetType: null, reason: '', priority: 'MEDIUM', adminRemark: null, createdAt: '2026-12-01T00:00:00Z', ticketId: 't', decision: null, status: 'SUBMITTED' };
    const [repair, fresh] = toMyReqs([
      { ...base, id: 'a', requestCode: 'TKT-1', requestType: 'ASSET_REPAIR', requestedItems: [{ assetCode: 'L-1', assetType: 'LAPTOP' }] },
      { ...base, id: 'b', requestCode: 'TKT-2', requestType: 'ASSET_REQUEST', requestedItems: [{ assetType: 'LAPTOP' }], requiredByDate: '2026-12-20T00:00:00.000Z' },
    ], Date.parse('2026-12-05T06:00:00Z'));
    expect(repair.kind).toBe('Repair or damage');
    expect(repair.neededBy).toBeNull();
    expect(fresh.neededBy).toBe('20 Dec 2026');
    render(<MyAssetsView data={{ ...DATA, requests: [fresh] }} onSend={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /My requests/ }));
    expect(screen.getByText(/Needed by 20 Dec 2026/)).toBeInTheDocument();
  });
  it('repair body: the problems and the note', () => {
    expect(ticketBody('repair', ['a1'], {}, { prob: ['Screen'] })).toEqual({ title: 'Repair or damage', description: 'Problem: Screen', priority: 'MEDIUM', kind: 'REPAIR', items: [{ assetId: 'a1', problem: 'Screen' }] });
    expect(ticketBody('new', ['LAPTOP'], {}, { why: 'Work needs it' })).not.toHaveProperty('neededBy', expect.anything());
  });
});

describe('manager step on My assets (Block 7 item 8)', () => {
  const q = (over: Partial<MyReq>): MyReq => ({ id: 'TKT-1', kind: 'New', items: ['Laptop'], daysAgo: 0, urgent: false, state: 'p', reason: '', hrNote: null, ...over });
  const show = (r: MyReq) => trackerSteps(r).map((x) => `${x.label}:${x.state}`);
  it('tracker: Manager approved sits between Submitted and HR approved, lit only when it happened', () => {
    expect(show(q({ manager: { state: 'waiting', name: 'Mira Testname', at: null, note: null } }))).toEqual(['Submitted:on', 'Manager approved:', 'HR approved:', 'Ready to collect:', 'Done:']);
    expect(show(q({ state: 'a', manager: { state: 'approved', name: 'Mira Testname', at: '8 Dec 2026', note: null } }))).toEqual(['Submitted:on', 'Manager approved:on', 'HR approved:on', 'Ready to collect:', 'Done:']);
    expect(show(q({ state: 'r', manager: { state: 'rejected', name: 'Mira Testname', at: '8 Dec 2026', note: 'Use the spare' } }))).toEqual(['Submitted:on', 'Manager approved:x', 'HR approved:x', 'Ready to collect:x', 'Done:x']);
    expect(show(q({ manager: { state: 'skipped', name: null, at: null, note: null } }))).toEqual(['Submitted:on', 'No manager, sent to HR:on', 'HR approved:', 'Ready to collect:', 'Done:']);
    expect(show(q({ kind: 'Return' }))).toEqual(['Submitted:on', 'HR approved:', 'Done:']);
  });
  it('toMyReqs reads the manager columns; HR-only kinds and older requests have no manager stage', () => {
    const base = { requestedAssetType: null, reason: '', priority: 'MEDIUM', adminRemark: null, createdAt: '2026-12-01T00:00:00Z', ticketId: 't', decision: null, status: 'SUBMITTED', requestedItems: [] };
    const rows = toMyReqs([
      { ...base, id: 'a', requestCode: 'TKT-1', requestType: 'ASSET_REQUEST', managerId: 'm-1', managerName: 'Mira Testname', managerDecision: null },
      { ...base, id: 'b', requestCode: 'TKT-2', requestType: 'ASSET_REPLACEMENT', managerId: 'm-1', managerName: 'Mira Testname', managerDecision: 'APPROVED', managerDecidedAt: '2026-12-02T05:00:00Z', managerNote: 'Fine by me' },
      { ...base, id: 'c', requestCode: 'TKT-3', requestType: 'GIVE_TO_COLLEAGUE', managerId: 'm-1', managerName: 'Mira Testname', managerDecision: 'REJECTED', managerDecidedAt: '2026-12-02T05:00:00Z', managerNote: 'Use the spare', status: 'REJECTED' },
      { ...base, id: 'd', requestCode: 'TKT-4', requestType: 'ASSET_REQUEST', managerId: null, managerRemark: 'No manager, sent to HR' },
      { ...base, id: 'e', requestCode: 'TKT-5', requestType: 'ASSET_REQUEST', managerId: null },
      { ...base, id: 'f', requestCode: 'TKT-6', requestType: 'ASSET_RETURN', managerId: 'm-1' },
    ], Date.parse('2026-12-05T06:00:00Z'));
    expect(rows.map((r) => r.manager?.state ?? null)).toEqual(['waiting', 'approved', 'rejected', 'skipped', null, null]);
    expect(rows[1].manager).toEqual({ state: 'approved', name: 'Mira Testname', at: '02 Dec 2026', note: 'Fine by me' });
    expect(rows[2]).toMatchObject({ state: 'r', canCancel: false });
    expect(rows[0].canCancel).toBe(true);
  });
  it('My requests says who it waits for, and what the manager decided', () => {
    render(<MyAssetsView data={{ ...DATA, requests: [
      q({ id: 'TKT-1', manager: { state: 'waiting', name: 'Mira Testname', at: null, note: null } }),
      q({ id: 'TKT-2', state: 'r', manager: { state: 'rejected', name: 'Mira Testname', at: '02 Dec 2026', note: 'Use the spare' } }),
    ] }} onSend={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /My requests/ }));
    expect(screen.getByText('Waiting for Mira Testname')).toBeInTheDocument();
    expect(screen.getByText('Waiting for manager')).toBeInTheDocument();
    expect(screen.getByText(/Not approved by Mira Testname · 02 Dec 2026: Use the spare/)).toBeInTheDocument();
  });
  it('Waiting for you: only when there is something; Approve and Not approve send the decision with the note', async () => {
    const onManagerDecide = jest.fn().mockResolvedValue(undefined);
    const { rerender } = render(<MyAssetsView data={DATA} onSend={jest.fn()} onManagerDecide={onManagerDecide} />);
    expect(screen.queryByRole('button', { name: /Waiting for you/ })).not.toBeInTheDocument();
    const pending = [{ id: 'rq-1', ticketId: 't-1', code: 'TKT-11', kindLabel: 'New asset', requester: 'Asha Testname', department: 'Ops', items: ['Laptop'], reason: 'Why: Work needs it', createdAt: '2026-12-08T05:00:00Z', neededBy: null, transferToName: null }];
    rerender(<MyAssetsView data={{ ...DATA, pendingForMe: pending }} onSend={jest.fn()} onManagerDecide={onManagerDecide} />);
    fireEvent.click(screen.getByRole('button', { name: /Waiting for you/ }));
    expect(screen.getByText('Asha Testname')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Note for TKT-11'), { target: { value: 'Use the spare' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Not approve TKT-11' })); });
    expect(onManagerDecide).toHaveBeenCalledWith('rq-1', 'REJECTED', 'Use the spare');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Approve TKT-11' })); });
    expect(onManagerDecide).toHaveBeenLastCalledWith('rq-1', 'APPROVED', 'Use the spare');
  });
  it('the manager notification link ?tab=waiting opens Waiting for you, even when it is already empty', () => {
    window.history.pushState({}, '', '/my-assets?tab=waiting');
    try {
      expect(initialMyAssetsTab()).toBe('mgr');
      render(<MyAssetsView data={DATA} onSend={jest.fn()} />);
      expect(screen.getByRole('button', { name: /Waiting for you/ })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByText('Nothing is waiting for your decision.')).toBeInTheDocument();
    } finally {
      window.history.pushState({}, '', '/');
    }
    expect(initialMyAssetsTab()).toBe('raise');
  });
  it('the toast says where the request went first', async () => {
    const onSend = jest.fn().mockResolvedValue({ ticketCode: 'TKT-9', nextStep: 'MANAGER' });
    render(<MyAssetsView data={DATA} onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: /New item/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByText('Laptop'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Work needs it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Request TKT-9 sent to your manager')).toBeInTheDocument();
  });
});
