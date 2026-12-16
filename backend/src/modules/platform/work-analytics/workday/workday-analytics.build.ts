/**
 * Work and Productivity -> Workday: adds up rows the service has already read
 * and scoped. Pure: no database, no clock (now is passed in), so every rule
 * can be tested on made-up rows. Rules come from work-analytics.definitions.ts.
 *
 * A workday is a person-day: every session of one person with the same
 * company date, added together. Only sessions with a start of work count.
 * Auto-closed and NEEDS_REVIEW workdays are kept apart: see workday-analytics.types.ts.
 */
import type { SessionRow } from '../../insights/workday/workday.definitions';
import {
  MIN_GROUP_SIZE,
  WORKDAY_NOT_RECORDED,
  WORKDAY_START_BUCKETS,
  WORKDAY_START_LATER,
  autoCloseHow,
  hasImpossibleTimes,
  isActiveSession,
  isAutoClosed,
  isOpenSession,
  isOverlongDay,
  rateOf,
  sessionBreakMinutes,
  sessionMeetingMinutes,
  sessionWorkMinutes,
  workdayLiveState,
  workdayStartBucket,
} from '../work-analytics.definitions';
import type {
  AutoClosedPage,
  AutoClosedRow,
  MonthKey,
  NeedsReviewKind,
  NeedsReviewRow,
  WorkdayKpis,
  WorkdayNow,
  WorkdayOverviewCharts,
  WorkdayPeopleTotals,
  WorkdayPersonRow,
} from './workday-analytics.types';

/** People list: this many auto-closed workdays in the dates or more is a reason to look (design level). */
export const PERSON_AUTO_CLOSED_LEVEL = 3;
export const OTHER_DEPARTMENTS = 'Other departments';
export const NO_DEPARTMENT = 'No department';
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
/** Needs review order: still open first (live), then over 16 hours, then end before start. */
export const NEEDS_REVIEW_ORDER: NeedsReviewKind[] = ['openFromEarlierDay', 'over16Hours', 'endBeforeStart'];
/** The auto-closed list: rows a page (owner, 11 Dec 2026). */
export const AUTO_CLOSED_PAGE_SIZE = 25;

const REASON: Record<NeedsReviewKind, string> = {
  openFromEarlierDay: 'workday still open',
  over16Hours: 'over 16 hours',
  endBeforeStart: 'end before start',
};

export interface BuildPerson {
  id: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
  /** Still with the company. Live states count only these. */
  isActive: boolean;
}

/** A WorkSession with its BreakLog rows. date is the company date, yyyy-MM-dd. */
export interface BuildSession extends SessionRow {
  id: string;
  userId: string;
  date: string;
}

export interface BuildInput {
  now: Date;
  /** Today's company date, yyyy-MM-dd. */
  today: string;
  /** The months picked, oldest first. */
  months: MonthKey[];
  /** The six months ending at the last month picked. */
  lastSix: MonthKey[];
  currentMonth: MonthKey;
  /** Whole minutes since company midnight of an instant. */
  minuteOfDay: (instant: Date) => number;
  /** People in scope after the Department and Search filters. */
  people: BuildPerson[];
  /**
   * Sessions of those people: every session of each person-day the service
   * loads (the dates and lastSix, today, and every day that has an open
   * session, more than 16 stored hours or an end before its start).
   */
  sessions: BuildSession[];
}

/** One person-day. */
export interface Workday {
  userId: string;
  date: string;
  month: MonthKey;
  sessions: BuildSession[];
  workMinutes: number;
  meetingMinutes: number;
  breakMinutes: number;
  firstStart: Date;
  autoClosed: boolean;
  open: boolean;
  /** A session from an earlier company day is still open. */
  openFromEarlierDay: boolean;
  /** NEEDS_REVIEW (workday.service.ts getHistory): open from an earlier day, or over 16 hours. */
  needsReview: boolean;
}

/** Counted in the hour cards and charts: neither auto-closed nor marked for review. */
export const isCountedWorkday = (d: Workday) => !d.autoClosed && !d.needsReview;
/** Kept apart for review (an auto-closed workday stays under auto-closed). */
export const isReviewApart = (d: Workday) => !d.autoClosed && d.needsReview;

