/**
 * Work and Productivity -> Productivity: matches a person's workday against
 * their ticket timers. Pure: no database, no clock (now is passed in).
 *
 * Rules (owner, 14 Dec 2026; design docs/design/work-productivity/wp-productivity.html):
 *  - Comparable work: a workday's time from start of work to its end (now,
 *    while open) with every meeting and break row taken out. A cancelled
 *    meeting row stays work (work-analytics.definitions.ts).
 *  - Days left out: auto-closed workdays and NEEDS_REVIEW workdays, decided by
 *    WorkdayNumbers (the Workday page's own rule, imported, not repeated).
 *  - Matched: comparable work that overlaps the UNION of the person's timers,
 *    so two timers running together count once. A running timer counts to now.
 *  - Timer overlap: total timer time minus the union: the extra minutes.
 *  - A timer entry over 10 hours (LONG_TIMER_HOURS), owner 14 Dec 2026: left
 *    out of timer overlap; counts for matching only in the workday it started
 *    in, so it is cut at the later of that workday's end and the end of the
 *    company day it started on (a timer started outside any workday: the end of
 *    that day). Nothing of it reaches later workdays. Each one is listed in
 *    Recording gaps on the day it started, with its full length.
 *  - Every interval is split at company midnight; minutes are exact (ms / 60000).
 *  - Days (compared, left out, no ticket work) belong to the workday's company
 *    date; minutes belong to the company day they fall on.
 */
import { LONG_TIMER_HOURS, MIN_GROUP_SIZE, isComparableDay, isCountedBreak, isCountedMeeting, rateOf } from '../work-analytics.definitions';
import { NO_DEPARTMENT, OTHER_DEPARTMENTS, WorkdayNumbers, type BuildPerson, type BuildSession, type Workday } from '../workday/workday-analytics.build';
import type {
  CoverageDepartment,
  CoverageMonth,
  GapKind,
  GapRow,
  MonthKey,
  ProductivityKpis,
  ProductivityPeopleTotals,
  ProductivityPersonRow,
} from './productivity-analytics.types';
import { GAP_KINDS } from './productivity-analytics.types';

/** People list "needs a look" levels (design; marked "To confirm"). */
export const ATTENTION_NO_TICKET_DAYS = 5;
export const ATTENTION_OVERLAP_MINUTES = 300;
export const ATTENTION_LEFT_OUT_DAYS = 5;
/** Recording gaps: rows a page. */
export const GAPS_PAGE_SIZE = 25;

export interface BuildTimer {
  userId: string;
  startedAt: Date;
  /** null: still running (counted to now). */
  endedAt: Date | null;
}

export interface ProductivityInput {
  now: Date;
  /** Today's company date, yyyy-MM-dd. */
  today: string;
  months: MonthKey[];
  lastSix: MonthKey[];
  currentMonth: MonthKey;
  minuteOfDay: (instant: Date) => number;
  /** Company date (yyyy-MM-dd) of an instant. */
  dayOf: (instant: Date) => string;
  /** The instant a company date starts. */
  dayStart: (date: string) => Date;
  people: BuildPerson[];
  sessions: BuildSession[];
  /** Counted ticket timers of these people (TRACKED_WORK_LOGS, no meeting tickets, no creation requests). */
  timers: BuildTimer[];
}

type Iv = [number, number];
const MIN = 60_000;
/**
 * Every time zone offset is a whole number of quarter hours, so all instants of
 * one quarter hour share a company date: dayOf is worked out once per quarter
 * hour and dayStart once per date (speed only; the answers are the same).
 */
const QUARTER_HOUR = 15 * MIN;

