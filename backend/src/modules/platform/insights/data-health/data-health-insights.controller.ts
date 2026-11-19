import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DataHealthInsightsService } from './data-health-insights.service';

/**
 * Dashboard 10 (Data health): GET /api/insights/data-health.
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `dataHealth` switch is off, 403 for anyone but HR and admins. It takes no
 * query parameters (the global ValidationPipe refuses unknown ones only for
 * DTOs; there is no DTO because there is nothing to pass). Who is counted is
 * decided on the server from the signed-in user.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class DataHealthInsightsController {
  constructor(
    private readonly dataHealth: DataHealthInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('data-health')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any) {
    await this.availability.assertAvailable('dataHealth', user);
    return this.dataHealth.overview(user);
  }
}
