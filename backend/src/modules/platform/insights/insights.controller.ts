import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { AttendanceInsightsService } from './attendance/attendance-insights.service';
import { InsightsAvailabilityService } from './insights-availability.service';
import { DASHBOARD_KEYS, mayRead, readerKinds } from './insights-dashboards';
import type { Availability } from './attendance/attendance-insights.types';

export class DateQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be written yyyy-MM-dd' })
  date?: string;
}

export class MonthQuery {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be written yyyy-MM' })
  month?: string;
}

export class YearQuery {
  @IsOptional()
  @Matches(/^\d{4}(-\d{4})?$/, { message: 'fy must be written yyyy-yyyy' })
  fy?: string;
}

/**
 * Insights: read-only dashboards, separate from the ticket "analytics" module.
 *
 * Every route is a GET behind JwtAuthGuard. Who is counted is decided on the
 * server by InsightsScopeService from the signed-in user; no request
 * parameter can name a person or widen the scope. Each dashboard's routes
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

  @Get('attendance/today')
  @Header('Cache-Control', 'no-store')
  async today(@CurrentUser() user: any, @Query() query: DateQuery) {
    await this.availability.assertAvailable('attendance', user);
    return this.attendance.today(user, query.date);
  }

  @Get('attendance/month')
  @Header('Cache-Control', 'no-store')
  async month(@CurrentUser() user: any, @Query() query: MonthQuery) {
    await this.availability.assertAvailable('attendance', user);
    return this.attendance.month(user, query.month);
  }

  @Get('attendance/year')
  @Header('Cache-Control', 'no-store')
  async year(@CurrentUser() user: any, @Query() query: YearQuery) {
    await this.availability.assertAvailable('attendance', user);
    return this.attendance.year(user, query.fy);
  }

  @Get('attendance/me')
  @Header('Cache-Control', 'no-store')
  async me(@CurrentUser() user: any, @Query() query: MonthQuery) {
    await this.availability.assertAvailable('attendance', user);
    return this.attendance.me(user, query.month);
  }
}
