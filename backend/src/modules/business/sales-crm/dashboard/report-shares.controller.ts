import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { SalesCrmPersonNameInterceptor } from '../common/sales-crm-person';
import { LeadReportBuildDto, LeadReportRecordsDto } from './dto/lead-reports.dto';
import { LeadReportsService } from './lead-reports.service';
import { ReportSharesService, SHARE_EXPIRY_DAYS } from './report-shares.service';

class CreateReportShareDto {
  @IsString() @MaxLength(40) slug!: string;
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @Type(() => Number) @IsInt() @IsIn([...SHARE_EXPIRY_DAYS]) expiresInDays?: number;
}

/**
 * Making and turning off share links. A link opens without signing in, so it takes data out of the CRM: it needs the export action
 * (Team Lead and above) besides Sales Reports, which everyone holds.
 */
@ApiTags('Sales CRM — Report share links')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.workspace.open')
@RequireSalesCrmAction('dashboard.reports.view')
@RequireSalesCrmAction('dashboard.export')
@Controller('sales-crm/analytics/report-shares')
export class ReportSharesController {
  constructor(private readonly shares: ReportSharesService) {}

  @Post()
  create(@Body() dto: CreateReportShareDto, @CurrentUser() user: any) {
    return this.shares.create(user, dto);
  }

  @Get()
  mine(@Query('slug') slug: string, @CurrentUser() user: any) {
    return this.shares.mine(user, String(slug ?? ''));
  }

  @Delete(':id')
  revoke(@Param('id') id: string, @CurrentUser() user: any) {
    return this.shares.revoke(user, id);
  }
}

/**
 * The shared report page's data, for anyone holding the link (no sign-in). Read only: the report's filter choices, Build Report
 * and the records behind a count, for the one report the link names, answered in the sharer's scope. Rate limited.
 */
@ApiTags('Sales CRM — Shared reports (public)')
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseInterceptors(SalesCrmPersonNameInterceptor)
@Controller('public/sales-crm/shared-reports')
export class PublicSharedReportsController {
  constructor(private readonly shares: ReportSharesService, private readonly reports: LeadReportsService) {}

  @Get(':token')
  async meta(@Param('token') token: string) {
    const { share, sharedBy } = await this.shares.open(token);
    return { slug: share.slug, title: share.title, sharedBy, expiresAt: share.expiresAt };
  }

  @Get(':token/options')
  async options(@Param('token') token: string) {
    const { user } = await this.shares.open(token);
    const options = await this.reports.options(user);
    return { ...options, capabilities: { merge: false, delete: false, export: false } };
  }

  @Post(':token/build')
  @HttpCode(200)
  async build(@Param('token') token: string, @Body() dto: LeadReportBuildDto) {
    const { share, user } = await this.shares.open(token);
    return this.reports.build(share.slug, dto, user);
  }

  @Post(':token/records')
  @HttpCode(200)
  async records(@Param('token') token: string, @Body() dto: LeadReportRecordsDto) {
    const { share, user } = await this.shares.open(token);
    return this.reports.records(share.slug, dto, user);
  }
}
