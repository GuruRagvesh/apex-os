import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { SalesCrmFileService } from '../common/sales-crm-file.service';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { leadAccessInclude } from '../leads/lead-includes';
import { toFollowupView } from '../leads/lead-response.mapper';
import { sniffVoiceNote } from './voice-note-content';
import { CRM_PERSON } from '../common/sales-crm-person';

const CREATED_BY = CRM_PERSON;
const VOICE_FILE = { select: { id: true, storageKind: true, storageKey: true, fileName: true, mimeType: true, sizeBytes: true } };

@Injectable()
export class FollowupVoiceNotesService {
  private readonly logger = new Logger(FollowupVoiceNotesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly files: SalesCrmFileService,
    private readonly audit: SalesCrmAuditService,
  ) {}

  /** One message for every denial (no follow-up, no note, not allowed to see it): a refusal never confirms a recording exists. */
  private notFound() { return new NotFoundException('Voice note not found.'); }

  /** Same rule as the follow-up text redaction: owner, admin, or the follow-up's creator. */
  private canAccess(lead: any, followup: any, user: any) {
    return this.policy.canViewActivitySensitive(lead, user) || followup.createdById === user?.id;
  }

  private auditNote(tx: any, operation: 'uploaded' | 'replaced' | 'removed', leadId: string, followupId: string, user: any, durationSeconds?: number) {
    // Ids, actor and operation only: never audio, storage keys, URLs or credentials.
    return this.audit.record({ actorId: user.id, action: `crm.followup.voice_note_${operation}`, entityType: 'sales_crm.followup', entityId: followupId, metadata: { leadId, followupId, operation, ...(durationSeconds ? { durationSeconds } : {}) } }, tx);
  }

  async upload(leadId: string, followupId: string, file: Express.Multer.File | undefined, durationValue: string | number | undefined, user: any) {
    if (!file?.buffer?.length) throw new BadRequestException('Record a voice note before uploading.');
    const durationSeconds = Math.ceil(Number(durationValue));
    if (!Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > 300) throw new BadRequestException('Voice notes must be between 1 second and 5 minutes.');
    const detected = sniffVoiceNote(file.buffer);
    if (!detected) throw new BadRequestException('Use a WebM, OGG, MP4 or MP3 voice recording.');
    const lead = await this.access.findAccessibleLead(leadId, user, leadAccessInclude(user), 'write');
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('Only the lead owner or an admin can add a voice note.');

    const existing: any = await this.prisma.followUp.findFirst({ where: { id: followupId, leadId }, include: { createdBy: CREATED_BY, voiceNoteFile: VOICE_FILE } } as any);
    if (!existing) throw new NotFoundException('Follow-up not found on this lead.');

    const stored: any = await this.files.store('followups', followupId, { ...file, mimetype: detected.mimeType, originalname: `voice-note.${detected.extension}` }, user.id);
    try {
      await this.prisma.$transaction(async (tx: any) => {
        await tx.followUp.update({ where: { id: followupId }, data: { voiceNoteFileId: stored.id, voiceNoteDurationSec: durationSeconds } });
        await this.auditNote(tx, existing.voiceNoteFile ? 'replaced' : 'uploaded', leadId, followupId, user, durationSeconds);
      });
    } catch (error) {
      await this.cleanup(stored);
      throw error;
    }
    if (existing.voiceNoteFile) await this.cleanup(existing.voiceNoteFile);
    const updated: any = await this.prisma.followUp.findUniqueOrThrow({ where: { id: followupId }, include: { createdBy: CREATED_BY, voiceNoteFile: VOICE_FILE } } as any);
    return toFollowupView(updated, lead, user, this.policy);
  }

  async read(leadId: string, followupId: string, user: any) {
    const lead = await this.access.findAccessibleLead(leadId, user, leadAccessInclude(user), 'read'); // 404 when out of scope
    const followup: any = await this.prisma.followUp.findFirst({ where: { id: followupId, leadId }, include: { voiceNoteFile: VOICE_FILE } } as any);
    if (!followup?.voiceNoteFile || !this.canAccess(lead, followup, user)) throw this.notFound();
    const buffer = await this.files.readStored(followup.voiceNoteFile);
    return { buffer, fileName: followup.voiceNoteFile.fileName, mimeType: followup.voiceNoteFile.mimeType, sizeBytes: Number(followup.voiceNoteFile.sizeBytes) };
  }

  async remove(leadId: string, followupId: string, user: any) {
    const lead = await this.access.findAccessibleLead(leadId, user, leadAccessInclude(user), 'write');
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('Only the lead owner or an admin can remove a voice note.');
    const followup: any = await this.prisma.followUp.findFirst({ where: { id: followupId, leadId }, include: { voiceNoteFile: VOICE_FILE } } as any);
    if (!followup) throw new NotFoundException('Follow-up not found on this lead.');
    if (!followup.voiceNoteFile) return { success: true };
    await this.prisma.$transaction(async (tx: any) => {
      await tx.followUp.update({ where: { id: followupId }, data: { voiceNoteFileId: null, voiceNoteDurationSec: null } });
      await this.auditNote(tx, 'removed', leadId, followupId, user);
    });
    await this.cleanup(followup.voiceNoteFile);
    return { success: true };
  }

  /** The database is already consistent; a failed object removal is logged (no storage detail) for operator reconciliation. */
  private async cleanup(file: any) {
    await this.files.removeStored(file).catch((error: any) => this.logger.error(`ORPHANED_VOICE_NOTE file=${file?.id}: object removal failed (${error?.message ?? 'unknown error'}); the sales_crm_files row is kept for reconciliation`));
  }
}
