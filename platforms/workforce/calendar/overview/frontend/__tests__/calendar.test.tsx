/** Calendar (canvas page 39, boards 39 to 47; owner, 30 Dec 2026): month, week, list, and the date filter with weeks. */
jest.mock('react', () => jest.requireActual(require('path').join(process.cwd(), '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(process.cwd(), '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(process.cwd(), '..', 'node_modules', 'react', 'jsx-dev-runtime')));
const mockTickets = jest.fn();
const mockLeave = jest.fn();
let mockFail = false;
jest.mock('@apex/operations-tickets-lifecycle/api', () => ({ ticketsApi: { getAll: (p: any) => mockTickets(p) } }));
jest.mock('@apex/workforce-leave/api', () => ({ leaveApi: { getAll: (p: any) => mockLeave(p) } }));
jest.mock('@apex/core-identity', () => ({ useAuthStore: (pick: any) => pick({ user: { id: 'me' } }) }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }));
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CalendarScreen from '../screens/CalendarScreen';
import { buildItems, cursorFor, itemsOn, layoutHours, layoutWeek, periodLabel, timeWords, viewForPick, visibleDays, type CalendarItem } from '../calendar-model';
import { removeDays } from '@apex/shared-ui';

const ticket = (id: string, over: any = {}) => ({ id, ticketId: `TKT-${id}`, title: `Work ${id}`, status: 'OPEN', ...over });
const day = (id: string, start: string, end = start, over: Partial<CalendarItem> = {}): CalendarItem => ({ id, kind: 'off', word: 'On leave', title: id, href: '/leave', start, end, ...over });
const DEC = [
  ticket('1', { status: 'DONE', scheduledStartAt: '2026-12-07T04:30:00Z', scheduledEndAt: '2026-12-07T06:00:00Z', dueDate: '2026-12-08' }),
  ticket('2', { status: 'IN_PROGRESS', scheduledStartAt: '2026-12-30T04:30:00Z', dueDate: '2026-12-31T00:00:00.000Z' }),
];
const DEC_LEAVE = [{ id: 'l1', userId: 'you', user: { name: 'Ravi Shah' }, type: 'SICK', startDate: '2026-12-29T00:00:00.000Z', endDate: '2026-12-31T00:00:00.000Z' }];

