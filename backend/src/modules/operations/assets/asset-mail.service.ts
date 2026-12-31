import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service';
import { HierarchyApprovalService } from '../../../common/services/hierarchy-approval.service';
import { EmailService } from '../../platform/email/email.service';
import { CONDITION_LABEL } from './asset-ticket-rules';

/** Who receives asset tickets. Seeded with Shubham's HR/admin login; stored as work emails. */
export const ASSET_TICKET_HANDLERS_KEY = 'assets.ticketHandlers';

/**
 * Summary emails for asset tickets and asset forms. One email per event, never one
 * per item, and a failed email never undoes the action that caused it.
 *  - HR (ticket handlers): a ticket is raised; a handover form is submitted.
 *  - The person's team lead and department manager: a ticket is raised; it is finished, with
 *    the result; an asset form HR sent without a ticket is completed.
 */
@Injectable()
export class AssetMailService {
  private readonly logger = new Logger(AssetMailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly hierarchy: HierarchyApprovalService,
    private readonly config: ConfigService,
  ) {}

  url(path: string) {
    return `${this.config.get<string>('FRONTEND_URL', 'http://localhost:3000').replace(/\/$/, '')}${path}`;
  }

  /** Active Apex users who handle asset tickets. */
  async handlers() {
    const row = await this.prisma.appSetting.findUnique({ where: { key: ASSET_TICKET_HANDLERS_KEY } });
    const emails = Array.isArray((row?.value as any)?.emails) ? ((row!.value as any).emails as unknown[]).filter((e): e is string => typeof e === 'string' && Boolean(e.trim())) : [];
    if (!emails.length) return [];
    const users = await this.prisma.user.findMany({
      where: { isActive: true, OR: emails.map((email) => ({ email: { equals: email.trim(), mode: 'insensitive' as const } })) },
      select: { id: true, name: true, email: true, departmentId: true, role: { select: { name: true } } },
    });
    // The first email in the setting receives new tickets, whatever order the database returns.
    const order = emails.map((email) => email.trim().toLowerCase());
    return users.sort((a, b) => order.indexOf(a.email.toLowerCase()) - order.indexOf(b.email.toLowerCase()));
  }

