import {
  Controller, Get, Post, Put, Patch, Delete, Body, Param, Query,
  UseGuards, UseInterceptors, UploadedFile, Res, BadRequestException, Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { AttachmentStorage, TicketsService } from './tickets.service';
import { formatOf, type ImportFormat } from '../../platform/attendance/import/template-upload';
import { ticketImportPrompt } from './ticket-import-formats';
import { UploadsService } from '../../platform/uploads/uploads.service';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../shared/guards/roles.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { Roles } from '../../../shared/decorators/roles.decorator';
import { ROLES } from '../../../shared/constants/roles';
import { EventLoggerService, OperationalAction } from '../../../common/services/event-logger.service';

/** Ticket attachments: 5 MB; images, PDFs, common office documents, text and ZIP. */
const TICKET_ATTACHMENT_UPLOAD = {
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req: any, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) => {
    const ALLOWED_MIME = [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain', 'text/csv',
      'application/zip',
    ];
    if (ALLOWED_MIME.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new BadRequestException(`File type "${file.mimetype}" is not allowed`), false);
    }
  },
};

/** The ticket import template in one format, as a download. */
async function sendImportTemplate(tickets: TicketsService, format: ImportFormat, res: Response) {
  const t = await tickets.importTemplate(format);
  res.setHeader('Content-Type', t.type);
  res.setHeader('Content-Disposition', `attachment; filename="${t.filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(t.body);
}

@ApiTags('Tickets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('tickets')
export class TicketsController {
  /** File storage for ticket attachments; the service decides when to store or discard. */
  private readonly attachmentStorage: AttachmentStorage;

  constructor(
    private ticketsService: TicketsService,
    private uploadsService: UploadsService,
    private eventLogger: EventLoggerService,
  ) {
    this.attachmentStorage = {
      store: (ticketId, file) => this.uploadsService.storeTicketFile(ticketId, file),
      discard: (url) => this.uploadsService.discardStoredFile(url),
    };
  }

  @Get()
  findAll(@Query() query: any, @CurrentUser() user: any) { return this.ticketsService.findAll(query, user); }

  @Get('stats')
  getStats(@CurrentUser() user: any) { return this.ticketsService.getStats(user); }

  @Get('sla-risk')
  getSlaRisk(@CurrentUser() user: any) { return this.ticketsService.getSlaRiskCategories(user); }

  @Get('kanban')
  getKanban(@Query() query: any, @CurrentUser() user: any) { return this.ticketsService.getKanban(query, user); }

  @Get('export')
  async exportCsv(@Query() query: any, @CurrentUser() user: any, @Res({ passthrough: true }) res: Response) {
    const csv = await this.ticketsService.exportCsv(query, user);
    const filename = `tickets-${new Date().toISOString().split('T')[0]}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    this.eventLogger.log({
      actorId: user.id,
      entityType: 'Ticket',
      entityId: 'export',
      action: OperationalAction.EXPORT_PERFORMED,
      metadata: { format: 'csv', filters: query },
    }).catch(() => {});
    return csv;
  }

  // Static GET route — must stay above @Get(':id') so it isn't captured as an id.
  @Get('import-template')
  async downloadImportTemplate(@Res() res: Response) {
    const buffer = await this.ticketsService.generateImportTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="apex-ticket-import-template.xlsx"');
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  }

  // The template in each format, and the AI prompt for each (no employee data).
  @Get('import-template.xlsx')
  importTemplateXlsx(@Res() res: Response) {
    return sendImportTemplate(this.ticketsService, 'xlsx', res);
  }

  @Get('import-template.csv')
  importTemplateCsv(@Res() res: Response) {
    return sendImportTemplate(this.ticketsService, 'csv', res);
  }

  @Get('import-template.json')
  importTemplateJson(@Res() res: Response) {
    return sendImportTemplate(this.ticketsService, 'json', res);
  }

  @Get('import-prompts')
  importPrompts() {
    return { xlsx: ticketImportPrompt('xlsx'), csv: ticketImportPrompt('csv'), json: ticketImportPrompt('json') };
  }

  @Get('pending-approvals')
  getPendingApprovals(@CurrentUser() user: any) {
    return this.ticketsService.getPendingApprovals(user.id);
  }

  // Static GET route — must stay above @Get(':id') so it isn't captured as an id.
  // no-store: this response is scoped to the caller's role/department and changes
  // as tickets/users change — a shared/browser cache serving a stale or wrong-user
  // 304 here silently breaks the Target Department / routing dropdowns (see the
  // matching comment in frontend/lib/api.ts for the symptom this caused).
  @Get('routing-options')
  @Header('Cache-Control', 'no-store')
  getRoutingOptions(@Query() query: { type?: string; targetDepartmentId?: string }, @CurrentUser() user: any) {
    return this.ticketsService.getRoutingOptions(query.type, query.targetDepartmentId, user);
  }

  // Static GET route — must stay above @Get(':id') so it isn't captured as an id.
  @Get('routing-departments')
  @Header('Cache-Control', 'no-store')
  getRoutingDepartments(@Query() query: { type?: string }) {
    return this.ticketsService.getRoutingDepartments(query.type);
  }

  // Minimal, ticket-scoped directory for TASK creation. The service permits
  // only Team Lead, Manager, Admin and Super Admin callers.
  @Get('creation-assignees')
  @Header('Cache-Control', 'no-store')
  getCreationAssignees(@CurrentUser() user: any) {
    return this.ticketsService.getTaskCreationAssignees(user);
  }

  // The people the ticket page's Change assignee list offers this caller.
  // Static route: must stay above @Get(':id').
  @Get('assignable-people')
  @Header('Cache-Control', 'no-store')
  getAssignablePeople(@CurrentUser() user: any) {
    return this.ticketsService.getAssignablePeople(user);
  }

  // "Select all" on the Tickets page: the ids of every ticket the same filters list.
  // Static route: must stay above @Get(':id').
  @Get('select-ids')
  @Header('Cache-Control', 'no-store')
  selectAllIds(@Query() query: any, @CurrentUser() user: any) {
    return this.ticketsService.selectAllIds(query, user);
  }

  // The projects the Tickets page's "Move to" pop-up offers this caller.
  // Static route: must stay above @Get(':id').
  @Get('move-projects')
  @Header('Cache-Control', 'no-store')
  getMoveProjects(@CurrentUser() user: any) {
    return this.ticketsService.getMoveProjects(user);
  }

  // The caller's own running clock (employee work or review) and its ticket.
  // Static route: must stay above @Get(':id').
  @Get('active-timer')
  @Header('Cache-Control', 'no-store')
  getActiveTimer(@CurrentUser() user: any) {
    return this.ticketsService.getActiveTimer(user.id);
  }

  @Get(':id/attachments/:attachmentId/download')
  async downloadAttachment(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @Query('mode') mode: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    const attachment = await this.ticketsService.getAttachmentForDownload(id, attachmentId, user);
    const file = await this.uploadsService.readAttachment(attachment);
    const filename = String(attachment.filename || 'attachment').replace(/[\r\n"]/g, '_');
    const disposition = mode === 'download' ? 'attachment' : 'inline';

    res.setHeader('Content-Type', file.contentType || attachment.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', file.buffer.length);
    res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(file.buffer);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: any) { return this.ticketsService.findOne(id, user); }

  @Get(':id/history')
  getHistory(@Param('id') id: string, @CurrentUser() user: any) { return this.ticketsService.getHistory(id, user); }

  @Post()
  create(@Body() body: any, @CurrentUser() user: any) {
    return this.ticketsService.create(body, user.id, user);
  }

  @Post('bulk')
  createBulk(@Body() body: { tickets: any[] }, @CurrentUser() user: any) {
    return this.ticketsService.createBulk(body?.tickets ?? [], user.id, user);
  }

  // Move several tickets into one project. Every role may call it; the service
  // checks each ticket and the project against the caller's own access.
  @Post('move-to-project')
  moveToProject(@Body() body: { ticketIds?: unknown; projectId?: unknown }, @CurrentUser() user: any) {
    return this.ticketsService.moveToProject(body?.ticketIds, body?.projectId, user);
  }

  // Move several tickets to In progress, Under review or Done. The first route
  // only checks the selection; the second re-checks every ticket and moves it.
  @Post('move-to-status/check')
  checkStatusMove(@Body() body: { ticketIds?: unknown; status?: unknown }, @CurrentUser() user: any) {
    return this.ticketsService.checkStatusMove(body?.ticketIds, body?.status, user);
  }

  @Post('move-to-status')
  moveToStatus(@Body() body: { ticketIds?: unknown; status?: unknown; note?: unknown }, @CurrentUser() user: any) {
    return this.ticketsService.moveToStatus(body?.ticketIds, body?.status, body?.note, user);
  }

  // Parse + validate an uploaded .xlsx and return a per-row preview. Creates nothing —
  // the client reviews the preview, then submits the valid rows to POST /tickets/bulk.
  @Post('import-preview')
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
    // The template or a filled copy from an AI: decided by the name, read by content.
    fileFilter: (_req, file, cb) => {
      if (formatOf(file.originalname)) cb(null, true);
      else cb(new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.'), false);
    },
  }))
  async importPreview(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: any) {
    if (!file) throw new BadRequestException('No file uploaded');
    return this.ticketsService.previewImport(file.buffer, user.id, user, file.originalname);
  }

  // The uploader is always the authenticated user; the body may only say what
  // the file is for (purpose, or the legacy isPoc flag). Ownership, locking
  // and the review cycle are decided by the service.
  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', TICKET_ATTACHMENT_UPLOAD))
  uploadAttachment(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.ticketsService.uploadAttachment(id, file, { purpose: body?.purpose, isPoc: body?.isPoc }, user, this.attachmentStorage);
  }

  // Only the uploader, never locked evidence, never a legacy attachment.
  @Delete(':id/attachments/:attachmentId')
  deleteAttachment(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @CurrentUser() user: any,
  ) {
    return this.ticketsService.deleteAttachment(id, attachmentId, user);
  }

  // Submit for review with optional proof of completion, in one transaction.
  // No file is the plain submission ("Skip for now").
  @Post(':id/submit-review')
  @UseInterceptors(FileInterceptor('file', TICKET_ATTACHMENT_UPLOAD))
  submitForReview(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: any,
  ) {
    return this.ticketsService.submitForReview(id, user, file, this.attachmentStorage);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.ticketsService.update(id, body, user.id, user);
  }

  @Patch(':id')
  patch(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.ticketsService.update(id, body, user.id, user);
  }

  @Patch(':id/status')
  updateStatus(@Param('id') id: string, @Body() body: { status: any }, @CurrentUser() user: any) {
    return this.ticketsService.updateStatus(id, body.status, user.id, user);
  }

  @Patch(':id/assign')
  assign(@Param('id') id: string, @Body() body: { assignedToId: string }, @CurrentUser() user: any) {
    return this.ticketsService.assign(id, body.assignedToId, user.id, user);
  }

  @Post(':id/unassign')
  unassignPrimary(@Param('id') id: string, @CurrentUser() user: any) {
    return this.ticketsService.unassignPrimary(id, user.id, user);
  }

  @Delete(':id/assignees/:userId')
  removeAssignee(@Param('id') id: string, @Param('userId') userId: string, @CurrentUser() user: any) {
    return this.ticketsService.removeSecondaryAssignee(id, userId, user.id, user);
  }

  @Post(':id/block')
  block(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @CurrentUser() user: any,
  ) {
    return this.ticketsService.blockTicket(id, body.reason ?? '', user.id, user);
  }

  @Post(':id/unblock')
  unblock(@Param('id') id: string, @CurrentUser() user: any) {
    return this.ticketsService.unblockTicket(id, user.id, user);
  }

  // Reviewer active-work clock (Phase 4). Separate from the review SLA clock.
  @Post(':id/review/start')
  startReview(@Param('id') id: string, @CurrentUser() user: any) {
    return this.ticketsService.startReview(id, user.id, user);
  }

  @Post(':id/review/pause')
  pauseReview(@Param('id') id: string, @CurrentUser() user: any) {
    return this.ticketsService.pauseReview(id, user.id, user);
  }

  // The assignee pulls their own submission back from REVIEW (WITHDRAWN, not rework).
  @Post(':id/withdraw')
  withdraw(@Param('id') id: string, @Body() body: { reason?: string }, @CurrentUser() user: any) {
    return this.ticketsService.withdraw(id, user.id, user, typeof body?.reason === 'string' ? body.reason : undefined);
  }

  @Patch(':id/approve')
  approve(
    @Param('id') id: string,
    @Body() body: { taskEfficiencyRating: number, employeePerformanceRating: number, employeeAttitudeRating: number, ratingComment?: string },
    @CurrentUser() user: any
  ) {
    return this.ticketsService.approve(id, user.id, user, body);
  }

  @Patch(':id/reject')
  reject(
    @Param('id') id: string,
    @Body() body: { comment: string; reworkEstimatedMinutes?: number | null },
    @CurrentUser() user: any,
  ) {
    // Only the whitelisted fields reach the service; the estimate is validated there.
    const reworkEstimatedMinutes =
      body?.reworkEstimatedMinutes === undefined || body?.reworkEstimatedMinutes === null || (body.reworkEstimatedMinutes as any) === ''
        ? null
        : Number(body.reworkEstimatedMinutes);
    return this.ticketsService.reject(id, body?.comment ?? 'No reason provided', user.id, user, reworkEstimatedMinutes);
  }

  @Post(':id/approval')
  processApproval(
    @Param('id') id: string,
    @Body() body: { action: 'APPROVE' | 'REJECT', reason?: string },
    @CurrentUser() user: any
  ) {
    return this.ticketsService.processApproval(id, body, user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: any) {
    return this.ticketsService.remove(id, user?.id, user);
  }
}
