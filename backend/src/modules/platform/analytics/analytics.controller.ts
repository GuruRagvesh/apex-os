import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { AnalyticsService } from './analytics.service';
import { DataHealthService } from './data-health.service';

@ApiTags('Analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly dataHealth: DataHealthService,
  ) {}

  /** Counts of data problems that make analytics untrustworthy. HR and Admin only. */
  @Get('data-health')
  async getDataHealth(@CurrentUser() user: any) {
    return this.dataHealth.summary(user);
  }

  @Get('employee{/:id}')
  async getEmployeeMetrics(@CurrentUser() user: any, @Param('id') id?: string) {
    const targetUserId = id ?? user.id;
    return this.analyticsService.getEmployeeMetrics(targetUserId, user);
  }

  /** Output per employee for a company-date range, optionally one project. */
  @Get('productivity')
  async getProductivity(
    @CurrentUser() user: any,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('projectId') projectId?: string,
    @Query('userId') userId?: string,
  ) {
    return this.analyticsService.getProductivity(user, { from, to, projectId: projectId || undefined, userId: userId || undefined });
  }

  @Get('reviewer{/:id}')
  async getReviewerMetrics(@CurrentUser() user: any, @Param('id') id?: string) {
    const targetUserId = id ?? user.id;
    return this.analyticsService.getReviewerMetrics(targetUserId, user);
  }

  @Get('manager')
  async getManagerMetrics(@CurrentUser() user: any) {
    return this.analyticsService.getManagerMetrics(user);
  }

  @Get('sla')
  async getSlaAnalytics(@CurrentUser() user: any, @Query('from') from?: string, @Query('to') to?: string) {
    return this.analyticsService.getSlaAnalytics(user, { from, to });
  }

  @Get('rework')
  async getReworkAnalytics(@CurrentUser() user: any) {
    return this.analyticsService.getReworkAnalytics(user);
  }

  @Get('command-center')
  async getCommandCenter(@CurrentUser() user: any, @Query('period') period?: 'today' | 'week' | 'month') {
    return this.analyticsService.getCommandCenter(user, period ?? 'today');
  }
}
