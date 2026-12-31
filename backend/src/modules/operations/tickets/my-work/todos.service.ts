import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { TodoItem } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { companyDay, dueDayEnd, dueState } from '../../../../common/tickets/ticket-due';
import { assertBusinessDate } from '../../../platform/insights/insights-period';
import { TicketsService } from '../tickets.service';
import { boxOf } from './my-work.rules';
import { MyWorkService } from './my-work.service';
import { CreateTodoDto, UpdateTodoDto } from './todos.dto';

/** A person's own to-dos. Every read and write is by owner: nobody else, admins included, can reach one. */
@Injectable()
export class TodosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly myWork: MyWorkService,
    private readonly tickets: TicketsService,
  ) {}

  /** The caller's open to-dos, each with the My work box it belongs in. Earliest date first, no date last. */
  async mine(user: any) {
    const now = this.tva.now();
    const [rows, urgentUntil] = await Promise.all([
      this.prisma.todoItem.findMany({ where: { userId: user.id, status: 'OPEN' }, orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }] }),
      this.myWork.urgentUntil(user.id, now),
    ]);
    return {
      todos: rows.map((row) => {
        // The ticket rules, with the person's own mark as the importance. Edits are not recorded, so a to-do is late, never stale.
        const facts = { status: 'OPEN', dueDate: row.dueAt, isBlocked: false, lastActivityAt: now, priority: row.important ? 'HIGH' : 'MEDIUM', reworkCount: 0, hasClient: false };
        return { id: row.id, title: row.title, notes: row.notes, important: row.important, due: dueState(facts, now), box: boxOf(facts, now, urgentUntil) };
      }),
    };
  }

  async create(dto: CreateTodoDto, user: any) {
    const { id } = await this.prisma.todoItem.create({
      data: { userId: user.id, title: dto.title, notes: dto.notes || null, dueAt: this.dueAt(dto.dueDate), important: dto.important ?? false },
    });
    return { id };
  }

  async update(id: string, dto: UpdateTodoDto, user: any) {
    const todo = await this.own(id, user);
    if (todo.ticketId) throw new ConflictException('This to-do is a ticket now.');
    await this.prisma.todoItem.update({
      where: { id },
      data: {
        title: dto.title, important: dto.important, status: dto.status,
        notes: dto.notes === undefined ? undefined : dto.notes || null,
        dueAt: dto.dueDate === undefined ? undefined : this.dueAt(dto.dueDate, todo.dueAt),
        doneAt: dto.status === undefined ? undefined : dto.status === 'DONE' ? this.tva.now() : null,
      },
    });
    return { id };
  }

  /**
   * Makes the owner's own ticket from a to-do, by the normal rules for a new ticket. The priority is always the
   * default: a mark on one's own to-do does not make a ticket important.
   */
  async toTicket(id: string, user: any): Promise<{ id: string; ticketId: string }> {
    const todo = await this.own(id, user);
    // Taken first, so two taps cannot make two tickets; given back when the ticket is refused.
    const { count } = await this.prisma.todoItem.updateMany({ where: { id, status: 'OPEN', ticketId: null }, data: { status: 'DONE', doneAt: this.tva.now() } });
    if (!count) throw new ConflictException('This to-do is no longer open.');
    let ticket: any;
    try {
      ticket = await this.tickets.create({
        title: todo.title, description: todo.notes, type: 'TASK', priority: 'MEDIUM', departmentId: user.departmentId,
        assignedToId: user.id, assigneeIds: [user.id], dueDate: todo.dueAt ? companyDay(todo.dueAt) : null,
      }, user.id, user);
    } catch (error) {
      await this.prisma.todoItem.update({ where: { id }, data: { status: 'OPEN', doneAt: null } });
      throw error;
    }
    await this.prisma.todoItem.update({ where: { id }, data: { ticketId: ticket.id } });
    return { id: ticket.id, ticketId: ticket.ticketId };
  }

  private async own(id: string, user: any): Promise<TodoItem> {
    const todo = await this.prisma.todoItem.findFirst({ where: { id, userId: user.id } });
    if (!todo) throw new NotFoundException('To-do not found');
    return todo;
  }

  /** The end of the due day. A date that has passed is refused, unless the to-do already had it. */
  private dueAt(day: string | null | undefined, current?: Date | null): Date | null {
    if (!day) return null;
    assertBusinessDate(day, 'The due date');
    if (day < companyDay(this.tva.now()) && !(current && companyDay(current) === day)) throw new BadRequestException('Choose today or a later date.');
    return new Date(dueDayEnd(day).getTime() - 1000);
  }
}
