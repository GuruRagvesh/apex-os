// Same React pinning as people-list.test.tsx (two React copies in the repository). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TipProvider } from '../people/people-ui';
import { PeopleKpis } from '../people/people-kpis';
import { PEOPLE_DESIGN_FIXTURE } from '../people/people-design-fixture';
import type { PeopleTabData } from '../people/people-types';

// Staging check, 7 Dec 2026: attrition showed two rates on one card, the age line said
// "1 people" with most dates of birth missing, and gender did not add up to headcount.
const withKpis = (over: Partial<PeopleTabData['kpis']>): PeopleTabData => ({
  ...PEOPLE_DESIGN_FIXTURE,
  kpis: { ...PEOPLE_DESIGN_FIXTURE.kpis, ...over },
});
// The cards sit inside the page's hover-box provider; the figures line is in each card's hover box (16 Dec 2026).
const render = (ui: ReactElement) => rtlRender(<TipProvider>{ui}</TipProvider>);
const hover = (label: string) => {
  const card = screen.getAllByText(label, { selector: 'div', exact: false })[0].parentElement!;
  fireEvent.pointerMove(card, { clientX: 10, clientY: 10 });
  return screen.getByRole('tooltip', { hidden: true }).textContent ?? '';
};

describe('People KPI cards', () => {
  it('attrition: one 12-month rate, labelled, with the months it covers', () => {
    render(<PeopleKpis data={PEOPLE_DESIGN_FIXTURE} />);
    // The card says Attrition; its hover box title says the 12 months.
    const tip = hover('Attrition');
    expect(tip).toContain('Attrition · 12 months');
    expect(tip).toContain('7 left · Dec ’25 – Nov ’26');
    // The flag level, then exactly one rate on the card: no second "last 12 months" figure.
    const card = screen.getAllByText('Attrition', { selector: 'div', exact: false })[0].parentElement!.textContent!;
    expect(card.replace('above 15%', '').match(/\d+%/g)).toHaveLength(1);
  });

  it('age: says how many ages are known, and a group of one is "1 person"', () => {
    const k = PEOPLE_DESIGN_FIXTURE.kpis;
    render(
      <PeopleKpis
        data={withKpis({
          headcount: 27,
          age: { averageYears: 22, known: 6, notRecorded: 21, largestGroup: { key: 'under25', label: 'Under 25', count: 1 } },
          genderMix: k.genderMix,
        })}
      />,
    );
    const tip = hover('Average age');
    expect(tip).toContain('(1 person)');
    expect(tip).not.toContain('1 people');
    expect(tip).toContain('age known for 6 of 27');
  });

  it('gender: profiles without a gender show as "not recorded", so the card adds up', () => {
    const g = PEOPLE_DESIGN_FIXTURE.kpis.genderMix;
    render(<PeopleKpis data={withKpis({ genderMix: { ...g, notRecorded: { count: 1, share: 1 / 38, hidden: false } } })} />);
    expect(hover('Gender mix')).toContain('1 not recorded');
  });
});
