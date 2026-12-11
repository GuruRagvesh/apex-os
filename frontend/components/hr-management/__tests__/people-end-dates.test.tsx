// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * Owner, 9 Dec 2026: HR enters probation and contract/internship end dates per
 * person. The chips count the endings in the next 30 days; people with no date
 * entered are "Not recorded", never given a default. Synthetic names only.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PeopleUpcoming } from '../people/people-upcoming';
import { PEOPLE_DESIGN_FIXTURE } from '../people/people-design-fixture';
import type { PeopleTabData } from '../people/people-types';

function withEnds(notRecorded: { probationEnds: number; contractEnds: number }): PeopleTabData {
  const up = PEOPLE_DESIGN_FIXTURE.upcoming;
  return {
    ...PEOPLE_DESIGN_FIXTURE,
    upcoming: {
      ...up,
      counts: { ...up.counts, probationEnd: 1, contractEnd: 1 },
      events: [
        ...up.events,
        { kind: 'probationEnd', date: '2026-12-10', dayLabel: '10 Dec', personId: 'p-x1', name: 'Robin Sample', department: 'Dept One', detail: 'Probation ends' },
        { kind: 'contractEnd', date: '2026-12-31', dayLabel: '31 Dec', personId: 'p-x2', name: 'Casey Example', department: 'Dept Two', detail: 'Internship ends' },
      ],
      notAvailable: [],
      notRecorded,
    },
  };
}

describe('People: probation and contract end dates', () => {
  it('the chips count the endings and filter the list to them', () => {
    render(<PeopleUpcoming data={withEnds({ probationEnds: 0, contractEnds: 0 })} />);
    const probation = screen.getByRole('button', { name: /Probation ending/ });
    expect(probation).not.toHaveAttribute('aria-disabled');
    expect(probation).toHaveTextContent('1');
    fireEvent.click(probation);
    const table = screen.getByRole('table');
    expect(within(table).getByText('Robin Sample')).toBeTruthy();
    expect(within(table).queryByText('Casey Example')).toBeNull();
    expect(within(table).getByText('Probation ending')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Internships \/ contracts ending/ }));
    expect(within(screen.getByRole('table')).getByText('Casey Example')).toBeTruthy();
  });

  it('says how many people have no date entered, as "Not recorded", and never mentions a default length', () => {
    render(<PeopleUpcoming data={withEnds({ probationEnds: 2, contractEnds: 1 })} />);
    const note = screen.getByText(/Not recorded/);
    expect(note.textContent).toMatch(/probation end date for 2 people/);
    expect(note.textContent).toMatch(/contract or internship end date for 1 person/);
    expect(note.textContent).toMatch(/profile/i);
    expect(document.body.textContent).not.toMatch(/6 months/);
  });

  it('no note when every date is entered', () => {
    render(<PeopleUpcoming data={withEnds({ probationEnds: 0, contractEnds: 0 })} />);
    expect(screen.queryByText(/Not recorded/)).toBeNull();
  });
});
