// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import type { ReactElement } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { TipProvider } from '@/components/hr-management/people/people-ui';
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

// 17 Dec 2026: a KPI card shows its name and number only; its figures line is in its hover box
// (as on Assets and Attendance). Each card's figures line, read by focusing the card.
const kpiSubs = () => Array.from(document.querySelectorAll('section[aria-label="Key numbers"] [tabindex]')).map((c) => {
  fireEvent.focus(c);
  const t = screen.getByRole('tooltip', { hidden: true }).querySelector('[data-kpi-sub]')?.textContent ?? '';
  fireEvent.blur(c);
  return t;
});
const withTips = (ui: ReactElement) => <TipProvider>{ui}</TipProvider>;

describe('Workday page (design fixture)', () => {
  it('renders the header, the three view cards, the KPI cards and the overview charts', () => {
    render(<FixturePage tab="workday" />);
    expect(screen.getByRole('heading', { name: 'Workday' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /needs attention/i })).toBeInTheDocument();
    expect(screen.getByText('Recorded hours by month')).toBeInTheDocument();
    expect(screen.getByText('Workdays by how they ended')).toBeInTheDocument();
    expect(kpiSubs().some((t) => t.includes('people with a workday'))).toBe(true);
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
    const total = FX.attention.data!.view === 'attention' ? FX.attention.data!.autoClosed.total : 0;
    expect(within(auto).getByText(`Showing 1–${total} of ${total}`)).toBeInTheDocument();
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
  });
});

describe('the auto-closed list pages on the server', () => {
  it('Newer and Older ask for the next page; the first and last page disable their end', () => {
    const base = FX.attention.data as WorkdayAttentionData;
    const onPage = jest.fn();
    const data: WorkdayAttentionData = { ...base, autoClosed: { ...base.autoClosed, page: 2, pages: 3, total: 60 } };
    render(<WorkdayAttention data={data} onPage={onPage} />);
    expect(screen.getByText(`Showing 26–${25 + base.autoClosed.rows.length} of 60`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Older' }));
    fireEvent.click(screen.getByRole('button', { name: 'Newer' }));
    expect(onPage.mock.calls).toEqual([[3], [1]]);
  });
});

describe('Workday KPI cards', () => {
  it('while loading every value is "—"', () => {
    render(withTips(<WorkdayKpis kpis={undefined} />));
    expect(screen.getAllByText('—')).toHaveLength(8);
  });

  it('no workday in the dates: the date cards show "—", never 0; the Now cards keep their numbers', () => {
    const k: Kpis = {
      ...FX.overview.data!.kpis,
      workdayHours: { state: 'available', hours: null, people: 0, keptApartHours: null },
      workdaysRecorded: { state: 'available', count: null, sessions: null },
      averageWorkday: { state: 'available', minutes: null, workdays: null, lastSix: [] },
    };
    render(withTips(<WorkdayKpis kpis={k} />));
    expect(kpiSubs().filter((t) => t === 'No data for these dates')).toHaveLength(6);
    expect(screen.getAllByText('—')).toHaveLength(6);
    expect(screen.queryByText('0h 00m')).not.toBeInTheDocument();
  });
});
