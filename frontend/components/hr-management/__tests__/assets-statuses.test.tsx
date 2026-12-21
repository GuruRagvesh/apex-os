// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '@apex/shared-auth';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AssetsRegister, RETURN_FIRST, rowActions, statusTags } from '../assets/assets-register';
import { FoundDialog, ItemDetails, MissingDialog, RetireDialog } from '../assets/assets-dialogs';
import { AssetsKpis } from '../assets/assets-kpis';
import { TipProvider } from '../people/people-ui';
import { leftLabel } from '../assets/assets-ui';
import { chooseOption, selectedLabel } from '@/__tests__/helpers/select-helpers';
import type { AssetsCan, AssetsRegisterData, AssetsTabData, RegisterAssetRow } from '../assets/assets-types';
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

// Synthetic rows only: invented codes, names and notes (Block 7 item 2: Damaged, Missing, Sold, Lost, Retire).
const CAN: AssetsCan = { register: true, stockActions: true, adminActions: false };
const NONE: AssetsCan = { register: false, stockActions: false, adminActions: false };
const row = (over: Partial<RegisterAssetRow> = {}): RegisterAssetRow => ({
  id: 'a-1', code: 'TST-1', typeId: 't-lap', type: 'LAPTOP', hasSpecs: false, brandModel: 'Acme Book 14', brand: 'Acme', model: 'Book 14', specification: null,
  specs: null, serial: null, warrantyEndsOn: null, condition: 'GOOD', entityName: null, ownership: 'OWNED', vendor: null, acquiredOn: null, cost: null, rent: null,
  status: 'AVAILABLE', state: 'SPARE', holder: null, since: null, allocationId: null, openRepairId: null, unclear: false, attention: false, chargerIncluded: false, notes: null,
  missingSince: null, lastSeenNote: null, retiredOn: null, retiredBy: null, retiredReason: null, ...over,
});
const TYPES: AssetsRegisterData['types'] = [{ id: 't-lap', label: 'LAPTOP', codePrefix: 'L', hasSpecs: false }];
const reg = (assets: RegisterAssetRow[], can = CAN): AssetsRegisterData => ({ view: 'asset', assets, people: [], attentionCount: 0, total: assets.length, can, types: TYPES });
const noop = () => undefined;
const post = api.post as jest.Mock;
const tr = (code: string) => screen.getByText(code).closest('tr')!;

beforeEach(() => {
  jest.clearAllMocks();
  post.mockResolvedValue({});
});