const round1 = (n: number) => Math.round(n * 10) / 10;
const hoursOf = (minutes: number) => round1(minutes / 60);
const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);
const avgMinutes = (minutes: number, days: number) => (days > 0 ? Math.round(minutes / days) : null);
/** Monday = 0, from a yyyy-MM-dd company date. */
const weekdayIndex = (date: string) => (new Date(`${date}T00:00:00.000Z`).getUTCDay() + 6) % 7;
const work = (list: Workday[]) => sum(list, (d) => d.workMinutes);

/** Everything the three views share, worked out once per request. */
export class WorkdayNumbers {
  readonly workdays: Workday[];
  /** Person-days whose company date falls in the months picked. */
  readonly inDates: Workday[];
  /** inDates without auto-closed or NEEDS_REVIEW workdays: what the hour cards and charts add up. */
  readonly counted: Workday[];
  private readonly monthSet: Set<MonthKey>;
  private readonly personById: Map<string, BuildPerson>;

  constructor(private readonly input: BuildInput) {
    this.monthSet = new Set(input.months);
    this.personById = new Map(input.people.map((p) => [p.id, p]));
    const byDay = new Map<string, BuildSession[]>();
    for (const s of input.sessions) {
      if (s.startWorkAt === null || !this.personById.has(s.userId)) continue;
      const key = `${s.userId}|${s.date}`;
      byDay.set(key, [...(byDay.get(key) ?? []), s]);
    }
    this.workdays = [...byDay.values()].map((sessions) => this.workday(sessions));
    this.inDates = this.workdays.filter((d) => this.monthSet.has(d.month));
    this.counted = this.inDates.filter(isCountedWorkday);
  }

  private workday(sessions: BuildSession[]): Workday {
    const { now, today } = this.input;
    const first = sessions[0];
    const openFromEarlierDay = first.date < today && sessions.some((s) => isOpenSession(s));
    // An earlier day still open never adds live minutes: its sessions count by
    // their stored minutes (0 for the open one), as the workday history does.
    const workMinutes = openFromEarlierDay ? sum(sessions, (s) => Math.max(0, s.totalWorkMinutes)) : sum(sessions, (s) => sessionWorkMinutes(s, now));
    return {
      userId: first.userId,
      date: first.date,
      month: first.date.slice(0, 7),
      sessions,
      workMinutes,
      meetingMinutes: sum(sessions, (s) => sessionMeetingMinutes(s, now)),
      breakMinutes: sum(sessions, (s) => sessionBreakMinutes(s, now)),
      firstStart: new Date(Math.min(...sessions.map((s) => (s.startWorkAt as Date).getTime()))),
      autoClosed: sessions.some((s) => isAutoClosed(s)),
      open: sessions.some((s) => isOpenSession(s)),
      openFromEarlierDay,
      needsReview: openFromEarlierDay || isOverlongDay(workMinutes),
    };
  }

  private who(userId: string) {
    const p = this.personById.get(userId)!;
    return { userId, person: p.name, department: p.department, isTeamLead: p.isTeamLead };
  }

  /**
   * Needs review, live and whatever the dates (the stored rule of
   * workday.service.ts getHistory): a workday from an earlier company day
   * still open, or more than 16 hours of work (an open earlier day is listed
   * once, as open). Plus every session that ends before it starts (expected 0).
   */
  needsReview(): NeedsReviewRow[] {
    const rows: NeedsReviewRow[] = [];
    for (const d of this.workdays) {
      const base = { ...this.who(d.userId), day: d.date, startedAt: d.firstStart.toISOString(), endedAt: null, minutes: d.workMinutes };
      if (d.openFromEarlierDay) rows.push({ kind: 'openFromEarlierDay', ...base });
      else if (isOverlongDay(d.workMinutes)) rows.push({ kind: 'over16Hours', ...base });
      for (const s of d.sessions.filter((x) => hasImpossibleTimes(x))) {
        rows.push({ kind: 'endBeforeStart', ...base, startedAt: (s.startWorkAt as Date).toISOString(), endedAt: (s.logoutAt as Date).toISOString() });
      }
    }
    return rows.sort(
      (a, b) => NEEDS_REVIEW_ORDER.indexOf(a.kind) - NEEDS_REVIEW_ORDER.indexOf(b.kind) || b.day.localeCompare(a.day) || a.person.localeCompare(b.person),
    );
  }

