/**
 * Owner, 9 Dec 2026: HR enters probation and contract/internship end dates per
 * person on the profile's Employment tab. Until entered they read "Not recorded";
 * an end date must be after the joining date. Synthetic values only.
 */
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { endDateProblem } from '../screens/employment-end-dates';
import { Field, ProfileFormContext } from '../screens/UserProfileScreen';

describe('endDateProblem', () => {
  it('accepts end dates after the joining date, and empty ones', () => {
    expect(endDateProblem({ joiningDate: '2026-06-01T00:00:00.000Z', probationEndsOn: '2026-12-01', contractEndsOn: '' })).toBeNull();
    expect(endDateProblem({ joiningDate: '2026-06-01', probationEndsOn: null, contractEndsOn: null })).toBeNull();
  });

  it('rejects an end date on or before the joining date', () => {
    expect(endDateProblem({ joiningDate: '2026-06-01', probationEndsOn: '2026-06-01' })).toMatch(/Probation end date must be after/);
    expect(endDateProblem({ joiningDate: '2026-06-01T00:00:00.000Z', contractEndsOn: '2026-05-31T00:00:00.000Z' })).toMatch(/Contract end date must be after/);
  });

  it('rejects a last working day before the joining date, and accepts the same day', () => {
    expect(endDateProblem({ joiningDate: '2026-06-01', lastWorkingDate: '2026-05-31' })).toMatch(/Last working day cannot be before/);
    expect(endDateProblem({ joiningDate: '2026-06-01', lastWorkingDate: '2026-06-01' })).toBeNull();
  });

  it('says nothing when there is no joining date to compare with', () => {
    expect(endDateProblem({ probationEndsOn: '2020-01-01' })).toBeNull();
    expect(endDateProblem({ joiningDate: '2026-11-01', internshipStartedOn: '2026-04-13' })).toBeNull();
    expect(endDateProblem({ joiningDate: '2026-11-01', internshipStartedOn: '2026-11-02' })).toMatch(/Internship start date/);
  });
});

function renderField(editMode: boolean, profile: Record<string, unknown>, setFormData = jest.fn()) {
  render(
    <ProfileFormContext.Provider value={{ editMode, formData: profile, setFormData, profile }}>
      <Field label="Probation ends" field="probationEndsOn" type="date" empty="Not recorded" />
    </ProfileFormContext.Provider>,
  );
  return setFormData;
}

describe('Probation ends field', () => {
  it('reads "Not recorded" until HR enters a date', () => {
    renderField(false, { probationEndsOn: null });
    expect(screen.getByText('Not recorded')).toBeTruthy();
  });

  it('shows the stored date when there is one', () => {
    renderField(false, { probationEndsOn: '2027-01-15T00:00:00.000Z' });
    expect(screen.queryByText('Not recorded')).toBeNull();
    expect(document.body.textContent).toMatch(/2027/);
  });

  it('is a date input in edit mode and keeps the picked day', () => {
    function Holder() {
      const [form, setForm] = useState<Record<string, unknown>>({ probationEndsOn: null });
      return (
        <ProfileFormContext.Provider value={{ editMode: true, formData: form, setFormData: setForm, profile: {} }}>
          <Field label="Probation ends" field="probationEndsOn" type="date" empty="Not recorded" />
          <output data-testid="sent">{String(form.probationEndsOn)}</output>
        </ProfileFormContext.Provider>
      );
    }
    render(<Holder />);
    const input = document.querySelector('input[type="date"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    fireEvent.change(input, { target: { value: '2027-01-15' } });
    expect(screen.getByTestId('sent').textContent).toBe('2027-01-15');
  });
});
