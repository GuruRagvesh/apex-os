// The Assets KPI cards: no hard-coded dashes; each sub-line reads the server's
// figure, and a missing figure reads "—" or "not recorded", never 0. Synthetic data.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TipProvider } from '../people/people-ui';
import { AssetsKpis } from '../assets/assets-kpis';
import { ASSETS_DESIGN_FIXTURE } from '../assets/assets-design-fixture';
import type { AssetsTabData } from '../assets/assets-types';

function data(over: (k: AssetsTabData['kpis']) => void): AssetsTabData {
  const d = JSON.parse(JSON.stringify(ASSETS_DESIGN_FIXTURE.analytics)) as AssetsTabData;
  d.kpis = {
    ...d.kpis,
    inUse: 4,
    inUseHolders: 2,
    spare: 3,
    unassigned90: 3,
    unassignedValue: { amount: 10000, missing: 1, rented: 1 },
    spareValue: { amount: 10000, missing: 1, rented: 1 },
    healthRate: { pct: 62.5, healthy: 5, total: 8 },
    monthlyRent: { amount: 3500, items: 3, missing: 1, bars: d.kpis.monthlyRent.bars },
    repairCost: { amount: 4300, bars: d.kpis.repairCost.bars, count: 4, missingCost: 1, avgDaysOut: 21.3, completed: 2, open: 1 },
  };
  over(d.kpis);
  return d;
}
// The cards sit inside the page's hover-box provider, as on the Assets page.
const render = (ui: ReactElement) => rtlRender(<TipProvider>{ui}</TipProvider>);
const card = (label: string) => screen.getByText(label, { selector: 'div' }).closest('[tabindex]') as HTMLElement;
// The figures line now shows in the card's hover box (16 Dec 2026), not on the card.
const sub = (label: string) => { fireEvent.focus(card(label)); return screen.getByRole('tooltip', { hidden: true }).querySelector('[data-kpi-sub]')!.textContent; };

describe('Assets KPI cards', () => {
  it('a card shows its label, number and picture only; the figures line is in the hover box', () => {
    render(<AssetsKpis data={data(() => {})} />);
    expect(card('In use').textContent).not.toContain('held by');
    expect(sub('In use')).toBe('4 items · held by 2 people');
  });
  it('the Monthly rent card opens a list only when some rent is not recorded', () => {
    const onRentMissing = jest.fn();
    render(<AssetsKpis data={data((k) => { k.monthlyRent = { ...k.monthlyRent, missing: 0 }; })} onRentMissing={onRentMissing} />);
    expect(card('Monthly rent')).not.toHaveAttribute('role', 'button');
    fireEvent.click(card('Monthly rent'));
    expect(onRentMissing).not.toHaveBeenCalled();
  });
  it('in use: held by the distinct holders', () => {
    render(<AssetsKpis data={data(() => {})} />);
    expect(sub('In use')).toBe('4 items · held by 2 people');
  });
  it('health rate: "N not working"', () => {
    render(<AssetsKpis data={data(() => {})} />);
    expect(sub('Health rate')).toBe('5 working or spare · 3 not working');
  });
  it('unassigned: worth the summed price, and how many have none', () => {
    render(<AssetsKpis data={data(() => {})} />);
    expect(sub('Unassigned 90+ days')).toBe('of 3 spare · worth ₹10.0k · not recorded for 1');
  });
  it('unassigned: no price recorded reads "—", not ₹0', () => {
    render(<AssetsKpis data={data((k) => { k.unassignedValue = { amount: null, missing: 3, rented: 0 }; })} />);
    expect(sub('Unassigned 90+ days')).toBe('of 3 spare · worth — · not recorded for 3');
  });
  it('monthly rent: the summed rent; "Rent not recorded" opens the register on those items', () => {
    const onRentMissing = jest.fn();
    render(<AssetsKpis data={data(() => {})} onRentMissing={onRentMissing} />);
    expect(card('Monthly rent').textContent).not.toContain('—');
    fireEvent.click(card('Monthly rent'));
    expect(onRentMissing).toHaveBeenCalled();
    expect(sub('Monthly rent')).toBe('3 rented items · Rent not recorded for 1 item. Click to see them.');
  });
  it('monthly rent: none recorded reads "—" with the reason', () => {
    render(<AssetsKpis data={data((k) => { k.monthlyRent = { ...k.monthlyRent, amount: null, items: 2, missing: 2 }; })} onRentMissing={() => {}} />);
    expect(card('Monthly rent').textContent).toMatch(/^Monthly rent—/);
    expect(sub('Monthly rent')).toBe('2 rented items · Rent not recorded for 2 items. Click to see them.');
  });
  it('repair cost: count, average days out and the repairs with no cost', () => {
    render(<AssetsKpis data={data(() => {})} />);
    expect(sub('Repair cost')).toBe('4 repairs · avg 21.3 days out · cost not recorded for 1');
  });
  it('repair cost: no repairs in the dates', () => {
    render(<AssetsKpis data={data((k) => { k.repairCost = { ...k.repairCost, amount: 0, count: 0, missingCost: 0, avgDaysOut: null }; })} />);
    expect(sub('Repair cost')).toBe('No repairs in these dates');
  });
  it('repair cost: no average yet reads "—"', () => {
    render(<AssetsKpis data={data((k) => { k.repairCost = { ...k.repairCost, count: 1, avgDaysOut: null, missingCost: 0 }; })} />);
    expect(sub('Repair cost')).toBe('1 repair · avg — days out');
  });
});
