import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CommunicationsService } from './communications.service';
import { CommunicationContextQueryDto } from './dto/communication-context-query.dto';
import { CommunicationHistoryQueryDto } from './dto/communication-history-query.dto';
import { DispatchCommunicationDto, PreviewCommunicationDto } from './dto/dispatch-communication.dto';

/**
 * Lead communications (WP-19 R2, R5, R6, R7). LOG_ONLY: dispatch records the message on the lead and delivers
 * nothing. The actor is always the authenticated Apex user; no body field names a sender. The static `context`
 * segment is declared before `:activityId`.
 */
@ApiTags('Sales CRM — Communications')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/leads/:id/communications')
export class CommunicationsController {
  constructor(private readonly communications: CommunicationsService) {}

  @Get('context')
  @RequireSalesCrmAction('leads.activity.create')
  context(@Param('id') id: string, @Query() query: CommunicationContextQueryDto, @CurrentUser() user: any) {
    return this.communications.context(id, user, query.channel);
  }

  /** R4: read-only server preview with this viewer's real data (no key, nothing written). */
  @Post('preview')
  @HttpCode(200)
  @RequireSalesCrmAction('leads.activity.create')
  preview(@Param('id') id: string, @Body() dto: PreviewCommunicationDto, @CurrentUser() user: any) {
    return this.communications.preview(id, dto, user);
  }

  /** 201 for a new record; 200 with `idempotentReplay: true` for an exact replay of a completed request. */
  @Post()
  @RequireSalesCrmAction('leads.activity.create')
  async dispatch(
    @Param('id') id: string,
    @Body() dto: DispatchCommunicationDto,
    @CurrentUser() user: any,
    @Res({ passthrough: true }) res: { status: (code: number) => unknown },
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    const result = await this.communications.dispatch(id, dto, user, idempotencyKey);
    res.status(result.idempotentReplay ? 200 : 201);
    return result;
  }

  @Get()
  @RequireSalesCrmAction('leads.view')
  history(@Param('id') id: string, @Query() query: CommunicationHistoryQueryDto, @CurrentUser() user: any) {
    return this.communications.history(id, user, query);
  }

  @Get(':activityId')
  @RequireSalesCrmAction('leads.view')
  detail(@Param('id') id: string, @Param('activityId') activityId: string, @CurrentUser() user: any) {
    return this.communications.detail(id, activityId, user);
  }
}