describe('days, items and layout', () => {
  it('puts tickets and leave on the right company day, in plain words', () => {
    const items = buildItems([
      ticket('a', { scheduledStartAt: '2026-12-30T19:00:00Z' }), // 00:30 on the 31st in India
      ticket('b', { status: 'REVIEW', dueDate: '2026-12-30T18:30:00Z' }), // midnight in India: the 31st
      ticket('c', { dueDate: '2026-12-30', isOverdue: true }),
      ticket('d', { status: 'CLOSED', dueDate: '2026-12-30' }),
      ticket('e', { scheduledStartAt: '2026-12-30T04:30:00Z', scheduledEndAt: '2026-12-30T18:30:00Z' }),
    ], [...DEC_LEAVE, { id: 'l2', userId: 'me', user: { name: 'Asha' }, type: 'COMP_OFF', startDate: '2026-12-30', endDate: '2026-12-30', isHalfDay: true }], 'me');
    const by = (id: string) => items.find((i) => i.id === id)!;
    expect(by('sched-a')).toMatchObject({ start: '2026-12-31', from: 30, word: 'Open' });
    expect(by('due-b')).toMatchObject({ start: '2026-12-31', kind: 'due' });
    expect(by('due-c')).toMatchObject({ kind: 'late', word: 'Overdue' });
    expect(by('due-d')).toBeUndefined();
    expect(by('sched-e')).toMatchObject({ start: '2026-12-30', end: '2026-12-30', to: 1440 });
    expect(by('leave-l1')).toMatchObject({ kind: 'off', title: 'Ravi Shah · Sick leave', start: '2026-12-29', end: '2026-12-31' });
    expect(by('leave-l2')).toMatchObject({ kind: 'me', title: 'Asha · Comp off, half day' });
    expect(timeWords(by('leave-l1'))).toBe('All day');
    expect(timeWords(day('x', '2026-12-30', '2026-12-30', { from: 570, to: 660 }))).toBe('9:30 – 11:00 AM');
    expect(timeWords(day('x', '2026-12-30', '2026-12-30', { from: 660, to: 750 }))).toBe('11:00 AM – 12:30 PM');
  });

  it('names and loads the days on screen', () => {
    expect(periodLabel('month', '2026-12-30')).toBe('December 2026');
    expect(periodLabel('week', '2026-12-30')).toBe('27 Dec 2026 – 2 Jan 2027');
    expect(periodLabel('week', '2026-12-09')).toBe('6 Dec – 12 Dec 2026');
    expect(visibleDays('month', '2026-12-30', [])).toEqual({ from: '2026-11-29', to: '2027-01-02' });
    expect(visibleDays('month', '2026-02-10', [])).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(visibleDays('list', '2026-12-01', [{ from: '2026-12-01', to: '2026-12-10' }, { from: '2026-12-16', to: '2026-12-18' }])).toEqual({ from: '2026-12-01', to: '2026-12-18' });
  });

  it('keeps bars apart, counts what does not fit, and never loses an item', () => {
    const items = [day('long', '2026-12-27', '2027-01-02'), ...['a', 'b', 'c', 'd'].map((id) => day(id, '2026-12-30')), day('e', '2026-12-28')];
    const { bars, more } = layoutWeek(items, '2026-12-27', 3);
    expect(more).toEqual({ 3: 3 });
    expect(bars.filter((b) => b.col <= 3 && b.col + b.span > 3)).toHaveLength(2);
    expect(bars.find((b) => b.item.id === 'e')).toMatchObject({ col: 1, lane: 1 });
    const spots = bars.flatMap((b) => Array.from({ length: b.span }, (_, i) => `${b.lane}-${b.col + i}`));
    expect(new Set(spots).size).toBe(spots.length);
  });

  it('cuts a bar to the picked days', () => {
    const { bars } = layoutWeek([day('leave', '2026-12-27', '2027-01-02')], '2026-12-27', 3, [{ from: '2026-12-28', to: '2026-12-29' }, { from: '2026-12-31', to: '2026-12-31' }]);
    expect(bars.map((b) => [b.col, b.span])).toEqual([[1, 2], [4, 1]]);
  });

  it('puts items at the same hour side by side', () => {
    const at = (id: string, from: number, to?: number) => day(id, '2026-12-30', '2026-12-30', { from, to });
    const boxes = Object.fromEntries(layoutHours([at('a', 600, 720), at('b', 660, 690), at('c', 720, 780), at('late', 1430)]).map((b) => [b.item.id, b]));
    expect(boxes.a).toMatchObject({ col: 0, cols: 2 });
    expect(boxes.b).toMatchObject({ col: 1, cols: 2 });
    expect(boxes.c).toMatchObject({ col: 0, cols: 1, top: 720, bottom: 780 });
    expect(boxes.late.bottom).toBe(1440);
  });

  it('opens the view that fits the picked dates', () => {
    const month = [{ from: '2026-12-01', to: '2026-12-31' }], week = [{ from: '2026-12-13', to: '2026-12-19' }];
    expect(viewForPick(month, 'week')).toEqual({ view: 'month', cursor: '2026-12-01', ranges: [] });
    expect(viewForPick(month, 'list')).toEqual({ view: 'list', cursor: '2026-12-01', ranges: month });
    expect(viewForPick(week, 'month')).toEqual({ view: 'week', cursor: '2026-12-13', ranges: [] });
    const some = [{ from: '2026-12-14', to: '2026-12-15' }, { from: '2026-12-17', to: '2026-12-17' }];
    expect(viewForPick(some, 'week').view).toBe('week');
    expect(viewForPick(some, 'month')).toEqual({ view: 'list', cursor: '2026-12-14', ranges: some });
  });

  it('opens Month on the month with most of the picked days', () => {
    expect(cursorFor('month', 'list', '2026-11-29', [{ from: '2026-11-29', to: '2026-12-05' }, { from: '2026-12-13', to: '2026-12-19' }])).toBe('2026-12-01');
    expect(cursorFor('month', 'week', '2026-11-29', [])).toBe('2026-12-02');
    expect(cursorFor('month', 'month', '2026-11-29', [])).toBe('2026-11-29');
    expect(cursorFor('week', 'month', '2026-12-30', [])).toBe('2026-12-30');
  });

  it('takes days out of a picked range', () => {
    expect(removeDays([{ from: '2026-12-13', to: '2026-12-19' }], { from: '2026-12-16', to: '2026-12-16' })).toEqual([{ from: '2026-12-13', to: '2026-12-15' }, { from: '2026-12-17', to: '2026-12-19' }]);
    expect(removeDays([{ from: '2026-12-13', to: '2026-12-13' }], { from: '2026-12-13', to: '2026-12-13' })).toEqual([]);
  });

  it('lists whole-day items before timed ones', () => {
    expect(itemsOn([day('t', '2026-12-30', '2026-12-30', { from: 0 }), day('w', '2026-12-30')], '2026-12-30').map((i) => i.id)).toEqual(['w', 't']);
  });
});

