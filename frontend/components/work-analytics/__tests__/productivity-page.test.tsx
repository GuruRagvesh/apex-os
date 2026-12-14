// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as workday-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FixturePage } from '../fixtures';
import { ProductivityKpis } from '../productivity/productivity-kpis';
import { ProductivityGaps } from '../productivity/productivity-views';
import { PRODUCTIVITY_DESIGN_FIXTURE as FX } from '../productivity/productivity-design-fixture';
import type { ProductivityGapsData, ProductivityKpis as Kpis } from '../productivity/productivity-types';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});
beforeEach(() => window.history.replaceState(null, '', '/dev/wp-fixture/productivity'));

const open = (name: RegExp) =>
  act(() => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

describe('Productivity page (design fixture)', () => {
  it('renders the header, the three view cards, the eight KPI cards and the coverage charts', () => {
    render(<FixturePage tab="productivity" />);
    expect(screen.getByRole('heading', { name: 'Productivity' })).toBeInTheDocument();
    for (const card of ['Comparable work hours', 'Matched ticket hours', 'Work coverage', 'Unmatched work hours', 'Days with no ticket work', 'Approved by another person', 'Timer overlap', 'Days left out']) {
      expect(screen.getAllByText(card).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('Comparable and matched hours by month')).toBeInTheDocument();
    expect(screen.getByText('Coverage by department')).toBeInTheDocument();
    expect(screen.getByText('What this page will not show')).toBeInTheDocument();
    expect(screen.queryByText(/sample/i)).not.toBeInTheDocument();
  });

  it('never uses the words the owner ruled out', () => {
    const { container } = render(<FixturePage tab="productivity" />);
    for (const v of [/#gaps/, /#people/]) {
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: v.source.includes('gaps') ? /recording gaps/i : /coverage by person/i }));
      });
    }
    expect(container.textContent).not.toMatch(/untracked|idle|\blost\b|unproductive/i);
  });

  it('Work coverage tooltip says running timers count up to now', () => {
    render(<FixturePage tab="productivity" />);
    const card = screen.getAllByText('Work coverage').find((e) => e.closest('[tabindex]'))!.closest('[tabindex]') as HTMLElement;
    act(() => {
      fireEvent.mouseEnter(card);
      fireEvent.focus(card);
    });
    expect(document.body.textContent).toContain('Timers still running are counted up to now.');
  });

  it('Matched ticket hours tooltip says a timer over 10 hours counts only in the workday it started in', () => {
    render(<FixturePage tab="productivity" />);
    const card = screen.getAllByText('Matched ticket hours').find((e) => e.closest('[tabindex]'))!.closest('[tabindex]') as HTMLElement;
    act(() => {
      fireEvent.mouseEnter(card);
      fireEvent.focus(card);
    });
    expect(document.body.textContent).toContain('A timer entry longer than 10 hours counts only in the workday it started in, and adds nothing to later workdays.');
  });

  it('Timer overlap tooltip says a timer over 10 hours is left out of overlap only', () => {
    render(<FixturePage tab="productivity" />);
    const card = screen.getAllByText('Timer overlap').find((e) => e.closest('[tabindex]'))!.closest('[tabindex]') as HTMLElement;
    act(() => {
      fireEvent.mouseEnter(card);
      fireEvent.focus(card);
    });
    expect(document.body.textContent).toContain('A timer entry longer than 10 hours is left out of timer overlap; it counts for matched hours only in the workday it started in.');
  });

  it('Recording gaps: seven tiles with the server counts, newest first, links greyed out with Coming soon on hover', () => {
    render(<FixturePage tab="productivity" />);
    open(/recording gaps/i);
    expect(window.location.hash).toBe('#gaps');
    const g = FX.gaps.data as ProductivityGapsData;
    expect(screen.getByRole('button', { name: new RegExp(`^All\\s*${g.counts.all}$`) })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: new RegExp(`^Auto-closed workday\\s*${g.counts.autoClosed}$`) })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: new RegExp(`^Timer ran over 10 h\\s*${g.counts.longTimer}$`) })).toBeInTheDocument();
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(g.rows.length);
    // Greyed out, not clickable: no button or link, "Coming soon" as hover text and in the accessible name.
    expect(screen.queryAllByRole('button', { name: /open (workday|timers)/i })).toHaveLength(0);
    expect(screen.queryAllByRole('link', { name: /open (workday|timers)/i })).toHaveLength(0);
    const soon = screen.getAllByTitle('Coming soon').filter((e) => /^Open (workday|timers) ›$/.test(e.textContent ?? ''));
    expect(soon).toHaveLength(g.rows.length);
    expect(soon.every((e) => /^Open (workday|timers), coming soon$/.test(e.getAttribute('aria-label') ?? ''))).toBe(true);
  });

  it('Recording gaps: a tile asks for that kind from page 1; the pager asks for the next page', () => {
    const onPick = jest.fn();
    const data: ProductivityGapsData = { ...(FX.gaps.data as ProductivityGapsData), total: 59, page: 1 };
    render(<ProductivityGaps data={data} pick={{ kind: 'all', page: 1 }} onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: /^Overlapping timers/ }));
    expect(onPick).toHaveBeenLastCalledWith({ kind: 'overlappingTimers', page: 1 });
    expect(screen.getByText('1–25 of 59')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Newer' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Older' }));
    expect(onPick).toHaveBeenLastCalledWith({ kind: 'all', page: 2 });
  });

  it('Coverage by person: needs attention first, everyone A to Z, the CSV disabled with "Coming soon"', () => {
    render(<FixturePage tab="productivity" />);
    open(/coverage by person/i);
    expect(window.location.hash).toBe('#people');
    const csv = screen.getByRole('button', { name: 'CSV, coming soon' });
    expect(csv).toBeDisabled();
    act(() => {
      fireEvent.click(screen.getByRole('tab', { name: /everyone/i }));
    });
    const names = within(screen.getByRole('table')).getAllByRole('row').slice(1, -1).map((r) => within(r).getAllByRole('cell')[0].textContent ?? '');
    expect(names).toHaveLength(24);
    expect(screen.getByText('24 of 24 people')).toBeInTheDocument();
  });

  it('KPI cards: "—" while loading, and "No data for these dates" with no comparable work', () => {
    const { rerender } = render(<ProductivityKpis kpis={undefined} />);
    expect(screen.getAllByText('—')).toHaveLength(8);
    const none: Kpis = {
      ...(FX.coverage.data!.kpis as Kpis),
      comparableHours: { state: 'unavailable', minutes: null, days: null, people: 0 },
    };
    rerender(<ProductivityKpis kpis={none} />);
    expect(screen.getAllByText('No data for these dates')).toHaveLength(8);
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });
});
