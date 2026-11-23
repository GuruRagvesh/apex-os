import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DataHealthInsightsService } from './data-health-insights.service';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Night Blue dashboard: a company year, and filters that only narrow the reader's scope. */
export class DataHealthDashboardQueryDto {
  @IsOptional()
  @Matches(/^\d{4}(-\d{4})?$/, { message: 'fy must be written yyyy-yyyy' })
  fy?: string;

  /** A department id, or NO_DEPARTMENT_FILTER ("none", insights-shared.definitions.ts) for people with no department. */
  @IsOptional()
  @Matches(ID, { message: 'departmentId is not an id' })
  departmentId?: string;

  @IsOptional()
  @Matches(ID, { message: 'personId is not an id' })
  personId?: string;
}

/**
 * Dashboard 10 (Data health): GET /api/insights/data-health/dashboard.
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `dataHealth` switch is off, 403 for anyone but HR and admins. Who is
 * counted is decided on the server from the signed-in user; `fy`,
 * `departmentId` and `personId` only pick a year or narrow it.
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

  /** The Night Blue layout: six KPIs, six charts, flags and filter choices. */
  @Get('data-health/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DataHealthDashboardQueryDto) {
    await this.availability.assertAvailable('dataHealth', user);
    return this.dataHealth.dashboard(user, query);
  }
}
