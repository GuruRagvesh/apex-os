import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAccessService } from '../insights-access.service';
import { DashboardQueryDto } from '../insights.controller';
import { TicketsInsightsService } from './tickets-insights.service';

/**
 * Dashboard 04 (Work and Output; was Tickets): GET /api/insights/tickets/dashboard
 * (Night Blue: six KPIs, six charts, flags). The older GET /api/insights/tickets
 * overview was removed (review fix 9, 23 Nov 2026): no page called it.
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, always on, 403 for employees. Whose tickets are counted is
 * decided on the server from the signed-in user.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class TicketsInsightsController {
  constructor(
    private readonly tickets: TicketsInsightsService,
    private readonly access: InsightsAccessService,
  ) {}

  /** Dashboard 04 in the Night Blue layout. Department and Person only narrow the reader's scope. */
  @Get('tickets/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    this.access.assertMayRead('tickets', user);
    return this.tickets.dashboard(user, {
      period: query.period,
      date: query.date,
      month: query.month,
      fy: query.fy,
      departmentId: query.departmentId,
      personId: query.personId,
    });
  }
}
