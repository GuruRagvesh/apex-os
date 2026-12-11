/**
 * Builds Team -> Today the way Nest does, for the pg tests that construct the
 * services by hand. HrAttendanceService is the real one: Team reads its daily
 * register (its access gate and the monthly report are not used by that path).
 */
import type { PrismaService } from '../../src/prisma/prisma.service';
import type { TVAService } from '../../src/common/services/tva.service';
import type { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAttendanceService } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.service';
import type { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import type { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import type { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { TeamTodayService } from '../../src/modules/platform/work-analytics/team/team-today.service';

export function hrAttendanceOf(prisma: PrismaService, tva: TVAService, hierarchy: OperationalHierarchyScopeService, hrAccess: unknown = null): HrAttendanceService {
  return new HrAttendanceService(prisma, tva, hrAccess as any, new HrScopeService(hierarchy), hierarchy, null as any);
}

export function teamTodayOf(
  prisma: PrismaService,
  tva: TVAService,
  access: WorkAccessService,
  hierarchy: OperationalHierarchyScopeService,
  tickets: TicketsAnalyticsService,
  workday: WorkdayAnalyticsService,
): TeamTodayService {
  return new TeamTodayService(prisma, tva, access, hrAttendanceOf(prisma, tva, hierarchy), workday, tickets);
}
