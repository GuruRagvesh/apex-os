import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';
import { BusinessCalendarService } from '../attendance/calendar/business-calendar.service';
import { ProductivityTimelineService } from './productivity-timeline.service';

/**
 * Productivity Timeline (Home, v2). One person, the picked month plus the two months
 * before it (for their "usual" day and the month-on-month comparison).
 *
 * Rules (agreed with the owner, checked against the DB on 2026-12-04):
 * - Minutes are company-day minutes (0–1440). Pieces crossing midnight are split.
 * - Timer time outside every login session is flagged 'out' and never counted.
 * - Idle time at the end of a session the system closed (the person didn't log out)
 *   is 'auto' ("Not logged out"), not untracked.
 * - Totals count overlapping timers once; the client does the union.
 * - A completed ticket belongs to its assignee on the completion day.
 */
type Seg = [number, number, string, string, string, string];
type Ev = [number, string, string, string];
type Ses = [number, number, 0 | 1, string];
type Day = { seg: Seg[]; ev: Ev[]; ses: Ses[]; s1?: number; s2?: number; auto?: string; st?: string; pin?: number; pout?: number; tb?: number };

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function daysIn(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function addDays(date: string, amount: number): string {
  const d = new Date(`${date}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
}
/** [a, b] minus the union of cuts (all in ms). */
export function subtractMs(base: [number, number], cuts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let cur = base[0];
  for (const [a, b] of cuts.filter(([a, b]) => b > base[0] && a < base[1]).sort((x, y) => x[0] - y[0])) {
    if (a > cur) out.push([cur, Math.min(a, base[1])]);
    cur = Math.max(cur, b);
  }
  if (cur < base[1]) out.push([cur, base[1]]);
  return out;
}
export function intersectMs(base: [number, number], ivs: [number, number][]): [number, number][] {
  return ivs.map(([a, b]) => [Math.max(a, base[0]), Math.min(b, base[1])] as [number, number]).filter(([a, b]) => b > a);
}
/** Total length of the union of intervals (overlaps counted once). */
export function unionMs(ivs: [number, number][]): number {
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [a, b] of [...ivs].sort((x, y) => x[0] - y[0])) {
    if (!cur || a > cur[1]) { if (cur) total += cur[1] - cur[0]; cur = [a, b]; } else cur[1] = Math.max(cur[1], b);
  }
  return cur ? total + cur[1] - cur[0] : total;
}

@Injectable()
export class ProductivityTimelineV2Service {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly businessCalendar: BusinessCalendarService,
    private readonly v1: ProductivityTimelineService,
  ) {}

  async get(requesterId: string, userId: string, month: string, viewDepartmentId: string | null = null) {
    if (!MONTH_RE.test(month ?? '')) throw new BadRequestException('month must be YYYY-MM');
    const scope = await this.v1.requesterScope(requesterId, viewDepartmentId);
    if (!scope.ids.includes(userId)) throw new ForbiddenException('This person is outside your productivity timeline scope');
    return this.build(userId, month);
  }

  /**
   * The timeline data for one person and month, with NO access check. Callers must check access first: get() uses the Apex
   * hierarchy; the Sales CRM dashboard (21 Dec 2026) uses the Sales CRM record scope.
   */
  async build(userId: string, month: string) {
    if (!MONTH_RE.test(month ?? '')) throw new BadRequestException('month must be YYYY-MM');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { role: true, department: true } });
    if (!user) throw new NotFoundException('User not found');

    const months = [shiftMonth(month, -2), shiftMonth(month, -1), month];
    const firstDate = `${months[0]}-01`;
    const endDate = addDays(`${month}-${String(daysIn(month)).padStart(2, '0')}`, 1);
    const from = this.tva.companyInstantAt(firstDate, '00:00') as Date;
    const to = this.tva.companyInstantAt(endDate, '00:00') as Date;
    const now = this.tva.now();
    const lastEnd = now < to ? now : to;
    const dayStartCache = new Map<string, number>();
    const dayStart = (date: string) => {
      let v = dayStartCache.get(date);
      if (v == null) { v = (this.tva.companyInstantAt(date, '00:00') as Date).getTime(); dayStartCache.set(date, v); }
      return v;
    };
    const dateOf = (ms: number) => this.tva.companyBusinessDate(new Date(ms));
    const minOf = (ms: number, date: string) => Math.round((ms - dayStart(date)) / 6000) / 10;
    const splitByDay = (a: number, b: number, cb: (date: string, x: number, y: number) => void) => {
      let s = a;
      while (s < b) {
        const date = dateOf(s);
        const next = dayStart(addDays(date, 1));
        const e = Math.min(b, next);
        cb(date, minOf(s, date), Math.min(1440, minOf(e, date)));
        s = e;
      }
    };
    const dayBefore = new Date(from.getTime() - 86_400_000);

    const [logs, breaks, sessions, attendance, profile] = await Promise.all([
      this.prisma.ticketTimeLog.findMany({
        where: { userId, startedAt: { lt: to }, OR: [{ endedAt: null }, { endedAt: { gt: from } }] },
        orderBy: { startedAt: 'asc' },
      }),
      this.prisma.breakLog.findMany({
        where: { userId, startAt: { lt: to, gte: dayBefore } },
        include: { meeting: { select: { topic: true } } },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.workSession.findMany({
        where: { userId, OR: [{ startWorkAt: { lt: to, gte: dayBefore } }, { startWorkAt: null, loginAt: { lt: to, gte: dayBefore } }] },
        orderBy: { loginAt: 'asc' },
      }),
      this.prisma.dailyAttendance.findMany({
        where: { userId, date: { gte: new Date(`${firstDate}T00:00:00.000Z`), lt: new Date(`${endDate}T00:00:00.000Z`) } },
      }),
      this.prisma.employeeAttendanceProfile.findFirst({
        where: { userId, effectiveFrom: { lt: to }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: from } }] },
        orderBy: { effectiveFrom: 'desc' },
        select: { assignedHolidayCalendarId: true, assignedWeeklyOffPolicyId: true },
      }),
    ]);

    // Days off, from the person's own holiday calendar and weekly-off policy.
    const off: Record<string, { k: 'hol' | 'wo'; t: string }> = {};
    for (const m of months) {
      const [y, mm] = m.split('-').map(Number);
      const cal = await this.businessCalendar.classifyMonth(y, mm, {
        holidayCalendarId: profile?.assignedHolidayCalendarId ?? null,
        weeklyOffPolicyId: profile?.assignedWeeklyOffPolicyId ?? null,
      });
      for (const d of cal.days) {
        if (d.reason === 'HOLIDAY') off[d.businessDate] = { k: 'hol', t: d.holidayName ?? 'Holiday' };
        else if (d.reason === 'COMPANY_CLOSURE') off[d.businessDate] = { k: 'hol', t: d.holidayName ?? 'Company closed' };
        else if (['SUNDAY', 'SECOND_SATURDAY', 'FOURTH_SATURDAY'].includes(d.reason)) off[d.businessDate] = { k: 'wo', t: 'Weekly off' };
      }
    }

    // Tickets: everything they ran a timer on, plus their own tickets open in the range.
    const loggedIds = [...new Set(logs.map((l) => l.ticketId))];
    const own = await this.prisma.ticket.findMany({
      where: { OR: [
        { id: { in: loggedIds } },
        { assignedToId: userId, createdAt: { lt: to }, OR: [{ actualCompletedAt: null }, { actualCompletedAt: { gt: from } }] },
      ] },
      include: {
        taskType: { select: { name: true } },
        project: { select: { name: true } },
        history: { where: { field: 'status' }, orderBy: { changedAt: 'asc' } },
        assignedTo: { select: { name: true } },
      },
    });
    // A ticket's size uses all of this person's own assignee timer time on it, not just this range.
    const ownLogs = await this.prisma.ticketTimeLog.findMany({
      where: { ticketId: { in: own.map((t) => t.id) }, userId, ownerType: 'ASSIGNEE', endedAt: { not: null } },
      select: { ticketId: true, startedAt: true, endedAt: true },
    });
    const byTicket = new Map<string, [number, number][]>();
    for (const l of ownLogs) {
      const list = byTicket.get(l.ticketId) ?? [];
      list.push([l.startedAt.getTime(), l.endedAt!.getTime()]);
      byTicket.set(l.ticketId, list);
    }
    const tickets: Record<string, unknown> = {};
    for (const t of own) {
      const doneAt = t.actualCompletedAt;
      tickets[t.id] = {
        k: t.ticketId, t: t.title, ty: t.taskType?.name ?? '', pr: t.project?.name ?? '',
        mine: t.assignedToId === userId, who: t.assignedTo?.name ?? '',
        est: t.estimatedMinutes ?? null,
        wm: Math.round(unionMs(byTicket.get(t.id) ?? []) / 6000) / 10,
        done: t.assignedToId === userId && ['DONE', 'CLOSED'].includes(t.status) && doneAt ? dateOf(doneAt.getTime()) : null,
        status: t.status,
      };
    }

    const days: Record<string, Day> = {};
    const day = (date: string) => (days[date] ||= { seg: [], ev: [], ses: [] });

    // Login sessions. One the person didn't end was closed by the system (autoClosed).
    const ses = sessions.map((s) => {
      const a = s.startWorkAt ?? s.loginAt;
      const b = s.logoutAt ?? s.autoClosedAt ?? (s.startWorkAt || s.loginAt ? lastEnd : null);
      return a && b && b > a ? { a: a.getTime(), b: b.getTime(), auto: !!s.autoClosed, why: s.closureReason ?? '' } : null;
    }).filter((s): s is { a: number; b: number; auto: boolean; why: string } => !!s);
    const sesIv = ses.map((s) => [s.a, s.b] as [number, number]);
    for (const s of ses) splitByDay(s.a, s.b, (date, a, b) => { if (b > a) day(date).ses.push([a, b, s.auto ? 1 : 0, s.why]); });

    // Rework = assignee work after the reviewer sent the ticket back.
    const sentBack = new Map<string, number[]>();
    for (const t of own) sentBack.set(t.id, t.history.filter((h) => h.oldValue === 'REVIEW' && h.newValue === 'IN_PROGRESS').map((h) => h.changedAt.getTime()));
    const recorded: [number, number][] = [];
    for (const l of logs) {
      const end = (l.endedAt ?? lastEnd).getTime();
      const start = l.startedAt.getTime();
      if (end <= start) continue;
      const kind = l.ownerType === 'REVIEWER' ? 'review' : (sentBack.get(l.ticketId) ?? []).some((x) => x <= start) ? 'rework' : 'work';
      recorded.push([start, end]);
      const why = l.endedAt ? (l.pauseReason ?? '') : 'OPEN';
      for (const [a, b] of intersectMs([start, end], sesIv)) splitByDay(a, b, (date, x, y) => { if (y > x) day(date).seg.push([x, y, kind, l.ticketId, why, '']); });
      for (const [a, b] of subtractMs([start, end], sesIv)) splitByDay(a, b, (date, x, y) => { if (y > x) day(date).seg.push([x, y, kind, l.ticketId, why, 'out']); });
    }
    const brkIv: [number, number][] = [];
    for (const b of breaks) {
      const end = (b.endAt ?? lastEnd).getTime();
      const start = b.startAt.getTime();
      if (end <= start) continue;
      recorded.push([start, end]);
      brkIv.push([start, end]);
      const meet = b.breakType === 'MEETING';
      const label = meet ? (b.meeting?.topic ?? 'Meeting') : b.breakType.replaceAll('_', ' ').toLowerCase();
      splitByDay(start, end, (date, x, y) => { if (y > x) day(date).seg.push([x, y, meet ? 'meet' : 'brk', label, b.endAt ? '' : 'OPEN', '']); });
    }
    // Timer minutes that kept running during a break.
    for (const l of logs) {
      for (const [a, b] of intersectMs([l.startedAt.getTime(), (l.endedAt ?? lastEnd).getTime()], brkIv)) {
        splitByDay(a, b, (date, x, y) => { const d = day(date); d.tb = Math.round(((d.tb ?? 0) + (y - x)) * 10) / 10; });
      }
    }
    // Untracked = logged in, nothing running. The idle tail of a system-closed session is 'auto'.
    for (const s of ses) {
      const gaps = subtractMs([s.a, s.b], recorded);
      gaps.forEach(([a, b], i) => {
        if (b - a < 60_000) return;
        const tail = s.auto && i === gaps.length - 1 && Math.abs(b - s.b) < 1000;
        splitByDay(a, b, (date, x, y) => { if (y > x) day(date).seg.push([x, y, tail ? 'auto' : 'untr', '', s.why, '']); });
      });
      const sd = dateOf(s.a);
      const d = day(sd);
      d.s1 = Math.min(d.s1 ?? 1e9, minOf(s.a, sd));
      d.s2 = Math.max(d.s2 ?? 0, Math.min(1440, minOf(s.b, sd)));
      if (s.auto) d.auto = s.why || 'AUTO';
    }
    for (const a of attendance) {
      const date = a.date.toISOString().slice(0, 10);
      if (!days[date] && a.status === 'LWP') continue;
      const d = day(date);
      d.st = a.status;
      if (a.punchInAt) d.pin = minOf(a.punchInAt.getTime(), date);
      if (a.punchOutAt) d.pout = Math.min(1440, minOf(a.punchOutAt.getTime(), date));
    }
    // Events on their own tickets. approved: 'self' when they approved their own ticket.
    for (const t of own) {
      if (t.assignedToId !== userId) continue;
      const add = (when: Date, type: string, extra = '') => {
        if (when >= from && when < to) { const date = dateOf(when.getTime()); day(date).ev.push([minOf(when.getTime(), date), type, t.id, extra]); }
      };
      for (const h of t.history) {
        if (h.newValue === 'REVIEW') add(h.changedAt, 'sent');
        if (h.oldValue === 'REVIEW' && (h.newValue === 'DONE' || h.newValue === 'CLOSED')) add(h.changedAt, 'approved', h.changedById === userId ? 'self' : 'other');
        if (h.oldValue === 'REVIEW' && h.newValue === 'IN_PROGRESS') add(h.changedAt, 'back');
      }
      const execDue = t.executionDueAt ?? t.dueDate;
      const execEnd = t.submittedAt ?? t.actualCompletedAt;
      if (execDue && (!execEnd || execEnd > execDue)) add(execDue, 'overWork', t.createdById === userId ? 'selfset' : '');
      const revEnd = t.actualCompletedAt ?? t.resolvedAt ?? t.closedAt;
      if (t.reviewDueAt && t.submittedAt && (!revEnd || revEnd > t.reviewDueAt)) add(t.reviewDueAt, 'overReview');
    }
    for (const d of Object.values(days)) {
      d.seg.sort((a, b) => a[0] - b[0]);
      d.ev.sort((a, b) => a[0] - b[0]);
      d.ses.sort((a, b) => a[0] - b[0]);
    }
    // Keep only the three months asked for (sessions from the day before can spill into day 1).
    for (const date of Object.keys(days)) if (date < firstDate || date >= endDate) delete days[date];

    return {
      person: { id: user.id, name: user.name.trim(), dept: user.department?.name ?? '', role: user.role.name },
      months,
      today: this.tva.companyBusinessDate(),
      nowMinute: minOf(now.getTime(), this.tva.companyBusinessDate()),
      off,
      office: [570, 1110] as [number, number],
      tickets,
      days,
    };
  }
}
