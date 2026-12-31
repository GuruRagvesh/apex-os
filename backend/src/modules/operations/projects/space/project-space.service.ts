import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProjectNoteKind, ProjectStatus } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { EventLoggerService, OperationalAction } from '../../../../common/services/event-logger.service';
import { TicketAccessService } from '../../../../common/services/ticket-access.service';
import { isAdminRole } from '../../../../common/services/view-scope';
import { ACTIVITY_SELECT, lastActivityAt } from '../../../../common/tickets/ticket-activity';
import { dueState, isAccepted, isDueThisWeek } from '../../../../common/tickets/ticket-due';
import { UploadsService } from '../../../platform/uploads/uploads.service';
import { ProjectsService } from '../projects.service';
import { ProjectLinksService } from './project-links.service';

const MAX_NOTE = 5000;
const OPEN = ['OPEN', 'IN_PROGRESS'];
const PERSON = { select: { id: true, name: true } } as const;
const NOTE_SELECT = { id: true, kind: true, body: true, pinned: true, createdAt: true, updatedAt: true, author: PERSON } satisfies Prisma.ProjectNoteSelect;
type NoteRow = Prisma.ProjectNoteGetPayload<{ select: typeof NOTE_SELECT }>;

export interface TimelineItem { id: string; kind: 'EVENT' | 'NOTE' | 'FILE' | 'SALES' | 'PROJECT'; at: Date; actor: string | null; text?: string; event?: unknown }

/**
 * One project's own page: its client and deal, its numbers, notes, files,
 * stages and timeline. Every method starts at open(), which applies the same
 * visibility rule as the Projects list.
 */
