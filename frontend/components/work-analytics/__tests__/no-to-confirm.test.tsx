// Same React pinning as team-page.test.tsx. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { render, screen } from '@testing-library/react';
import { FixturePage } from '../fixtures';

// Owner, 15 Dec: the Needs attention rules on Workday and Productivity are approved as shown; no "To confirm" chip.
describe('approved rules carry no "To confirm" chip', () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} };
  });
  it.each([['workday'], ['productivity']])('%s · by person', (tab) => {
    window.history.replaceState(null, '', `/dev/wp-fixture/${tab}#people`);
    render(<FixturePage tab={tab as 'workday' | 'productivity'} />);
    expect(screen.getByText(/^Needs attention = /)).toBeInTheDocument();
    expect(screen.queryByText(/to confirm/i)).toBeNull();
  });
});
