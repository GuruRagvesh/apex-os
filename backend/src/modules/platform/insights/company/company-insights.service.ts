import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { readerKinds } from '../insights-dashboards';
import { addDays } from '../insights-period';
import { AttendanceInsightsService } from '../attendance/attendance-insights.service';
import { LeaveInsightsService } from '../leave/leave-insights.service';
import { TicketsInsightsService } from '../tickets/tickets-insights.service';
import { ProjectsInsightsService } from '../projects/projects-insights.service';
import { PeopleInsightsService } from '../people/people-insights.service';
import { DataHealthInsightsService } from '../data-health/data-health-insights.service';
import type { InsightsEnvelope } from '../attendance/attendance-insights.types';
import type { CompanyData } from './company-insights.types';
import {
  NOT_OFFICIAL_NOTE,
  SOURCE_SWITCH,
  departmentRows,
  leaveShare,
  sourceNote,
  ticketWeeks,
  type SourceKey,
  type SourceState,
} from './company.definitions';

type Settled<T> = { state: SourceState; envelope: InsightsEnvelope<T> | null };

/**
 * Dashboard 09 (Company today). Read-only, and counts nothing itself.
 *
 * Every number is the answer another insights dashboard's own service gives
 * for the same viewer (an admin: the whole company, or the top-bar
 * department). Those services are called directly, never through their
 * controllers. Each one is already read-only (insights-no-writes.spec.ts).
 *
 * Each source still respects its own dashboard's switch (SOURCE_SWITCH): when
 * that switch is off the source's service is not called at all, so none of
 * its data enters the response; its numbers and visual parts are null and
 * `sourceNotes` says "Not switched on yet". The page itself needs the
 * `company` switch (checked in the controller).
 *
 * One failed source never blanks the page: it is caught, logged, and only its
 * numbers become null. Person rows that sources return (names, ids) are added
 * up by department here and never leave this service.
 */
@Injectable()
export class CompanyInsightsService {
  private readonly logger = new Logger(CompanyInsightsService.name);

  constructor(
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly attendance: AttendanceInsightsService,
    private readonly leave: LeaveInsightsService,
    private readonly tickets: TicketsInsightsService,
    private readonly projects: ProjectsInsightsService,
    private readonly people: PeopleInsightsService,
    private readonly dataHealth: DataHealthInsightsService,
  ) {}

