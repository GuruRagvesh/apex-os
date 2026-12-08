import { FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { MAX_SCREENSHOTS, MAX_SCREENSHOT_BYTES, type ScreenshotUpload } from './correction-screenshot';
import { UploadedFiles, UseInterceptors, StreamableFile, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import {
  CreateRegularizationInput,
  RegularizationDisabledError,
  RegularizationService,
  StaleCorrectionError,
  type ManualRecoveryInput,
} from './regularization.service';
import { CorrectionDecisionService } from './correction-decision.service';

/**
 * Attendance correction API (AR-1).
 *
 * Employee routes are scoped to the JWT subject — there is no userId parameter
 * anywhere, so one employee cannot file or read another's correction. Review
 * routes are scoped by the existing hierarchy and HR conventions inside the
 * service; there is no unrestricted company-wide listing.
 */
@ApiTags('Attendance Regularization')
@Controller('attendance/regularization')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class RegularizationController {
  constructor(
    private readonly regularization: RegularizationService,
    private readonly decisions: CorrectionDecisionService,
  ) {}

  private rethrow(err: unknown): never {
    if (err instanceof RegularizationDisabledError) {
      throw new ServiceUnavailableException(err.message);
    }
    if (err instanceof StaleCorrectionError) {
      throw new BadRequestException(err.message);
    }
    throw err;
  }

  /** Raise a correction for your own attendance on a date. */
  @Post()
  @UseInterceptors(FilesInterceptor('screenshots', MAX_SCREENSHOTS, { storage: memoryStorage(), limits: { fileSize: MAX_SCREENSHOT_BYTES, files: MAX_SCREENSHOTS, fields: 5, fieldSize: 16384, parts: 8 } }))
  async create(@CurrentUser() user: any, @Body() body: CreateRegularizationInput, @UploadedFiles() files?: ScreenshotUpload[]) {
    try {
      return await this.regularization.create(user?.id ?? user?.sub, body, files ?? []);
    } catch (err) {
      this.rethrow(err);
    }
  }

  /** Your own correction requests. */
  @Get('me')
  async listMine(@CurrentUser() user: any, @Query('limit') limit?: string) {
    return this.regularization.listMine(
      user?.id ?? user?.sub,
      limit ? Number(limit) : undefined,
    );
  }

  /**
   * How many of your monthly correction allowances are used, counted for
   * corrected dates in `month` (yyyy-MM, default: this month). Read-only.
   */
  @Get('me/usage')
  async myUsage(@CurrentUser() user: any, @Query('month') month?: string) {
    return this.regularization.usageForMonth(user?.id ?? user?.sub, month);
  }

  /**
   * Unresolved requests (Phase 3). scope=team: your valid TL/Manager hierarchy.
   * scope=company: every unresolved request, HR/Admin/Super Admin only. Both
   * filter in the database before paging.
   */
  @Get('pending')
  async pending(
    @CurrentUser() user: any,
    @Query('limit') limit?: string,
    @Query('scope') scope?: string,
    @Query('page') page?: string,
  ) {
    if (scope !== undefined && scope !== 'team' && scope !== 'company') {
      throw new BadRequestException('scope must be team or company');
    }
    return this.regularization.pendingFor(user, limit ? Number(limit) : undefined, scope, page ? Number(page) : undefined);
  }

  /** Badge counts for the team and company queues. */
  @Get('pending/counts')
  async pendingCounts(@CurrentUser() user: any) {
    return this.decisions.counts(user?.id ?? user?.sub);
  }

  @Get('held')
  async held(@CurrentUser() user: any) {
    return this.decisions.held(user?.id ?? user?.sub);
  }

  /** The single final decision by any one eligible reviewer (Phase 3). */
  @Patch(':id/decision')
  async decide(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { decision?: string; reason?: string; reviewedFingerprint?: string | null; confirmCreatorDecision?: boolean; grantedStatus?: string | null },
  ) {
    try {
      return await this.decisions.decide(user?.id ?? user?.sub, id, body ?? {});
    } catch (err) {
      this.rethrow(err);
    }
  }

  /** Applies an approval held at REVIEW_REQUIRED after the day/month reopens. */
  @Post(':id/apply')
  async apply(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { reviewedFingerprint?: string | null },
  ) {
    try {
      return await this.decisions.applyHeld(user?.id ?? user?.sub, id, body ?? {});
    } catch (err) {
      this.rethrow(err);
    }
  }

  @Get(':id')
  async findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.regularization.findOne(user, id);
  }

  @Get(':id/screenshots/:screenshotId')
  async screenshot(@CurrentUser() user: any, @Param('id') id: string, @Param('screenshotId') screenshotId: string, @Res({ passthrough: true }) response: Response) {
    const file = await this.regularization.screenshot({ ...user, id: user?.id ?? user?.sub }, id, screenshotId);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return new StreamableFile(file.content, { type: file.mimeType, disposition: 'attachment; filename="screenshot.' + (file.mimeType === 'image/jpeg' ? 'jpg' : file.mimeType.split('/')[1]) + '"', length: file.byteSize });
  }

  /** Stage one, by the employee's actual reporting authority. */
  @Patch(':id/manager-approve')
  async managerApprove(@CurrentUser() user: any, @Param('id') id: string) {
    try {
      return await this.regularization.approveAsManager(user, id);
    } catch (err) {
      this.rethrow(err);
    }
  }

  /** Stage two, by HR. This is what revises the official attendance record. */
  @Patch(':id/hr-approve')
  async hrApprove(@CurrentUser() user: any, @Param('id') id: string) {
    try {
      return await this.regularization.approveAsHr(user, id);
    } catch (err) {
      this.rethrow(err);
    }
  }

  /**
   * Manual Attendance Recovery.
   *
   * Deliberately NOT on the employee punch surface: this is an authorised
   * person recording a punch somebody else could not record, and an employee
   * must never reach it. Scope is enforced in the service, not here.
   */
  @Post('manual-recovery')
  async manualRecovery(@CurrentUser() user: any, @Body() body: ManualRecoveryInput) {
    try {
      return await this.regularization.createManualRecovery(user, body);
    } catch (err) {
      this.rethrow(err);
    }
  }

  @Patch(':id/reject')
  async reject(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    try {
      return await this.regularization.reject(user, id, body?.reason);
    } catch (err) {
      this.rethrow(err);
    }
  }
}
