import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { parseIdempotencyKey } from '../common/sales-crm-idempotency-key';
import { CompanyProfileService } from './company-profile.service';
import { CrmConfigurationService } from './crm-configuration.service';
import { RestoreConfigurationDto, SettingsVersionParamDto, SettingsVersionsQueryDto, UpdateCompanyProfileDto, UpdateConfigurationDto } from './dto/settings.dto';

// WP-18 routes 1-8. Reading the configuration and company profile needs only workspace access (D5, source parity);
// every change and every history read needs `crm.settings.manage`. No route sends anything outbound.
@ApiTags('Sales CRM — Settings')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/settings')
export class SettingsController {
  constructor(
    private readonly configuration: CrmConfigurationService,
    private readonly companyProfile: CompanyProfileService,
  ) {}

  @Get('configuration')
  @RequireSalesCrmAction('crm.settings.manage')
  getConfiguration() {
    return this.configuration.get();
  }

  @Put('configuration')
  @RequireSalesCrmAction('crm.settings.manage')
  updateConfiguration(@Body() dto: UpdateConfigurationDto, @CurrentUser() user: any) {
    return this.configuration.update(dto, user.id);
  }

  @Get('configuration/versions')
  @RequireSalesCrmAction('crm.settings.manage')
  configurationVersions(@Query() query: SettingsVersionsQueryDto) {
    return this.configuration.versions(query);
  }

  @Get('configuration/versions/:version')
  @RequireSalesCrmAction('crm.settings.manage')
  configurationVersion(@Param() params: SettingsVersionParamDto) {
    return this.configuration.version(params.version);
  }

  /**
   * Optional X-Idempotency-Key: a retried restore returns the first result. The WP-18 plan names this header
   * `Idempotency-Key`; Apex keeps `X-Idempotency-Key` because every existing Sales CRM write already uses it.
   */
  @Post('configuration/versions/:version/restore')
  @HttpCode(200)
  @RequireSalesCrmAction('crm.settings.manage')
  restoreConfiguration(@Param() params: SettingsVersionParamDto, @Body() dto: RestoreConfigurationDto, @CurrentUser() user: any, @Headers('x-idempotency-key') idempotencyKey?: string) {
    return this.configuration.restore(params.version, dto, user.id, parseIdempotencyKey(idempotencyKey));
  }

  @Get('company-profile')
  @RequireSalesCrmAction('crm.settings.manage')
  getCompanyProfile() {
    return this.companyProfile.get();
  }

  @Put('company-profile')
  @RequireSalesCrmAction('crm.settings.manage')
  updateCompanyProfile(@Body() dto: UpdateCompanyProfileDto, @CurrentUser() user: any) {
    return this.companyProfile.update(dto, user.id);
  }

  @Get('company-profile/versions')
  @RequireSalesCrmAction('crm.settings.manage')
  companyProfileVersions(@Query() query: SettingsVersionsQueryDto) {
    return this.companyProfile.versions(query);
  }
}
