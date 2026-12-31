// HR Management -> Assets header filters: every filter is live, is sent to the
// server, round-trips through the address bar (the #view hash is kept) and
// Reset clears them all. Synthetic data only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
// The hero is a portal into the HR shell; render it in place here.
jest.mock('../hr-shell', () => ({ HrHero: ({ children }: { children: unknown }) => children }));
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '@apex/shared-auth';
import { chooseOption, getSelect, selectedLabel } from '@/__tests__/helpers/select-helpers';
import { EMPTY_FILTERS, filtersFromSearch, searchWithFilters } from '../assets/assets-api';
import { ASSETS_DESIGN_FIXTURE } from '../assets/assets-design-fixture';
import { AssetsTab, HEADER_FILTERS } from '../assets/assets-tab';
import type { AssetsTabData } from '../assets/assets-types';

const get = api.get as jest.Mock;

function data(total?: number): AssetsTabData {
  const d = JSON.parse(JSON.stringify(ASSETS_DESIGN_FIXTURE.analytics)) as AssetsTabData;
  d.filters = {
    ...d.filters,
    categories: [{ id: 'Computers', label: 'Computers' }, { id: 'none', label: 'No category' }],
    entities: [{ id: 'Company', label: 'Company' }, { id: 'VRN', label: 'VRN' }],
    models: [{ id: 'Dell 5420', label: 'Dell 5420' }, { id: 'HP 840', label: 'HP 840' }],
    statuses: [{ id: 'IN_USE', label: 'Working (in use)' }, { id: 'MISSING', label: 'Missing' }],
    ownerships: [{ id: 'OWNED', label: 'Owned' }, { id: 'RENTED', label: 'Rented' }],
    years: [{ id: 'fy2025', label: 'Added FY 25–26' }, { id: 'fy2026', label: 'Added FY 26–27' }],
    warranties: [{ id: 'active', label: 'Warranty active' }, { id: 'soon', label: 'Ending in 60 days' }],
    ages: [{ id: '0', label: 'Age Under 1 y' }, { id: 'unk', label: 'Age not recorded' }],
  };
  if (total !== undefined) d.kpis.total = total;
  return d;
}

const answer = (total?: number) => (url: string) => Promise.resolve(url === '/hr-analytics/assets' ? data(total) : url.endsWith('/register') ? ASSETS_DESIGN_FIXTURE.register : url.endsWith('/requests') ? ASSETS_DESIGN_FIXTURE.requests : {});
const lastParams = () => get.mock.calls.filter((c) => c[0] === '/hr-analytics/assets').at(-1)?.[1]?.params;

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AssetsTab /></QueryClientProvider>);
}

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
  get.mockReset().mockImplementation(answer());
  window.history.replaceState(null, '', '/analytics/hr/assets');
});

describe('the address bar helpers', () => {
  it('round-trip every filter and keep other parameters', () => {
    const f = { ...EMPTY_FILTERS, from: '2026-04', category: 'Computers', entity: 'Dot & Dash', model: 'Dell 5420', status: 'MISSING', ownership: 'RENTED', year: 'fy2025', warranty: 'soon', age: 'unk', search: 'asha' };
    const qs = searchWithFilters('?keep=1', f);
    expect(qs).toContain('keep=1');
    expect(filtersFromSearch(qs)).toEqual(f);
    expect(searchWithFilters(qs, EMPTY_FILTERS)).toBe('?keep=1');
  });
  it('drops values the server would refuse', () => {
    expect(filtersFromSearch(`?status=LEFT&age=9&entity=${'x'.repeat(61)}&year=2025&ownership=OWNED`)).toEqual({ ...EMPTY_FILTERS, ownership: 'OWNED' });
  });
});

describe('Reset', () => {
  it('is off with a reason while nothing is set, and on once a filter is set', async () => {
    renderTab();
    const bar = await screen.findByRole('search', { name: 'Assets filters' });
    const reset = within(bar).getByRole('button', { name: 'Reset' });
    expect(reset).toBeDisabled();
    expect(reset).toHaveAttribute('title', expect.stringMatching(/nothing to reset/i));
    fireEvent.change(within(bar).getByRole('textbox', { name: /Search by person/ }), { target: { value: 'dell' } });
    await waitFor(() => expect(reset).toBeEnabled());
    expect(reset).not.toHaveAttribute('title');
    fireEvent.click(reset);
    await waitFor(() => expect(reset).toBeDisabled());
  });
});

describe('the header filters', () => {
  it('none is disabled; each shows the "all" choice and its reason', async () => {
    renderTab();
    const bar = await screen.findByRole('search', { name: 'Assets filters' });
    for (const h of HEADER_FILTERS) {
      const trigger = getSelect(h.label);
      expect(trigger).toBeEnabled();
      expect(trigger).toHaveAttribute('title', h.why);
      expect(selectedLabel(h.label)).toBe(h.all);
    }
    expect(within(bar).queryByText(/schema change/i)).not.toBeInTheDocument();
    expect(bar.querySelector('[title*="schema change"]')).toBeNull();
  });

  it('reads the filters from the address bar on load and sends them to the server', async () => {
    window.history.replaceState(null, '', '/analytics/hr/assets?model=Dell%205420&status=MISSING#register');
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    expect(lastParams()).toMatchObject({ model: 'Dell 5420', status: 'MISSING' });
    expect(selectedLabel('Model')).toBe('Dell 5420');
    expect(selectedLabel('Status')).toBe('Missing');
  });

  it('drops the removed filters (Category, Company, Year added, Age) from an old link', async () => {
    window.history.replaceState(null, '', '/analytics/hr/assets?category=Computers&entity=VRN&year=fy2025&age=unk&status=MISSING#register');
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    for (const label of ['Category', 'Company', 'Year added', 'Age']) expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
    await waitFor(() => expect(lastParams()).toEqual({ status: 'MISSING' }));
  });

  it('writes a change into the address bar, keeping the #view hash', async () => {
    window.history.replaceState(null, '', '/analytics/hr/assets#analytics');
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    chooseOption('Owned or rented', 'Rented');
    chooseOption('Warranty', 'Ending in 60 days');
    await waitFor(() => expect(window.location.search).toBe('?ownership=RENTED&warranty=soon'));
    expect(window.location.hash).toBe('#analytics');
    await waitFor(() => expect(lastParams()).toMatchObject({ ownership: 'RENTED', warranty: 'soon' }));
  });

  it('Reset clears every filter and the address bar', async () => {
    window.history.replaceState(null, '', '/analytics/hr/assets?entity=VRN&ownership=RENTED&age=unk&model=Dell%205420#register');
    renderTab();
    await screen.findByRole('search', { name: 'Assets filters' });
    expect(selectedLabel('Owned or rented')).toBe('Rented');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(window.location.hash).toBe('#register');
    for (const h of HEADER_FILTERS) expect(selectedLabel(h.label)).toBe(h.all);
    await waitFor(() => expect(lastParams()).toEqual({}));
  });

  it('nothing matches: an empty state with Reset, not cards of zeros', async () => {
    get.mockImplementation(answer(0));
    window.history.replaceState(null, '', '/analytics/hr/assets?ownership=RENTED');
    renderTab();
    expect((await screen.findAllByText('No assets match these filters.')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('region', { name: 'Key numbers' })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Reset the filters' })[0]);
    await waitFor(() => expect(window.location.search).toBe(''));
  });
});
