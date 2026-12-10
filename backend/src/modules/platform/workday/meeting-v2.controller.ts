import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { MeetingV2Service, QuickMeetingDetailsInput, StartMeetingInput } from './meeting-v2.service';

/** Meeting v2: plan → start → invite → join or decline → leave → approve. */
@ApiTags('Workday')
@Controller('workday/meetings/v2')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class MeetingV2Controller {
  constructor(private readonly meetings: MeetingV2Service) {}

  private uid(req: any): string {
    return req.user.id ?? req.user.sub;
  }

  @Get('options')
  options(@Request() req: any) {
    return this.meetings.options(this.uid(req));
  }

  /** Who the meeting would go to for approval, for the people picked so far. */
  @Get('approvers')
  approvers(@Request() req: any, @Query('participantIds') participantIds?: string) {
    return this.meetings.suggestApprovers(this.uid(req), String(participantIds ?? '').split(',').filter(Boolean));
  }

  @Post('start')
  start(@Request() req: any, @Body() body: StartMeetingInput) {
    return this.meetings.start(this.uid(req), body);
  }

  // Quick meeting: start in one click, add the details after resuming.
  @Post('quick/start')
  startQuick(@Request() req: any) {
    return this.meetings.startQuick(this.uid(req));
  }

  @Get('quick/pending')
  pendingQuick(@Request() req: any) {
    return this.meetings.pendingQuick(this.uid(req));
  }

  @Post('quick/:breakLogId/details')
  saveQuickDetails(@Request() req: any, @Param('breakLogId') breakLogId: string, @Body() body: QuickMeetingDetailsInput) {
    return this.meetings.saveQuickDetails(this.uid(req), breakLogId, body);
  }

  /** Notes typed on the frozen screen during a quick meeting, before it has details. */
  @Post('quick/:breakLogId/notes')
  saveQuickNotes(@Request() req: any, @Param('breakLogId') breakLogId: string, @Body() body: { notes?: string }) {
    return this.meetings.saveQuickNotes(this.uid(req), breakLogId, body?.notes ?? '');
  }

  @Get('active')
  active(@Request() req: any) {
    return this.meetings.active(this.uid(req));
  }

  @Get('planned')
  planned(@Request() req: any) {
    return this.meetings.plannedLater(this.uid(req));
  }

  @Get('invites')
  invites(@Request() req: any) {
    return this.meetings.invites(this.uid(req));
  }

  /** Every meeting note this person wrote or can read, newest first (Quick access › Meeting notes). */
  @Get('my-notes')
  myNotes(@Request() req: any) {
    return this.meetings.myNotes(this.uid(req));
  }

  @Get('approvals')
  approvals(@Request() req: any) {
    return this.meetings.approvals(this.uid(req));
  }

  @Post(':id/respond')
  respond(@Request() req: any, @Param('id') id: string, @Body() body: { accept?: boolean }) {
    return this.meetings.respond(this.uid(req), id, body?.accept === true);
  }

  @Post(':id/leave')
  leave(@Request() req: any, @Param('id') id: string) {
    return this.meetings.leave(this.uid(req), id);
  }

  /** The meeting's shared notes (minutes): anyone in the meeting can write them. */
  @Post(':id/notes')
  saveNotes(@Request() req: any, @Param('id') id: string, @Body() body: { notes?: string }) {
    return this.meetings.saveNotes(this.uid(req), id, body?.notes ?? '');
  }

  @Post(':id/cancel')
  cancel(@Request() req: any, @Param('id') id: string) {
    return this.meetings.cancel(this.uid(req), id);
  }

  @Post(':id/decide')
  decide(@Request() req: any, @Param('id') id: string, @Body() body: { approve?: boolean }) {
    return this.meetings.decide(this.uid(req), id, body?.approve === true);
  }
}
