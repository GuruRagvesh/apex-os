import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAccessService } from '../insights-access.service';
import { DashboardQueryDto } from '../insights.controller';
import { PeopleInsightsService } from './people-insights.service';

/**
 * Dashboard 06 (People): GET /api/insights/people/dashboard (the Night Blue
 * layout: period, departmentId, personId).
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, always on, 403 for anyone but HR and admins.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class PeopleInsightsController {
  constructor(
    private readonly people: PeopleInsightsService,
    private readonly access: InsightsAccessService,
  ) {}

  /** Night Blue: six KPIs and six charts for a period; the filters only narrow. */
  @Get('people/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    this.access.assertMayRead('people', user);
    return this.people.dashboard(user, query);
  }
}