/** Sorted, merged. */
export function union(list: Iv[]): Iv[] {
  const sorted = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Iv[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** span minus cuts (cuts sorted and merged). */
export function subtract(span: Iv, cuts: Iv[]): Iv[] {
  const out: Iv[] = [];
  let from = span[0];
  for (const [a, b] of cuts) {
    if (b <= from) continue;
    if (a >= span[1]) break;
    if (a > from) out.push([from, Math.min(a, span[1])]);
    from = Math.max(from, b);
    if (from >= span[1]) break;
  }
  if (from < span[1]) out.push([from, span[1]]);
  return out;
}

/** Length shared by two sorted, merged lists. */
export function overlapLength(a: Iv[], b: Iv[]): number {
  let i = 0;
  let j = 0;
  let n = 0;
  while (i < a.length && j < b.length) {
    const lo = Math.max(a[i][0], b[j][0]);
    const hi = Math.min(a[i][1], b[j][1]);
    if (hi > lo) n += hi - lo;
    if (a[i][1] < b[j][1]) i += 1;
    else j += 1;
  }
  return n;
}

const length = (list: Iv[]) => list.reduce((n, [a, b]) => n + (b - a), 0);
const addDay = (date: string) => {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Per person, per company day. */
interface DayFacts {
  /** Comparable work (comparable workdays only), merged. */
  comparable: Iv[];
  /** Every workday's span start to end (any workday, left out or not), merged. */
  spans: Iv[];
  /** Timers, merged. */
  timers: Iv[];
  /** Timers of 10 hours or less, merged: what timer overlap is worked out from. */
  shortTimers: Iv[];
  /** Total of every piece of those timers (before merging). */
  shortTotal: number;
  /** A workday dated this day exists. */
  hasWorkday: boolean;
  /** A left-out workday is dated this day. */
  hasLeftOut: boolean;
}

interface PersonTotals {
  daysCompared: number;
  daysLeftOut: number;
  daysNoTicketWork: number;
  comparable: number;
  matched: number;
  overlap: number;
}

const zero = (): PersonTotals => ({ daysCompared: 0, daysLeftOut: 0, daysNoTicketWork: 0, comparable: 0, matched: 0, overlap: 0 });

export class ProductivityNumbers {
  /** Every workday loaded (Workday's own rule decides left out). */
  readonly workdays: Workday[];
  private readonly personById: Map<string, BuildPerson>;
  private readonly monthSet: Set<MonthKey>;
  /** userId -> day -> facts. */
  private readonly days = new Map<string, Map<string, DayFacts>>();
  /** userId|month -> totals. */
  private readonly totals = new Map<string, PersonTotals>();
  private readonly gapRows: GapRow[] = [];
  /** Timer entries over 10 hours: one gap row each, on the company day they started. */
  private readonly longTimers: Array<{ userId: string; day: string; minutes: number }> = [];
  private readonly dayOfQuarter = new Map<number, string>();
  private readonly startOfDay = new Map<string, number>();
  private readonly comparableByDay = new Map<Workday, Iv[]>();

  constructor(private readonly input: ProductivityInput) {
    this.personById = new Map(input.people.map((p) => [p.id, p]));
    this.monthSet = new Set(input.months);
    this.workdays = new WorkdayNumbers({
      now: input.now,
      today: input.today,
      months: input.months,
      lastSix: input.lastSix,
      currentMonth: input.currentMonth,
      minuteOfDay: input.minuteOfDay,
      people: input.people,
      sessions: input.sessions,
    }).workdays;
    this.collect();
    this.add();
  }

  private facts(userId: string, day: string): DayFacts {
    let byDay = this.days.get(userId);
    if (!byDay) this.days.set(userId, (byDay = new Map()));
    let f = byDay.get(day);
    if (!f) byDay.set(day, (f = { comparable: [], spans: [], timers: [], shortTimers: [], shortTotal: 0, hasWorkday: false, hasLeftOut: false }));
    return f;
  }

  private dayOf(instant: number): string {
    const q = Math.floor(instant / QUARTER_HOUR);
    let day = this.dayOfQuarter.get(q);
    if (day === undefined) this.dayOfQuarter.set(q, (day = this.input.dayOf(new Date(q * QUARTER_HOUR))));
    return day;
  }

  private dayStart(date: string): number {
    let start = this.startOfDay.get(date);
    if (start === undefined) this.startOfDay.set(date, (start = this.input.dayStart(date).getTime()));
    return start;
  }

  /** Pieces of an interval, one per company day. */
  private split([a, b]: Iv): Array<{ day: string; iv: Iv }> {
    const out: Array<{ day: string; iv: Iv }> = [];
    let from = a;
    while (from < b) {
      const day = this.dayOf(from);
      const next = Math.max(from + 1, this.dayStart(addDay(day)));
      const to = Math.min(b, next);
      out.push({ day, iv: [from, to] });
      from = to;
    }
    return out;
  }

  /** Comparable work of one workday: each session start to end (now, when open), meeting and break rows taken out. */
  private comparableOf(d: Workday): Iv[] {
    let cached = this.comparableByDay.get(d);
    if (!cached) this.comparableByDay.set(d, (cached = this.comparableOfUncached(d)));
    return cached;
  }

  private comparableOfUncached(d: Workday): Iv[] {
    const now = this.input.now.getTime();
    const list: Iv[] = [];
    for (const s of d.sessions) {
      if (s.startWorkAt === null) continue;
      const span: Iv = [s.startWorkAt.getTime(), (s.logoutAt ?? this.input.now).getTime()];
      if (span[1] <= span[0]) continue;
      const cuts = union(s.breakLogs.filter((b) => isCountedMeeting(b) || isCountedBreak(b)).map((b) => [b.startAt.getTime(), (b.endAt?.getTime() ?? now)] as Iv));
      list.push(...subtract(span, cuts));
    }
    return union(list);
  }

  private spansOf(d: Workday): Iv[] {
    return union(d.sessions.filter((s) => s.startWorkAt !== null).map((s) => [s.startWorkAt!.getTime(), (s.logoutAt ?? this.input.now).getTime()] as Iv));
  }

  private collect(): void {
    for (const d of this.workdays) {
      const leftOut = !isComparableDay({ hasSession: true, hasAutoClosed: d.autoClosed, needsReview: d.needsReview });
      const f = this.facts(d.userId, d.date);
      f.hasWorkday = true;
      if (leftOut) f.hasLeftOut = true;
      for (const { day, iv } of this.spansOf(d).flatMap((x) => this.split(x))) this.facts(d.userId, day).spans.push(iv);
      if (!leftOut) for (const { day, iv } of this.comparableOf(d).flatMap((x) => this.split(x))) this.facts(d.userId, day).comparable.push(iv);
    }
    const now = this.input.now.getTime();
    // Each person's workday spans (start of work to end), for long timers only.
    const spansByUser = new Map<string, Iv[]>();
    for (const d of this.workdays) {
      const spans = this.spansOf(d);
      if (spans.length === 0) continue;
      const list = spansByUser.get(d.userId) ?? [];
      list.push([spans[0][0], spans[spans.length - 1][1]]);
      spansByUser.set(d.userId, list);
    }
    for (const t of this.input.timers) {
      if (!this.personById.has(t.userId)) continue;
      const iv: Iv = [t.startedAt.getTime(), t.endedAt?.getTime() ?? now];
      const long = iv[1] - iv[0] > LONG_TIMER_HOURS * 3_600_000;
      if (long) {
        this.longTimers.push({ userId: t.userId, day: this.input.dayOf(t.startedAt), minutes: (iv[1] - iv[0]) / MIN });
        const endOfStartDay = this.split(iv)[0].iv[1];
        const home = (spansByUser.get(t.userId) ?? []).find(([a, b]) => a <= iv[0] && iv[0] < b);
        iv[1] = Math.min(iv[1], Math.max(endOfStartDay, home ? home[1] : 0));
      }
      for (const piece of this.split(iv)) {
        const f = this.facts(t.userId, piece.day);
        f.timers.push(piece.iv);
        if (long) continue;
        f.shortTimers.push(piece.iv);
        f.shortTotal += piece.iv[1] - piece.iv[0];
      }
    }
    for (const byDay of this.days.values()) {
      for (const f of byDay.values()) {
        f.comparable = union(f.comparable);
        f.spans = union(f.spans);
        f.timers = union(f.timers);
        f.shortTimers = union(f.shortTimers);
      }
    }
  }

  private bucket(userId: string, month: MonthKey): PersonTotals {
    const key = `${userId}|${month}`;
    let t = this.totals.get(key);
    if (!t) this.totals.set(key, (t = zero()));
    return t;
  }

  private add(): void {
    const timerMinutesOn = (userId: string, day: string) => length(this.days.get(userId)?.get(day)?.timers ?? []);
    for (const l of this.longTimers) {
      if (this.monthSet.has(l.day.slice(0, 7))) this.gapRows.push({ ...this.who(l.userId), kind: 'longTimer', day: l.day, minutes: l.minutes });
    }
    // Days, by the workday's company date.
    for (const d of this.workdays) {
      const t = this.bucket(d.userId, d.month);
      if (!isComparableDay({ hasSession: true, hasAutoClosed: d.autoClosed, needsReview: d.needsReview })) {
        t.daysLeftOut += 1;
        if (d.autoClosed && this.monthSet.has(d.month)) this.gapRows.push({ ...this.who(d.userId), kind: 'autoClosed', day: d.date, minutes: null });
        continue;
      }
      t.daysCompared += 1;
      const pieceDays = new Set(this.comparableOf(d).flatMap((x) => this.split(x)).map((p) => p.day));
      pieceDays.add(d.date);
      if ([...pieceDays].every((day) => timerMinutesOn(d.userId, day) === 0)) {
        t.daysNoTicketWork += 1;
        const minutes = [...pieceDays].reduce((n, day) => n + length(this.days.get(d.userId)?.get(day)?.comparable ?? []), 0) / MIN;
        if (this.monthSet.has(d.month)) this.gapRows.push({ ...this.who(d.userId), kind: 'noTicketWork', day: d.date, minutes });
      }
    }
    // Minutes, by the company day they fall on.
    for (const [userId, byDay] of this.days) {
      for (const [day, f] of byDay) {
        const month = day.slice(0, 7);
        const t = this.bucket(userId, month);
        const matched = overlapLength(f.comparable, f.timers);
        const timerUnion = length(f.timers);
        const overlap = f.shortTotal - length(f.shortTimers);
        t.comparable += length(f.comparable) / MIN;
        t.matched += matched / MIN;
        t.overlap += overlap / MIN;
        if (!this.monthSet.has(month) || timerUnion === 0) continue;
        if (overlap > 0) this.gapRows.push({ ...this.who(userId), kind: 'overlappingTimers', day, minutes: overlap / MIN });
        if (f.hasLeftOut) continue;
        if (!f.hasWorkday && f.spans.length === 0) {
          this.gapRows.push({ ...this.who(userId), kind: 'noWorkday', day, minutes: timerUnion / MIN });
          continue;
        }
        const outside = timerUnion - overlapLength(f.timers, f.spans);
        if (outside > 0) this.gapRows.push({ ...this.who(userId), kind: 'outsideWorkday', day, minutes: outside / MIN });
      }
    }
  }

  private who(userId: string) {
    const p = this.personById.get(userId)!;
    return { userId, person: p.name, department: p.department, isTeamLead: p.isTeamLead };
  }

  private sumOver(userIds: Iterable<string>, months: MonthKey[]): PersonTotals {
    const out = zero();
    for (const id of userIds) {
      for (const m of months) {
        const t = this.totals.get(`${id}|${m}`);
        if (!t) continue;
        out.daysCompared += t.daysCompared;
        out.daysLeftOut += t.daysLeftOut;
        out.daysNoTicketWork += t.daysNoTicketWork;
        out.comparable += t.comparable;
        out.matched += t.matched;
        out.overlap += t.overlap;
      }
    }
    return out;
  }

  private ids(): string[] {
    return this.input.people.map((p) => p.id);
  }

  kpis(approvedByAnother: ProductivityKpis['approvedByAnother']): ProductivityKpis {
    const { months, lastSix } = this.input;
    const all = this.sumOver(this.ids(), months);
    const has = all.comparable > 0;
    const state = has ? 'available' : 'unavailable';
    const v = (n: number) => (has ? n : null);
    const peopleWith = this.ids().filter((id) => this.sumOver([id], months).daysCompared > 0).length;
    return {
      comparableHours: { state, minutes: v(all.comparable), days: v(all.daysCompared), people: peopleWith },
      matchedHours: { state, minutes: v(all.matched) },
      coverage: { state, rate: rateOf(all.matched, all.comparable) },
      unmatchedHours: { state, minutes: v(Math.max(0, all.comparable - all.matched)), share: rateOf(Math.max(0, all.comparable - all.matched), all.comparable) },
      daysNoTicketWork: { state, count: v(all.daysNoTicketWork), share: rateOf(all.daysNoTicketWork, all.daysCompared) },
      approvedByAnother,
      timerOverlap: {
        state,
        minutes: v(all.overlap),
        peopleOverFiveHours: this.ids().filter((id) => this.sumOver([id], months).overlap > ATTENTION_OVERLAP_MINUTES).length,
        lastSix: lastSix.map((m) => ({ month: m, minutes: this.sumOver(this.ids(), [m]).overlap })),
      },
      daysLeftOut: { state, count: v(all.daysLeftOut), share: rateOf(all.daysLeftOut, all.daysCompared + all.daysLeftOut) },
    };
  }

  months(): CoverageMonth[] {
    return this.input.months.map((month) => {
      const t = this.sumOver(this.ids(), [month]);
      return {
        month,
        partial: month === this.input.currentMonth,
        comparableMinutes: t.comparable,
        matchedMinutes: t.matched,
        coverage: rateOf(t.matched, t.comparable),
        daysNoTicketWork: t.daysNoTicketWork,
        daysCompared: t.daysCompared,
        daysLeftOut: t.daysLeftOut,
        overlapMinutes: t.overlap,
      };
    });
  }

  /** Departments by the person's current department; departments under MIN_GROUP_SIZE people merged (as on Workday). */
  departments(): CoverageDepartment[] {
    const byDept = new Map<string, string[]>();
    for (const p of this.input.people) {
      const d = p.department ?? NO_DEPARTMENT;
      byDept.set(d, [...(byDept.get(d) ?? []), p.id]);
    }
    const grouped = new Map<string, string[]>();
    for (const [dept, ids] of byDept) {
      const key = ids.length < MIN_GROUP_SIZE && byDept.size > 1 ? OTHER_DEPARTMENTS : dept;
      grouped.set(key, [...(grouped.get(key) ?? []), ...ids]);
    }
    return [...grouped.entries()]
      .map(([department, ids]) => {
        const t = this.sumOver(ids, this.input.months);
        return { department, people: ids.length, comparableMinutes: t.comparable, matchedMinutes: t.matched, coverage: rateOf(t.matched, t.comparable) };
      })
      .filter((d) => d.comparableMinutes > 0)
      .sort((a, b) => (a.department === OTHER_DEPARTMENTS ? 1 : b.department === OTHER_DEPARTMENTS ? -1 : a.department.localeCompare(b.department)));
  }

  /** Every gap in the dates, newest first, then person A to Z. */
  gaps(): GapRow[] {
    return [...this.gapRows].sort((a, b) => b.day.localeCompare(a.day) || a.person.localeCompare(b.person) || GAP_KINDS.indexOf(a.kind) - GAP_KINDS.indexOf(b.kind));
  }

  gapCounts(): Record<GapKind, number> & { all: number } {
    const counts = Object.fromEntries(GAP_KINDS.map((k) => [k, 0])) as Record<GapKind, number>;
    for (const g of this.gapRows) counts[g.kind] += 1;
    return { all: this.gapRows.length, ...counts };
  }

  people(): ProductivityPersonRow[] {
    return [...this.input.people]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const t = this.sumOver([p.id], this.input.months);
        const reasons: string[] = [];
        if (t.daysNoTicketWork >= ATTENTION_NO_TICKET_DAYS) reasons.push(`${t.daysNoTicketWork} days no ticket work`);
        if (t.overlap > ATTENTION_OVERLAP_MINUTES) reasons.push(`${Math.round(t.overlap / 60)} h timer overlap`);
        if (t.daysLeftOut >= ATTENTION_LEFT_OUT_DAYS) reasons.push(`${t.daysLeftOut} days left out`);
        return {
          userId: p.id,
          name: p.name,
          department: p.department,
          isTeamLead: p.isTeamLead,
          daysCompared: t.daysCompared,
          comparableMinutes: t.comparable,
          matchedMinutes: t.matched,
          coverage: rateOf(t.matched, t.comparable),
          unmatchedMinutes: Math.max(0, t.comparable - t.matched),
          daysNoTicketWork: t.daysNoTicketWork,
          overlapMinutes: t.overlap,
          daysLeftOut: t.daysLeftOut,
          reasons,
        };
      });
  }

  /** Totals of some rows, added up from minutes (never an average of people). */
  static totalsOf(rows: ProductivityPersonRow[]): ProductivityPeopleTotals {
    const s = (f: (r: ProductivityPersonRow) => number) => rows.reduce((n, r) => n + f(r), 0);
    const comparableMinutes = s((r) => r.comparableMinutes);
    const matchedMinutes = s((r) => r.matchedMinutes);
    return {
      people: rows.length,
      daysCompared: s((r) => r.daysCompared),
      comparableMinutes,
      matchedMinutes,
      coverage: rateOf(matchedMinutes, comparableMinutes),
      unmatchedMinutes: Math.max(0, comparableMinutes - matchedMinutes),
      daysNoTicketWork: s((r) => r.daysNoTicketWork),
      overlapMinutes: s((r) => r.overlapMinutes),
      daysLeftOut: s((r) => r.daysLeftOut),
    };
  }
}
