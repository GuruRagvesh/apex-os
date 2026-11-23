import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DashboardQueryDto, DateQuery } from '../insights.controller';
import { WorkdayInsightsService } from './workday-insights.service';

/**
 * Dashboard 03 (Workday): GET /api/insights/workday?date=yyyy-MM-dd (older
 * page, kept: its unit and integration tests still use it) and
 * GET /api/insights/workday/dashboard (Night Blue).
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `workday` switch is off, 403 for employees.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class WorkdayInsightsController {
  constructor(
    private readonly workday: WorkdayInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('workday')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any, @Query() query: DateQuery) {
    await this.availability.assertAvailable('workday', user);
    return this.workday.overview(user, query.date);
  }

  /** Dashboard 03 in the Night Blue layout: six KPIs, six charts, flags and filter choices. `view` is ignored here. */
  @Get('workday/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    await this.availability.assertAvailable('workday', user);
    const { period, date, month, fy, departmentId, personId } = query;
    return this.workday.dashboard(user, { period, date, month, fy, departmentId, personId });
  }
}
