// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import type { ReactElement } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { TipProvider } from '@/components/hr-management/people/people-ui';
import { FixturePage } from '../fixtures';
import { TicketsKpis } from '../tickets/tickets-kpis';
import { TICKETS_DESIGN_FIXTURE as FX } from '../tickets/tickets-design-fixture';
import type { TicketsKpis as Kpis } from '../tickets/tickets-types';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});
beforeEach(() => window.history.replaceState(null, '', '/dev/wp-fixture/tickets'));

// 17 Dec 2026: a KPI card shows its name and number only; its figures line is in its hover box
// (as on Assets and Attendance). Each card's figures line, read by focusing the card.
const kpiSubs = () => Array.from(document.querySelectorAll('section[aria-label="Key numbers"] [tabindex]')).map((c) => {
  fireEvent.focus(c);
  const t = screen.getByRole('tooltip', { hidden: true }).querySelector('[data-kpi-sub]')?.textContent ?? '';
  fireEvent.blur(c);
  return t;
});
const withTips = (ui: ReactElement) => <TipProvider>{ui}</TipProvider>;

describe('Tickets page (design fixture)', () => {
  it('renders the header, the four view cards and the analytics charts', () => {
    render(<FixturePage tab="tickets" />);
    expect(screen.getByRole('heading', { name: 'Tickets' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /needs attention today/i })).toBeInTheDocument();
    expect(screen.getByText('Hours tracked by month')).toBeInTheDocument();
    expect(screen.getByText('What we can’t show yet'.replace('’', "'"))).toBeInTheDocument();
    expect(screen.queryByText(/sample/i)).not.toBeInTheDocument();
  });

  it('the view cards keep the design hashes in the URL (#today for Needs attention)', () => {
    render(<FixturePage tab="tickets" />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /needs attention today/i }));
    });
    expect(window.location.hash).toBe('#today');
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('link', { name: 'Open ticket' })[0]).toHaveAttribute('href', expect.stringMatching(/^\/tickets\/fixture-/));
    // The design's sample: 144 rows, 60 shown; the three "in today" rows come last, so pick their tile.
    expect(within(table).getByText('Showing 60 of 144')).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /workday started, no ticket timer/i }));
    });
    expect(within(table).getAllByText('Workday started today · no ticket timer')).toHaveLength(3);
  });

  it('Work by person: Needs attention and Everyone, with the app status words on the KPI', () => {
    window.history.replaceState(null, '', '#people');
    render(<FixturePage tab="tickets" />);
    expect(screen.getByRole('tab', { name: /needs attention/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText('Team lead').length).toBeGreaterThan(0);
    expect(kpiSubs().some((t) => /Under review/.test(t))).toBe(true);
    expect(screen.queryByText(/To do/)).not.toBeInTheDocument();
  });
});

describe('Tickets KPI cards', () => {
  it('while loading every value is "—"', () => {
    render(withTips(<TicketsKpis kpis={undefined} />));
    expect(screen.getAllByText('—')).toHaveLength(8);
  });

  it('null numbers show "—", never 0, and the review card is red only past 2 days', () => {
    const k: Kpis = {
      ...FX.analytics.data!.kpis,
      hoursTracked: { hours: null, perPersonMonth: null, people: 0, lastSix: [] },
      finished: { finished: null, started: 0 },
      selfApproved: { value: null, numerator: 0, denominator: 0 },
      general: { value: null, numerator: 0, denominator: 0 },
      waitingForReview: { total: 3, overTwoDays: 0, oldestDays: 1 },
    };
    const { container } = render(withTips(<TicketsKpis kpis={k} />));
    const subs = kpiSubs();
    expect(subs.filter((t) => t === 'No tickets in these dates')).toHaveLength(3);
    expect(subs).toContain('No approvals in these dates');
    expect(container.querySelector('[class*="ks"]')).toBeNull();
    expect(container.querySelectorAll('[class*="bad"]')).toHaveLength(0);
  });
});
