import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CreateTrainerActivityDto } from './dto/create-trainer-activity.dto';
import { CreateTrainerDto } from './dto/create-trainer.dto';
import { CreateTrainerFeedbackDto } from './dto/create-trainer-feedback.dto';
import { RegisterTrainerDocumentDto } from './dto/register-trainer-document.dto';
import { TrainerChildrenService } from './trainer-children.service';
import { TrainerListQueryDto } from './dto/trainer-list-query.dto';
import { TrainerOptionsQueryDto } from './dto/trainer-options-query.dto';
import { TrainerRequirementsQueryDto } from './dto/trainer-requirements-query.dto';
import { UpdateTrainerDto } from './dto/update-trainer.dto';
import { TrainersService } from './trainers.service';

// Authentication and Sales CRM workspace access apply to the whole class; each route adds its typed action.
// Reads are company-wide with `trainers.view`; writes need `trainers.manage` and are scoped in the service
// (WP-08 mutation rule). The literal `options` segment is declared before `:id`.
@ApiTags('Sales CRM — Trainers')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/trainers')
export class TrainersController {
  constructor(private readonly trainers: TrainersService, private readonly children: TrainerChildrenService) {}

  @Get()
  @RequireSalesCrmAction('trainers.view')
  list(@Query() query: TrainerListQueryDto, @CurrentUser() user: any) {
    return this.trainers.list(query, user);
  }

  @Get('options')
  @RequireSalesCrmAction('trainers.view')
  options(@Query() query: TrainerOptionsQueryDto) {
    return this.trainers.options(query);
  }

  @Post()
  @RequireSalesCrmAction('trainers.manage')
  create(@Body() dto: CreateTrainerDto, @CurrentUser() user: any) {
    return this.trainers.create(dto, user);
  }

  @Get(':id')
  @RequireSalesCrmAction('trainers.view')
  detail(@Param('id') id: string, @CurrentUser() user: any) {
    return this.trainers.detail(id, user);
  }

  @Patch(':id')
  @RequireSalesCrmAction('trainers.manage')
  update(@Param('id') id: string, @Body() dto: UpdateTrainerDto, @CurrentUser() user: any) {
    return this.trainers.update(id, dto, user);
  }

  @Get(':id/requirements')
  @RequireSalesCrmAction('trainers.view')
  requirements(@Param('id') id: string, @Query() query: TrainerRequirementsQueryDto, @CurrentUser() user: any) {
    return this.trainers.listRequirements(id, query, user);
  }

  // Children: the child action plus `trainers.view`; any trainer viewer holding it may add (source behaviour).
  // Activities accept an optional X-Idempotency-Key so a retried request is one record.
  @Post(':id/activities')
  @RequireSalesCrmAction('leads.activity.create', 'trainers.view')
  addActivity(@Param('id') id: string, @Body() dto: CreateTrainerActivityDto, @CurrentUser() user: any, @Headers('x-idempotency-key') idempotencyKey?: string) {
    return this.children.addActivity(id, dto, user, idempotencyKey);
  }

  @Post(':id/feedback')
  @RequireSalesCrmAction('requirements.manage', 'trainers.view')
  addFeedback(@Param('id') id: string, @Body() dto: CreateTrainerFeedbackDto, @CurrentUser() user: any) {
    return this.children.addFeedback(id, dto, user);
  }

  // External links only: there is no upload route (D13-6). Writes are scoped in the service (WP-08 mutation rule).
  @Post(':id/document-links')
  @RequireSalesCrmAction('trainers.manage')
  registerDocumentLink(@Param('id') id: string, @Body() dto: RegisterTrainerDocumentDto, @CurrentUser() user: any) {
    return this.children.registerDocumentLink(id, dto, user);
  }
}
