import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  ServiceUnavailableException,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import {
  CompOffClaimError,
  CompOffDecisionError,
  CompOffRequestService,
  DecideInput,
  ExtensionInput,
  SubmitClaimInput,
} from './comp-off-request.service';

/**
 * The comp off claim workflow over HTTP.
 *
 * Authorisation is NOT re-implemented here. The service decides who may claim
 * and who may decide, so the rule lives in one place; this controller turns its
 * refusals into status codes and nothing more.
 *
 * Every route answers 503 while the workflow is switched off, rather than 404.
 * A missing route says "you are wrong about this system"; 503 says "this exists
 * and is not on yet", which is the truth and is what the frontend needs in
 * order to hide the feature rather than treat it as a bug.
 */
@ApiTags('Comp Off')
@Controller('leave/comp-off/requests')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class CompOffRequestController {
  constructor(private readonly requests: CompOffRequestService) {}

  /**
   * Answers whether the workflow is on AND what the viewer's validity rule is.
   *
   * Deliberately NOT guarded by the switch. The screen has to be able to ask
   * whether the feature exists, and the validity rule applies to credits HR
   * granted by hand whether or not claiming is on.
   */
  @Get('enabled')
  @ApiOperation({ summary: 'Comp off workflow state and the viewer validity rule' })
  async enabled(@CurrentUser() user: any) {
    return this.requests.workflowContext(user);
  }

  @Get('mine')
  @ApiOperation({ summary: 'My comp off claims' })
  async mine(@CurrentUser() user: any) {
    this.guard();
    return this.requests.listMine(user?.id ?? user?.sub);
  }

  @Get('awaiting-me')
  @ApiOperation({ summary: 'Claims this manager has to decide' })
  async awaiting(@CurrentUser() user: any) {
    this.guard();
    return this.requests.listAwaitingMyDecision(user?.id ?? user?.sub);
  }

  @Post()
  @ApiOperation({ summary: 'Claim a comp off for a day worked' })
  async submit(@CurrentUser() user: any, @Body() body: SubmitClaimInput) {
    return this.translate(() => this.requests.submit(user, body));
  }

  @Post(':id/decide')
  @ApiOperation({ summary: 'Approve or reject a comp off claim (reporting manager)' })
  async decide(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: DecideInput,
  ) {
    return this.translate(() => this.requests.decide(user, id, body));
  }

  @Post('credits/:creditId/extension')
  @ApiOperation({ summary: 'Ask for a comp off credit to last longer' })
  async askExtension(
    @CurrentUser() user: any,
    @Param('creditId') creditId: string,
    @Body() body: ExtensionInput,
  ) {
    return this.translate(() => this.requests.requestExtension(user, creditId, body));
  }

  @Post('extensions/:id/decide')
  @ApiOperation({ summary: 'Decide an extension request (manager or admin)' })
  async decideExtension(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: DecideInput,
  ) {
    return this.translate(() => this.requests.decideExtension(user, id, body));
  }

  private guard() {
    if (!this.requests.isEnabled()) {
      throw new ServiceUnavailableException(
        'Comp off requests are not switched on yet. HR can still grant comp off directly.',
      );
    }
  }

  /**
   * One place that maps a refusal to a status code.
   *
   * The distinction that matters: 409 means "the world moved" and retrying with
   * the same input will fail again for a reason outside the caller; 422 means
   * the input was understood and refused on its merits.
   */
  private async translate<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof CompOffClaimError) {
        if (err.refusal === 'FEATURE_DISABLED') throw new ServiceUnavailableException(err.message);
        if (err.refusal === 'MALFORMED_DATE' || err.refusal === 'REASON_TOO_SHORT') {
          throw new BadRequestException(err.message);
        }
        if (err.refusal === 'ALREADY_CLAIMED' || err.refusal === 'ALREADY_CREDITED') {
          throw new ConflictException(err.message);
        }
        throw new UnprocessableEntityException(err.message);
      }
      if (err instanceof CompOffDecisionError) {
        if (err.refusal === 'FEATURE_DISABLED') throw new ServiceUnavailableException(err.message);
        if (err.refusal === 'ALREADY_DECIDED' || err.refusal === 'CREDIT_ALREADY_EXISTS') {
          throw new ConflictException(err.message);
        }
        throw new UnprocessableEntityException(err.message);
      }
      throw err;
    }
  }
}
