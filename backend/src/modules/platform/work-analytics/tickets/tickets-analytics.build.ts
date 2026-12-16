/**
 * Work and Productivity -> Tickets: adds up rows the service has already read
 * and scoped. Pure: no database, no clock (now is passed in), so every rule
 * can be tested on made-up rows. Rules come from work-analytics.definitions.ts.
 */
import {
  MIN_GROUP_SIZE,
  isApproval,
  isLongTimer,
  isReviewOverTwoDays,
  isSelfApproved,
  rateOf,
  reviewAgeHours,
  trackedSeconds,
} from '../work-analytics.definitions';
import type {
  AttentionRow,
  MonthKey,
  OpenStatus,
  NotListedTotals,
  PersonRow,
  ReviewRow,
  TicketRef,
  TicketsAnalyticsCharts,
  TicketsKpis,
} from './tickets-analytics.types';

const DAY_MS = 86_400_000;
const OPEN_STATUSES: OpenStatus[] = ['OPEN', 'IN_PROGRESS', 'REVIEW'];
/** Long timers on the live Needs attention list: running now, or started in the last 14 days. */
export const ATTENTION_LONG_TIMER_DAYS = 14;
/** Reviews tile "Avg days to review": approvals by another person in the last 30 days. */
export const REVIEW_AVERAGE_DAYS = 30;
/** People list: 3 or more overdue tickets is a reason to look. */
export const PERSON_OVERDUE_LEVEL = 3;
/** People list: half or more of a person's approvals self-approved (team leads are left out). */
export const PERSON_SELF_APPROVED_SHARE = 0.5;
export const OTHER_DEPARTMENTS = 'Other departments';
export const NOT_PICKED_UP = 'Not picked up yet';

export interface BuildPerson {
  id: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
}

/** A counted ticket (no meeting tickets, no creation requests), already scoped and filtered. */
export interface BuildTicket {
  id: string;
  number: string;
  title: string;
  status: string;
  /** The owner (Ticket.assignedToId); null when nobody owns it yet. */
  ownerId: string | null;
  workType: string | null;
  isGeneral: boolean;
  createdAt: Date;
  /** finishedOn() from the definitions: first DONE, or null. */
  finishedOn: Date | null;
  /** TicketTimingService, judged now. Always false for tickets that are not open. */
  overdue: boolean;
  dueAt: Date | null;
  /** When it entered review (Ticket.reviewStartedAt, else submittedAt, else updatedAt): the age of a REVIEW ticket with no open round. */
  reviewSince?: Date | null;
}

/** A tracked work timer row (TRACKED_WORK_LOGS), already scoped and filtered. */
export interface BuildLog {
  userId: string;
  ticketId: string;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  workType: string | null;
  isGeneral: boolean;
}

export interface BuildRound {
  ticketId: string;
  reviewerId: string | null;
  assigneeId: string | null;
  reviewStartedAt: Date;
  reviewEndedAt: Date | null;
  decision: string | null;
}

