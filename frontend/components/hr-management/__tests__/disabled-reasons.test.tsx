// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * Owner rule (8 Dec 2026): every disabled control works or shows the reason it
 * is off. The audit found these disabled with no reason a user could read.
 */
import { render, screen } from '@testing-library/react';
import { AttendanceDaily } from '../attendance/attendance-daily';
import { AttendanceMonthly } from '../attendance/attendance-monthly';
import { ATTENDANCE_DESIGN_FIXTURE as FX } from '../attendance/attendance-design-fixture';
import { PeopleUpcoming } from '../people/people-upcoming';
import { PEOPLE_DESIGN_FIXTURE } from '../people/people-design-fixture';

const noop = () => {};

describe('disabled controls say why', () => {
  it('Daily: Next on today is off and says there are no later days yet', () => {
    render(<AttendanceDaily data={{ ...FX.daily, date: FX.daily.today }} onPrev={noop} onNext={noop} filtered={false} />);
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    expect(next).toHaveAttribute('title', expect.stringMatching(/today/i));
  });

  it('Monthly: Next on this month is off and says so', () => {
    render(<AttendanceMonthly data={{ ...FX.monthly, month: FX.monthly.thisMonth }} onPrev={noop} onNext={noop} canPrev filtered={false} target={90} />);
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    expect(next).toHaveAttribute('title', expect.stringMatching(/this month/i));
  });

  it('People: an older server that still marks the chips unavailable keeps them off with the reason', () => {
    const old = { ...PEOPLE_DESIGN_FIXTURE, upcoming: { ...PEOPLE_DESIGN_FIXTURE.upcoming, notAvailable: [
      { key: 'probationEnds' as const, label: 'Probation ending', reason: 'No probation end date is stored.' },
      { key: 'contractEnds' as const, label: 'Internships / contracts ending', reason: 'No contract or internship end date is stored.' },
    ] } };
    render(<PeopleUpcoming data={old} />);
    for (const name of [/Probation ending/, /Internships \/ contracts ending/]) {
      const chip = screen.getByRole('button', { name });
      expect(chip).toHaveAttribute('aria-disabled', 'true');
      expect(chip).toHaveTextContent('—');
      expect(chip.getAttribute('title')).toMatch(/(not|no .*) (stored|recorded)|is stored/i);
      expect(chip.getAttribute('title')).not.toMatch(/6 months/);
    }
  });
});
