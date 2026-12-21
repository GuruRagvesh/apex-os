/**
 * Asset analytics: health by company, repair rate by company, repairs by
 * problem, the configuration explorer and the two holder figures, drawn from
 * the server's `health` block. Not recorded shows as "Not recorded" or "—" with
 * the reason, never 0. Synthetic data only.
 */
// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { fireEvent, render, screen, within } from '@testing-library/react';
import { AssetsAnalytics } from '../assets/assets-analytics';
import { ASSETS_DESIGN_FIXTURE } from '../assets/assets-design-fixture';
import type { AssetsHealth, AssetsTabData } from '../assets/assets-types';
import { AMBER } from '../assets/assets-ui';

const HEALTH: AssetsHealth = {
  byCompany: [
    { typeId: 'tl', type: 'Laptop', brand: 'Dell', items: 6, healthy: 4, inRepair: 1, damaged: 0, missing: 0, withLeavers: 1, repairs: 3, per10: 5 },
    { typeId: 'tl', type: 'Laptop', brand: null, items: 2, healthy: 2, inRepair: 0, damaged: 0, missing: 0, withLeavers: 0, repairs: 0, per10: 0 },
    { typeId: 'tm', type: 'Monitor', brand: 'Acme Screens', items: 3, healthy: 2, inRepair: 0, damaged: 1, missing: 0, withLeavers: 0, repairs: 1, per10: 3.3 },
  ],
  byProblem: { types: ['Laptop'], rows: [{ problem: 'Battery', repairs: 2, byType: [2], cost: 3500 }, { problem: null, repairs: 1, byType: [1], cost: null }] },
  configurations: [{
    typeId: 'tl', type: 'Laptop', items: 8, specsRecorded: 5,
    dims: [
      { key: 'ramGb', label: 'RAM', values: [{ value: '16 GB', items: 5, attention: 1 }, { value: 'Specs not recorded', items: 3, attention: 0 }] },
      { key: 'storageGb', label: 'Storage', values: [{ value: '512 GB', items: 5, attention: 1 }, { value: 'Specs not recorded', items: 3, attention: 0 }] },
      { key: 'cpu', label: 'Processor', values: [{ value: 'Core i5', items: 4, attention: 0 }, { value: 'Not recorded', items: 1, attention: 1 }, { value: 'Specs not recorded', items: 3, attention: 0 }] },
    ],
  }],
  holders: { activePeople: 10, noComputer: 3, noComputerWhy: null, inUseItems: 12, holders: 8, itemsPerHolder: 1.5, itemsPerHolderWhy: null },
};

function data(health: AssetsHealth | undefined): AssetsTabData {
  const d = JSON.parse(JSON.stringify(ASSETS_DESIGN_FIXTURE.analytics)) as AssetsTabData;
  d.health = health;
  return d;
}
const noop = () => {};
const card = (title: string) => screen.getByRole('region', { name: title });
const stat = (label: string) => screen.getAllByText((_, el) => el?.tagName === 'SPAN' && (el.textContent ?? '').startsWith(label))
  .map((span) => span.previousElementSibling?.textContent);
const show = (h: AssetsHealth | undefined) => render(<AssetsAnalytics data={data(h)} onType={noop} onAttention={noop} onDepartment={noop} />);

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

