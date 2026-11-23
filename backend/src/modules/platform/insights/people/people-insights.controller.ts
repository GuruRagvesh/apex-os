import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DashboardQueryDto, DateQuery } from '../insights.controller';
import { PeopleInsightsService } from './people-insights.service';

/**
 * Dashboard 06 (People): GET /api/insights/people?date=yyyy-MM-dd (the older
 * overview, no longer used by the page) and GET /api/insights/people/dashboard
 * (the Night Blue layout: period, departmentId, personId).
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `people` switch is off, 403 for anyone but HR and admins.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class PeopleInsightsController {
  constructor(
    private readonly people: PeopleInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('people')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any, @Query() query: DateQuery) {
    await this.availability.assertAvailable('people', user);
    return this.people.overview(user, query.date);
  }

  /** Night Blue: six KPIs and six charts for a period; the filters only narrow. */
  @Get('people/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    await this.availability.assertAvailable('people', user);
    return this.people.dashboard(user, query);
  }
}