describe('the page', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-30T06:00:00Z'), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick', 'clearTimeout', 'clearInterval', 'clearImmediate'] });
    window.history.replaceState(null, '', '/calendar');
    mockFail = false;
    mockTickets.mockReset().mockImplementation(async ({ page }: any) => { if (mockFail) throw new Error('x'); return { tickets: page === 1 ? [DEC[0]] : [DEC[1]], totalPages: 2 }; });
    mockLeave.mockReset().mockImplementation(async () => ({ items: DEC_LEAVE, totalPages: 1 }));
    (window as any).matchMedia = undefined;
  });
  afterEach(() => jest.useRealTimers());
  const open = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}><CalendarScreen /></QueryClientProvider>);
    await waitFor(() => expect(screen.queryByText('Loading calendar…')).toBeNull());
    return view;
  };
  const filter = () => screen.getByRole('button', { name: /^Filter the calendar by date/ });

  it('loads every page for the days shown and links each item', async () => {
    await open();
    expect(mockTickets).toHaveBeenCalledWith(expect.objectContaining({ calendarRange: '2026-11-29..2027-01-02', page: 2 }));
    expect(mockLeave).toHaveBeenCalledWith(expect.objectContaining({ status: 'APPROVED', calendarRange: '2026-11-29..2027-01-02' }));
    expect(screen.getByRole('link', { name: /TKT-1 · Work 1, Mon 7 Dec, 10:00 – 11:30 AM · Done/ }).getAttribute('href')).toBe('/tickets/1');
    expect(screen.getByRole('link', { name: /Ravi Shah · Sick leave/ }).getAttribute('href')).toBe('/leave');
    expect(screen.getByText('Due · TKT-2')).toBeTruthy();
  });

  it('moves with the arrows, comes back with Today, and keeps the dates in the address', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(filter().textContent).toContain('January 2027');
    expect(window.location.search).toBe('?view=month&day=2027-01-01');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(filter().textContent).toContain('27 Dec 2026 – 2 Jan 2027');
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(filter().textContent).toContain('20 Dec – 26 Dec 2026');
  });

  it('picks a whole week, then only some of its days', async () => {
    const { container } = await open();
    fireEvent.click(filter());
    fireEvent.click(screen.getByRole('button', { name: 'Dec' }));
    fireEvent.click(screen.getByRole('button', { name: 'Week 5, 27 Dec 2026 – 2 Jan 2027' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: /Clear dates/ })).toBeNull();
    fireEvent.click(filter());
    fireEvent.click(screen.getByRole('button', { name: 'Dec' }));
    fireEvent.click(screen.getByRole('button', { name: /^Week 5/ }));
    fireEvent.keyDown(screen.getByRole('button', { name: '30 December 2026' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(window.location.search).toContain('dates=');
    expect(screen.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(screen.queryByText('Loading calendar…')).toBeNull());
    expect(screen.queryByRole('link', { name: /TKT-2 · Work 2, Wed 30 Dec/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    await waitFor(() => expect(container.querySelector('[data-date="2026-12-30"][data-off]')).toBeTruthy());
    expect(container.querySelector('[data-date="2026-12-29"][data-off]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Clear dates/ }));
    expect(container.querySelector('[data-off]')).toBeNull();
  });

  it('shows picked dates as a list, from the address too', async () => {
    window.history.replaceState(null, '', '/calendar?view=list&day=2026-12-07&dates=2026-12-07;2026-12-31');
    const { container } = await open();
    await waitFor(() => expect([...container.querySelectorAll('[data-date]')].map((e) => e.getAttribute('data-date'))).toEqual(['2026-12-07', '2026-12-31']));
    expect(within(container.querySelector('[data-date="2026-12-07"]') as HTMLElement).getByText('Done')).toBeTruthy();
  });

  it('opens a full day, the colours, and closes them with Escape', async () => {
    mockLeave.mockImplementation(async () => ({ items: ['a', 'b', 'c', 'd'].map((id) => ({ ...DEC_LEAVE[0], id, user: { name: id } })), totalPages: 1 }));
    await open();
    fireEvent.click(screen.getByRole('button', { name: /more on Wed 30 Dec/ }));
    expect(within(screen.getByRole('dialog', { name: 'Wed 30 Dec' })).getAllByRole('link')).toHaveLength(5);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Colours' }));
    expect(screen.getByText('A colleague on leave')).toBeTruthy();
  });

  it('says so when something could not load, and tries again', async () => {
    mockFail = true;
    await open();
    expect(screen.getByRole('alert').textContent).toContain('not complete');
    expect(screen.getByRole('link', { name: /Ravi Shah/ })).toBeTruthy();
    mockFail = false;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('on a phone shows dots, then the chosen day', async () => {
    (window as any).matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} });
    await open();
    expect(screen.getByRole('heading', { name: 'Wed 30 Dec' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mon 7 Dec, 1 item' }));
    expect(screen.getByRole('link', { name: /Work 1/ })).toBeTruthy();
  });
});