  /** Auto-closed workdays in the dates, newest first. */
  autoClosedRows(): AutoClosedRow[] {
    return this.inDates
      .filter((d) => d.autoClosed)
      .map((d) => {
        const auto = d.sessions.filter((s) => isAutoClosed(s)).sort((a, b) => (b.logoutAt?.getTime() ?? 0) - (a.logoutAt?.getTime() ?? 0));
        return { ...this.who(d.userId), day: d.date, how: autoCloseHow(auto[0].closureReason), closedAt: auto[0].logoutAt?.toISOString() ?? null, minutes: d.workMinutes };
      })
      .sort((a, b) => b.day.localeCompare(a.day) || a.person.localeCompare(b.person));
  }

  /** One page of autoClosedRows (newest first). A page past the end is the last page; an empty list is page 1 of 1. */
  autoClosedPage(page: number): AutoClosedPage {
    const all = this.autoClosedRows();
    const pages = Math.max(1, Math.ceil(all.length / AUTO_CLOSED_PAGE_SIZE));
    const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
    return { rows: all.slice((p - 1) * AUTO_CLOSED_PAGE_SIZE, p * AUTO_CLOSED_PAGE_SIZE), page: p, pageSize: AUTO_CLOSED_PAGE_SIZE, pages, total: all.length };
  }

  /**
   * Live state: from the person's active sessions when there are any (a
   * workday still open from an earlier day is live too, as on the Active
   * workdays card), else from today's sessions; "No workday today" when none
   * started; null for a person who has left.
   */
  nowOf(userId: string): WorkdayNow | null {
    if (this.personById.get(userId)?.isActive !== true) return null;
    const mine = this.input.sessions.filter((s) => s.userId === userId);
    const active = mine.filter((s) => isActiveSession(s));
    return workdayLiveState(active.length ? active : mine.filter((s) => s.date === this.input.today)) ?? 'NO_WORKDAY_TODAY';
  }

  kpis(): WorkdayKpis {
    const { input } = this;
    const all = this.inDates;
    const counted = this.counted;
    const auto = all.filter((d) => d.autoClosed);
    const apart = all.filter(isReviewApart);
    const has = all.length > 0;
    const hasCounted = counted.length > 0;
    const w = work(counted);
    const meet = sum(counted, (d) => d.meetingMinutes);
    const brk = sum(counted, (d) => d.breakMinutes);

    // Active now: people still with the company with a started, not ended session (any date).
    const active = new Map<string, BuildSession[]>();
    for (const s of input.sessions) {
      if (!isActiveSession(s) || this.personById.get(s.userId)?.isActive !== true) continue;
      active.set(s.userId, [...(active.get(s.userId) ?? []), s]);
    }
    const split = { working: 0, inMeeting: 0, onBreakOrCall: 0, idle: 0 };
    for (const list of active.values()) {
      const st = workdayLiveState(list);
      if (st === 'WORKING') split.working += 1;
      else if (st === 'IN_MEETING') split.inMeeting += 1;
      else if (st === 'ON_BREAK' || st === 'ON_CALL') split.onBreakOrCall += 1;
      else if (st === 'IDLE') split.idle += 1;
    }

    const review = this.needsReview();
    const count = (k: NeedsReviewKind) => review.filter((r) => r.kind === k).length;
    const monthAvg = (m: MonthKey) => {
      const list = this.workdays.filter((d) => d.month === m && isCountedWorkday(d));
      return avgMinutes(work(list), list.length);
    };

    return {
      workdayHours: {
        state: 'available',
        hours: hasCounted ? hoursOf(w) : null,
        people: new Set(all.map((d) => d.userId)).size,
        keptApartHours: has ? hoursOf(work(auto) + work(apart)) : null,
      },
      meetingHours: { state: 'available', hours: hasCounted ? hoursOf(meet) : null, share: rateOf(meet, w) },
      breakHours: { state: 'available', hours: hasCounted ? hoursOf(brk) : null, minutesPerWorkday: avgMinutes(brk, counted.length) },
      workdaysRecorded: { state: 'available', count: has ? all.length : null, sessions: has ? sum(all, (d) => d.sessions.length) : null },
      averageWorkday: {
        state: 'available',
        minutes: avgMinutes(w, counted.length),
        workdays: hasCounted ? counted.length : null,
        lastSix: input.lastSix.map((m) => ({ month: m, minutes: monthAvg(m) })),
      },
      activeNow: { state: 'available', total: active.size, ...split },
      autoClosed: { state: 'available', workdays: has ? auto.length : null, share: rateOf(auto.length, all.length), hours: has ? hoursOf(work(auto)) : null },
      keptApartForReview: { state: 'available', workdays: has ? apart.length : null, hours: has ? hoursOf(work(apart)) : null },
      needsReviewNow: {
        state: 'available',
        // One per row of the Needs review list, so the card always equals the list and its parts add up (owner, 15 Dec).
        total: review.length,
        openFromEarlierDay: count('openFromEarlierDay'),
        over16Hours: count('over16Hours'),
        endBeforeStart: count('endBeforeStart'),
      },
      notRecorded: WORKDAY_NOT_RECORDED.map((u) => ({ key: u.key, label: u.label, state: 'unavailable' as const, reason: u.reason })),
    };
  }

