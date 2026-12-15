// Same React pinning as people-list.test.tsx (two React copies in the repository). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => '/analytics/hr', useSearchParams: () => new URLSearchParams() }));
import type { ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PeopleTab } from '../people/people-tab';
import { PEOPLE_DESIGN_FIXTURE } from '../people/people-design-fixture';
import { HrShellView } from '../hr-shell';
import { AttendanceTab } from '../attendance/attendance-tab';
import { ATTENDANCE_DESIGN_FIXTURE } from '../attendance/attendance-design-fixture';

// Audit, 15 Dec 2026: Reset with no filter set changed nothing and gave no reason.
// It stays off until there is something to reset, and the hover says why.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
const withQuery = (ui: ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><HrShellView tabs={[]} current={null as never}>{ui}</HrShellView></QueryClientProvider>);

describe.each([
  ['People', () => <PeopleTab fixture={PEOPLE_DESIGN_FIXTURE} />],
  ['Attendance', () => <AttendanceTab fixture={ATTENDANCE_DESIGN_FIXTURE as never} />],
])('%s Reset', (_name, ui) => {
  it('is off with a reason until a filter is set, and off again after resetting', () => {
    withQuery(ui());
    const reset = screen.getByText('Reset', { selector: 'button' });
    expect(reset).toBeDisabled();
    expect(reset).toHaveAttribute('title', 'Nothing to reset: no filter is set');
    fireEvent.change(screen.getByLabelText('Search employee by name'), { target: { value: 'Asha' } });
    expect(reset).toBeEnabled();
    expect(reset).not.toHaveAttribute('title');
    fireEvent.click(reset);
    expect(reset).toBeDisabled();
  });
});