export interface BuildInput {
  now: Date;
  /** The months picked, oldest first. */
  months: MonthKey[];
  /** The six months ending at the last month picked. */
  lastSix: MonthKey[];
  /** Months picked from the first month with tickets on (for "a month" averages). */
  monthsWithData: number;
  currentMonth: MonthKey;
  monthOf: (instant: Date) => MonthKey;
  /** People in scope after the Department and Search filters. */
  people: BuildPerson[];
  /** Names of anyone a row may point to (reviewers can be outside the scope). */
  names: Map<string, string>;
  tickets: BuildTicket[];
  /** Rows from the first of lastSix/months to the end of the last month, plus running rows. */
  logs: BuildLog[];
  /** All tracked seconds per ticket, for tickets waiting for review. */
  ticketSeconds: Map<string, number>;
  /** The open round of each ticket in REVIEW (decision null). */
  pendingRounds: BuildRound[];
  /** Rounds decided in the months picked, or in the last 30 days. */
  decidedRounds: BuildRound[];
  /** People in scope who started a workday today and have no ticket timer today. Null when not worked out. */
  noTicketWorkToday: string[] | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const hoursOf = (seconds: number) => round1(seconds / 3600);
const daysSince = (from: Date, now: Date) => Math.max(0, Math.floor((now.getTime() - from.getTime()) / DAY_MS));

export function ticketRef(t: BuildTicket): TicketRef {
  return { id: t.id, number: t.number, title: t.title, workType: t.workType };
}

/** Everything the four views share, worked out once per request. */
export class TicketsNumbers {
  private readonly monthSet: Set<MonthKey>;
  private readonly ticketById: Map<string, BuildTicket>;
  private readonly peopleIds: Set<string>;
  /** Each timer row's company month, worked out once (#356: monthOf formats a date in the company time zone, the costly step). */
  private readonly logMonth: Map<BuildLog, MonthKey>;
  /** Timer rows in the dates, and owned tickets, by person: read once for Work by person (#356). */
  private readonly logsInDatesBy = new Map<string, BuildLog[]>();
  private readonly ownedBy = new Map<string, { finished: BuildTicket[]; open: BuildTicket[]; raised: BuildTicket[] }>();
  readonly logsInDates: BuildLog[];
  readonly raisedInDates: BuildTicket[];
  readonly finishedInDates: BuildTicket[];
  readonly open: BuildTicket[];
  readonly approvalsInDates: BuildRound[];
  readonly waiting: BuildRound[];

  constructor(private readonly input: BuildInput) {
    this.monthSet = new Set(input.months);
    this.ticketById = new Map(input.tickets.map((t) => [t.id, t]));
    this.peopleIds = new Set(input.people.map((p) => p.id));
    const inDates = (d: Date | null) => !!d && this.monthSet.has(input.monthOf(d));
    this.logMonth = new Map(input.logs.map((l) => [l, input.monthOf(l.startedAt)]));
    this.logsInDates = input.logs.filter((l) => this.monthSet.has(this.logMonth.get(l)!));
    this.raisedInDates = input.tickets.filter((t) => inDates(t.createdAt));
    this.finishedInDates = input.tickets.filter((t) => inDates(t.finishedOn));
    this.open = input.tickets.filter((t) => (OPEN_STATUSES as string[]).includes(t.status));
    this.approvalsInDates = input.decidedRounds.filter((r) => isApproval(r) && this.ticketById.has(r.ticketId) && inDates(r.reviewEndedAt));
    // Waiting for review = every ticket in REVIEW, the Kanban column (owner, 15 Dec: one number, one meaning).
    // Its open round when there is one; otherwise a round nobody picked up, aged from when it entered review.
    const openRound = new Map(input.pendingRounds.filter((r) => r.decision === null).map((r) => [r.ticketId, r]));
    this.waiting = this.open
      .filter((t) => t.status === 'REVIEW')
      .map((t) => openRound.get(t.id) ?? { ticketId: t.id, reviewerId: null, assigneeId: t.ownerId, reviewStartedAt: t.reviewSince ?? input.now, reviewEndedAt: null, decision: null });
  }

  private name(id: string | null): string | null {
    return id ? (this.input.names.get(id) ?? null) : null;
  }

  private ownerOf(r: BuildRound): string | null {
    return r.assigneeId ?? this.ticketById.get(r.ticketId)?.ownerId ?? null;
  }

