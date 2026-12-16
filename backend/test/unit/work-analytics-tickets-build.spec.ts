/**
 * Work and Productivity -> Tickets numbers on made-up rows (no database).
 * Every person, ticket and number here is synthetic.
 */
import {
  NOT_PICKED_UP,
  OTHER_DEPARTMENTS,
  TicketsNumbers,
  type BuildInput,
  type BuildLog,
  type BuildRound,
  type BuildTicket,
} from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.build';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const H = 3_600_000;
const D = 24 * H;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const monthOf = (d: Date) => d.toISOString().slice(0, 7);

const people = [
  { id: 'a', name: 'Asha M.', department: 'Dept A', isTeamLead: false },
  { id: 'b', name: 'Bina D.', department: 'Dept A', isTeamLead: false },
  { id: 'l', name: 'Lalit G.', department: 'Dept B', isTeamLead: true },
];

function ticket(id: string, extra: Partial<BuildTicket>): BuildTicket {
  return {
    id,
    number: `TK-${id}`,
    title: `Ticket ${id}`,
    status: 'OPEN',
    ownerId: 'a',
    workType: 'Design',
    isGeneral: false,
    createdAt: new Date('2026-11-10T05:00:00Z'),
    finishedOn: null,
    overdue: false,
    dueAt: null,
    ...extra,
  };
}
const log = (userId: string, ticketId: string, startedAt: Date, hours: number | null, extra: Partial<BuildLog> = {}): BuildLog => ({
  userId,
  ticketId,
  startedAt,
  endedAt: hours === null ? null : new Date(startedAt.getTime() + hours * H),
  durationSeconds: hours === null ? null : hours * 3600,
  workType: 'Design',
  isGeneral: false,
  ...extra,
});
const round = (ticketId: string, extra: Partial<BuildRound>): BuildRound => ({
  ticketId,
  reviewerId: 'l',
  assigneeId: 'a',
  reviewStartedAt: ago(1 * D),
  reviewEndedAt: null,
  decision: null,
  ...extra,
});

function input(extra: Partial<BuildInput> = {}): BuildInput {
  return {
    now: NOW,
    months: ['2026-10', '2026-11'],
    lastSix: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
    monthsWithData: 2,
    currentMonth: '2026-11',
    monthOf,
    people,
    names: new Map([...people.map((p) => [p.id, p.name] as [string, string]), ['x', 'Outside Reviewer']]),
    tickets: [],
    logs: [],
    ticketSeconds: new Map(),
    pendingRounds: [],
    decidedRounds: [],
    noTicketWorkToday: null,
    ...extra,
  };
}

