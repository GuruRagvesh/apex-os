// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FixturePage } from '../fixtures';
import { WorkdayKpis } from '../workday/workday-kpis';
import { WorkdayAttention } from '../workday/workday-views';
import { WORKDAY_DESIGN_FIXTURE as FX } from '../workday/workday-design-fixture';
import type { WorkdayAttentionData, WorkdayKpis as Kpis } from '../workday/workday-types';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});
beforeEach(() => window.history.replaceState(null, '', '/dev/wp-fixture/workday'));

describe('Workday page (design fixture)', () => {
  it('renders the header, the three view cards, the KPI cards and the overview charts', () => {
    render(<FixturePage tab="workday" />);
    expect(screen.getByRole('heading', { name: 'Workday' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /needs attention/i })).toBeInTheDocument();
    expect(screen.getByText('Recorded hours by month')).toBeInTheDocument();
    expect(screen.getByText('Workdays by how they ended')).toBeInTheDocument();
    expect(screen.getByText('people with a workday', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/sample/i)).not.toBeInTheDocument();
  });

  it('Needs attention: the review rows A to Z, tiles filter them, and the auto-closed list says how many there are', () => {
    render(<FixturePage tab="workday" />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /needs attention/i }));
    });
    expect(window.location.hash).toBe('#attention');
    const [review, auto] = screen.getAllByRole('table');
    const people = within(review).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].textContent ?? '');
    expect(people).toEqual([...people].sort((a, b) => a.localeCompare(b)));
    expect(within(review).getAllByText('counts 0 hours until closed', { exact: false })).toHaveLength(2);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^over 16 hours/i }));
    });
    expect(within(review).getAllByText(/recorded · kept apart/)).toHaveLength(2);
    expect(within(review).queryByText(/counts 0 hours/)).not.toBeInTheDocument();
    // The design's sample has 12 auto-closed workdays: all shown, so no "latest 25" note.
    expect(within(auto).getAllByRole('row')).toHaveLength(1 + 12);
    expect(within(auto).queryByText(/Showing the latest/)).not.toBeInTheDocument();
  });

  it('Workday by person: Needs attention first, the server total row, Now in words', () => {
    window.history.replaceState(null, '', '#people');
    render(<FixturePage tab="workday" />);
    expect(screen.getByRole('tab', { name: /needs attention/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/10 of 24 people/)).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole('tab', { name: /everyone/i }));
    });
    expect(screen.getByText(/24 of 24 people/)).toBeInTheDocument();
    expect(screen.getAllByText('Team lead').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Working').length).toBeGreaterThan(0);
    // The by-person CSV is deferred: shown, disabled, "Coming soon".
    const csv = screen.getByRole('button', { name: 'CSV, coming soon' });
    expect(csv).toBeDisabled();
    expect(csv).toHaveTextContent('Coming soon');
  });
});

describe('the auto-closed list', () => {
  it('shows the latest rows the server sends, with "Showing the latest 25" when there are more, and no pager', () => {
    const base = FX.attention.data as WorkdayAttentionData;
    const rows = Array.from({ length: 25 }, (_, i) => ({ ...base.autoClosed.rows[i % base.autoClosed.rows.length] }));
    const data: WorkdayAttentionData = { ...base, autoClosed: { rows, page: 1, pageSize: 25, pages: 3, total: 60 } };
    render(<WorkdayAttention data={data} />);
    expect(screen.getByText('Showing the latest 25')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /older|newer/i })).not.toBeInTheDocument();
  });
});

describe('Workday KPI cards', () => {
  it('while loading every value is "—"', () => {
    render(<WorkdayKpis kpis={undefined} />);
    expect(screen.getAllByText('—')).toHaveLength(8);
  });

  it('no workday in the dates: the date cards show "—", never 0; the Now cards keep their numbers', () => {
    const k: Kpis = {
      ...FX.overview.data!.kpis,
      workdayHours: { state: 'available', hours: null, people: 0, keptApartHours: null },
      workdaysRecorded: { state: 'available', count: null, sessions: null },
      averageWorkday: { state: 'available', minutes: null, workdays: null, lastSix: [] },
    };
    render(<WorkdayKpis kpis={k} />);
    expect(screen.getAllByText('No data for these dates')).toHaveLength(6);
    expect(screen.getAllByText('—')).toHaveLength(6);
    expect(screen.queryByText('0h 00m')).not.toBeInTheDocument();
  });
});
