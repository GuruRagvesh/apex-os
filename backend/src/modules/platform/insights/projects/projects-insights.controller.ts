import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { ProjectsInsightsService } from './projects-insights.service';

/**
 * Dashboard 05 (Projects): GET /api/insights/projects.
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `projects` switch is off, 403 for employees. The page is about the work
 * as it is right now, so it reads no parameters. Which projects are counted
 * is decided on the server from the signed-in user.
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

  @Get('projects')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any) {
    await this.availability.assertAvailable('projects', user);
    return this.projects.overview(user);
  }
}