  charts(): WorkdayOverviewCharts {
    const { input } = this;
    const partial = (m: MonthKey) => m === input.currentMonth;
    const ofMonth = (m: MonthKey) => this.inDates.filter((d) => d.month === m);

    // Department: the person's current department; departments under MIN_GROUP_SIZE people in scope merged.
    const sizes = new Map<string, number>();
    for (const p of input.people) sizes.set(p.department ?? NO_DEPARTMENT, (sizes.get(p.department ?? NO_DEPARTMENT) ?? 0) + 1);
    const byDept = new Map<string, Workday[]>();
    for (const d of this.counted) {
      const dept = this.personById.get(d.userId)?.department ?? NO_DEPARTMENT;
      byDept.set(dept, [...(byDept.get(dept) ?? []), d]);
    }
    const merged = new Map<string, { minutes: number; workdays: number; people: number }>();
    for (const [dept, list] of byDept) {
      const size = sizes.get(dept) ?? 0;
      const key = size < MIN_GROUP_SIZE && byDept.size > 1 ? OTHER_DEPARTMENTS : dept;
      const cur = merged.get(key) ?? { minutes: 0, workdays: 0, people: 0 };
      merged.set(key, { minutes: cur.minutes + work(list), workdays: cur.workdays + list.length, people: cur.people + size });
    }
    const hoursByDepartment = [...merged.entries()]
      .map(([department, v]) => ({ department, hours: hoursOf(v.minutes), people: v.people, workdays: v.workdays, averageWorkdayMinutes: avgMinutes(v.minutes, v.workdays) }))
      .sort((a, b) => (a.department === OTHER_DEPARTMENTS ? 1 : b.department === OTHER_DEPARTMENTS ? -1 : a.department.localeCompare(b.department)));

    const starts = new Map<string, number>();
    for (const d of this.inDates) {
      const b = workdayStartBucket(input.minuteOfDay(d.firstStart));
      starts.set(b, (starts.get(b) ?? 0) + 1);
    }

    return {
      hoursByMonth: input.months.map((m) => {
        const list = ofMonth(m);
        const kept = list.filter(isCountedWorkday);
        const auto = list.filter((d) => d.autoClosed);
        const apart = list.filter(isReviewApart);
        return {
          month: m,
          hours: kept.length ? hoursOf(work(kept)) : null,
          autoClosedHours: auto.length ? hoursOf(work(auto)) : null,
          reviewHours: apart.length ? hoursOf(work(apart)) : null,
          partial: partial(m),
        };
      }),
      timeSplit: input.months.map((m) => {
        const list = ofMonth(m).filter(isCountedWorkday);
        if (!list.length) return { month: m, workOutsideMeetings: null, meetings: null, breaksAndCalls: null, partial: partial(m) };
        const meet = sum(list, (d) => d.meetingMinutes);
        return {
          month: m,
          workOutsideMeetings: hoursOf(Math.max(0, work(list) - meet)),
          meetings: hoursOf(meet),
          breaksAndCalls: hoursOf(sum(list, (d) => d.breakMinutes)),
          partial: partial(m),
        };
      }),
      hoursByDepartment,
      averageByWeekday: WEEKDAYS.map((weekday, i) => {
        const list = this.counted.filter((d) => weekdayIndex(d.date) === i);
        return { weekday, workdays: list.length, averageMinutes: avgMinutes(work(list), list.length) };
      }),
      endedByMonth: input.months.map((m) => {
        const list = ofMonth(m);
        const auto = list.filter((d) => d.autoClosed).length;
        const review = list.filter(isReviewApart).length;
        const openToday = list.filter((d) => isCountedWorkday(d) && d.open).length;
        return { month: m, endedByPerson: list.length - auto - review - openToday, autoClosed: auto, needsReview: review, stillOpenToday: openToday, partial: partial(m) };
      }),
      startTimes: [...WORKDAY_START_BUCKETS.map((b) => b.label), WORKDAY_START_LATER].map((bucket) => ({ bucket, workdays: starts.get(bucket) ?? 0 })),
    };
  }

