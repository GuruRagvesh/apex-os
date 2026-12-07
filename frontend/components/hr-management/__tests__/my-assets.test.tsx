// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('@apex/core-identity', () => ({ useAuthStore: () => ({ user: null, hasHydrated: false }) }));
import { fireEvent, render, screen } from '@testing-library/react';
import { MyAssetsView, SCHEMA_NOTE, ticketBody, toMyReqs, typeName, type MyAssetsData } from '../assets/my-assets';

const DATA: MyAssetsData = {
  me: { name: 'Asha Test', designation: 'Trainer', department: 'Ops', employeeCode: 'E-1', manager: null },
  items: [{ assetId: 'a1', tag: 'L-1', type: 'LAPTOP', brandModel: 'Dell 5420', spec: 'i5', since: '13 Jan 2026', inRepair: false }],
  types: ['LAPTOP', 'MONITOR'], handler: 'Hana HR', requests: [],
};

describe('My assets page', () => {
  it('shows the person, greys out what needs the schema change, and never a "Preview as"', () => {
    render(<MyAssetsView data={DATA} onSend={jest.fn()} />);
    expect(screen.getByText('Asha Test')).toBeInTheDocument();
    expect(screen.getByText('Manager: —')).toBeInTheDocument();
    expect(screen.queryByText(/preview as/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/HR view/)).not.toBeInTheDocument();
    for (const n of [/Repair or damage/, /Give to a colleague/, /Lost or stolen/]) expect(screen.getByRole('button', { name: n })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Return/ })).toBeEnabled();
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
    expect(screen.getByText('HR (Hana HR)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText('Request TKT-1 sent to HR');
    expect(onSend).toHaveBeenCalledWith({ title: 'New asset request', description: 'Why: Work needs it', priority: 'URGENT', kind: 'NEW', items: [{ assetType: 'LAPTOP', quantity: 2 }] });
  });
  it('What I have: Report problem is greyed out, Return opens the details step', () => {
    render(<MyAssetsView data={DATA} onSend={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'What I have' }));
    expect(screen.getByRole('button', { name: 'Report problem' })).toHaveAttribute('title', SCHEMA_NOTE);
    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    expect(screen.getByText('Condition of Laptop L-1')).toBeInTheDocument();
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
    expect(q).toEqual({ id: 'TKT-9', kind: 'New', items: ['2 × Laptop'], daysAgo: 4, urgent: true, state: 'r', reason: 'Why: Work', hrNote: 'Not in stock' });
    expect([typeName('DESKTOP PC'), typeName('SIM'), typeName('Monitor')]).toEqual(['Desktop PC', 'SIM', 'Monitor']);
  });
});