  kpis(): TicketsKpis {
    const { input } = this;
    const seconds = this.logsInDates.reduce((s, l) => s + trackedSeconds(l), 0);
    const hasAny = this.logsInDates.length > 0 || this.raisedInDates.length > 0;
    const hours = hasAny ? hoursOf(seconds) : null;
    const people = input.people.length;
    const perPersonMonth = hours !== null && people > 0 && input.monthsWithData > 0 ? round1(hours / people / input.monthsWithData) : null;
    const byMonthSeconds = (m: MonthKey) => input.logs.filter((l) => this.logMonth.get(l) === m).reduce((s, l) => s + trackedSeconds(l), 0);

    const byStatus = { OPEN: 0, IN_PROGRESS: 0, REVIEW: 0 } as Record<OpenStatus, number>;
    for (const t of this.open) byStatus[t.status as OpenStatus] += 1;

    const ages = this.waiting.map((r) => reviewAgeHours(r, input.now));
    const overdue = this.open.filter((t) => t.overdue);
    const self = this.approvalsInDates.filter((r) => isSelfApproved({ ...r, assigneeId: this.ownerOf(r) }));
    const long = this.logsInDates.filter((l) => isLongTimer(l, input.now));
    const general = this.raisedInDates.filter((t) => t.isGeneral);

    return {
      hoursTracked: {
        hours,
        perPersonMonth,
        people,
        lastSix: input.lastSix.map((m) => ({ month: m, hours: hoursOf(byMonthSeconds(m)) })),
      },
      finished: {
        finished: this.raisedInDates.length || this.finishedInDates.length ? this.finishedInDates.length : null,
        started: this.raisedInDates.length,
      },
      openNow: { total: this.open.length, byStatus },
      waitingForReview: {
        total: this.waiting.length,
        overTwoDays: this.waiting.filter((r) => isReviewOverTwoDays(r, input.now)).length,
        oldestDays: ages.length ? Math.floor(Math.max(...ages) / 24) : null,
      },
      overdueNow: { total: overdue.length, people: new Set(overdue.map((t) => t.ownerId).filter(Boolean)).size },
      selfApproved: rateOf(self.length, this.approvalsInDates.length),
      longTimers: {
        count: long.length,
        people: new Set(long.map((l) => l.userId)).size,
        hours: hoursOf(long.reduce((s, l) => s + (l.endedAt ? trackedSeconds(l) : (input.now.getTime() - l.startedAt.getTime()) / 1000), 0)),
        lastSix: input.lastSix.map((m) => ({
          month: m,
          count: input.logs.filter((l) => this.logMonth.get(l) === m && isLongTimer(l, input.now)).length,
        })),
      },
      general: rateOf(general.length, this.raisedInDates.length),
    };
  }

