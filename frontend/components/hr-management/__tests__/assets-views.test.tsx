// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { render, screen, within } from '@testing-library/react';
import { ADMIN_ONLY, AssetsRegister, rowActions } from '../assets/assets-register';
import { AssetsRequests, decideLock } from '../assets/assets-requests';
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

const REG: AssetsRegisterData = {
  view: 'asset', assets: [row(), row({ id: 'a-2', code: 'L002', state: 'IN_USE', allocationId: 'al-2', holder: { id: 'u-2', name: 'Ravi Test', department: 'Ops' }, since: '2026-11-02' })],
  people: [], attentionCount: 0, total: 2, can: LOCKED, types: [{ id: 't-1', label: 'LAPTOP', codePrefix: 'L', hasSpecs: false }],
};
const noop = () => undefined;

describe('asset register', () => {
  it('shows greyed actions with the reason instead of hiding them, and "—" for no value', () => {
    render(<AssetsRegister data={REG} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    const issue = screen.getByRole('button', { name: 'Issue (HR or admins only)' });
    expect(issue).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit L001' })).toBeEnabled();
    const r2 = screen.getByText('L002').closest('tr')!;
    expect(within(r2).getByRole('button', { name: 'Return (HR or admins only)' })).toBeDisabled();
    expect(within(screen.getByText('L001').closest('tr')!).getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText(/₹0/)).not.toBeInTheDocument();
  });
  it('admins get live buttons', () => {
    render(<AssetsRegister data={{ ...REG, can: ADMIN }} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    expect(screen.getByRole('button', { name: 'Issue L001' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Return L002' })).toBeEnabled();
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
  it('waiting past the limit shows in red', () => {
    const data: AssetsRequestsData = { requests: [req(), req({ id: 'rq-2', code: 'AR-2', via: 'legacy', waitingDays: 1 })], forms: [], movements: [], can: HR, alertDays: 3 };
    render(<AssetsRequests data={data} onDone={noop} />);
    expect(screen.getByText('7 days').tagName).toBe('B');
    expect(screen.getByRole('button', { name: 'Approve AR-1' })).toBeEnabled();
    expect(screen.getAllByRole('button', { name: `Approve (${ADMIN_ONLY})` })[0]).toBeDisabled();
  });
});
