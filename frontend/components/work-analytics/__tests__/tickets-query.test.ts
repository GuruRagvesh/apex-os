import { DASH, dash, hashForView, monthsIn, pct, presetRange, ticketsParams, viewFromHash, axisMonth } from '../tickets/tickets-query';
import { attentionDetail, filterReviews } from '../tickets/tickets-views';
import type { ReviewRow } from '../tickets/tickets-types';

describe('Tickets views: the design hashes in the URL, the server view names in the request', () => {
  it.each([
    ['#analytics', 'analytics'],
    ['#today', 'attention'],
    ['#people', 'people'],
    ['#reviews', 'reviews'],
    ['today', 'attention'],
    ['', 'analytics'],
    ['#attention', 'analytics'],
    ['#nonsense', 'analytics'],
  ])('%s opens %s', (hash, view) => {
    expect(viewFromHash(hash)).toBe(view);
  });

  it.each([
    ['analytics', 'analytics'],
    ['attention', 'today'],
    ['people', 'people'],
    ['reviews', 'reviews'],
  ] as const)('%s is shown as #%s', (view, hash) => {
    expect(hashForView(view)).toBe(hash);
    expect(viewFromHash(`#${hash}`)).toBe(view);
  });
});

describe('Missing is never 0', () => {
  it('null and undefined are "—"', () => {
    expect(dash(null)).toBe(DASH);
    expect(dash(undefined)).toBe(DASH);
    expect(dash(Number.NaN)).toBe(DASH);
    expect(pct(null)).toBe(DASH);
  });
  it('a real 0 stays 0', () => {
    expect(dash(0)).toBe('0');
    expect(pct(0)).toBe('0%');
  });
  it('numbers use Indian grouping and round; custom formats apply', () => {
    expect(dash(123456.6)).toBe('1,23,457');
    expect(dash(1.25, (v) => v.toFixed(1))).toBe('1.3');
    expect(pct(38.4)).toBe('38%');
  });
  it('attention rows: a review nobody picked up and a timer with unknown hours stay readable', () => {
    expect(attentionDetail({ kind: 'noTicketWork', ticket: null, person: 'Asha M.', department: null })).toBe('Workday started today · no ticket timer');
    expect(attentionDetail({ kind: 'review', ticket: null, person: null, department: null, doneBy: 'Asha M.', waitingDays: 1 })).toBe("Asha M.'s ticket · waiting 1 day");
    expect(attentionDetail({ kind: 'overdue', ticket: null, person: 'A', department: null, dueAt: '2026-11-28T08:00:00.000Z', daysLate: 2, status: 'REVIEW' }, 'UTC')).toBe('Due 28 Nov · 2 days late · Under review');
    expect(attentionDetail({ kind: 'longTimer', ticket: null, person: 'A', department: null, timerStartedAt: '2026-11-20T08:00:00.000Z' }, 'UTC')).toBe('Timer ran — h on 20 Nov');
  });
});

describe('Date picker quick picks (financial year April–March)', () => {
  const o = { currentMonth: '2026-11', financialYearStart: '2026-04', firstMonth: '2026-06' };
  it.each([
    ['thisMonth', '2026-11', '2026-11'],
    ['last3', '2026-09', '2026-11'],
    ['last6', '2026-06', '2026-11'],
    ['thisFy', '2026-04', '2026-11'],
    ['lastFy', '2025-04', '2026-03'],
    ['all', '2026-06', '2026-11'],
  ] as const)('%s is %s to %s', (preset, from, to) => {
    expect(presetRange(preset, o)).toEqual({ from, to });
  });
  it('in January to March the financial year started the April before', () => {
    const q1 = { currentMonth: '2027-02', financialYearStart: '2026-04', firstMonth: null };
    expect(presetRange('thisFy', q1)).toEqual({ from: '2026-04', to: '2027-02' });
    expect(presetRange('lastFy', q1)).toEqual({ from: '2025-04', to: '2026-03' });
    expect(presetRange('all', q1)).toEqual({ from: '2027-02', to: '2027-02' });
  });
  it('in April a new financial year starts', () => {
    expect(presetRange('thisFy', { currentMonth: '2027-04', financialYearStart: '2027-04', firstMonth: null })).toEqual({ from: '2027-04', to: '2027-04' });
  });
  it('counts months across years', () => {
    expect(monthsIn('2025-04', '2026-03')).toBe(12);
    expect(monthsIn('2026-11', '2026-11')).toBe(1);
  });
  it('axis labels show the year on the first month and every January', () => {
    expect(axisMonth('2026-06', true)).toBe('Jun ’26');
    expect(axisMonth('2026-07', false)).toBe('Jul');
    expect(axisMonth('2027-01', false)).toBe('Jan ’27');
  });
});

describe('Query string', () => {
  it('sends only the filters that are set, trimmed', () => {
    expect(ticketsParams({ from: '2026-04', to: '2026-11', departmentId: '', workType: ' General ', q: '  ' })).toEqual({ from: '2026-04', to: '2026-11', workType: 'General' });
  });
  it('sends nothing when nothing is set (the server picks the defaults)', () => {
    expect(ticketsParams({})).toEqual({});
  });
  it('keeps a fixed order so equal filters make equal query keys', () => {
    expect(Object.keys(ticketsParams({ q: 'TK-1', departmentId: 'd1', from: '2026-01' }))).toEqual(['from', 'departmentId', 'q']);
  });
});

describe('Reviews waiting toggles filter the rows the server sent', () => {
  const row = (waitingDays: number, samePerson: boolean): ReviewRow => ({
    ticket: { id: String(waitingDays), number: `TK-${waitingDays}`, title: 't', workType: null },
    doneBy: 'A',
    reviewer: samePerson ? 'A' : 'B',
    samePerson,
    department: null,
    sentAt: '2026-11-01T00:00:00.000Z',
    waitingDays,
    hoursTracked: null,
  });
  const rows = [row(5, false), row(2, true), row(3, true), row(0, false)];
  it('All, Over 2 days, Reviewer is the doer', () => {
    expect(filterReviews(rows, 'all')).toHaveLength(4);
    expect(filterReviews(rows, 'old').map((r) => r.waitingDays)).toEqual([5, 3]);
    expect(filterReviews(rows, 'self').map((r) => r.waitingDays)).toEqual([2, 3]);
  });
});