  /**
   * The person's team lead and department manager (no admin fallback): who gets told, not who approves.
   * Team lead: the approval hierarchy. Manager: the profile's reporting manager (stored as an
   * employee ID, an email or a name), else whoever manages the person's department.
   */
  async teamLeadAndManager(userId: string) {
    const chain = await this.hierarchy.resolveApproverChainFor(userId).catch(() => []);
    const ids = new Set(chain.filter((person) => person.tier === 'TEAM_LEAD' || person.tier === 'MANAGER').map((person) => person.id));
    if (!chain.some((person) => person.tier === 'MANAGER')) {
      const manager = await this.managerOf(userId);
      if (manager) ids.add(manager);
    }
    ids.delete(userId);
    if (!ids.size) return [];
    return this.prisma.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { id: true, name: true, email: true } });
  }

  /**
   * Who approves first on New item, Replacement and Give to a colleague (Block 7 item 8):
   * the MANAGER tier of the reporting hierarchy (HierarchyApprovalService, the chain the
   * leave Manager-review stage and regularisation use: User.reportingManager by employee ID),
   * else the same fallback teamLeadAndManager uses (reportingManager by ID, email or name,
   * then whoever manages the person's department). Never a team lead, never the person,
   * never an inactive account: null then, and the request goes straight to HR.
   */
  async managerFor(userId: string): Promise<{ id: string; name: string } | null> {
    const chain = await this.hierarchy.resolveApproverChainFor(userId).catch(() => []);
    const managerId = chain.find((person) => person.tier === 'MANAGER' && person.id !== userId)?.id ?? (await this.managerOf(userId));
    if (!managerId || managerId === userId) return null;
    const manager = await this.prisma.user.findFirst({ where: { id: managerId, isActive: true }, select: { id: true, name: true } });
    return manager ? { id: manager.id, name: String(manager.name ?? '').trim() } : null;
  }

  private async managerOf(userId: string): Promise<string | null> {
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { reportingManager: true, departmentId: true } });
    const ref = person?.reportingManager?.trim();
    if (ref) {
      const byRef = await this.prisma.user.findFirst({
        where: { isActive: true, id: { not: userId }, OR: [{ employeeId: ref }, { email: { equals: ref, mode: 'insensitive' } }, { name: { equals: ref, mode: 'insensitive' } }] },
        select: { id: true },
      });
      if (byRef) return byRef.id;
    }
    if (!person?.departmentId) return null;
    const access = await this.prisma.managerDeptAccess.findFirst({
      where: { departmentId: person.departmentId, managerId: { not: userId }, manager: { isActive: true } },
      orderBy: { createdAt: 'asc' }, select: { managerId: true },
    });
    return access?.managerId ?? null;
  }

  private async send(people: Array<{ email: string | null }>, subject: string, input: Parameters<EmailService['sendSummary']>[2]) {
    const emails = [...new Set(people.map((person) => person.email?.trim().toLowerCase()).filter((email): email is string => Boolean(email)))];
    for (const to of emails) {
      try {
        await this.email.sendSummary(to, subject, input);
      } catch (error: any) {
        this.logger.warn(`Asset email "${subject}" to ${to} failed: ${error?.message}`);
      }
    }
  }

  /**
   * A ticket was raised: the team lead and manager are told by email. HR gets the Apex
   * notification (the ticket is assigned to them); HR's emails start when it is 1 day old
   * (see asset-ticket-reminders.ts).
   */
  async ticketRaised(input: { requesterId: string; requesterName: string; ticketCode: string; ticketId: string; kindLabel: string; title: string; lines: string[] }) {
    const subject = `Asset ticket ${input.ticketCode}: ${input.kindLabel} from ${input.requesterName}`;
    const [hr, leads] = await Promise.all([this.handlers(), this.teamLeadAndManager(input.requesterId)]);
    await this.send(leads.filter((person) => !hr.some((handler) => handler.id === person.id)), subject, {
      heading: `${input.kindLabel}: ${input.title}`, intro: `For your information: ${input.requesterName} raised an asset ticket to HR.`, lines: input.lines,
    });
  }

  /** The ticket is finished (done, rejected or cancelled): the team lead and manager are told the result. */
  async ticketFinished(input: { requesterId: string; requesterName: string; ticketCode: string; kindLabel: string; result: string; lines: string[] }) {
    const [hr, leads] = await Promise.all([this.handlers(), this.teamLeadAndManager(input.requesterId)]);
    await this.send(leads.filter((person) => !hr.some((handler) => handler.id === person.id)), `Asset ticket ${input.ticketCode} from ${input.requesterName} is finished`, {
      heading: input.result, intro: `For your information: ${input.requesterName}'s request to HR (${input.kindLabel}) is finished.`, lines: input.lines,
    });
  }

  /** True when an email provider is configured. */
  get canSend() {
    return this.email.canSend;
  }

  /** One morning email to an HR handler listing every asset ticket waiting for their decision. */
  async hrReminder(to: string, tickets: Array<{ ticketCode: string; line: string }>): Promise<boolean> {
    const count = tickets.length;
    try {
      return await this.email.sendSummary(to, `Reminder: ${count} asset ${count === 1 ? 'ticket is' : 'tickets are'} waiting for your decision`, {
        heading: 'Asset tickets waiting for you',
        intro: `${count === 1 ? 'This asset ticket is' : 'These asset tickets are'} still waiting to be approved or rejected.`,
        lines: tickets.map((ticket) => ticket.line),
        button: { text: 'Open asset requests', url: this.url('/hrms?section=hr-approvals&view=assets') },
      });
    } catch (error: any) {
      this.logger.warn(`Asset ticket reminder to ${to} failed: ${error?.message}`);
      return false;
    }
  }

  /** A handover form was submitted: HR gets one summary with each asset's condition and note. */
  async handoverSubmitted(formId: string) {
    const form = await this.prisma.assetForm.findUnique({ where: { id: formId }, include: { items: { where: { active: true }, orderBy: { position: 'asc' } } } });
    if (!form || form.purpose !== 'HANDOVER') return;
    const lines = form.items.map((item) => `${item.assetCode ?? item.enteredAssetCode ?? 'Asset'}${item.assetTypeName ? ` ${item.assetTypeName}` : ''}: ${CONDITION_LABEL[(item.employeeCondition ?? '').toUpperCase()] ?? item.employeeCondition ?? 'condition not given'}${item.employeeRemark ? ` (${item.employeeRemark})` : ''}`);
    await this.send(await this.handlers(), `${form.recipientName} handed over assets (${form.formCode})`, {
      heading: `Handover ${form.formCode}`, intro: `${form.recipientName} submitted a handover form. Check the assets in to finish it.`, lines,
      button: { text: 'Open form', url: this.url(`/asset-forms/${form.id}`) },
    });
  }

  /** A form sent without a ticket is complete: the person's team lead and manager are told what was issued or returned. */
  async formCompleted(formId: string) {
    const form = await this.prisma.assetForm.findUnique({ where: { id: formId }, include: { items: { orderBy: { position: 'asc' } } } });
    // A form from a ticket: they get one message with the result when the ticket finishes (ticketFinished).
    if (!form || form.status !== 'COMPLETED' || form.assetRequestId) return;
    const isAssign = form.purpose === 'ASSIGN';
    const done = form.items.filter((item) => isAssign ? item.outcome === 'ASSIGNED' : ['RETURNED', 'SENT_TO_REPAIR'].includes(item.outcome ?? ''));
    if (!done.length) return;
    const lines = done.map((item) => `${item.assetCode ?? 'Asset'}${item.assetTypeName ? ` ${item.assetTypeName}` : ''}${item.brandModel ? `, ${item.brandModel}` : ''}`);
    await this.send(await this.teamLeadAndManager(form.recipientId), `${form.recipientName} ${isAssign ? 'received' : 'returned'} assets (${form.formCode})`, {
      heading: isAssign ? 'Assets issued' : 'Assets returned',
      intro: isAssign ? `For your information: ${form.recipientName} has received these assets.` : `For your information: ${form.recipientName} has handed these assets back to HR.`,
      lines,
    });
  }
}
