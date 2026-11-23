import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { AttendanceInsightsService } from './attendance/attendance-insights.service';
import { InsightsAvailabilityService } from './insights-availability.service';
import { DASHBOARD_KEYS, mayRead, readerKinds } from './insights-dashboards';
import type { Availability } from './attendance/attendance-insights.types';

/**
 * A single optional day. Not used by any route on this branch; kept because
 * the stacked branches (from feat/insights-02-leave on) import it.
 */
export class DateQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be written yyyy-MM-dd' })
  date?: string;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Night Blue dashboard: a period, and filters that only narrow the reader's scope. */
export class DashboardQueryDto {
  @IsOptional()
  @IsIn(['today', 'week', 'month', 'year'])
  period?: 'today' | 'week' | 'month' | 'year';

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be written yyyy-MM-dd' })
  date?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be written yyyy-MM' })
  month?: string;

  @IsOptional()
  @Matches(/^\d{4}(-\d{4})?$/, { message: 'fy must be written yyyy-yyyy' })
  fy?: string;

  @IsOptional()
  @Matches(ID, { message: 'departmentId is not an id' })
  departmentId?: string;

  @IsOptional()
  @Matches(ID, { message: 'personId is not an id' })
  personId?: string;

  @IsOptional()
  @IsIn(['me'])
  view?: 'me';
}

/**
 * Insights: read-only dashboards, separate from the ticket "analytics" module.
 *
 * Every route is a GET behind JwtAuthGuard. Who is counted is decided on the
 * server by InsightsScopeService from the signed-in user; no request
 * parameter can widen the scope (the dashboard's Department and Person
 * filters only narrow it, and "No department" adds "department is empty"
 * on top). Each dashboard's routes
 * answer 404 while its flag in the `insights` setting is off.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class InsightsController {
  constructor(
    private readonly attendance: AttendanceInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  /** Which dashboards this user may open right now. Never 404. */
  @Get('availability')
  @Header('Cache-Control', 'no-store')
  async getAvailability(@CurrentUser() user: any): Promise<Availability> {
    const switches = await this.availability.switches();
    const kinds = readerKinds(user);
    const dashboards = Object.fromEntries(
      DASHBOARD_KEYS.map((key) => [key, switches[key] && mayRead(user, key)]),
    ) as Availability['dashboards'];
    const audience = kinds.includes('COMPANY') ? 'COMPANY' : kinds.includes('TEAM') ? 'TEAM' : 'SELF';
    return { audience, dashboards };
  }

  /** Dashboard 01 in the Night Blue layout: six KPIs, six charts, flags and filter choices. */
  @Get('attendance/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    await this.availability.assertAvailable('attendance', user);
    return this.attendance.dashboard(user, query);
  }
}
