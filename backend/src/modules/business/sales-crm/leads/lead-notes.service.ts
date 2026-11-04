import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { CreateNoteDto } from './dto/create-note.dto';
import { LeadAccessPolicy } from './lead-access.policy';
import { recordActivityMonotonically } from './lead-activity-clock';
import { leadAccessInclude } from './lead-includes';
import { containsSensitiveText, toNoteView } from './lead-response.mapper';

/** Lead notes (ported from the standalone CRM's addNote): the note and a matching "Note" activity. */
@Injectable()
export class LeadNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly events: SalesCrmEventsService,
  ) {}

  async add(id: string, dto: CreateNoteDto, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, leadAccessInclude(user), 'write');
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('Only the lead owner or an admin can add a note to this lead');
    const body = dto.body.trim();
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const note = await tx.salesCrmLeadNote.create({
        data: { leadId: id, body, createdById: user.id },
        include: { createdBy: { select: { id: true, name: true } } },
      });
      await tx.leadActivity.create({
        data: { leadId: id, activityType: 'Note', comment: body, stage: lead.leadStage, createdById: user.id, occurredAt: now, containsSensitiveData: containsSensitiveText(body) },
      });
      await recordActivityMonotonically(tx, id, now);
      const envelopes = await this.events.record(tx, {
        eventType: 'lead.note_added', aggregateId: id, actorId: user.id, leadId: id,
        title: 'Note added', message: `A note was added to ${lead.company}`, metadata: { noteId: note.id },
      });
      return { note, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return toNoteView(outcome.note, lead, user, this.policy);
  }
}
