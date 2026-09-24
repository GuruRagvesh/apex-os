import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import {
  CompanyAttendanceAnalyticsService,
  type AnalyticsFilters,
} from './company-attendance-analytics.service';

/**
 * Company Attendance Analytics.
 *
 * ONE READ. Summary, time metrics, data quality, trend, department breakdown
 * and the employee table all come back together, rather than the screen
 * issuing eight requests whose answers could be computed over different
 * populations and then displayed side by side.
 *
 * Authorization is entirely the service's: it resolves the SAME scope the
 * attendance console uses before reading a single row, so a manager receives
 * their team's figures and an employee receives a refusal. Nothing about who
 * may look is decided here, and nothing is inferred from the route.
 */
@Controller('attendance/analytics')
@UseGuards(JwtAuthGuard)
export class CompanyAttendanceAnalyticsController {
  constructor(private readonly analytics: CompanyAttendanceAnalyticsService) {}

  @Get('company')
  async company(
    @CurrentUser() user: any,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('employeeId') employeeId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('managerId') managerId?: string,
    @Query('employmentCategory') employmentCategory?: string,
    @Query('shiftId') shiftId?: string,
    @Query('status') status?: string,
    @Query('late') late?: string,
    @Query('shortfall') shortfall?: string,
    @Query('missingPunch') missingPunch?: string,
    @Query('needsReview') needsReview?: string,
    @Query('granularity') granularity?: string,
  ) {
    const filters: AnalyticsFilters = {
      from, to, employeeId, departmentId, managerId, employmentCategory, shiftId, status,
      // Only the string 'true' turns a flag on. An absent parameter and the
      // string 'false' both mean off, where a bare Boolean() would make
      // 'false' mean on and silently filter the whole page.
      late: late === 'true',
      shortfall: shortfall === 'true',
      missingPunch: missingPunch === 'true',
      needsReview: needsReview === 'true',
      granularity:
        granularity === 'week' || granularity === 'month' || granularity === 'day'
          ? granularity
          : undefined,
    };
    return this.analytics.company(user, filters);
  }
}
