import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { BulkSelectRequirementTrainersDto, RegisterRequirementDocumentDto, ReviewRequirementTrainerDto, SelectRequirementTrainerDto, SourcingOwnersQueryDto, SourcingQueueQueryDto, TransferRequirementDto } from './dto/sourcing.dto';
import { SourcingOwnerEligibilityService } from '../requirements/sourcing-owner-eligibility.service';
import { SourcingService } from './sourcing.service';

// Registered before the requirements controller: the literal `sourcing` segment must be matched before `:id`.
// Every route needs `sourcing.work`; the sourcing-lead relationship or scope is checked in the service.
@ApiTags('Sales CRM — Sourcing')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/requirements')
export class SourcingController {
  constructor(
    private readonly sourcing: SourcingService,
    private readonly owners: SourcingOwnerEligibilityService,
  ) {}

  /** Who can be named Fulfillment Owner when capturing a requirement. Needs `requirements.manage`, not `sourcing.work`. */
  @Get('sourcing-owners')
  @RequireSalesCrmAction('requirements.manage')
  sourcingOwners(@Query() query: SourcingOwnersQueryDto) {
    return this.owners.listEligible({ search: query.search, limit: query.limit });
  }

  @Get('sourcing')
  @RequireSalesCrmAction('sourcing.work')
  queue(@Query() query: SourcingQueueQueryDto, @CurrentUser() user: any) {
    return this.sourcing.queue(query, user);
  }

  @Get(':id/trainer-matches')
  @RequireSalesCrmAction('sourcing.work')
  matches(@Param('id') id: string, @CurrentUser() user: any) {
    return this.sourcing.matches(id, user);
  }

  @Post(':id/trainer-matches/recalculate')
  @RequireSalesCrmAction('sourcing.work')
  recalculate(@Param('id') id: string, @CurrentUser() user: any) {
    return this.sourcing.recalculate(id, user);
  }

  @Post(':id/trainers')
  @RequireSalesCrmAction('sourcing.work')
  select(@Param('id') id: string, @Body() dto: SelectRequirementTrainerDto, @CurrentUser() user: any) {
    return this.sourcing.select(id, dto, user);
  }

  @Post(':id/trainers/bulk')
  @RequireSalesCrmAction('sourcing.work')
  bulkSelect(@Param('id') id: string, @Body() dto: BulkSelectRequirementTrainersDto, @CurrentUser() user: any) {
    return this.sourcing.bulkSelect(id, dto, user);
  }

  @Post(':id/transfer')
  @RequireSalesCrmAction('sourcing.work')
  transfer(@Param('id') id: string, @Body() dto: TransferRequirementDto, @CurrentUser() user: any) {
    return this.sourcing.transfer(id, dto, user);
  }

  @Post(':id/document-links')
  @RequireSalesCrmAction('sourcing.work')
  registerDocumentLink(@Param('id') id: string, @Body() dto: RegisterRequirementDocumentDto, @CurrentUser() user: any) {
    return this.sourcing.registerDocumentLink(id, dto, user);
  }

  @Delete(':id/documents/:documentId')
  @RequireSalesCrmAction('sourcing.work')
  deleteDocument(@Param('id') id: string, @Param('documentId') documentId: string, @CurrentUser() user: any) {
    return this.sourcing.deleteDocument(id, documentId, user);
  }

  @Patch(':id/trainers/:mappingId')
  @RequireSalesCrmAction('sourcing.work')
  review(@Param('id') id: string, @Param('mappingId') mappingId: string, @Body() dto: ReviewRequirementTrainerDto, @CurrentUser() user: any) {
    return this.sourcing.review(id, mappingId, dto, user);
  }
}
