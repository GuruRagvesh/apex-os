import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { AuditReaderService } from './audit-reader.service';
import { AuditQueryDto, AuditRecordParamDto } from './dto/audit-query.dto';

// WP-18 routes 17-19. Read-only; every route needs `crm.audit.view`. Which rows a person sees comes from their
// entitlement audit scope in the service (D7), never from a role name or the request. No export route (D6).
@ApiTags('Sales CRM — Audit')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.audit.view')
@Controller('sales-crm/audit')
export class AuditController {
  constructor(private readonly reader: AuditReaderService) {}

  @Get()
  list(@Query() query: AuditQueryDto, @CurrentUser() user: any) {
    return this.reader.list(query, user);
  }

  @Get('filter-options')
  filterOptions(@CurrentUser() user: any) {
    return this.reader.filterOptions(user);
  }

  @Get('records/:recordId')
  detail(@Param() params: AuditRecordParamDto, @CurrentUser() user: any) {
    return this.reader.detail(params.recordId, user);
  }
}
