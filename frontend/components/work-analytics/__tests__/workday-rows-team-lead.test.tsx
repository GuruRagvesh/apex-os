// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

// Finish run C: the Workday design labels the team lead in every person cell,
// "Needs review" and "Auto-closed workdays" included. The build did so only in
// "Workday by person".
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FixturePage } from '../fixtures';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

it('Needs review and Auto-closed workdays show "Team lead" under a lead\'s name', () => {
  window.history.replaceState(null, '', '/dev/wp-fixture/workday');
  render(<FixturePage tab="workday" />);
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: /needs attention/i }));
  });
  for (const card of screen.getAllByRole('table')) {
    const row = within(card).getAllByText('Tara S.')[0].closest('tr')!;
    expect(within(row).getByText('Team lead')).toBeTruthy();
    const other = within(card).getAllByText(/^(Divya P\.|Harish J\.)$/)[0].closest('tr')!;
    expect(within(other).queryByText('Team lead')).toBeNull();
  }
});
