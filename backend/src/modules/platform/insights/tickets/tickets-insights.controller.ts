import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DateQuery } from '../insights.controller';
import { TicketsInsightsService } from './tickets-insights.service';

/**
 * Dashboard 04 (Tickets): GET /api/insights/tickets?date=yyyy-MM-dd.
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `tickets` switch is off, 403 for employees. Whose tickets are counted is
 * decided on the server from the signed-in user.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class TicketsInsightsController {
  constructor(
    private readonly tickets: TicketsInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('tickets')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any, @Query() query: DateQuery) {
    await this.availability.assertAvailable('tickets', user);
    return this.tickets.overview(user, query.date);
  }
}
