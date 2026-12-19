// HR Management -> Assets hero: every filter sends its value to the server, a
// filter with a single choice is greyed out, Asset summary counts by type
// (Laptop and LAPTOP as one line) and "laptops ready" adds every laptop type.
// Synthetic data only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('../hr-shell', () => ({ HrHero: ({ children }: { children: unknown }) => children }));
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '@apex/shared-auth';
import { chooseOption, getSelect } from '@/__tests__/helpers/select-helpers';
import { ASSETS_DESIGN_FIXTURE } from '../assets/assets-design-fixture';
import { AssetsTab } from '../assets/assets-tab';
import { summaryLines } from '../assets/assets-summary-dialog';
import type { AssetsTabData } from '../assets/assets-types';

const get = api.get as jest.Mock;

const line = (id: string, label: string, n: Partial<AssetsTabData['byType'][number]>) => ({ id, label, total: 0, inUse: 0, spare: 0, reserved: 0, inRepair: 0, withLeavers: 0, ...n });

function data(over: Partial<AssetsTabData['filters']> = {}): AssetsTabData {
  const d = JSON.parse(JSON.stringify(ASSETS_DESIGN_FIXTURE.analytics)) as AssetsTabData;
  d.filters = {
    ...d.filters,
    departments: [{ id: 'dep-a', label: 'Dept A' }, { id: 'dep-b', label: 'Dept B' }],
    types: [{ id: 'type-a', label: 'Laptop' }, { id: 'type-b', label: 'Mouse' }],
    categories: [{ id: 'Computers', label: 'Computers' }, { id: 'none', label: 'No category' }],
    entities: [{ id: 'Company', label: 'Company' }, { id: 'VRN', label: 'VRN' }],
    models: [{ id: 'Dell 5420', label: 'Dell 5420' }, { id: 'HP 840', label: 'HP 840' }],
    statuses: [{ id: 'IN_USE', label: 'Working (in use)' }, { id: 'SPARE', label: 'Spare' }],
    ownerships: [{ id: 'OWNED', label: 'Owned' }, { id: 'RENTED', label: 'Rented' }],
    years: [{ id: 'fy2025', label: 'Added FY 25–26' }, { id: 'fy2026', label: 'Added FY 26–27' }],
    warranties: [{ id: 'active', label: 'Warranty active' }, { id: 'unknown', label: 'Warranty not recorded' }],
    ages: [{ id: '0', label: 'Age Under 1 y' }, { id: 'unk', label: 'Age not recorded' }],
    ...over,
  };
  d.byType = [line('t1', 'LAPTOP', { total: 10, inUse: 6, spare: 3, withLeavers: 1 }), line('t2', 'Laptop', { total: 4, inUse: 2, spare: 1, inRepair: 1 }), line('t3', 'MOUSE', { total: 5, inUse: 5 })];
  d.available = [{ type: 'LAPTOP', ready: 3, checkFirst: 0 }, { type: 'Laptop', ready: 1, checkFirst: 0 }, { type: 'MOUSE', ready: 0, checkFirst: 0 }];
  return d;
}

let answerWith = data();
const lastParams = () => get.mock.calls.filter((c) => c[0] === '/hr-analytics/assets').at(-1)?.[1]?.params;
function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AssetsTab /></QueryClientProvider>);
}

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
  answerWith = data();
  get.mockReset().mockImplementation((url: string) => Promise.resolve(url === '/hr-analytics/assets' ? answerWith : url.endsWith('/register') ? ASSETS_DESIGN_FIXTURE.register : url.endsWith('/requests') ? ASSETS_DESIGN_FIXTURE.requests : {}));
  window.history.replaceState(null, '', '/analytics/hr/assets#analytics');
});

