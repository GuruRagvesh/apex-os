import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAccessService } from '../insights-access.service';
import { DashboardQueryDto } from '../insights.controller';
import { ProjectsInsightsService } from './projects-insights.service';

/**
 * Dashboard 05 (Accounts and Projects; dashboard key `projects`).
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, always on, 403 for readers whose role may not open it.
 * Who is counted is decided on the server from the signed-in user; the
 * dashboard's Department and Person filters only narrow it.
 *
 *  - GET /insights/projects/dashboard: the Night Blue page (six KPIs, six charts).
 *    (The older GET /insights/projects overview was removed: no page called it.)
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ProjectsInsightsController {
  constructor(
    private readonly projects: ProjectsInsightsService,
    private readonly access: InsightsAccessService,
  ) {}

  @Get('projects/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    this.access.assertMayRead('projects', user);
    return this.projects.dashboard(user, query);
  }

}
