import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess } from '../access/sales-crm-access.guard';
import { ChangeRequirementOwnerDto, CreatePipelineRequirementDto, CreateRequirementActivityDto, CreateRequirementNoteDto, RequirementListQueryDto, UpdateFulfilledStatusDto, UpdateRequirementDto } from './dto/requirement.dto';
import { RequirementsService } from './requirements.service';

// Authentication and Sales CRM workspace access apply to the whole class. Several routes accept "any of" a set of
// actions, which the guard cannot express, so those are checked in the service (403 SALES_CRM_ACTION_REQUIRED); scope
// is checked there too (404 when hidden, 403 when forbidden). The literal `fulfilled` segment is declared before `:id`,
// and the sourcing controller (registered first) owns `sourcing` and `:id/trainer-matches`.
@ApiTags('Sales CRM — Requirements')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/requirements')
export class RequirementsController {
  constructor(private readonly requirements: RequirementsService) {}

  @Get('fulfilled')
  listFulfilled(@Query() query: RequirementListQueryDto, @CurrentUser() user: any) {
    return this.requirements.listFulfilled(query, user);
  }

  @Post('fulfilled')
  createDirect(@Body() dto: CreatePipelineRequirementDto, @CurrentUser() user: any) {
    return this.requirements.createDirect(dto, user);
  }

  @Patch('fulfilled/:id/status')
  updateFulfilledStatus(@Param('id') id: string, @Body() dto: UpdateFulfilledStatusDto, @CurrentUser() user: any) {
    return this.requirements.updateFulfilledStatus(id, dto, user);
  }

  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() user: any) {
    return this.requirements.detail(id, user);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateRequirementDto, @CurrentUser() user: any) {
    return this.requirements.update(id, dto, user);
  }

  @Post(':id/activities')
  addActivity(@Param('id') id: string, @Body() dto: CreateRequirementActivityDto, @CurrentUser() user: any) {
    return this.requirements.addActivity(id, dto, user);
  }

  @Post(':id/notes')
  addNote(@Param('id') id: string, @Body() dto: CreateRequirementNoteDto, @CurrentUser() user: any) {
    return this.requirements.addNote(id, dto, user);
  }

  @Patch(':id/owner')
  changeOwner(@Param('id') id: string, @Body() dto: ChangeRequirementOwnerDto, @CurrentUser() user: any) {
    return this.requirements.changeOwner(id, dto, user);
  }
}
