import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DateQuery } from '../insights.controller';
import { LeaveInsightsService } from './leave-insights.service';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Night Blue leave dashboard: a period, and filters that only narrow the reader's scope. */
export class LeaveDashboardQueryDto {
  @IsOptional()
  @IsIn(['week', 'month', 'year'])
  period?: 'week' | 'month' | 'year';

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be written yyyy-MM-dd' })
  date?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be written yyyy-MM' })
  month?: string;

  @IsOptional()
  @Matches(/^\d{4}(-\d{4})?$/, { message: 'fy must be written yyyy-yyyy' })
  fy?: string;

  /** A department id, or "no-department" for people with no department. */
  @IsOptional()
  @Matches(ID, { message: 'departmentId is not an id' })
  departmentId?: string;

  @IsOptional()
  @Matches(ID, { message: 'personId is not an id' })
  personId?: string;
}

/**
 * Dashboard 02 (Leave): GET /api/insights/leave/dashboard (Night Blue page)
 * and the older GET /api/insights/leave?date=yyyy-MM-dd (no page reads it
 * any more; kept, not deleted).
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

  /** Night Blue dashboard: six KPIs, six charts, flags and filter choices. */
  @Get('leave/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: LeaveDashboardQueryDto) {
    await this.availability.assertAvailable('leave', user);
    return this.leave.dashboard(user, query);
  }

  @Get('leave')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any, @Query() query: DateQuery) {
    await this.availability.assertAvailable('leave', user);
    return this.leave.overview(user, query.date);
  }
}