describe('register badges', () => {
  it('Damaged and "Missing since <date>" are red tags beside the status; a fine item has none', () => {
    const data = reg([row({ condition: 'DAMAGED' }), row({ id: 'a-2', code: 'TST-2', missingSince: '2026-12-01', state: 'IN_USE', status: 'ALLOCATED' }), row({ id: 'a-3', code: 'TST-3' })]);
    withQuery(<AssetsRegister data={data} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    const missing = within(tr('TST-2')).getByText('Missing since 01 Dec 2026');
    expect(missing.className).toMatch(/\br\b/);
    expect(within(tr('TST-1')).getByText('Damaged', { selector: 'span' }).className).toMatch(/\br\b/);
    expect(within(tr('TST-3')).queryByText(/Missing since|^Damaged$/)).not.toBeInTheDocument();
    expect(statusTags(row({ condition: 'DAMAGED', missingSince: '2026-11-20' }))).toEqual(['Damaged', 'Missing since 20 Nov 2026']);
  });

  it('a retired item says why it left (Sold, Lost ...), and an unknown status is shown as written', () => {
    const data = reg([row({ state: 'LEFT', status: 'SOLD' }), row({ id: 'a-2', code: 'TST-2', state: 'LEFT', status: 'LOST' }), row({ id: 'a-3', code: 'TST-3', state: 'LEFT', status: 'GIVEN_AWAY' })]);
    withQuery(<AssetsRegister data={data} view="asset" attention={false} retired onRetired={noop} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    expect(within(tr('TST-1')).getByText('Sold')).toBeInTheDocument();
    expect(within(tr('TST-2')).getByText('Lost')).toBeInTheDocument();
    expect(within(tr('TST-3')).getByText('Given away')).toBeInTheDocument();
    expect(leftLabel(null)).toBe('Not recorded');
  });

  it('"Show retired" is offered with All items and asks for retired rows', () => {
    const onRetired = jest.fn();
    withQuery(<AssetsRegister data={reg([row()])} view="asset" attention={false} retired={false} onRetired={onRetired} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    fireEvent.click(screen.getByLabelText('Show retired'));
    expect(onRetired).toHaveBeenCalledWith(true);
  });

  it('Retire is greyed out with "Return it first" while someone holds the item; Found replaces Mark missing', () => {
    const held = row({ state: 'IN_USE', status: 'ALLOCATED', allocationId: 'al-1', holder: { id: 'u-1', name: 'Test Holder', department: null } });
    expect(rowActions(held, CAN).find((a) => a.kind === 'retire')?.locked).toBe(RETURN_FIRST);
    expect(rowActions(row(), CAN).find((a) => a.kind === 'retire')?.locked).toBeUndefined();
    expect(rowActions(row({ missingSince: '2026-12-01' }), CAN).map((a) => a.kind)).toEqual(expect.arrayContaining(['found']));
    expect(rowActions(row({ missingSince: '2026-12-01' }), CAN).map((a) => a.kind)).not.toContain('missing');
    expect(rowActions(row(), NONE).filter((a) => ['missing', 'retire'].includes(a.kind)).every((a) => a.locked === 'HR or admins only')).toBe(true);
    withQuery(<AssetsRegister data={reg([held])} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for TST-1' }));
    expect(screen.getByRole('menuitem', { name: `Retire (${RETURN_FIRST})` })).toBeDisabled();
  });
});

describe('Missing dialog', () => {
  it('needs the date; sends the date and the trimmed note to the HR endpoint', async () => {
    const onDone = jest.fn();
    render(<MissingDialog row={row()} onClose={noop} onDone={onDone} />);
    const date = screen.getByLabelText(/Missing since/) as HTMLInputElement;
    fireEvent.change(date, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark missing' }));
    expect(await screen.findByText('Add the date it went missing.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(date, { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText(/Last seen/), { target: { value: '  Meeting room  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark missing' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('TST-1 marked missing since 01 Dec 2026.'));
    expect(post).toHaveBeenCalledWith('/asset-registry/a-1/missing', { missingSince: '2026-12-01', lastSeenNote: 'Meeting room' });
  });

  it('refuses a future date before sending', async () => {
    render(<MissingDialog row={row()} onClose={noop} onDone={noop} />);
    fireEvent.change(screen.getByLabelText(/Missing since/), { target: { value: '2999-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark missing' }));
    expect(await screen.findByText('The date can’t be in the future.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('Found clears it through the HR endpoint', async () => {
    const onDone = jest.fn();
    render(<FoundDialog row={row({ missingSince: '2026-12-01', lastSeenNote: 'Front desk' })} onClose={noop} onDone={onDone} />);
    expect(screen.getByText('Last seen: Front desk')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark found' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('TST-1 found.'));
    expect(post).toHaveBeenCalledWith('/asset-registry/a-1/found', {});
  });

  it('Found sends the optional note (trimmed) for the story', async () => {
    const onDone = jest.fn();
    render(<FoundDialog row={row({ missingSince: '2026-12-01' })} onClose={noop} onDone={onDone} />);
    fireEvent.change(screen.getByLabelText(/Note \(optional\)/), { target: { value: '  Under the reception desk ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark found' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('TST-1 found.'));
    expect(post).toHaveBeenCalledWith('/asset-registry/a-1/found', { note: 'Under the reception desk' });
  });
});

describe('Retire dialog', () => {
  it('needs a reason and why it leaves; sends both', async () => {
    const onDone = jest.fn();
    render(<RetireDialog row={row()} onClose={noop} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    expect(await screen.findByText('Choose why it leaves.')).toBeInTheDocument();
    chooseOption('Why it leaves', 'Sold');
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    expect(await screen.findByText('Add the reason.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: ' Sold to staff at book value ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('TST-1 retired: sold.'));
    expect(post).toHaveBeenCalledWith('/asset-registry/a-1/retire', { status: 'SOLD', reason: 'Sold to staff at book value' });
  });

  it('a missing item defaults to Lost; the server refusal (409) is shown', async () => {
    // The shared client rejects with an Error carrying the server's status and message.
    post.mockRejectedValue(Object.assign(new Error('TST-1 is still with Test Holder. Return it first, then retire it.'), { status: 409 }));
    render(<RetireDialog row={row({ missingSince: '2026-12-01' })} onClose={noop} onDone={noop} />);
    expect(selectedLabel('Why it leaves')).toBe('Lost');
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'Not found after a month' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('TST-1 is still with Test Holder. Return it first, then retire it.');
  });
});

describe('"—" and "Not recorded" fallbacks', () => {
  it('a retired item with nothing recorded reads "Not recorded" for when, who and why', () => {
    render(<ItemDetails row={row({ state: 'LEFT', status: 'SCRAPPED' })} />);
    const list = screen.getByLabelText('Item details');
    expect(within(list).getByText('Scrapped')).toBeInTheDocument();
    expect(within(list).getAllByText('Not recorded').length).toBeGreaterThanOrEqual(3);
    expect(within(list).queryByText('0')).not.toBeInTheDocument();
  });

  it('a retired item shows who retired it, when and why', () => {
    render(<ItemDetails row={row({ state: 'LEFT', status: 'SOLD', retiredOn: '2026-12-02', retiredBy: 'Test Hr', retiredReason: 'Sold to staff' })} />);
    const list = screen.getByLabelText('Item details');
    for (const t of ['Sold', '02 Dec 2026', 'Test Hr', 'Sold to staff']) expect(within(list).getByText(t)).toBeInTheDocument();
  });

  it('a missing item shows the date and "Not recorded" for no note; an item in stock shows neither block', () => {
    const { unmount } = render(<ItemDetails row={row({ missingSince: '2026-12-01' })} />);
    const list = screen.getByLabelText('Item details');
    expect(within(list).getByText('01 Dec 2026')).toBeInTheDocument();
    expect(within(list).getByText('Last seen').nextElementSibling).toHaveTextContent('Not recorded');
    unmount();
    render(<ItemDetails row={row()} />);
    expect(screen.queryByText('Missing since')).not.toBeInTheDocument();
    expect(screen.queryByText('Retired by')).not.toBeInTheDocument();
  });

  it('KPI cards: damaged and missing show their numbers, and "—" (never 0) when the response has none', () => {
    const kpis = (damaged: number | null, missing: number | null): AssetsTabData => ({
      range: { fromMonth: '2026-04', toMonth: '2026-12', from: '2026-04-01', until: '2026-12-08', today: '2026-12-08', fyStartMonth: 4 },
      kpis: {
        total: 4, byOwnership: { owned: 4, rented: 0 }, inUse: 1, spare: 3, joinersNext30: 0,
        needsAttention: { count: 3, inRepair: 0, withLeavers: 0, unclear: 0, longRepairs: 0, damaged, missing, alert: false } as never,
        healthRate: { pct: 25, healthy: 1, total: 4 }, unassigned90: 0, monthlyRent: { amount: null, bars: [] }, repairCost: { amount: 0, bars: [] },
      },
      byType: [], available: [], repairsByMonth: [], assumptions: { waitingAlertDays: 3, unassignedDays: 90, longRepairDays: 14 },
    } as unknown as AssetsTabData);
    // The figures line is in the card's hover box.
    const hover = () => { fireEvent.focus(screen.getByText('Needs attention', { selector: 'div' }).closest('[tabindex]')!); return screen.getByRole('tooltip', { hidden: true }); };
    const { unmount } = render(<TipProvider><AssetsKpis data={kpis(2, 1)} /></TipProvider>);
    expect(hover()).toHaveTextContent('2 damaged · 1 missing');
    unmount();
    render(<TipProvider><AssetsKpis data={kpis(null, null)} /></TipProvider>);
    expect(hover()).toHaveTextContent('— damaged · — missing');
  });
});