describe('Tickets KPIs', () => {
  it('nothing in the dates: hours and finished are "—" (null), rates have no value, counts are real zeros', () => {
    const k = new TicketsNumbers(input()).kpis();
    expect(k.hoursTracked.hours).toBeNull();
    expect(k.hoursTracked.perPersonMonth).toBeNull();
    expect(k.finished.finished).toBeNull();
    expect(k.selfApproved.value).toBeNull();
    expect(k.general.value).toBeNull();
    expect(k.waitingForReview.oldestDays).toBeNull();
    expect(k.openNow.total).toBe(0);
  });

  it('hours: finished rows in the dates only; a running timer adds nothing (Q15); per person a month', () => {
    const k = new TicketsNumbers(
      input({
        logs: [
          log('a', 't1', new Date('2026-11-02T05:00:00Z'), 3),
          log('b', 't1', new Date('2026-10-02T05:00:00Z'), 3),
          log('a', 't1', new Date('2026-09-02T05:00:00Z'), 5), // before the dates: last six only
          log('a', 't1', ago(2 * H), null), // running
        ],
      }),
    ).kpis();
    expect(k.hoursTracked.hours).toBe(6);
    expect(k.hoursTracked.perPersonMonth).toBe(1); // 6 h / 3 people / 2 months
    expect(k.hoursTracked.lastSix.find((m) => m.month === '2026-09')!.hours).toBe(5);
  });

  it('finished and started are separate counts; open now splits by status as the Kanban does', () => {
    const k = new TicketsNumbers(
      input({
        tickets: [
          ticket('t1', { status: 'DONE', finishedOn: new Date('2026-11-12T05:00:00Z') }),
          ticket('t2', { status: 'DONE', createdAt: new Date('2026-08-01T05:00:00Z'), finishedOn: new Date('2026-10-12T05:00:00Z') }),
          ticket('t3', { status: 'CLOSED', finishedOn: null }), // cancelled: started, not finished
          ticket('t4', { status: 'OPEN' }),
          ticket('t5', { status: 'IN_PROGRESS', overdue: true, dueAt: ago(3 * D) }),
          ticket('t6', { status: 'REVIEW', ownerId: 'b' }),
        ],
      }),
    ).kpis();
    expect(k.finished).toEqual({ finished: 2, started: 5 });
    expect(k.openNow).toEqual({ total: 3, byStatus: { OPEN: 1, IN_PROGRESS: 1, REVIEW: 1 } });
    expect(k.overdueNow).toEqual({ total: 1, people: 1 });
  });

  it('waiting for review: REVIEW tickets with an open round; over 2 days is strictly more than 48 hours', () => {
    const tickets = [ticket('r1', { status: 'REVIEW' }), ticket('r2', { status: 'REVIEW' }), ticket('r3', { status: 'OPEN' })];
    const k = new TicketsNumbers(
      input({
        tickets,
        pendingRounds: [round('r1', { reviewStartedAt: ago(48 * H) }), round('r2', { reviewStartedAt: ago(49 * H) }), round('r3', {})],
      }),
    ).kpis();
    expect(k.waitingForReview).toEqual({ total: 2, overTwoDays: 1, oldestDays: 2 });
  });

  it('self-approved and General are shares of counts added up first', () => {
    const tickets = [ticket('t1', { status: 'DONE', isGeneral: true }), ticket('t2', { status: 'DONE' })];
    const k = new TicketsNumbers(
      input({
        tickets,
        decidedRounds: [
          round('t1', { decision: 'APPROVED', reviewerId: 'a', reviewEndedAt: new Date('2026-11-05T05:00:00Z') }),
          round('t2', { decision: 'APPROVED', reviewerId: 'l', reviewEndedAt: new Date('2026-11-06T05:00:00Z') }),
          round('t2', { decision: 'REWORK', reviewerId: 'l', reviewEndedAt: new Date('2026-11-04T05:00:00Z') }),
          round('t1', { decision: 'APPROVED', reviewerId: 'a', reviewEndedAt: new Date('2026-09-05T05:00:00Z') }), // before the dates
        ],
      }),
    ).kpis();
    expect(k.selfApproved).toEqual({ value: 50, numerator: 1, denominator: 2 });
    expect(k.general).toEqual({ value: 50, numerator: 1, denominator: 2 });
  });

  it('long timers: strictly over 10 hours, running ones by their length so far', () => {
    const k = new TicketsNumbers(
      input({
        logs: [
          log('a', 't1', new Date('2026-11-02T05:00:00Z'), 10),
          log('a', 't1', new Date('2026-11-03T05:00:00Z'), 10.5),
          log('b', 't1', ago(11 * H), null),
        ],
      }),
    ).kpis();
    expect(k.longTimers.count).toBe(2);
    expect(k.longTimers.people).toBe(2);
  });
});

