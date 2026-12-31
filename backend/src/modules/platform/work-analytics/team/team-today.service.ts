import { Injectable, NotFoundException } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { addDays, businessDateOf, dateOnly } from '../../insights/insights-period';
import { HrAttendanceService } from '../../hr-analytics/attendance/hr-attendance.service';
import type { DailyRegisterData } from '../../hr-analytics/attendance/hr-attendance.types';
import { WorkAccessService, type WorkScope } from '../work-access.service';
import { TicketsAnalyticsService } from '../tickets/tickets-analytics.service';
import type { TicketsAttentionData, TicketsPeopleData } from '../tickets/tickets-analytics.types';
import { WorkdayAnalyticsService } from '../workday/workday-analytics.service';
import type { WorkdayPeopleData } from '../workday/workday-analytics.types';
import { buildTeamToday, type TeamMember } from './team-today.build';
import type { TeamTodayData } from './team-today.types';
import { employedFrom } from '../../../../common/utils/employed-from';

const TEAM_LEAD_ROLE = 'TEAM_LEAD';

/**
 * Analytics -> Team -> Today. Reads only, and counts nothing itself:
 *
 *  - attendance: HR Management -> Attendance's daily register for today
 *    (HrAttendanceService.daily, the public method behind GET /hr-analytics/attendance/daily,
 *    for the same viewer: its scope is resolved the same way as Team's). While the
 *    HR Attendance switch is off it answers 404, and Team shows attendance as off;
 *  - workday state: Workday (WorkdayAnalyticsService, Workday by person, this month);
 *  - tickets and reviews: Tickets (TicketsAnalyticsService, Work by person and
 *    Needs attention, this month: the "now" numbers do not depend on the dates).
 *
 * All three are asked for the same scope (WorkAccessService: Testing
 * department and system accounts never counted). Team adds the people list
 * (still here today), each attention ticket's owner, and each person's next
 * approved leave dates (no reason, no type).
 */
@Injectable()
export class TeamTodayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: WorkAccessService,
    private readonly attendance: HrAttendanceService,
    private readonly workday: WorkdayAnalyticsService,
    private readonly tickets: TicketsAnalyticsService,
  ) {}

  async today(scope: WorkScope, viewer: unknown): Promise<TeamTodayData> {
    const date = this.tva.companyToday();
    const month = date.slice(0, 7);
    const dates = { from: month, to: month };
    const [members, reg, wd, tkPeople, tkAttention] = await Promise.all([
      this.members(scope, date),
      this.register(viewer),
      this.workday.view(scope, 'people', dates),
      this.tickets.view(scope, 'people', dates),
      this.tickets.view(scope, 'attention', dates),
    ]);
    const attention = (tkAttention.data as TicketsAttentionData).rows;
    const ticketIds = attention.filter((a) => (a.kind === 'overdue' || a.kind === 'review') && a.ticket).map((a) => a.ticket!.id);
    const [owners, nextLeave] = await Promise.all([
      ticketIds.length
        ? this.prisma.ticket.findMany({ where: { id: { in: ticketIds } }, select: { id: true, assignedToId: true } })
        : Promise.resolve([] as Array<{ id: string; assignedToId: string | null }>),
      this.nextLeave(members.map((m) => m.id), date),
    ]);
    const wdData = wd.data as WorkdayPeopleData;
    return buildTeamToday({
      date,
      members,
      register: reg,
      workday: { kpis: wdData.kpis, rows: wdData.rows },
      tickets: { kpis: (tkAttention.data as TicketsAttentionData).kpis, rows: (tkPeople.data as TicketsPeopleData).rows, attention },
      ticketOwner: new Map(owners.map((o) => [o.id, o.assignedToId])),
      nextLeave,
    });
  }

  /** HR Attendance's register for this viewer, or null while its switch is off. */
  private async register(viewer: unknown): Promise<DailyRegisterData | null> {
    try {
      return await this.attendance.daily(viewer, {});
    } catch (e) {
      if (e instanceof NotFoundException) return null;
      throw e;
    }
  }

  /** The team today: the scope's people still with the company, joined, last day not passed (the register's own rule). */
  private async members(scope: WorkScope, date: string): Promise<TeamMember[]> {
    const rows = await this.prisma.user.findMany({
      where: { AND: [this.access.userWhere(scope), { isActive: true }] },
      select: { id: true, name: true, joiningDate: true, internshipStartedOn: true, lastWorkingDate: true, department: { select: { name: true } }, role: { select: { name: true } } },
    });
    return rows
      .filter((p) => (!p.lastWorkingDate || businessDateOf(p.lastWorkingDate) >= date) && (!p.joiningDate || businessDateOf(employedFrom(p)!) <= date))
      .map((p) => ({ id: p.id, name: p.name, department: p.department?.name ?? null, isTeamLead: p.role?.name === TEAM_LEAD_ROLE }));
  }

  /** Each person's next approved leave that has not ended (dates only). */
  private async nextLeave(ids: string[], date: string): Promise<Map<string, { from: string; to: string }>> {
    const out = new Map<string, { from: string; to: string }>();
    if (!ids.length) return out;
    const rows = await this.prisma.leaveRequest.findMany({
      where: { userId: { in: ids }, status: 'APPROVED', endDate: { gte: dateOnly(addDays(date, -1)) } },
      orderBy: { startDate: 'asc' },
      select: { userId: true, startDate: true, endDate: true },
    });
    // Leave dates are read in the company time zone, as HR Management -> Attendance reads them.
    const dateOf = (at: Date) => formatInTimeZone(at, this.tva.companyTimezone(), 'yyyy-MM-dd');
    for (const r of rows) {
      const to = dateOf(r.endDate);
      if (to < date || out.has(r.userId)) continue;
      out.set(r.userId, { from: dateOf(r.startDate), to });
    }
    return out;
  }
}