  people(): WorkdayPersonRow[] {
    const review = this.needsReview();
    const withDays = new Set(this.inDates.map((d) => d.userId));
    return this.input.people
      // People who have left appear only for dates they have workdays in, or with a workday to review.
      .filter((p) => p.isActive || withDays.has(p.id) || review.some((r) => r.userId === p.id))
      .map((p) => {
        const days = this.inDates.filter((d) => d.userId === p.id);
        const kept = days.filter(isCountedWorkday);
        const has = days.length > 0;
        const hasKept = kept.length > 0;
        const auto = days.filter((d) => d.autoClosed).length;
        const row: WorkdayPersonRow = {
          userId: p.id,
          name: p.name,
          department: p.department,
          isTeamLead: p.isTeamLead,
          workdays: has ? days.length : null,
          hours: hasKept ? hoursOf(work(kept)) : null,
          averageWorkdayMinutes: avgMinutes(work(kept), kept.length),
          meetingHours: hasKept ? hoursOf(sum(kept, (d) => d.meetingMinutes)) : null,
          breakHours: hasKept ? hoursOf(sum(kept, (d) => d.breakMinutes)) : null,
          autoClosed: has ? auto : null,
          now: this.nowOf(p.id),
          reasons: [],
        };
        if (auto >= PERSON_AUTO_CLOSED_LEVEL) row.reasons.push(`${auto} auto-closed`);
        for (const r of review.filter((x) => x.userId === p.id)) {
          const reason = REASON[r.kind];
          if (!row.reasons.includes(reason)) row.reasons.push(reason);
        }
        return row;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The list's total row, for Everyone and for Needs attention: added up from the workdays of those people (same rules as the rows). */
  peopleTotals(rows: WorkdayPersonRow[]): { everyone: WorkdayPeopleTotals; needsAttention: WorkdayPeopleTotals } {
    const of = (list: WorkdayPersonRow[]): WorkdayPeopleTotals => {
      const ids = new Set(list.map((r) => r.userId));
      const days = this.inDates.filter((d) => ids.has(d.userId));
      const kept = days.filter(isCountedWorkday);
      const has = days.length > 0;
      const hasKept = kept.length > 0;
      return {
        people: list.length,
        workdays: has ? days.length : null,
        hours: hasKept ? hoursOf(work(kept)) : null,
        averageWorkdayMinutes: avgMinutes(work(kept), kept.length),
        meetingHours: hasKept ? hoursOf(sum(kept, (d) => d.meetingMinutes)) : null,
        breakHours: hasKept ? hoursOf(sum(kept, (d) => d.breakMinutes)) : null,
        autoClosed: has ? days.filter((d) => d.autoClosed).length : null,
      };
    };
    return { everyone: of(rows), needsAttention: of(rows.filter((r) => r.reasons.length > 0)) };
  }
}