  async overview(viewer: any): Promise<InsightsEnvelope<CompanyData>> {
    const scope = await this.scopes.resolve(viewer);
    // Admins only (readers: ADMIN). HR is a company reader but not an admin.
    if (scope.audience !== 'COMPANY' || !readerKinds(viewer).includes('ADMIN')) {
      throw new ForbiddenException('This page is for admins.');
    }
    const [processing, switches] = await Promise.all([this.availability.processing(), this.availability.switches()]);
    const settle = <T>(key: SourceKey, call: () => Promise<InsightsEnvelope<T>>): Promise<Settled<T>> =>
      switches[SOURCE_SWITCH[key]] ? this.settle(key, call) : Promise.resolve<Settled<T>>({ state: 'SWITCHED_OFF', envelope: null });

    const [today, month, leave, tickets, projects, people, health] = await Promise.all([
      settle('attendance', () => this.attendance.today(viewer)),
      settle('attendanceMonth', () => this.attendance.month(viewer)),
      settle('leave', () => this.leave.overview(viewer)),
      settle('tickets', () => this.tickets.overview(viewer)),
      settle('projects', () => this.projects.overview(viewer)),
      settle('people', () => this.people.overview(viewer)),
      settle('dataHealth', () => this.dataHealth.overview(viewer)),
    ]);

    const t = today.envelope?.data ?? null;
    const m = month.envelope?.data ?? null;
    const l = leave.envelope?.data ?? null;
    const k = tickets.envelope?.data ?? null;
    const p = projects.envelope?.data ?? null;
    const h = health.envelope?.data ?? null;
    const pe = people.envelope?.data ?? null;

    const sources: Record<SourceKey, SourceState> = {
      attendance: today.state,
      attendanceMonth: month.state,
      leave: leave.state,
      tickets: tickets.state,
      projects: projects.state,
      people: people.state,
      dataHealth: health.state,
    };

    const generated = [today, month, leave, tickets, projects, people, health]
      .map((s) => s.envelope?.generatedAt)
      .filter((v): v is string => typeof v === 'string')
      .sort();

    // Leave: today's column in "who is off this week" (Monday to Sunday).
    const leaveIndex = l ? this.dayIndex(l.week.from, l.date) : -1;
    const leaveRows = l && leaveIndex >= 0
      ? l.whoIsOff.people.map((row) => ({ department: row.department, today: leaveShare(row.days[leaveIndex]) }))
      : null;

    const anyDepartmentSource = !!(t || leaveRows || k?.overdue || h);

    const data: CompanyData = {
      today: this.tva.companyToday(),
      asOf: generated.length ? generated[generated.length - 1] : null,
      sources,
      sourceNotes: Object.fromEntries(Object.entries(sources).map(([key, state]) => [key, sourceNote(state)])) as Record<SourceKey, string | null>,
      numbers: {
        inToday: t ? { value: t.numbers.in.value, of: t.numbers.in.of } : { value: null, of: null },
        onLeaveToday: l ? l.numbers.onLeaveToday : null,
        ticketsOverdue: k ? k.numbers.overdue : null,
        projectsBehind: p ? p.numbers.behind : null,
        joinedThisMonth: pe ? pe.numbers.joinedThisMonth : null,
        leftThisMonth: pe ? pe.numbers.leftThisMonth : null,
        waitingForDecision: h ? h.numbers.requestsWaiting : null,
      },
      attendanceNote: today.state === 'PROCESSING_OFF' ? NOT_OFFICIAL_NOTE : null,
      todayStates: t?.whereNow ? { ...t.whereNow } : null,
      usualDay: m && m.numbers.usualDay.value != null && m.numbers.usualDay.of != null
        ? { value: m.numbers.usualDay.value, of: m.numbers.usualDay.of }
        : null,
      departments: anyDepartmentSource
        ? departmentRows({
            attendance: t ? t.departments.map((d) => ({ id: d.id, name: d.name, in: d.in, expected: d.expected })) : null,
            leave: leaveRows,
            overdue: k?.overdue ? k.overdue.map((row) => ({ department: row.department })) : null,
            missing: h ? h.people.map((row) => ({ department: row.department })) : null,
          })
        : null,
      waiting: h ? { buckets: { ...h.waiting.buckets }, undated: h.waiting.undated } : null,
      ticketWeeks: k ? ticketWeeks(k.flow, k.date) : null,
      projects: p
        ? {
            running: p.numbers.running,
            onTrack: p.numbers.onTrack,
            behind: p.numbers.behind,
            onHold: p.notRunning.onHold,
            notStartedYet: p.notRunning.notStartedYet,
          }
        : null,
      trust: h ? { peopleMissing: h.numbers.peopleMissing, daysToCheck: h.numbers.daysToCheck, daysToCheckNote: h.daysToCheckNote } : null,
    };

    return {
      processing,
      audience: { kind: 'COMPANY', departmentId: scope.departmentId, currentReportsOnly: false },
      generatedAt: this.tva.now().toISOString(),
      data,
    };
  }

  /** Calls one source; a failure is logged and becomes FAILED, never an error for the page. */
  private async settle<T>(key: SourceKey, call: () => Promise<InsightsEnvelope<T>>): Promise<Settled<T>> {
    try {
      const envelope = await call();
      if (envelope.data == null) return { state: envelope.processing?.official === false ? 'PROCESSING_OFF' : 'FAILED', envelope };
      return { state: 'OK', envelope };
    } catch (error) {
      this.logger.warn(`Company today: source "${key}" could not be read: ${(error as Error)?.message ?? error}`);
      return { state: 'FAILED', envelope: null };
    }
  }

  /** Days from `from` to `date` (0 to 6), or -1 when `date` is not in that week. */
  private dayIndex(from: string, date: string): number {
    for (let i = 0; i < 7; i += 1) if (addDays(from, i) === date) return i;
    return -1;
  }
}
