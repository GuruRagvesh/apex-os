import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { DealsService } from './deals.service';
import { DealListQueryDto, UpdateDealDto } from './dto/deal.dto';

// Creating a deal stays on `POST /sales-crm/leads/:id/deals` (the lead controller delegates to the service), because the deal
// belongs to a lead. Every route here needs `deals.work`; the lead's scope and ownership are checked in the service.
@ApiTags('Sales CRM — Deals')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/deals')
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  @Get()
  @RequireSalesCrmAction('deals.work')
  list(@Query() query: DealListQueryDto, @CurrentUser() user: any) {
    return this.deals.list(query, user);
  }

  @Patch(':id')
  @RequireSalesCrmAction('deals.work')
  update(@Param('id') id: string, @Body() dto: UpdateDealDto, @CurrentUser() user: any) {
    return this.deals.update(id, dto, user);
  }
}