describe('every hero filter', () => {
  const picks: Array<[string, string, string, string]> = [
    ['Department', 'Dept B', 'departmentId', 'dep-b'],
    ['Asset type', 'Mouse', 'typeId', 'type-b'],
    ['Model', 'HP 840', 'model', 'HP 840'],
    ['Status', 'Spare', 'status', 'SPARE'],
    ['Owned or rented', 'Rented', 'ownership', 'RENTED'],
    ['Warranty', 'Warranty active', 'warranty', 'active'],
  ];
  it.each(picks)('%s → %s is sent to the server', async (label, option, key, value) => {
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    chooseOption(label, option);
    await waitFor(() => expect(lastParams()).toMatchObject({ [key]: value }));
  });

  it('no dates in the address bar: All time, and no dates are sent', async () => {
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    expect(lastParams()).not.toHaveProperty('from');
    expect(lastParams()).not.toHaveProperty('to');
    expect(screen.getByRole('search', { name: 'Assets filters' }).textContent).toContain('All time');
  });

  it('dates picked are sent to the cards and to the register', async () => {
    window.history.replaceState(null, '', '/analytics/hr/assets?from=2025-04&to=2025-06#register');
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    await waitFor(() => expect(lastParams()).toMatchObject({ from: '2025-04', to: '2025-06' }));
    await waitFor(() => expect(get.mock.calls.filter((c) => c[0] === '/hr-analytics/assets/register').at(-1)?.[1]?.params).toMatchObject({ from: '2025-04', to: '2025-06' }));
  });

  it('the calendar offers age picks: 1–2 years old sends the months bought 1 to 2 years ago', async () => {
    renderTab();
    const bar = await screen.findByRole('search', { name: 'Assets filters' });
    fireEvent.click(bar.querySelector('button[aria-haspopup="dialog"]') as HTMLElement);
    const dialog = screen.getByRole('dialog', { name: 'Choose dates' });
    expect(dialog.textContent).toContain('By age');
    fireEvent.click(within(dialog).getByRole('button', { name: /1–2 years old/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    const today = answerWith.range.today.slice(0, 7);
    const back = (n: number) => new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - n, 1)).toISOString().slice(0, 7);
    await waitFor(() => expect(lastParams()).toMatchObject({ from: back(23), to: back(12) }));
  });

  it('search is sent to the server', async () => {
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Search by person, asset tag or model' }), { target: { value: 'L-30' } });
    await waitFor(() => expect(lastParams()).toMatchObject({ search: 'L-30' }));
  });

  it('a filter with one choice is greyed out and says why', async () => {
    answerWith = data({ ownerships: [{ id: 'OWNED', label: 'Owned' }], warranties: [] });
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    expect(getSelect('Owned or rented')).toBeDisabled();
    expect(getSelect('Owned or rented')).toHaveAttribute('title', 'Every item is "Owned" today, so there is nothing to narrow.');
    expect(getSelect('Warranty')).toBeDisabled();
    expect(getSelect('Model')).toBeEnabled();
  });
});

describe('Asset summary', () => {
  it('counts each type once whatever its case, in use including leavers', () => {
    expect(summaryLines(data().byType)).toEqual([
      { key: 'LAPTOP', label: 'Laptop', free: 4, inUse: 9, inRepair: 1, total: 14 },
      { key: 'MOUSE', label: 'Mouse', free: 0, inUse: 5, inRepair: 0, total: 5 },
    ]);
  });

  it('opens from its button with a total line', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Asset summary/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Asset summary' });
    expect(within(dialog).getByRole('rowheader', { name: 'All assets' })).toBeInTheDocument();
    expect(within(dialog).getByRole('rowheader', { name: 'Laptop' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Asset summary' })).not.toBeInTheDocument();
  });
});

describe('laptops ready', () => {
  it('adds every type named laptop', async () => {
    renderTab();
    const kpis = await screen.findByRole('region', { name: 'Key numbers' });
    // The figures line is in the Spare card's hover box.
    fireEvent.focus(within(kpis).getByText('Spare', { selector: 'div' }).closest('[tabindex]')!);
    expect(screen.getByRole('tooltip', { hidden: true }).textContent).toContain('4 laptops ready');
  });
});