  charts(departmentSizes: Map<string, number>): TicketsAnalyticsCharts {
    const { input } = this;
    const partial = (m: MonthKey) => m === input.currentMonth;
    const logMonth = (m: MonthKey) => this.logsInDates.filter((l) => input.monthOf(l.startedAt) === m);
    const personDept = new Map(input.people.map((p) => [p.id, p.department]));

    // Hours by department: the person's current department (Q12); small groups merged.
    const deptSeconds = new Map<string, number>();
    for (const l of this.logsInDates) {
      const d = personDept.get(l.userId) ?? 'No department';
      deptSeconds.set(d, (deptSeconds.get(d) ?? 0) + trackedSeconds(l));
    }
    const merged = new Map<string, { seconds: number; people: number }>();
    for (const [d, s] of deptSeconds) {
      const size = departmentSizes.get(d) ?? 0;
      const key = size < MIN_GROUP_SIZE && deptSeconds.size > 1 ? OTHER_DEPARTMENTS : d;
      const cur = merged.get(key) ?? { seconds: 0, people: 0 };
      merged.set(key, { seconds: cur.seconds + s, people: cur.people + size });
    }
    const hoursByDepartment = [...merged.entries()]
      .map(([department, v]) => ({
        department,
        hours: hoursOf(v.seconds),
        people: v.people,
        perPersonMonth: v.people > 0 && input.monthsWithData > 0 ? round1(v.seconds / 3600 / v.people / input.monthsWithData) : null,
      }))
      .sort((a, b) => (a.department === OTHER_DEPARTMENTS ? 1 : b.department === OTHER_DEPARTMENTS ? -1 : a.department.localeCompare(b.department)));

    const typeSeconds = new Map<string, { seconds: number; isGeneral: boolean }>();
    for (const l of this.logsInDates) {
      const k = l.workType ?? 'No work type';
      const cur = typeSeconds.get(k) ?? { seconds: 0, isGeneral: l.isGeneral };
      typeSeconds.set(k, { seconds: cur.seconds + trackedSeconds(l), isGeneral: cur.isGeneral || l.isGeneral });
    }
    const totalSeconds = [...typeSeconds.values()].reduce((s, v) => s + v.seconds, 0);
    const hoursByWorkType = [...typeSeconds.entries()]
      .filter(([, v]) => v.seconds > 0)
      .sort((a, b) => b[1].seconds - a[1].seconds)
      .map(([workType, v]) => ({ workType, hours: hoursOf(v.seconds), share: totalSeconds ? round1((v.seconds / totalSeconds) * 100) : 0, isGeneral: v.isGeneral }));

    const ageBucket = (t: BuildTicket) => {
      const a = daysSince(t.createdAt, input.now);
      return a < 2 ? 0 : a <= 7 ? 1 : a <= 30 ? 2 : 3;
    };
    const openByStatusAge = OPEN_STATUSES.map((status) => {
      const buckets: [number, number, number, number] = [0, 0, 0, 0];
      for (const t of this.open) if (t.status === status) buckets[ageBucket(t)] += 1;
      return { status, buckets };
    });

    const reviewers = new Map<string, { upToTwoDays: number; overTwoDays: number; includesOwnWork: boolean }>();
    for (const r of this.waiting) {
      const name = this.name(r.reviewerId) ?? NOT_PICKED_UP;
      const cur = reviewers.get(name) ?? { upToTwoDays: 0, overTwoDays: 0, includesOwnWork: false };
      if (isReviewOverTwoDays(r, input.now)) cur.overTwoDays += 1;
      else cur.upToTwoDays += 1;
      if (r.reviewerId && r.reviewerId === this.ownerOf(r)) cur.includesOwnWork = true;
      reviewers.set(name, cur);
    }
    const waitingByReviewer = [...reviewers.entries()]
      .sort((a, b) => (a[0] === NOT_PICKED_UP ? 1 : b[0] === NOT_PICKED_UP ? -1 : a[0].localeCompare(b[0])))
      .map(([reviewer, v]) => ({ reviewer, ...v }));

    const approvalsIn = (m: MonthKey) => this.approvalsInDates.filter((r) => input.monthOf(r.reviewEndedAt!) === m);
    const selfOf = (r: BuildRound) => isSelfApproved({ ...r, assigneeId: this.ownerOf(r) });

    return {
      hoursByMonth: input.months.map((m) => ({ month: m, hours: hoursOf(logMonth(m).reduce((s, l) => s + trackedSeconds(l), 0)), partial: partial(m) })),
      startedFinishedByMonth: input.months.map((m) => ({
        month: m,
        started: this.raisedInDates.filter((t) => input.monthOf(t.createdAt) === m).length,
        finished: this.finishedInDates.filter((t) => input.monthOf(t.finishedOn!) === m).length,
        partial: partial(m),
      })),
      hoursByDepartment,
      hoursByWorkType,
      openByStatusAge,
      waitingByReviewer,
      approvalsByMonth: input.months.map((m) => {
        const a = approvalsIn(m);
        const s = a.filter(selfOf).length;
        return { month: m, byAnother: a.length - s, selfApproved: s, partial: partial(m) };
      }),
      timeToReview: input.months.map((m) => {
        const a = approvalsIn(m).filter((r) => !selfOf(r));
        const days = a.length ? round1(a.reduce((s, r) => s + (r.reviewEndedAt!.getTime() - r.reviewStartedAt.getTime()), 0) / a.length / DAY_MS) : null;
        return { month: m, days, partial: partial(m) };
      }),
    };
  }

