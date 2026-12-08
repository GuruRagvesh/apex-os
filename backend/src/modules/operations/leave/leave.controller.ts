import { BadRequestException, ConflictException, Controller, Get, Post, Patch, Body, Param, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { LEAVE_EVIDENCE_MAX_BYTES } from './leave-evidence.storage';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { LeaveService } from './leave.service';
import {
  CompOffAlreadyGrantedError,
  CompOffService,
  CompOffSourceNotQualifyingError,
} from './comp-off.service';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { LeaveType } from '@prisma/client';
import { CreateLeaveRequestDto } from './dto/create-leave-request.dto';
import { RejectLeaveRequestDto } from './dto/reject-leave-request.dto';

@ApiTags('Leave')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('leave')
export class LeaveController {
  constructor(
    private leaveService: LeaveService,
    private compOff: CompOffService,
  ) {}

  @Get()
  findAll(@Query() query: any, @CurrentUser() user: any) { return this.leaveService.findAll(query, user); }

  @Get('balance')
  getBalance(@CurrentUser() user: any, @Query('type') type?: LeaveType) {
    return this.leaveService.getUserBalance(user.id, user, type);
  }

  @Get('balance/:userId')
  getUserBalance(@Param('userId') userId: string, @CurrentUser() user: any, @Query('type') type?: LeaveType) {
    return this.leaveService.getUserBalance(userId, user, type);
  }

  @Get('stats')
  getStats(@CurrentUser() user: any) { return this.leaveService.getStats(user); }

  @Get('duration')
  getDuration(@Query('startDate') startDate: string, @Query('endDate') endDate: string, @Query('isHalfDay') isHalfDay: string) {
    return this.leaveService.getDurationForRequest(startDate, endDate, isHalfDay === 'true');
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: any) { return this.leaveService.findOne(id, user); }

  /**
   * An employee's own leave request.
   *
   * The DTO is what engages the global ValidationPipe: `@Body() body: any`
   * gave it no metatype, so its whitelist and forbidNonWhitelisted settings
   * were skipped for this handler and every column on LeaveRequest was
   * writable from the client. The owner is taken from the token, never the
   * body, and the service applies its own allow-list when it builds the row.
   */
  @Post()
  create(@Body() body: CreateLeaveRequestDto, @CurrentUser() user: any) {
    return this.leaveService.create(body, user.id);
  }

  /**
   * No role guard: authority is the request's routed approver (Phase 3),
   * which may be an HR user on an ordinary base role at the HR fallback tier.
   * The service refuses everyone else; pre-routing requests keep LH-2 checks.
   */
  @Patch(':id/approve')
  approve(@Param('id') id: string, @CurrentUser() user: any) {
    return this.leaveService.approve(id, user.id, user);
  }

  @Patch(':id/reject')
  reject(@Param('id') id: string, @Body() body: RejectLeaveRequestDto, @CurrentUser() user: any) {
    return this.leaveService.reject(id, user.id, user, body?.reason);
  }

  /** Emergency Leave evidence (Phase 3): append-only, private, never replaced. */
  @Post(':id/evidence')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LEAVE_EVIDENCE_MAX_BYTES } }))
  submitEvidence(
    @Param('id') id: string,
    @UploadedFile() file: any,
    @Body('note') note: string | undefined,
    @CurrentUser() user: any,
  ) {
    return this.leaveService.submitEvidence(id, user.id, file, note);
  }

  @Get(':id/evidence')
  listEvidence(@Param('id') id: string, @CurrentUser() user: any) {
    return this.leaveService.listEvidence(id, user);
  }

  @Get(':id/evidence/:evidenceId')
  async readEvidence(
    @Param('id') id: string,
    @Param('evidenceId') evidenceId: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    const out: any = await this.leaveService.readEvidence(id, evidenceId, user);
    if (out.url) return res.json({ url: out.url });
    res.setHeader('Content-Type', out.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(out.fileName)}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(out.content);
  }

  /** Switch Emergency Leave funding between Casual and Sick, with a reason. */
  @Patch(':id/funding')
  changeFunding(@Param('id') id: string, @Body() body: { fundingBucket?: string; reason?: string }, @CurrentUser() user: any) {
    return this.leaveService.changeFunding(id, user, body);
  }

  @Patch(':id/cancel')
  cancel(@Param('id') id: string, @CurrentUser() user: any) {
    return this.leaveService.cancel(id, user.id);
  }

  /** The authenticated employee's own unexpired comp off credits. */
  @Get('comp-off/me')
  myCompOff(@CurrentUser() user: any) {
    return this.compOff.listAvailable(user.id);
  }

  /**
   * Grants one comp off credit by hand. HR/Admin only.
   *
   * There is no automatic earning path anywhere in the system: management has
   * not defined how much work on a qualifying day earns a credit, so a human
   * decides and the decision is audited. The authority check lives in the
   * service, which uses the same isHR/Admin convention as the rest of the
   * attendance stack rather than a role list that would exclude isHR users.
   */
  @Post('comp-off/grant')
  async grantCompOff(
    @Body()
    body: {
      employeeId: string;
      earnedFromBusinessDate: string;
      reason: string;
      earnedFromWorkSessionId?: string | null;
    },
    @CurrentUser() user: any,
  ) {
    try {
      return await this.compOff.grantManual(user, body);
    } catch (err) {
      if (err instanceof CompOffSourceNotQualifyingError) {
        throw new BadRequestException(err.message);
      }
      if (err instanceof CompOffAlreadyGrantedError) {
        throw new ConflictException(err.message);
      }
      throw err;
    }
  }
}
