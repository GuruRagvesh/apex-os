// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * Owner, 11 Dec 2026: on My Team, a viewer whose scope holds one department (always
 * true for team leads) sees the department name as text, not a dropdown that could
 * never change anything. Roles that see several departments keep the dropdown.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { DepartmentFilter } from '../department-filter';

describe('My Team department filter', () => {
  it('one department in scope (team lead): plain text, no dropdown', () => {
    render(<DepartmentFilter scopeDepartments={['Engineering', 'Engineering', undefined]} options={[]} value="" onChange={jest.fn()} />);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByTestId('department-name').textContent).toBe('Department: Engineering');
  });

  it('no department at all: shows "—", never an empty dropdown', () => {
    render(<DepartmentFilter scopeDepartments={[null]} options={[]} value="" onChange={jest.fn()} />);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByTestId('department-name').textContent).toBe('Department: —');
  });

  it('several departments in scope: the dropdown lists them and filters', () => {
    const onChange = jest.fn();
    render(<DepartmentFilter scopeDepartments={['Engineering', 'Design', 'Sales']} options={['Design', 'Sales']} value="" onChange={onChange} />);
    const select = screen.getByRole('combobox', { name: 'Department' });
    expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual(['All Departments', 'Design', 'Sales']);
    fireEvent.change(select, { target: { value: 'Sales' } });
    expect(onChange).toHaveBeenCalledWith('Sales');
    expect(screen.queryByTestId('department-name')).toBeNull();
  });

  it('several departments, locked by the top-bar department: dropdown off and says why', () => {
    render(<DepartmentFilter scopeDepartments={['Engineering', 'Design']} options={['Design']} value="Design" onChange={jest.fn()} lockedTo={{ name: 'Design' }} />);
    const select = screen.getByRole('combobox', { name: 'Department' });
    expect(select).toBeDisabled();
    expect(select.getAttribute('title')).toMatch(/Design/);
  });
});
