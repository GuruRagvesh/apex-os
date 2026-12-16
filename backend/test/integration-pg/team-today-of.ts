/**
 * Builds Team -> Today the way Nest does, for the pg tests that construct the
 * services by hand. HrAttendanceService and its access gate are the real ones:
 * Team reads the daily register through its public daily() (the monthly report
 * is not used by that path).
 */
import type { PrismaService } from '../../src/prisma/prisma.service';
import type { TVAService } from '../../src/common/services/tva.service';
import type { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { HrAttendanceService } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.service';
import type { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import type { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import type { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { TeamTodayService } from '../../src/modules/platform/work-analytics/team/team-today.service';

export function hrAttendanceOf(prisma: PrismaService, tva: TVAService, hierarchy: OperationalHierarchyScopeService): HrAttendanceService {
  const scope = new HrScopeService(hierarchy);
  return new HrAttendanceService(prisma, tva, new HrAccessService(new FeatureFlagsService(prisma), scope, prisma), scope, hierarchy, null as any);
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
