import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { DatabaseLinkedDataService } from './database-linked-data.service';

/**
 * The Database "Linked Data" column. Read-only, over the caller's own record scope; the master record list itself stays
 * company-wide for `database.view` (unchanged).
 */
@ApiTags('Sales CRM — Master data')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/database')
export class DatabaseLinkedDataController {
  constructor(private readonly linked: DatabaseLinkedDataService) {}

  @Get(':collection/linked-summary')
  @RequireSalesCrmAction('database.view')
  summary(@Param('collection') collection: string, @CurrentUser() user: any) {
    return this.linked.summary(collection, user);
  }
}
