import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { parseIdempotencyKey } from '../common/sales-crm-idempotency-key';
import { CreateTemplateDto, PreviewTemplateDto, TemplateIdParamDto, TemplateListQueryDto, TemplateStatusDto, TemplateVersionsQueryDto, UpdateTemplateDto } from './dto/template.dto';
import { TemplatesService } from './templates.service';

// WP-18 routes 9-16. Templates are company-wide configuration (D8): every route needs `crm.settings.manage`. There is
// no delete route (D11) and no route sends anything; outbound delivery is WP-19.
@ApiTags('Sales CRM — Settings')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.settings.manage')
@Controller('sales-crm/settings/templates')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get('catalog')
  catalog() {
    return this.templates.catalog();
  }

  @Get()
  list(@Query() query: TemplateListQueryDto) {
    return this.templates.list(query);
  }

  /** Read-only and pure: sample data only, never a record id, never a write. */
  @Post('preview')
  @HttpCode(200)
  preview(@Body() dto: PreviewTemplateDto) {
    return this.templates.preview(dto);
  }

  @Get(':id')
  detail(@Param() params: TemplateIdParamDto) {
    return this.templates.get(params.id);
  }

  /**
   * Optional X-Idempotency-Key: a retried create returns the first template. The WP-18 plan names this header
   * `Idempotency-Key`; Apex keeps `X-Idempotency-Key` because every existing Sales CRM write already uses it.
   */
  @Post()
  create(@Body() dto: CreateTemplateDto, @CurrentUser() user: any, @Headers('x-idempotency-key') idempotencyKey?: string) {
    return this.templates.create(dto, user.id, parseIdempotencyKey(idempotencyKey));
  }

  @Put(':id')
  update(@Param() params: TemplateIdParamDto, @Body() dto: UpdateTemplateDto, @CurrentUser() user: any) {
    return this.templates.update(params.id, dto, user.id);
  }

  @Post(':id/status')
  @HttpCode(200)
  setStatus(@Param() params: TemplateIdParamDto, @Body() dto: TemplateStatusDto, @CurrentUser() user: any) {
    return this.templates.setStatus(params.id, dto, user.id);
  }

  @Get(':id/versions')
  versions(@Param() params: TemplateIdParamDto, @Query() query: TemplateVersionsQueryDto) {
    return this.templates.versions(params.id, query);
  }
}