describe('Assets analytics: health, problems, configurations', () => {
  it('no card claims a schema change any more', () => {
    show(HEALTH);
    expect(screen.queryByText(/needs the approved schema change/i)).toBeNull();
  });

  it('health by company: one row per company of the chosen type, items with no company in "Not recorded"', () => {
    show(HEALTH);
    const c = card('Health by company');
    expect(within(c).getByText('Dell')).toBeTruthy();
    expect(within(c).getByText('Not recorded')).toBeTruthy();
    expect(within(c).queryByText('Acme Screens')).toBeNull();
    fireEvent.click(within(c).getByRole('button', { name: 'Monitor' }));
    expect(within(card('Health by company')).getByText('Acme Screens')).toBeTruthy();
    // The type picked applies to the repair rate card too.
    expect(within(card('Repair rate, by company')).getByText('Acme Screens')).toBeTruthy();
  });

  it('repair rate by company: repairs per 10 items, small samples marked, never red', () => {
    show(HEALTH);
    const c = card('Repair rate, by company');
    expect(within(c).getByText('5.0')).toBeTruthy();
    expect(c.textContent).toMatch(/too few to compare/);
    expect(c.innerHTML).not.toMatch(/var\(--alert\)/);
  });

  it('repairs by problem: counts per problem, null problem as "Not recorded", cost "not recorded" not ₹0', () => {
    show(HEALTH);
    const c = card('Repairs by problem');
    expect(within(c).getByText('Battery')).toBeTruthy();
    expect(within(c).getByText('Not recorded')).toBeTruthy();
    expect(c.textContent).toMatch(/cost not recorded/);
  });

  it('configuration explorer: counts by spec, items without specs counted', () => {
    show(HEALTH);
    const c = card('Configuration explorer');
    expect(within(c).getByText('16 GB')).toBeTruthy();
    expect(within(c).getByText('Specs not recorded')).toBeTruthy();
    expect(c.textContent).toMatch(/5 of 8/);
    fireEvent.click(within(c).getByRole('button', { name: 'Processor' }));
    expect(within(card('Configuration explorer')).getByText('Core i5')).toBeTruthy();
  });

  it('right laptop for the job is hidden (owner, 9 Dec 2026: laptop tiers were dropped)', () => {
    show(HEALTH);
    expect(screen.queryByRole('region', { name: 'Right laptop for the job' })).toBeNull();
  });

  it('Damaged and Missing are amber in every condition legend, never red (owner, 9 Dec 2026)', () => {
    show(HEALTH);
    const swatches = (title: string, name: string) =>
      within(card(title)).getAllByText(name).map((el) => (el as HTMLElement).style.getPropertyValue('--c')).filter(Boolean);
    for (const title of ['Health by company', 'Condition by type', 'Condition by department']) {
      for (const name of ['Damaged', 'Missing']) {
        const cs = swatches(title, name);
        expect(cs.length).toBeGreaterThan(0);
        for (const c of cs) {
          expect(c).not.toMatch(/alert|#E07A7E/i);
          expect([AMBER.damaged, AMBER.missing]).toContain(c);
        }
      }
    }
  });

  it('holder figures come from the server', () => {
    show(HEALTH);
    expect(stat('have no laptop or PC')).toContain('3');
    expect(stat('items per holder')).toContain('1.5');
  });

  it('holder figures show "—" with the reason when there is nothing to count, never 0', () => {
    show({ ...HEALTH, holders: { activePeople: 0, noComputer: null, noComputerWhy: 'No current employees in this view', inUseItems: 0, holders: 0, itemsPerHolder: null, itemsPerHolderWhy: 'Nobody holds an item in use in this view' } });
    expect(stat('have no laptop or PC')).toContain('—');
    expect(stat('items per holder')).toContain('—');
    expect(screen.getByText(/No current employees in this view/)).toBeTruthy();
    expect(screen.getByText(/Nobody holds an item in use in this view/)).toBeTruthy();
  });

  it('an older response without the health block shows "—" and says why', () => {
    show(undefined);
    expect(stat('have no laptop or PC')).toContain('—');
    expect(card('Health by company').textContent).toMatch(/not available from the server yet/i);
  });

  it('empty data says so instead of drawing zeros', () => {
    show({ ...HEALTH, byCompany: [], byProblem: { types: [], rows: [] }, configurations: [] });
    expect(card('Health by company').textContent).toMatch(/no data for these filters/i);
    expect(card('Repairs by problem').textContent).toMatch(/no repairs in these dates/i);
    expect(card('Configuration explorer').textContent).toMatch(/no items of a type with specs/i);
  });
});

describe('type picker with many types (audit: the last button sat under the chart)', () => {
  const many = (): AssetsHealth => {
    const names = ['Laptop', 'Monitor', 'Desktop', 'Phone', 'Keyboard', 'Mouse', 'Headset', 'Docking station', 'Office chair'];
    return { ...HEALTH, byCompany: names.map((n, i) => ({ typeId: `t${i}`, type: n, brand: 'Acme Test', items: 5, healthy: 5, inRepair: 0, damaged: 0, missing: 0, withLeavers: 0, repairs: 0, per10: 0 })) };
  };

  it('more than four types: a labelled dropdown instead of a button row, and picking switches the cards', () => {
    show(many());
    const c = card('Health by company');
    expect(within(c).queryByRole('group', { name: 'Type' })).toBeNull();
    const select = within(c).getByRole('combobox', { name: 'Type' }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toContain('Office chair');
    fireEvent.change(select, { target: { value: 't8' } });
    expect(within(c).getByText(/Office chair · today/)).toBeTruthy();
  });

  it('four types or fewer keep the design\'s button row', () => {
    show(HEALTH);
    expect(within(card('Health by company')).getByRole('group', { name: 'Type' })).toBeTruthy();
  });
});
