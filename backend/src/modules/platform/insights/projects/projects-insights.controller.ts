import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DashboardQueryDto } from '../insights.controller';
import { ProjectsInsightsService } from './projects-insights.service';

/**
 * Dashboard 05 (Accounts and Projects; switch key `projects`).
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `projects` switch is off, 403 for readers the switch does not cover.
 * Who is counted is decided on the server from the signed-in user; the
 * dashboard's Department and Person filters only narrow it.
 *
 *  - GET /insights/projects/dashboard: the Night Blue page (six KPIs, six charts).
 *  - GET /insights/projects: the older overview. No page calls it any more;
 *    kept (additive change only), with its tests.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ProjectsInsightsController {
  constructor(
    private readonly projects: ProjectsInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('projects/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    await this.availability.assertAvailable('projects', user);
    return this.projects.dashboard(user, query);
  }

  @Get('projects')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any) {
    await this.availability.assertAvailable('projects', user);
    return this.projects.overview(user);
  }
}