describe('Tickets charts', () => {
  it('departments under 5 people are merged; partial month flagged; reviewers A to Z with "Not picked up yet" last', () => {
    const tickets = [ticket('r1', { status: 'REVIEW' }), ticket('r2', { status: 'REVIEW', ownerId: 'l' })];
    const n = new TicketsNumbers(
      input({
        tickets,
        logs: [log('a', 'r1', new Date('2026-11-02T05:00:00Z'), 2), log('l', 'r2', new Date('2026-10-02T05:00:00Z'), 4, { workType: 'General', isGeneral: true })],
        pendingRounds: [round('r1', { reviewerId: null }), round('r2', { reviewerId: 'l', assigneeId: 'l' })],
      }),
    );
    const c = n.charts(new Map([['Dept A', 2], ['Dept B', 1]]));
    expect(c.hoursByDepartment).toEqual([{ department: OTHER_DEPARTMENTS, hours: 6, people: 3, perPersonMonth: 1 }]);
    expect(c.hoursByMonth).toEqual([
      { month: '2026-10', hours: 4, partial: false },
      { month: '2026-11', hours: 2, partial: true },
    ]);
    expect(c.hoursByWorkType[0]).toMatchObject({ workType: 'General', isGeneral: true, share: 66.7 });
    expect(c.waitingByReviewer.map((r) => [r.reviewer, r.includesOwnWork])).toEqual([
      ['Lalit G.', true],
      [NOT_PICKED_UP, false],
    ]);
  });

  it('time to review averages approvals by another person only; a month with none is "—"', () => {
    const tickets = [ticket('t1', { status: 'DONE' })];
    const c = new TicketsNumbers(
      input({
        tickets,
        decidedRounds: [
          round('t1', { decision: 'APPROVED', reviewStartedAt: new Date('2026-11-01T00:00:00Z'), reviewEndedAt: new Date('2026-11-03T00:00:00Z') }),
          round('t1', { decision: 'APPROVED', reviewerId: 'a', reviewStartedAt: new Date('2026-11-01T00:00:00Z'), reviewEndedAt: new Date('2026-11-09T00:00:00Z') }),
        ],
      }),
    ).charts(new Map());
    expect(c.timeToReview).toEqual([
      { month: '2026-10', days: null, partial: false },
      { month: '2026-11', days: 2, partial: true },
    ]);
    expect(c.approvalsByMonth[1]).toMatchObject({ byAnother: 1, selfApproved: 1 });
  });
});

describe('Needs attention, people, reviews', () => {
  const tickets = [
    ticket('o1', { status: 'OPEN', overdue: true, dueAt: ago(5 * D) }),
    ticket('o2', { status: 'IN_PROGRESS', overdue: true, dueAt: ago(1 * D) }),
    ticket('o3', { status: 'OPEN', overdue: true, dueAt: ago(2 * D) }),
    ticket('r1', { status: 'REVIEW', ownerId: 'b' }),
  ];
  const n = () =>
    new TicketsNumbers(
      input({
        tickets,
        logs: [log('b', 'r1', ago(3 * D), 12)],
        pendingRounds: [round('r1', { assigneeId: 'b', reviewerId: 'x', reviewStartedAt: ago(4 * D) })],
        ticketSeconds: new Map([['r1', 12 * 3600]]),
        noTicketWorkToday: ['l', 'not-in-scope'],
      }),
    );

  it('attention: kinds in order, worst first inside a kind; only people in scope', () => {
    const rows = n().attention(() => 'Dept A');
    expect(rows.map((r) => r.kind)).toEqual(['overdue', 'overdue', 'overdue', 'review', 'longTimer', 'noTicketWork']);
    expect(rows.slice(0, 3).map((r) => r.ticket!.id)).toEqual(['o1', 'o3', 'o2']);
    expect(rows[3]).toMatchObject({ person: 'Outside Reviewer', doneBy: 'Bina D.', waitingDays: 4 });
    expect(rows[5]).toMatchObject({ person: 'Lalit G.', ticket: null });
  });

  it('people: A to Z, missing hours are "—" (null), reasons as designed', () => {
    const rows = n().people();
    expect(rows.map((r) => r.name)).toEqual(['Asha M.', 'Bina D.', 'Lalit G.']);
    expect(rows[0]).toMatchObject({ hours: null, overdue: 3, reasons: ['3 overdue', 'no hours tracked'] });
    expect(rows[1]).toMatchObject({ hours: 12, waitingForReview: 1, longTimers: 1, reasons: ['1 long timer'] });
    expect(rows[2]).toMatchObject({ isTeamLead: true, reasons: ['no hours tracked'] });
  });

  it('reviews: oldest first, hours from all of the ticket\'s tracked time, reviewer outside the scope named', () => {
    const r = n().reviews(() => 'Dept A');
    expect(r.tiles).toEqual({ waiting: 1, overTwoDays: 1, oldestDays: 4, avgDaysToReview: null });
    expect(r.rows[0]).toMatchObject({ doneBy: 'Bina D.', reviewer: 'Outside Reviewer', samePerson: false, waitingDays: 4, hoursTracked: 12 });
  });
});

