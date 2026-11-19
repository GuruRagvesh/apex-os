import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DateQuery } from '../insights.controller';
import { LeaveInsightsService } from './leave-insights.service';

/**
 * Dashboard 02 (Leave): GET /api/insights/leave?date=yyyy-MM-dd.
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `leave` switch is off, 403 for employees. Who is counted is decided on the
 * server from the signed-in user.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class LeaveInsightsController {
  constructor(
    private readonly leave: LeaveInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('leave')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any, @Query() query: DateQuery) {
    await this.availability.assertAvailable('leave', user);
    return this.leave.overview(user, query.date);
  }
}
