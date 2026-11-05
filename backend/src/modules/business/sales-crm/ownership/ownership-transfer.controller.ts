import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CreateOwnershipRequestDto } from './dto/create-ownership-request.dto';
import { OwnershipDecisionDto, OwnershipRequestListQueryDto } from './dto/ownership-decision.dto';
import { OwnershipTransferService } from './ownership-transfer.service';

// Authentication and Sales CRM workspace access apply to the whole class. The
// typed action is the first gate (`leads.reassign` for the owner to request,
// `leads.owner.approve` for Manager/Admin to decide); the request's own
// approver list is the second, checked in the service. The existing
// PATCH /sales-crm/leads/:id/owner stays the only direct owner-change route.
@ApiTags('Sales CRM — Ownership')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm')
export class OwnershipTransferController {
  constructor(private readonly ownership: OwnershipTransferService) {}

  @Post('leads/:id/ownership-requests')
  @RequireSalesCrmAction('leads.reassign')
  create(@Param('id') id: string, @Body() dto: CreateOwnershipRequestDto, @CurrentUser() user: any) {
    return this.ownership.create(id, dto, user);
  }

  @Get('ownership-requests')
  @RequireSalesCrmAction('leads.view')
  list(@Query() query: OwnershipRequestListQueryDto, @CurrentUser() user: any) {
    return this.ownership.list(query, user);
  }

  @Post('ownership-requests/:id/approve')
  @RequireSalesCrmAction('leads.owner.approve')
  approve(@Param('id') id: string, @Body() dto: OwnershipDecisionDto, @CurrentUser() user: any) {
    return this.ownership.approve(id, dto, user);
  }

  @Post('ownership-requests/:id/reject')
  @RequireSalesCrmAction('leads.owner.approve')
  reject(@Param('id') id: string, @Body() dto: OwnershipDecisionDto, @CurrentUser() user: any) {
    return this.ownership.reject(id, dto, user);
  }
}
