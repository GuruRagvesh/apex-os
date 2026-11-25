import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { MAX_REQUIREMENT_FILE_BYTES } from '../requirements/requirement-file.rules';
import { UploadRequirementDocumentDto } from './dto/sourcing.dto';
import { RequirementFilesService } from './requirement-files.service';

/**
 * Requirement files. Every route is addressed through its requirement; the service resolves the requirement from the
 * caller's scope before it looks at a document, so a document id alone never grants anything. Uploading and removing need
 * `sourcing.work` (plus the sourcing-lead relationship or scope, checked in the service); listing and reading need the
 * workspace and the right to see the requirement and the document's category.
 */
@ApiTags('Sales CRM — Requirement files')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/requirements')
export class RequirementFilesController {
  constructor(private readonly files: RequirementFilesService) {}

  @Get(':id/documents')
  list(@Param('id') id: string, @CurrentUser() user: any) {
    return this.files.list(id, user);
  }

  /**
   * Multipart upload: one `file` part plus the text fields in the DTO. The interceptor keeps the bytes in memory, caps
   * them at 10 MB while reading, and allows one file and a handful of fields; a malformed body is a 400 before any service call.
   */
  @Post(':id/documents')
  @RequireSalesCrmAction('sourcing.work')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_REQUIREMENT_FILE_BYTES, files: 1, fields: 6, parts: 8, fieldSize: 2048 } }))
  upload(@Param('id') id: string, @Body() dto: UploadRequirementDocumentDto, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() user: any) {
    if (!file) throw new BadRequestException({ code: 'SALES_CRM_FILE_EMPTY', message: 'Choose a file to upload.' });
    return this.files.upload(id, dto, file, user);
  }

  /** The stored bytes, as an attachment. Never cached, never sniffed; the stored address is not part of the response. */
  @Get(':id/documents/:documentId/content')
  async content(@Param('id') id: string, @Param('documentId') documentId: string, @CurrentUser() user: any, @Res({ passthrough: true }) res: Response) {
    const file = await this.files.content(id, documentId, user);
    const ascii = file.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.set({
      'Content-Type': file.mimeType,
      'Content-Length': String(file.sizeBytes),
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      'Cache-Control': 'private, no-store, max-age=0',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    return new StreamableFile(file.buffer);
  }

  @Delete(':id/documents/:documentId/file')
  @RequireSalesCrmAction('sourcing.work')
  deleteStored(@Param('id') id: string, @Param('documentId') documentId: string, @CurrentUser() user: any) {
    return this.files.deleteStored(id, documentId, user);
  }
}
