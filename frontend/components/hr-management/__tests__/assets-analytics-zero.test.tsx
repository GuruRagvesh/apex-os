/**
 * Damaged and Missing are recorded since Block 7 item 2, so the backend sends 0
 * (not null) when nothing is damaged or missing. 0 must show as 0, never "—".
 */
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { render, screen } from '@testing-library/react';
import { AssetsAnalytics } from '../assets/assets-analytics';
import { ASSETS_DESIGN_FIXTURE } from '../assets/assets-design-fixture';
import type { AssetsTabData } from '../assets/assets-types';

function withCounts(damaged: number | null, missing: number | null): AssetsTabData {
  const data = JSON.parse(JSON.stringify(ASSETS_DESIGN_FIXTURE.analytics)) as AssetsTabData;
  data.kpis.needsAttention = { ...data.kpis.needsAttention, damaged, missing };
  return data;
}

const stat = (label: string) => screen.getAllByText((_, el) => el?.tagName === 'SPAN' && (el.textContent ?? '').startsWith(label))
  .map((span) => span.previousElementSibling?.textContent);

const noop = () => {};

// The charts measure their box; jsdom has no ResizeObserver.
beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

describe('Assets analytics: damaged and missing counts', () => {
  it('shows 0, not "—", when the status exists but nothing has it', () => {
    render(<AssetsAnalytics data={withCounts(0, 0)} onType={noop} onAttention={noop} onDepartment={noop} />);
    expect(stat('damaged')).toContain('0');
    expect(stat('missing')).toContain('0');
    expect(stat('damaged')).not.toContain('—');
    expect(stat('missing')).not.toContain('—');
  });

  it('shows the counts when items are damaged or missing', () => {
    render(<AssetsAnalytics data={withCounts(1, 1)} onType={noop} onAttention={noop} onDepartment={noop} />);
    expect(stat('damaged')).toContain('1');
    expect(stat('missing')).toContain('1');
  });

  it('still shows "—" when a count is not recorded', () => {
    render(<AssetsAnalytics data={withCounts(null, null)} onType={noop} onAttention={noop} onDepartment={noop} />);
    expect(stat('damaged')).toContain('—');
  });
});
