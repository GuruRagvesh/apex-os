import { Body, Controller, Delete, Get, Param, Patch, Post, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CompleteFollowupDto } from './dto/complete-followup.dto';
import { CreateFollowupDto } from './dto/create-followup.dto';
import { UpdateFollowupDto } from './dto/update-followup.dto';
import { FollowupsService } from './followups.service';
import { FollowupVoiceNotesService } from './followup-voice-notes.service';

// Authentication and Sales CRM workspace access apply to the whole class. Creating and completing a follow-up use the narrow
// shared-lead collaboration policy in FollowupsService; the remaining routes add their typed action. Record scope and
// owner/admin rules remain service-side. Edit and delete use `leads.sensitive.edit`, which only Admin and Super Admin can hold.
@ApiTags('Sales CRM — Follow-ups')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm')
export class FollowupsController {
  constructor(private readonly followups: FollowupsService, private readonly voiceNotes: FollowupVoiceNotesService) {}

  @Get('leads/:id/followups')
  @RequireSalesCrmAction('leads.view')
  list(@Param('id') id: string, @CurrentUser() user: any) {
    return this.followups.list(id, user);
  }

  @Post('leads/:id/followups')
  create(@Param('id') id: string, @Body() dto: CreateFollowupDto, @CurrentUser() user: any) {
    return this.followups.create(id, dto, user);
  }

  @Patch('leads/:id/followups/:followupId')
  @RequireSalesCrmAction('leads.sensitive.edit')
  update(@Param('id') id: string, @Param('followupId') followupId: string, @Body() dto: UpdateFollowupDto, @CurrentUser() user: any) {
    return this.followups.update(id, followupId, dto, user);
  }

  @Delete('leads/:id/followups/:followupId')
  @RequireSalesCrmAction('leads.sensitive.edit')
  remove(@Param('id') id: string, @Param('followupId') followupId: string, @CurrentUser() user: any) {
    return this.followups.remove(id, followupId, user);
  }

  @Post('leads/:id/followups/:followupId/complete')
  complete(@Param('id') id: string, @Param('followupId') followupId: string, @Body() dto: CompleteFollowupDto, @CurrentUser() user: any) {
    return this.followups.complete(id, followupId, dto, user);
  }

  @Post('leads/:id/followups/:followupId/voice-note')
  @RequireSalesCrmAction('followups.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, parts: 4 } }))
  uploadVoiceNote(@Param('id') id: string, @Param('followupId') followupId: string, @UploadedFile() file: Express.Multer.File | undefined, @Body('durationSeconds') durationSeconds: string | undefined, @CurrentUser() user: any) {
    return this.voiceNotes.upload(id, followupId, file, durationSeconds, user);
  }

  @Get('leads/:id/followups/:followupId/voice-note')
  @RequireSalesCrmAction('leads.view')
  async readVoiceNote(@Param('id') id: string, @Param('followupId') followupId: string, @CurrentUser() user: any, @Res({ passthrough: true }) response: Response) {
    const result = await this.voiceNotes.read(id, followupId, user);
    response.set({ 'Content-Type': result.mimeType, 'Content-Length': String(result.sizeBytes), 'Content-Disposition': `inline; filename="${result.fileName.replace(/["\\\r\n]/g, '_')}"`, 'Cache-Control': 'private, no-store' });
    return new StreamableFile(result.buffer);
  }

  @Delete('leads/:id/followups/:followupId/voice-note')
  @RequireSalesCrmAction('followups.manage')
  removeVoiceNote(@Param('id') id: string, @Param('followupId') followupId: string, @CurrentUser() user: any) {
    return this.voiceNotes.remove(id, followupId, user);
  }

  @Patch('followups/:id')
  @RequireSalesCrmAction('leads.sensitive.edit')
  updateById(@Param('id') id: string, @Body() dto: UpdateFollowupDto, @CurrentUser() user: any) {
    return this.followups.updateById(id, dto, user);
  }
}
