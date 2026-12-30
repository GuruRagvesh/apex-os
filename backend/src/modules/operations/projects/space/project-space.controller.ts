import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { ATTACHMENT_UPLOAD } from '../../../platform/uploads/attachment-upload';
import { ProjectSpaceService } from './project-space.service';

/** One project's page. Signed-in users only; ProjectSpaceService decides per project and per person. */
@ApiTags('Projects')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('projects/:id')
export class ProjectSpaceController {
  constructor(private readonly space: ProjectSpaceService) {}

  @Get('space')
  overview(@Param('id') id: string, @CurrentUser() user: any) { return this.space.overview(id, user); }

  @Get('link-options')
  linkOptions(@Param('id') id: string, @Query('search') search: unknown, @CurrentUser() user: any) { return this.space.linkOptions(id, search, user); }

  @Put('links')
  setLinks(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) { return this.space.setLinks(id, body, user); }

  @Get('timeline')
  timeline(@Param('id') id: string, @Query() query: any, @CurrentUser() user: any) { return this.space.timeline(id, query, user); }

  @Get('notes')
  notes(@Param('id') id: string, @CurrentUser() user: any) { return this.space.notes(id, user); }

  @Post('notes')
  addNote(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) { return this.space.addNote(id, body, user); }

  @Patch('notes/:noteId')
  updateNote(@Param('id') id: string, @Param('noteId') noteId: string, @Body() body: any, @CurrentUser() user: any) { return this.space.updateNote(id, noteId, body, user); }

  @Delete('notes/:noteId')
  deleteNote(@Param('id') id: string, @Param('noteId') noteId: string, @CurrentUser() user: any) { return this.space.deleteNote(id, noteId, user); }

  @Get('files')
  files(@Param('id') id: string, @CurrentUser() user: any) { return this.space.files(id, user); }

  @Post('files')
  @UseInterceptors(FileInterceptor('file', ATTACHMENT_UPLOAD))
  addFile(@Param('id') id: string, @UploadedFile() file: Express.Multer.File, @CurrentUser() user: any) { return this.space.addFile(id, file, user); }

  // Always a download, never shown inside the app: an uploaded SVG or HTML-like file must not run here.
  @Get('files/:fileId/download')
  async download(@Param('id') id: string, @Param('fileId') fileId: string, @CurrentUser() user: any, @Res() res: Response) {
    const file = await this.space.readFile(id, fileId, user);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(file.buffer);
  }

  @Delete('files/:fileId')
  deleteFile(@Param('id') id: string, @Param('fileId') fileId: string, @CurrentUser() user: any) { return this.space.deleteFile(id, fileId, user); }

  @Patch('tickets/:ticketId/stage')
  setTicketStage(@Param('id') id: string, @Param('ticketId') ticketId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.space.setTicketStage(id, ticketId, body?.stageId ?? null, user);
  }
}
