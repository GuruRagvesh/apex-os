import { BadRequestException, Injectable } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, businessDateOf, dateOnly, daysBetween, reportingWeek } from '../insights-period';
import type { Audience, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import {
  LAST_DAY_LOOKBACK,
  MEETING,
  breakKey,
  breakLabel,
  isSystemClosed,
  nowStateOf,
  summarizeDay,
  type DaySummary,
  type SessionRow,
} from './workday.definitions';
import type { BreakTypeRow, ForgotRow, NowCounts, PersonDay, StartStopBucket, WeekDay, WorkdayData } from './workday-insights.types';

const SESSION_SELECT = {
  userId: true,
  date: true,
  status: true,
  startWorkAt: true,
  logoutAt: true,
  autoClosed: true,
  closureReason: true,
  totalWorkMinutes: true,
  totalBreakMinutes: true,
  createdAt: true,
  user: { select: { id: true, name: true, department: { select: { id: true, name: true } } } },
  breakLogs: {
    select: { breakType: true, source: true, startAt: true, endAt: true, durationMinutes: true, estimatedMinutes: true },
  },
} as const;

type Person = { id: string; name: string; department: DepartmentRef };
type Row = SessionRow & { userId: string; date: Date; user: { id: string; name: string; department: { id: string; name: string } | null } };
type DayEntry = { person: Person; sessions: Row[]; summary: DaySummary | null };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const avg = (values: number[]) => (values.length ? Math.round(values.reduce((n, v) => n + v, 0) / values.length) : null);

/**
 * Dashboard 03 (Workday). Read-only: plain Prisma reads of WorkSession and
 * its BreakLog rows. No workday service method is called (several of them
 * close or reconcile sessions while reading).
 *
 * Whose days: the scope helper's people (rowUserFilter on the session's
 * person). Team leads and managers see the people below them today; HR and
 * admins see every non-system person (narrowed by the admin's top-bar
 * department).
 */
@Injectable()
export class WorkdayInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  async overview(viewer: any, date?: string): Promise<InsightsEnvelope<WorkdayData>> {
    const scope = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const today = this.tva.companyToday();
    const day = date ? assertBusinessDate(date) : today;
    if (day > today) throw new BadRequestException('date cannot be in the future');
    const processing = await this.availability.processing();
    const audience: Audience = {
      kind: scope.audience,
      departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
      currentReportsOnly: scope.audience === 'TEAM',
    };
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Workday sessions are raw records, not processed attendance: data is always sent.
      data: await this.build(scope, day, today),
    };
  }

  private clock(at: Date): string {
    return formatInTimeZone(at, this.tva.companyTimezone(), 'HH:mm');
  }

  /**
   * The full day the "yesterday" parts use. For today: the latest earlier
   * day (up to a week back) on which anyone in view started work, so a
   * Monday shows Friday rather than an empty Sunday; yesterday when there is
   * none. For an earlier day: that day itself.
   */
  private async lastFullDay(scope: InsightsScope, date: string, today: string): Promise<string> {
    if (date !== today) return date;
    const row = await this.prisma.workSession.findFirst({
      where: {
        AND: [
          this.scopes.rowUserFilter(scope),
          { startWorkAt: { not: null } },
          { date: { lt: dateOnly(today), gte: dateOnly(addDays(today, -LAST_DAY_LOOKBACK)) } },
        ],
      },
      orderBy: { date: 'desc' },
      select: { date: true },
    });
    return row ? businessDateOf(row.date) : addDays(today, -1);
  }

  private async build(scope: InsightsScope, date: string, today: string): Promise<WorkdayData> {
    const isToday = date === today;
    const week = reportingWeek(this.tva, date);
    const day = await this.lastFullDay(scope, date, today);
    const from = day < week.from ? day : week.from;

    const rows = (await this.prisma.workSession.findMany({
      where: { AND: [this.scopes.rowUserFilter(scope), { date: { gte: dateOnly(from), lte: dateOnly(date) } }] },
      select: SESSION_SELECT,
    })) as unknown as Row[];

    // date -> person -> their sessions that day
    const byDay = new Map<string, Map<string, DayEntry>>();
    for (const r of rows) {
      const d = businessDateOf(r.date);
      let people = byDay.get(d);
      if (!people) byDay.set(d, (people = new Map()));
      let entry = people.get(r.userId);
      if (!entry) {
        entry = {
          person: { id: r.user.id, name: r.user.name, department: { id: r.user.department?.id ?? null, name: r.user.department?.name ?? null } },
          sessions: [],
          summary: null,
        };
        people.set(r.userId, entry);
      }
      entry.sessions.push(r);
    }
    for (const people of byDay.values()) for (const e of people.values()) e.summary = summarizeDay(e.sessions);
    const entriesOn = (d: string) => [...(byDay.get(d)?.values() ?? [])];
    const workedOn = (d: string) => entriesOn(d).filter((e): e is DayEntry & { summary: DaySummary } => e.summary != null);
    const weekDates = daysBetween(week.from, week.to);
    const weekSoFar = weekDates.filter((d) => d <= date);

    // ── Right now (today only) ────────────────────────────────────────────
    let now: NowCounts | null = null;
    if (isToday) {
      now = { working: 0, inMeeting: 0, onBreak: 0, away: 0, done: 0, started: 0 };
      const key = { WORKING: 'working', IN_MEETING: 'inMeeting', ON_BREAK: 'onBreak', AWAY: 'away', DONE: 'done' } as const;
      for (const e of entriesOn(today)) {
        const state = nowStateOf(e.sessions);
        if (!state) continue;
        now[key[state]] += 1;
        now.started += 1;
      }
    }

    // ── The last full day ─────────────────────────────────────────────────
    const dayWorked = workedOn(day);
    const measured = dayWorked.filter((e) => e.summary.measured);
    const people: PersonDay[] = dayWorked
      .map((e) => ({
        userId: e.person.id,
        name: e.person.name,
        department: e.person.department,
        started: this.clock(e.summary.started),
        stopped: e.summary.stopped ? this.clock(e.summary.stopped) : null,
        workedMinutes: e.summary.workedMinutes,
        breakMinutes: e.summary.breakMinutes,
        meetingMinutes: e.summary.meetingMinutes,
        note: e.summary.open ? ('OPEN' as const) : e.summary.closedBySystem ? ('CLOSED_BY_SYSTEM' as const) : null,
      }))
      .sort(byName);

    const startStop = this.startStop(
      dayWorked.map((e) => e.summary.started),
      measured.map((e) => e.summary.stopped).filter((d): d is Date => d != null),
    );

    // ── The week ──────────────────────────────────────────────────────────
    const weekDays: WeekDay[] = weekDates.map((d) => {
      if (d > date) return { date: d, people: null, workMinutes: null, meetingMinutes: null, breakMinutes: null, leftOut: 0 };
      const worked = workedOn(d);
      const counted = worked.filter((e) => e.summary.measured);
      return {
        date: d,
        people: counted.length,
        workMinutes: avg(counted.map((e) => Math.max(0, (e.summary.workedMinutes as number) - (e.summary.meetingMinutes as number)))),
        meetingMinutes: avg(counted.map((e) => e.summary.meetingMinutes as number)),
        breakMinutes: avg(counted.map((e) => e.summary.breakMinutes as number)),
        leftOut: worked.length - counted.length,
      };
    });

    const forgot: ForgotRow[] = weekSoFar
      .flatMap((d) =>
        workedOn(d)
          .filter((e) => e.summary.forgot)
          .map((e) => ({
            userId: e.person.id,
            name: e.person.name,
            department: e.person.department,
            date: d,
            closedAt: e.summary.forgotAt ? this.clock(e.summary.forgotAt) : null,
            how: e.summary.forgotReason === 'AUTO_CLOSE' ? ('DAY_END' as const) : e.summary.forgotReason === 'POLICY_AUTO_STOP' ? ('STOP_TIME' as const) : ('OTHER' as const),
          })),
      )
      .sort((a, b) => byName(a, b) || a.date.localeCompare(b.date));

    const meetingMinutesThisWeek = weekSoFar.reduce((n, d) => n + workedOn(d).reduce((m, e) => m + e.summary.finishedMeetingMinutes, 0), 0);

    return {
      date,
      today,
      isToday,
      day,
      week: { from: week.from, to: week.to },
      numbers: {
        workingNow: now ? now.working : null,
        onBreakNow: now ? now.onBreak : null,
        workedAverage: { minutes: avg(measured.map((e) => e.summary.workedMinutes as number)), people: measured.length, leftOut: dayWorked.length - measured.length },
        breakAverage: { minutes: avg(measured.map((e) => e.summary.breakMinutes as number)), people: measured.length },
        forgotThisWeek: forgot.length,
        meetingMinutesThisWeek,
      },
      now,
      startStop: { buckets: startStop, stopsLeftOut: dayWorked.length - measured.length },
      weekDays,
      breaks: this.breaks(weekSoFar.flatMap((d) => entriesOn(d).flatMap((e) => e.sessions))),
      people,
      forgot,
    };
  }

  /** Starts and stops per half hour, from the first to the last half hour used. */
  private startStop(starts: Date[], stops: Date[]): StartStopBucket[] {
    if (!starts.length && !stops.length) return [];
    const slot = (d: Date) => {
      const [h, m] = this.clock(d).split(':').map(Number);
      return h * 60 + (m < 30 ? 0 : 30);
    };
    const s1 = starts.map(slot);
    const s2 = stops.map(slot);
    const all = [...s1, ...s2];
    const out: StartStopBucket[] = [];
    for (let s = Math.min(...all); s <= Math.max(...all); s += 30) {
      out.push({
        from: `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`,
        started: s1.filter((x) => x === s).length,
        stopped: s2.filter((x) => x === s).length,
      });
    }
    return out;
  }

  /**
   * Planned against real minutes by kind of break, this week so far.
   * Planned = the length the person chose when starting the break
   * (BreakLog.estimatedMinutes); a break started without one is counted
   * aside (the app then uses a 60-minute alarm, which is not a plan). Real =
   * the stored minutes of a finished break. Breaks still running, or in a
   * session the system closed (cut at the system's time), are left out.
   */
  private breaks(sessions: Row[]): WorkdayData['breaks'] {
    const groups = new Map<string, BreakTypeRow>();
    let withoutPlan = 0;
    let leftOut = 0;
    for (const s of sessions) {
      const systemClosed = isSystemClosed(s);
      for (const b of s.breakLogs) {
        if (b.breakType === MEETING) continue;
        if (b.endAt == null || b.durationMinutes == null || systemClosed) {
          leftOut += 1;
          continue;
        }
        if (b.estimatedMinutes == null) {
          withoutPlan += 1;
          continue;
        }
        const key = breakKey(b.breakType);
        let g = groups.get(key);
        if (!g) groups.set(key, (g = { type: key, label: breakLabel(key), breaks: 0, plannedMinutes: 0, realMinutes: 0, ranOver: 0 }));
        g.breaks += 1;
        g.plannedMinutes += b.estimatedMinutes;
        g.realMinutes += b.durationMinutes;
        if (b.durationMinutes > b.estimatedMinutes) g.ranOver += 1;
      }
    }
    return { rows: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)), withoutPlan, leftOut };
  }
}