  attention(departmentOf: (userId: string | null) => string | null): AttentionRow[] {
    const { input } = this;
    const rows: Array<AttentionRow & { sort: number }> = [];
    for (const t of this.open.filter((x) => x.overdue)) {
      rows.push({
        kind: 'overdue',
        ticket: ticketRef(t),
        person: this.name(t.ownerId),
        department: departmentOf(t.ownerId),
        dueAt: t.dueAt?.toISOString() ?? null,
        daysLate: t.dueAt ? daysSince(t.dueAt, input.now) : 0,
        status: t.status as OpenStatus,
        sort: t.dueAt ? input.now.getTime() - t.dueAt.getTime() : 0,
      });
    }
    for (const r of this.waiting.filter((x) => isReviewOverTwoDays(x, input.now))) {
      const t = this.ticketById.get(r.ticketId)!;
      const owner = this.ownerOf(r);
      const hours = reviewAgeHours(r, input.now);
      rows.push({
        kind: 'review',
        ticket: ticketRef(t),
        person: this.name(r.reviewerId),
        department: departmentOf(owner),
        doneBy: this.name(owner),
        waitingDays: Math.floor(hours / 24),
        sort: hours,
      });
    }
    const recent = input.now.getTime() - ATTENTION_LONG_TIMER_DAYS * DAY_MS;
    for (const l of input.logs.filter((x) => isLongTimer(x, input.now) && (x.endedAt === null || x.startedAt.getTime() >= recent))) {
      const t = this.ticketById.get(l.ticketId);
      const seconds = l.endedAt ? trackedSeconds(l) : (input.now.getTime() - l.startedAt.getTime()) / 1000;
      rows.push({
        kind: 'longTimer',
        ticket: t ? ticketRef(t) : null,
        person: this.name(l.userId),
        department: departmentOf(l.userId),
        timerHours: hoursOf(seconds),
        timerStartedAt: l.startedAt.toISOString(),
        running: l.endedAt === null,
        sort: seconds,
      });
    }
    for (const id of input.noTicketWorkToday ?? []) {
      if (!this.peopleIds.has(id)) continue;
      rows.push({ kind: 'noTicketWork', ticket: null, person: this.name(id), department: departmentOf(id), sort: 0 });
    }
    const order = ['overdue', 'review', 'longTimer', 'noTicketWork'];
    return rows
      .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.sort - a.sort || (a.person ?? '').localeCompare(b.person ?? ''))
      .map(({ sort: _sort, ...row }) => row);
  }

  /** The same rows, in the same order, as filtering each list by person. */
  private groupByPerson(): void {
    if (this.ownedBy.size || this.logsInDatesBy.size) return;
    for (const l of this.logsInDates) {
      const list = this.logsInDatesBy.get(l.userId);
      if (list) list.push(l);
      else this.logsInDatesBy.set(l.userId, [l]);
    }
    const slot = (id: string) => {
      let o = this.ownedBy.get(id);
      if (!o) this.ownedBy.set(id, (o = { finished: [], open: [], raised: [] }));
      return o;
    };
    for (const t of this.finishedInDates) if (t.ownerId) slot(t.ownerId).finished.push(t);
    for (const t of this.open) if (t.ownerId) slot(t.ownerId).open.push(t);
    for (const t of this.raisedInDates) if (t.ownerId) slot(t.ownerId).raised.push(t);
  }

