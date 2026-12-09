// Same React pinning as people-list.test.tsx (two React copies in the repository). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { render, screen } from '@testing-library/react';
import { PeopleKpis } from '../people/people-kpis';
import { PEOPLE_DESIGN_FIXTURE } from '../people/people-design-fixture';
import type { PeopleTabData } from '../people/people-types';

// Staging check, 7 Dec 2026: attrition showed two rates on one card, the age line said
// "1 people" with most dates of birth missing, and gender did not add up to headcount.
const withKpis = (over: Partial<PeopleTabData['kpis']>): PeopleTabData => ({
  ...PEOPLE_DESIGN_FIXTURE,
  kpis: { ...PEOPLE_DESIGN_FIXTURE.kpis, ...over },
});
const text = () => document.body.textContent ?? '';

describe('People KPI cards', () => {
  it('attrition: one 12-month rate, labelled, with the months it covers', () => {
    render(<PeopleKpis data={PEOPLE_DESIGN_FIXTURE} />);
    expect(screen.getAllByText(/Attrition · 12 months/).length).toBeGreaterThan(0);
    const card = text().slice(text().indexOf('Attrition · 12 months'), text().indexOf('Average tenure'));
    expect(card).toContain('7 left · Dec ’25 – Nov ’26');
    // The flag level, then exactly one rate: no second "last 12 months" figure.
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
    expect(text()).toContain('(1 person)');
    expect(text()).not.toContain('1 people');
    expect(text()).toContain('age known for 6 of 27');
  });

  it('gender: profiles without a gender show as "not recorded", so the card adds up', () => {
    const g = PEOPLE_DESIGN_FIXTURE.kpis.genderMix;
    render(<PeopleKpis data={withKpis({ genderMix: { ...g, notRecorded: { count: 1, share: 1 / 38, hidden: false } } })} />);
    expect(text()).toContain('1 not recorded');
  });
});
