import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { DeleteDirectoryItemsDto, UpdateDirectoryPreferencesDto } from './dto/report-directory.dto';
import { ReportDirectoryService } from './report-directory.service';

// The Analytics and Reports directory (2026-12-08): Manager, Admin and Super Admin (`dashboard.reports.view`, role-held). Each item is
// checked again in the service; a preference changes only the caller's own directory.
@ApiTags('Sales CRM — Analytics and Reports directory')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.workspace.open')
@RequireSalesCrmAction('dashboard.analytics.view')
@RequireSalesCrmAction('dashboard.reports.view')
@Controller('sales-crm/analytics/directory')
export class ReportDirectoryController {
  constructor(private readonly directory: ReportDirectoryService) {}

  @Get()
  get(@CurrentUser() user: any) {
    return this.directory.get(user);
  }

  @Patch('preferences')
  update(@Body() dto: UpdateDirectoryPreferencesDto, @CurrentUser() user: any) {
    return this.directory.update(dto, user);
  }

  @Post('delete')
  @HttpCode(200)
  remove(@Body() dto: DeleteDirectoryItemsDto, @CurrentUser() user: any) {
    return this.directory.remove(dto, user);
  }
}