describe('Waiting for review: one number, one meaning (owner, 15 Dec)', () => {
  it('card = Reviews waiting tiles = list rows = "Under review" = Work by person column, even for a REVIEW ticket with no open round', () => {
    const tickets = [
      ticket('r1', { status: 'REVIEW', ownerId: 'a' }),
      ticket('r2', { status: 'REVIEW', ownerId: 'b' }),
      ticket('r3', { status: 'REVIEW', ownerId: 'a', reviewSince: ago(3 * D) }), // no open round: still waiting, 3 days
      ticket('o1', { status: 'IN_PROGRESS', ownerId: 'a' }),
    ];
    const pendingRounds = [round('r1', { reviewStartedAt: ago(1 * D) }), round('r2', { reviewerId: null, reviewStartedAt: ago(5 * D) })];
    const nb = new TicketsNumbers(input({ tickets, pendingRounds }));
    const k = nb.kpis();
    const rv = nb.reviews(() => null);
    const column = nb.people().reduce((s, r) => s + r.waitingForReview, 0);
    expect(k.waitingForReview.total).toBe(3);
    expect(rv.tiles.waiting).toBe(3);
    expect(rv.rows).toHaveLength(3);
    expect(k.openNow.byStatus.REVIEW).toBe(3);
    expect(column).toBe(3);
    const r3 = rv.rows.find((r) => r.ticket.number === 'TK-r3')!;
    expect(r3).toMatchObject({ reviewer: null, waitingDays: 3 });
    expect(k.waitingForReview.overTwoDays).toBe(2);
  });
});

describe('Work by person adds up to the cards (owner, 15 Dec)', () => {
  it('person rows + "not listed" (tickets nobody owns yet) = hours, finished, open, waiting and overdue cards', () => {
    const fin = (id: string, ownerId: string | null) => ticket(id, { status: 'DONE', ownerId, finishedOn: new Date('2026-11-12T10:00:00Z') });
    const tickets = [
      fin('f1', 'a'),
      fin('f2', 'b'),
      fin('f3', null), // nobody owns it: on the card, on no person row
      ticket('o1', { ownerId: null, status: 'REVIEW', overdue: true }),
      ticket('o2', { ownerId: 'a', status: 'IN_PROGRESS' }),
    ];
    const logs = [log('a', 'f1', new Date('2026-11-12T05:00:00Z'), 2.5), log('b', 'f2', new Date('2026-11-13T05:00:00Z'), 1.5)];
    const nb = new TicketsNumbers(input({ tickets, logs }));
    const k = nb.kpis();
    const rows = nb.people();
    const nl = nb.notListed();
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
    expect(sum((r) => r.hours ?? 0) + (nl.hours ?? 0)).toBe(k.hoursTracked.hours);
    expect(sum((r) => r.finished) + nl.finished).toBe(k.finished.finished);
    expect(sum((r) => r.openNow) + nl.openNow).toBe(k.openNow.total);
    expect(sum((r) => r.overdue) + nl.overdue).toBe(k.overdueNow.total);
    expect(nl).toEqual({ hours: null, finished: 1, openNow: 1, waitingForReview: 1, overdue: 1 });
  });
});