  people(): PersonRow[] {
    const { input } = this;
    this.groupByPerson();
    const none = { finished: [] as BuildTicket[], open: [] as BuildTicket[], raised: [] as BuildTicket[] };
    return input.people
      .map((p) => {
        const logs = this.logsInDatesBy.get(p.id) ?? [];
        const seconds = logs.reduce((s, l) => s + trackedSeconds(l), 0);
        const mine = this.ownedBy.get(p.id) ?? none;
        const owned = (list: 'finished' | 'open' | 'raised') => mine[list];
        const approvals = this.approvalsInDates.filter((r) => this.ownerOf(r) === p.id);
        const self = approvals.filter((r) => isSelfApproved({ ...r, assigneeId: p.id })).length;
        const raised = owned('raised');
        const row: PersonRow = {
          userId: p.id,
          name: p.name,
          department: p.department,
          isTeamLead: p.isTeamLead,
          hours: seconds > 0 ? hoursOf(seconds) : null,
          finished: owned('finished').length,
          openNow: owned('open').length,
          waitingForReview: owned('open').filter((t) => t.status === 'REVIEW').length,
          overdue: owned('open').filter((t) => t.overdue).length,
          longTimers: logs.filter((l) => isLongTimer(l, input.now)).length,
          selfApproved: self,
          generalShare: raised.length ? round1((raised.filter((t) => t.isGeneral).length / raised.length) * 100) : null,
          reasons: [],
        };
        if (row.overdue >= PERSON_OVERDUE_LEVEL) row.reasons.push(`${row.overdue} overdue`);
        if (row.longTimers) row.reasons.push(`${row.longTimers} long timer${row.longTimers > 1 ? 's' : ''}`);
        if (!p.isTeamLead && approvals.length && self / approvals.length >= PERSON_SELF_APPROVED_SHARE) row.reasons.push(`${Math.round((self / approvals.length) * 100)}% self-approved`);
        if (row.hours === null) row.reasons.push('no hours tracked');
        return row;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The part of the cards no person row holds (see NotListedTotals). people() rows + this = kpis(). */
  notListed(): NotListedTotals {
    const listed = new Set(this.input.people.map((p) => p.id));
    const out = (id: string | null) => !id || !listed.has(id);
    const seconds = this.logsInDates.filter((l) => out(l.userId)).reduce((s, l) => s + trackedSeconds(l), 0);
    const open = this.open.filter((t) => out(t.ownerId));
    return {
      hours: seconds > 0 ? hoursOf(seconds) : null,
      finished: this.finishedInDates.filter((t) => out(t.ownerId)).length,
      openNow: open.length,
      waitingForReview: open.filter((t) => t.status === 'REVIEW').length,
      overdue: open.filter((t) => t.overdue).length,
    };
  }

  reviews(departmentOf: (userId: string | null) => string | null): {
    tiles: { waiting: number; overTwoDays: number; oldestDays: number | null; avgDaysToReview: number | null };
    rows: ReviewRow[];
  } {
    const { input } = this;
    const since = input.now.getTime() - REVIEW_AVERAGE_DAYS * DAY_MS;
    const recent = input.decidedRounds.filter(
      (r) => isApproval(r) && this.ticketById.has(r.ticketId) && r.reviewEndedAt && r.reviewEndedAt.getTime() >= since && !isSelfApproved({ ...r, assigneeId: this.ownerOf(r) }),
    );
    const ages = this.waiting.map((r) => reviewAgeHours(r, input.now));
    const rows = this.waiting
      .map((r) => {
        const t = this.ticketById.get(r.ticketId)!;
        const owner = this.ownerOf(r);
        const seconds = input.ticketSeconds.get(t.id) ?? 0;
        return {
          ticket: ticketRef(t),
          doneBy: this.name(owner),
          reviewer: this.name(r.reviewerId),
          samePerson: !!r.reviewerId && r.reviewerId === owner,
          department: departmentOf(owner),
          sentAt: r.reviewStartedAt.toISOString(),
          waitingDays: Math.floor(reviewAgeHours(r, input.now) / 24),
          hoursTracked: seconds > 0 ? hoursOf(seconds) : null,
          age: r.reviewStartedAt.getTime(),
        };
      })
      .sort((a, b) => a.age - b.age)
      .map(({ age: _age, ...row }) => row);
    return {
      tiles: {
        waiting: this.waiting.length,
        overTwoDays: this.waiting.filter((r) => isReviewOverTwoDays(r, input.now)).length,
        oldestDays: ages.length ? Math.floor(Math.max(...ages) / 24) : null,
        avgDaysToReview: recent.length
          ? round1(recent.reduce((s, r) => s + (r.reviewEndedAt!.getTime() - r.reviewStartedAt.getTime()), 0) / recent.length / DAY_MS)
          : null,
      },
      rows,
    };
  }
}