@Injectable()
export class ProjectSpaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly projects: ProjectsService,
    private readonly ticketAccess: TicketAccessService,
    private readonly links: ProjectLinksService,
    private readonly uploads: UploadsService,
    private readonly events: EventLoggerService,
  ) {}

  /** The project, if this person may see it; its hidden link ids stay on the server. */
  private async open(id: string, user: any) {
    const { id: projectId, canEdit } = await this.projects.assertVisible(id, user);
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { id: true, status: true, createdAt: true, clientId: true, dealId: true } });
    return { ...project, canEdit };
  }

  private async openForWrite(id: string, user: any) {
    const project = await this.open(id, user);
    if (project.status === ProjectStatus.ARCHIVED) throw new BadRequestException('This project is archived. Restore it to make changes.');
    return project;
  }

  async overview(id: string, user: any) {
    const project = await this.open(id, user);
    const now = this.tva.now();
    const [shown, sales, tickets] = await Promise.all([
      this.links.describe(project, user),
      project.canEdit ? this.links.hasSalesAccess(user) : false,
      this.prisma.ticket.findMany({
        where: { projectId: project.id },
        select: {
          ...ACTIVITY_SELECT, status: true, dueDate: true, isBlocked: true, reworkCount: true, assignedToId: true,
          reviewCycles: { select: { decision: true, reviewerId: true } },
          _count: { select: { requests: { where: { status: 'PENDING' } } } },
        },
      }),
    ]);
    const numbers = { dueThisWeek: 0, late: 0, stale: 0, noDueDate: 0, sentBack: 0, waitingForDecision: 0, accepted: 0 };
    for (const t of tickets) {
      const facts = { ...t, lastActivityAt: lastActivityAt(t, now) };
      const { state } = dueState(facts, now);
      if (state === 'LATE') numbers.late += 1;
      if (state === 'STALE') numbers.stale += 1;
      if (state === 'NO_DUE_DATE') numbers.noDueDate += 1;
      if (isDueThisWeek(facts, now)) numbers.dueThisWeek += 1;
      if (OPEN.includes(t.status) && t.reworkCount > 0) numbers.sentBack += 1;
      if (t.status === 'REVIEW' || (OPEN.includes(t.status) && t._count.requests > 0)) numbers.waitingForDecision += 1;
      if (isAccepted(t)) numbers.accepted += 1;
    }
    return { ...shown, canEdit: project.canEdit, canLink: sales, numbers };
  }

  async linkOptions(id: string, search: unknown, user: any) {
    await this.open(id, user);
    return this.links.options(search, user);
  }

  async setLinks(id: string, body: any, user: any) {
    const project = await this.openForWrite(id, user);
    if (!project.canEdit) throw new ForbiddenException('You do not have permission to edit this project');
    const data = await this.links.resolve(body ?? {}, project, user);
    await this.prisma.project.update({ where: { id: project.id }, data });
    // Says that the link changed, never to which deal: everyone on the project reads this.
    this.log(project.id, user, { action: 'LINKS_CHANGED' });
    return this.links.describe(data, user);
  }

  // ── Notes and decisions ───────────────────────────────────────────────────

  async notes(id: string, user: any) {
    const project = await this.open(id, user);
    const rows = await this.prisma.projectNote.findMany({ where: { projectId: project.id }, select: NOTE_SELECT, orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }] });
    return rows.map((n) => this.noteView(n, project.canEdit, user));
  }

  async addNote(id: string, body: any, user: any) {
    const project = await this.openForWrite(id, user);
    const kind = body?.kind ?? ProjectNoteKind.NOTE;
    if (!Object.values(ProjectNoteKind).includes(kind)) throw new BadRequestException('Choose Note or Decision.');
    const note = await this.prisma.projectNote.create({ data: { projectId: project.id, authorId: user.id, kind, body: this.noteBody(body?.body) }, select: NOTE_SELECT });
    return this.noteView(note, project.canEdit, user);
  }

  /** The words belong to the author; a project editor may pin. */
  async updateNote(id: string, noteId: string, body: any, user: any) {
    const project = await this.openForWrite(id, user);
    const note = await this.findNote(project.id, noteId);
    const isAuthor = note.author.id === user.id;
    const data: Prisma.ProjectNoteUpdateInput = {};
    if (body?.body !== undefined) {
      if (!isAuthor) throw new ForbiddenException('Only the person who wrote this can change it.');
      data.body = this.noteBody(body.body);
    }
    if (body?.pinned !== undefined) {
      if (!isAuthor && !project.canEdit) throw new ForbiddenException('Only the author or a project editor can pin this.');
      if (typeof body.pinned !== 'boolean') throw new BadRequestException('Pinned must be true or false.');
      data.pinned = body.pinned;
    }
    return this.noteView(await this.prisma.projectNote.update({ where: { id: note.id }, data, select: NOTE_SELECT }), project.canEdit, user);
  }

  async deleteNote(id: string, noteId: string, user: any) {
    const project = await this.openForWrite(id, user);
    const note = await this.findNote(project.id, noteId);
    if (note.author.id !== user.id && !isAdminRole(user)) throw new ForbiddenException('Only the person who wrote this can delete it.');
    await this.prisma.projectNote.delete({ where: { id: note.id } });
    this.log(project.id, user, { action: note.kind === 'DECISION' ? 'DECISION_DELETED' : 'NOTE_DELETED' });
    return { success: true };
  }

  private async findNote(projectId: string, noteId: string) {
    const note = await this.prisma.projectNote.findFirst({ where: { id: noteId, projectId }, select: NOTE_SELECT });
    if (!note) throw new NotFoundException('Note not found');
    return note;
  }

  private noteBody(raw: unknown): string {
    const body = typeof raw === 'string' ? raw.trim() : '';
    if (!body) throw new BadRequestException('Write something first.');
    if (body.length > MAX_NOTE) throw new BadRequestException(`Keep it under ${MAX_NOTE} characters.`);
    return body;
  }

  private noteView(n: NoteRow, canEditProject: boolean, user: any) {
    const isAuthor = n.author.id === user.id;
    return { ...n, canEdit: isAuthor, canPin: isAuthor || canEditProject, canDelete: isAuthor || isAdminRole(user) };
  }

  // ── Files ─────────────────────────────────────────────────────────────────

  /** Project files, and the attachments of every ticket of the project this person may open. */
  async files(id: string, user: any) {
    const project = await this.open(id, user);
    const ofProject = { ticket: { projectId: project.id } };
    const [own, attachments, all] = await Promise.all([
      this.prisma.projectFile.findMany({ where: { projectId: project.id }, select: { id: true, filename: true, size: true, mimeType: true, createdAt: true, uploadedBy: PERSON } }),
      this.prisma.attachment.findMany({
        where: { AND: [ofProject, { ticket: isAdminRole(user) ? {} : await this.ticketAccess.buildTicketWhereForUser({}, user) }] },
        select: { id: true, filename: true, size: true, mimeType: true, createdAt: true, uploadedBy: PERSON, ticket: { select: { id: true, ticketId: true, title: true } } },
      }),
      this.prisma.attachment.count({ where: ofProject }),
    ]);
    const files = [
      ...own.map((f) => ({ ...f, source: 'PROJECT' as const, ticket: null, canDelete: f.uploadedBy.id === user.id || isAdminRole(user) })),
      ...attachments.map((f) => ({ ...f, source: 'TICKET' as const, canDelete: false })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return { files, hidden: all - attachments.length };
  }

  async addFile(id: string, file: Express.Multer.File | undefined, user: any) {
    if (!file) throw new BadRequestException('Choose a file.');
    const project = await this.openForWrite(id, user);
    const url = await this.uploads.storeProjectFile(project.id, file);
    try {
      return await this.prisma.projectFile.create({
        data: { projectId: project.id, uploadedById: user.id, filename: file.originalname, url, size: file.size, mimeType: file.mimetype },
        select: { id: true, filename: true, size: true, mimeType: true, createdAt: true },
      });
    } catch (err) {
      await this.uploads.discardStoredFile(url).catch(() => undefined);
      throw err;
    }
  }

  async readFile(id: string, fileId: string, user: any) {
    const project = await this.open(id, user);
    const file = await this.findFile(project.id, fileId);
    return { filename: file.filename, ...(await this.uploads.readAttachment(file)) };
  }

  async deleteFile(id: string, fileId: string, user: any) {
    const project = await this.openForWrite(id, user);
    const file = await this.findFile(project.id, fileId);
    if (file.uploadedById !== user.id && !isAdminRole(user)) throw new ForbiddenException('Only the person who added this file can delete it.');
    await this.prisma.projectFile.delete({ where: { id: file.id } });
    await this.uploads.discardStoredFile(file.url).catch(() => undefined);
    this.log(project.id, user, { action: 'FILE_DELETED' });
    return { success: true };
  }

  private async findFile(projectId: string, fileId: string) {
    const file = await this.prisma.projectFile.findFirst({ where: { id: fileId, projectId } });
    if (!file) throw new NotFoundException('File not found');
    return file;
  }

  // ── Board ─────────────────────────────────────────────────────────────────

  /** Moves a ticket to a stage of its own project (null: no stage). Anyone who may update the ticket may do it. */
  async setTicketStage(id: string, ticketId: string, stageId: unknown, user: any) {
    const project = await this.openForWrite(id, user);
    if (stageId !== null && typeof stageId !== 'string') throw new BadRequestException('Choose a stage.');
    const ticket = await this.prisma.ticket.findFirst({ where: { id: ticketId, projectId: project.id }, include: { assignees: true, projectStage: { select: { name: true } } } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    const stage = stageId ? await this.prisma.projectStage.findFirst({ where: { id: stageId, projectId: project.id }, select: { id: true, name: true } }) : null;
    if (stageId && !stage) throw new NotFoundException('Stage not found');
    await this.ticketAccess.assertCanUpdateTicket(user, ticket, {});
    const next = stage?.id ?? null;
    if (next === ticket.projectStageId) return { id: ticket.id, projectStageId: next };
    await this.prisma.$transaction([
      this.prisma.ticket.update({ where: { id: ticket.id }, data: { projectStageId: next } }),
      this.prisma.ticketHistory.create({ data: { ticketId: ticket.id, field: 'project stage', oldValue: ticket.projectStage?.name ?? null, newValue: stage?.name ?? null, changedById: user.id } }),
    ]);
    return { id: ticket.id, projectStageId: next };
  }

  // ── Timeline ──────────────────────────────────────────────────────────────

  /**
   * Built from what is already stored, each time it is read.
   * shortcut: entries of the same millisecond are kept on one page, so a page can run a little over `limit`.
   */
  async timeline(id: string, query: { before?: string; limit?: string }, user: any): Promise<{ items: TimelineItem[]; next: string | null }> {
    const project = await this.open(id, user);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const before = query.before ? new Date(query.before) : undefined;
    if (before && Number.isNaN(before.getTime())) throw new BadRequestException('That date is not valid.');
    const take = limit + 1;
    const older = before ? { lt: before } : undefined;
    const [events, notes, files, sales] = await Promise.all([
      // The project's own creation has its own entry below, also for projects older than the event log.
      this.projects.activityOf(project.id, take, { timestamp: older, action: { not: OperationalAction.PROJECT_CREATED } }),
      this.prisma.projectNote.findMany({ where: { projectId: project.id, createdAt: older }, orderBy: { createdAt: 'desc' }, take, select: NOTE_SELECT }),
      this.prisma.projectFile.findMany({ where: { projectId: project.id, createdAt: older }, orderBy: { createdAt: 'desc' }, take, select: { id: true, filename: true, createdAt: true, uploadedBy: PERSON } }),
      this.links.salesActivity(project.dealId, user, before, take),
    ]);
    const all: TimelineItem[] = [
      ...events.map((e) => ({ id: `event:${e.id}`, kind: 'EVENT' as const, at: e.timestamp, actor: e.actor?.name ?? null, event: e })),
      ...notes.map((n) => ({ id: `note:${n.id}`, kind: 'NOTE' as const, at: n.createdAt, actor: n.author.name, text: `${n.kind === 'DECISION' ? 'Decision' : 'Note'}: ${n.body}` })),
      ...files.map((f) => ({ id: `file:${f.id}`, kind: 'FILE' as const, at: f.createdAt, actor: f.uploadedBy.name, text: `added the file ${f.filename}` })),
      ...sales.map((s) => ({ ...s, kind: 'SALES' as const })),
      ...(!before || project.createdAt < before ? [{ id: `project:${project.id}`, kind: 'PROJECT' as const, at: project.createdAt, actor: null, text: 'Project created' }] : []),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
    let end = Math.min(limit, all.length);
    while (end > 0 && end < all.length && all[end].at.getTime() === all[end - 1].at.getTime()) end += 1;
    const items = all.slice(0, end);
    return { items, next: end < all.length ? items[end - 1].at.toISOString() : null };
  }

  private log(projectId: string, user: any, metadata: Record<string, unknown>) {
    this.events.log({ actorId: user.id, entityType: 'Project', entityId: projectId, action: OperationalAction.PROJECT_UPDATED, metadata }).catch(() => {});
  }
}
