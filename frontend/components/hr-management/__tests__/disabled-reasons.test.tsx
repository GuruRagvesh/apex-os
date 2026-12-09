// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * Owner rule (8 Dec 2026): every disabled control works or shows the reason it
 * is off. The audit found these four disabled with no reason a user could read.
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
    render(<AttendanceDaily data={{ ...FX.daily, date: FX.daily.today }} onPrev={noop} onNext={noop} onDownload={noop} downloading={false} filtered={false} />);
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    expect(next).toHaveAttribute('title', expect.stringMatching(/today/i));
  });

  it('Monthly: Next on this month is off and says so', () => {
    render(<AttendanceMonthly data={{ ...FX.monthly, month: FX.monthly.thisMonth }} onPrev={noop} onNext={noop} canPrev onDownload={noop} downloading={false} filtered={false} target={90} />);
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    expect(next).toHaveAttribute('title', expect.stringMatching(/this month/i));
  });

  it('People: probation and contract chips are off, keep "—", and carry the data-gap reason', () => {
    render(<PeopleUpcoming data={PEOPLE_DESIGN_FIXTURE} />);
    for (const name of [/Probation ending/, /Internships \/ contracts ending/]) {
      const chip = screen.getByRole('button', { name });
      expect(chip).toHaveAttribute('aria-disabled', 'true');
      expect(chip).toHaveTextContent('—');
      expect(chip.getAttribute('title')).toMatch(/not (stored|recorded)/i);
    }
  });
});
