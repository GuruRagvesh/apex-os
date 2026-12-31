import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { EmailService } from '../../platform/email/email.service';
import { NotificationEventService } from '../notifications/notification-event.service';
import { nextAssetCode, typePrefix } from './asset-codes';
import { ENTITY_MAX, readEntityName } from './asset-register-fields';
import { hasLeftCompany, LEFT_COMPANY_STATUSES, leftCompanyMessage } from './asset-states';
import { assetIssuers } from './asset-issuers';
import { REMINDER_LIMIT, reminderDue } from './asset-form-reminders';
import { isOpenForm, RESENDABLE_FORM_STATUSES } from './asset-form-statuses';
import { AssetMailService } from './asset-mail.service';
import { AssetTicketsService } from './asset-tickets.service';
import { AssetTicketItem, formPurposesFor, KIND_OF_REQUEST_TYPE, markLeft, transferFormsMissing } from './asset-ticket-rules';
import { entityOf, FreeAsset, loadFreeAssets, loadHeld, loadIssueNeeds, loadKeepChoices, loadStock } from './asset-ticket-picks';
import { cancelTransferForms, loadTransfer, lockTransfer, moveWhenBothSigned, Transfer } from './asset-transfer';
import { assertNotOnHold } from './asset-ticket-cancel';
import { sniffImageOrPdf } from '../../../shared/storage/private-file.storage';
import { EMPLOYEE_PHOTO_TYPES } from './asset-form-file-rules';
import { AssetFormSignatureDto } from './dto/asset-form-signature.dto';

/**
 * Online asset forms (replace the paper issuance / handover forms).
 *
 * HR only sends the form: purpose (ASSIGN or HANDOVER), SINGLE or MULTIPLE, and
 * the employee. The employee fills in every field, as on paper: their details,
 * the asset types (circles), each asset (picked from the registry by Asset ID,
 * details editable), who issued it, and the acknowledgement tick box.
 *
 *  ASSIGN    On submit, each asset that is free is assigned to the employee at
 *            once. An asset Apex shows as held by someone else (or otherwise not
 *            available) is flagged; HR reviews it and moves it or rejects it.
 *  HANDOVER  On submit, each asset is Return pending. HR checks it in, which
 *            closes the open assignment and frees the asset (or sends it to Repairs).
 *
 * People are Apex accounts (users.id). Every state change runs in one
 * transaction together with its audit row.
 */

export type FormPurpose = 'ASSIGN' | 'HANDOVER';
export type FormScope = 'SINGLE' | 'MULTIPLE';

/** The words on the company's asset form; same as ACK in the frontend's new-asset-forms.tsx. */
export const ACKNOWLEDGEMENT: Record<FormPurpose, (name: string) => string> = {
  ASSIGN: (name) => `I, ${name}, acknowledge that I have received the asset(s) listed above in good condition. I agree to use them responsibly for company work and to return them on resignation, termination or when asked.`,
  HANDOVER: (name) => `I, ${name}, confirm that I have handed back the asset(s) listed above. HR / IT will check them and fill in the return details below.`,
};

/** The same words, naming the colleague on a handover that does not come back to HR. */
const acknowledgement = (purpose: FormPurpose, name: string, transfer?: Transfer | null) => transfer && purpose === 'HANDOVER'
  ? `I, ${name}, confirm that I have handed over the asset(s) listed above to ${transfer.colleagueName}.` : ACKNOWLEDGEMENT[purpose](name);

/** Rental entity on the form → vendor code in the registry (the reverse of entity()). */
const VENDOR_CODES: Record<string, string> = { VRN: 'VRN', 'Dot & Dash': 'DAD' };
const MAX_ITEMS = 25;
/** People in one batch send (forms builder: "several people at once"). */
const MAX_BATCH = 100;
const text = (value: unknown, max = 500) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
};
const isoDate = (value: unknown, field: string) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${field} must be a date like 2026-11-12.`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${field} is not a real date.`);
  return parsed;
};
/** Today's calendar date in the company time zone, stored as a DATE. */
const todayUtc = () => new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())}T00:00:00.000Z`);
const isAdminRole = (actor: any) => ['ADMIN', 'SUPER_ADMIN'].includes(actor?.role?.name ?? actor?.role);
const uniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
const typeKey = (name?: string | null) => (name ?? 'OTHER').trim().toUpperCase();
/** The "Other" items HR approved on a ticket (a cable, a pendrive): not Apex types, and they may have no serial number. */
const otherTypes = (requestedItems: unknown) => ((requestedItems ?? []) as AssetTicketItem[]).filter((item) => item.custom && item.given === true && item.assetType).map((item) => typeKey(item.assetType));

/** Asset IDs for items whose type has no ID prefix of its own (OTH-01, OTH-02 …). */
const OTHER_PREFIX = 'OTH';
const CUSTOM_NAME_MAX = 60;

type Actor = { id: string; name: string; isManager: boolean };
/** An item HR typed on the form because it is not among the asset types. */
type CustomItem = { name: string; serialNumber: string | null };

@Injectable()
export class AssetFormsService {
  private readonly logger = new Logger(AssetFormsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly notifications: NotificationEventService,
    private readonly config: ConfigService,
    @Optional() private readonly mail?: AssetMailService,
    @Optional() private readonly assetTickets?: AssetTicketsService,
  ) {}

  // ── Access ────────────────────────────────────────────────────────────────

  /** isHR is read from the database: older tokens may not carry it. */
  async actor(user: any): Promise<Actor> {
    const row = await this.prisma.user.findUnique({ where: { id: user?.id }, select: { id: true, name: true, isHR: true, isActive: true, role: { select: { name: true } } } });
    if (!row || !row.isActive) throw new ForbiddenException('Your account cannot use asset forms.');
    return { id: row.id, name: row.name.trim(), isManager: row.isHR || isAdminRole(row) };
  }

  private async manager(user: any): Promise<Actor> {
    const actor = await this.actor(user);
    if (!actor.isManager) throw new ForbiddenException('Only HR and admins can send or review asset forms.');
    return actor;
  }

  /** The form's recipient or HR/admin may read it and its pick lists. */
  private async viewer(user: any, id: string) {
    const actor = await this.actor(user);
    const form = await this.find(id);
    if (form.recipientId !== actor.id && !actor.isManager) throw new ForbiddenException('This asset form was sent to someone else.');
    return { actor, form };
  }

  // ── HR: send ──────────────────────────────────────────────────────────────

  async recipients(user: any) {
    await this.manager(user);
    const people = await this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false, organizationParticipation: 'WORKFORCE' },
      select: { id: true, name: true, employeeId: true, email: true, designation: true, department: { select: { id: true, name: true } } },
      orderBy: { name: 'asc' },
    });
    return people.map((person) => ({
      id: person.id, name: person.name.trim(), employeeCode: person.employeeId, email: person.email, designation: person.designation,
      departmentId: person.department?.id ?? null, departmentName: person.department?.name ?? null,
    }));
  }

  /**
   * New asset forms (the forms builder): everyone forms can go to, with what the builder
   * filters on (department, job title, role, joining date, manager), the spare stock to
   * fill issuance forms from, and what each person holds (for return forms).
   */
  async builder(user: any) {
    await this.manager(user);
    const [people, stock, held] = await Promise.all([
      this.prisma.user.findMany({
        where: { isActive: true, isSystemAccount: false, organizationParticipation: 'WORKFORCE' },
        select: { id: true, name: true, employeeId: true, email: true, designation: true, joiningDate: true, reportingManager: true, role: { select: { name: true } }, department: { select: { id: true, name: true } } },
        orderBy: { name: 'asc' },
      }),
      loadStock(this.prisma),
      loadHeld(this.prisma),
    ]);
    // Managers are stored as a name or an email: one lookup for all the emails.
    const emails = [...new Set(people.map((person) => person.reportingManager?.trim()).filter((value): value is string => Boolean(value?.includes('@'))).map((value) => value.toLowerCase()))];
    const named = emails.length ? await this.prisma.user.findMany({ where: { email: { in: emails, mode: 'insensitive' } }, select: { email: true, name: true } }) : [];
    const byEmail = new Map(named.map((person) => [person.email.toLowerCase(), person.name.trim()]));
    const managerOf = (value: string | null) => { const raw = value?.trim(); if (!raw) return null; return raw.includes('@') ? byEmail.get(raw.toLowerCase()) ?? raw : raw; };
    const ids = new Set(people.map((person) => person.id));
    return {
      people: people.map((person) => ({
        id: person.id, name: person.name.trim(), employeeCode: person.employeeId, hasEmail: Boolean(person.email), designation: person.designation,
        departmentId: person.department?.id ?? null, departmentName: person.department?.name ?? null, role: person.role?.name ?? null,
        joiningDate: person.joiningDate ? person.joiningDate.toISOString().slice(0, 10) : null, manager: managerOf(person.reportingManager),
      })),
      stock,
      held: held.filter((asset) => ids.has(asset.holderId)),
    };
  }

  /** HR picks only the purpose, single/multiple and the employee. The employee fills in the rest. */
  async send(user: any, body: any) {
    const actor = await this.manager(user);
    const purpose = this.purpose(body?.purpose);
    const scope = this.scope(body?.scope);
    if (Array.isArray(body?.recipientIds)) return this.sendBatch(actor, purpose, scope, body);
    const recipientId = text(body?.recipientId, 64);
    if (!recipientId) throw new BadRequestException('Choose the employee to send the form to.');
    const recipient = await this.prisma.user.findUnique({
      where: { id: recipientId },
      select: { id: true, name: true, email: true, employeeId: true, designation: true, reportingManager: true, isActive: true, isSystemAccount: true, department: { select: { name: true } } },
    });
    if (!recipient || !recipient.isActive || recipient.isSystemAccount) throw new BadRequestException('That employee is not an active Apex user.');
    if (!recipient.email) throw new BadRequestException('That employee has no email address in Apex.');

    const assetRequestId = body?.assetRequestId ? await this.assetTicketFor(text(body.assetRequestId, 64)!, recipient.id, purpose) : null;

    // From an approved ticket HR may pick the exact assets: they are held (Reserved) for
    // this employee and reach them already filled in, to check and confirm.
    const assetIds: string[] = Array.isArray(body?.assetIds) ? body.assetIds.map((value: unknown) => text(value, 64)).filter(Boolean) : [];
    if (assetIds.length) {
      if (purpose !== 'ASSIGN' || !assetRequestId) throw new BadRequestException('Assets can be picked only for an issuance form sent from an asset ticket.');
      if (new Set(assetIds).size !== assetIds.length) throw new BadRequestException('The same asset is picked twice.');
      if (assetIds.length > MAX_ITEMS) throw new BadRequestException(`A form can hold at most ${MAX_ITEMS} assets.`);
    }
    // Nothing spare for these types: the form goes without them and the request stays open for them.
    const later: string[] = assetRequestId && purpose === 'ASSIGN' && Array.isArray(body?.later) ? body.later.map((value: unknown) => text(value, 100)).filter(Boolean) : [];
    const custom = this.customItems(body?.custom);
    const returning = await this.returningAssets({ [recipient.id]: body?.returns }, [recipient.id], purpose);
    const back = returning.get(recipient.id) ?? [];
    const filled = assetIds.length + custom.length + back.length;
    if (filled > MAX_ITEMS) throw new BadRequestException(`A form can hold at most ${MAX_ITEMS} assets.`);
    const formScope: FormScope = purpose === 'ASSIGN' && filled ? (filled > 1 ? 'MULTIPLE' : 'SINGLE') : scope;

    const formCode = `AF-${todayUtc().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 6).toUpperCase()}`;
    let form: any;
    try {
      form = await this.prisma.$transaction(async (tx) => {
        const created = await tx.assetForm.create({
          data: {
            assetRequestId, formCode, purpose, scope: formScope, recipientId: recipient.id, recipientName: recipient.name.trim(), recipientEmployeeCode: recipient.employeeId,
            recipientEmail: recipient.email, recipientDepartment: recipient.department?.name ?? null, recipientDesignation: recipient.designation,
            recipientManager: await this.managerName(recipient.reportingManager), sentById: actor.id, sentByName: actor.name,
          },
          include: { items: true },
        });
        if (later.length) {
          const request = await tx.assetRequest.findUnique({ where: { id: assetRequestId! }, select: { requestedItems: true } });
          const items = markLeft((request?.requestedItems ?? []) as unknown as AssetTicketItem[], later, created.sentAt);
          await tx.assetRequest.update({ where: { id: assetRequestId! }, data: { requestedItems: items as any } });
        }
        const picked = assetIds.length ? await this.holdPicked(tx, created, assetRequestId!, assetIds) : [];
        picked.push(...await this.addReturning(tx, created, back));
        picked.push(...await this.addCustom(tx, created, custom, actor, picked.length));
        await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: created.id, action: 'SENT', after: { formCode, purpose, scope: formScope, recipientId: recipient.id, ...(picked.length && { picked }), ...(later.length && { later }) } } });
        return created;
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('One of these assets was just put on another form. Refresh and pick again.');
      throw error;
    }
    await this.deliver(form);
    return this.find(form.id);
  }

  /**
   * Forms builder, several people at once: one form each, all sharing one batchId
   * (one print run), so the list can group them. Every person is checked before
   * any form is created; all forms are created in one transaction.
   */
  private async sendBatch(actor: Actor, purpose: FormPurpose, scope: FormScope, body: any) {
    if (body?.assetRequestId || (Array.isArray(body?.assetIds) && body.assetIds.length)) {
      throw new BadRequestException('A form sent to several people cannot be linked to an asset ticket.');
    }
    const ids: string[] = body.recipientIds.map((value: unknown) => text(value, 64)).filter(Boolean);
    if (!ids.length) throw new BadRequestException('Choose the employees to send the form to.');
    if (ids.length > MAX_BATCH) throw new BadRequestException(`Send to at most ${MAX_BATCH} people at once.`);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('The same employee is chosen twice.');
    // New asset forms: HR may fill issuance forms from spare stock, per person ({ personId: [assetId] }).
    // Those assets are held (Reserved) and reach each person already filled in.
    const picks = this.batchPicks(body?.picks, ids, purpose);
    const customs = this.batchCustom(body?.custom, ids);
    const returning = await this.returningAssets(body?.returns, ids, purpose);
    for (const id of ids) {
      if ((picks.get(id)?.length ?? 0) + (customs.get(id)?.length ?? 0) + (returning.get(id)?.length ?? 0) > MAX_ITEMS) throw new BadRequestException(`A form can hold at most ${MAX_ITEMS} assets.`);
    }
    const pickedIds = [...picks.values()].flat();
    const free = pickedIds.length ? await loadFreeAssets(this.prisma, [], pickedIds) : [];
    const freeById = new Map(free.map((asset) => [asset.id, asset]));
    const gone = pickedIds.filter((assetId) => !freeById.has(assetId));
    if (gone.length) {
      const codes = (await this.prisma.companyAsset.findMany({ where: { id: { in: gone } }, select: { assetCode: true } })).map((asset) => asset.assetCode);
      throw new ConflictException(`${codes.join(', ') || 'An asset you picked'} ${codes.length > 1 ? 'are' : 'is'} no longer spare. Refresh and try again.`);
    }
    const people = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, email: true, employeeId: true, designation: true, reportingManager: true, isActive: true, isSystemAccount: true, department: { select: { name: true } } },
    });
    const byId = new Map(people.map((person) => [person.id, person]));
    const recipients = ids.map((id) => {
      const person = byId.get(id);
      if (!person || !person.isActive || person.isSystemAccount) throw new BadRequestException(`${person?.name?.trim() ?? 'One of the people chosen'} is not an active Apex user.`);
      if (!person.email) throw new BadRequestException(`${person.name.trim()} has no email address in Apex.`);
      return person;
    });
    const managers = await Promise.all(recipients.map((person) => this.managerName(person.reportingManager)));
    const day = todayUtc().toISOString().slice(0, 10).replaceAll('-', '');
    const batchId = `AFB-${day}-${randomUUID().slice(0, 6).toUpperCase()}`;
    let created: any[];
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const rows: any[] = [];
        for (const [index, recipient] of recipients.entries()) {
          const formCode = `AF-${day}-${randomUUID().slice(0, 6).toUpperCase()}`;
          const mine = (picks.get(recipient.id) ?? []).map((assetId) => freeById.get(assetId)!);
          const custom = customs.get(recipient.id) ?? [];
          const filled = mine.length + custom.length;
          const formScope: FormScope = purpose === 'ASSIGN' && filled ? (filled > 1 ? 'MULTIPLE' : 'SINGLE') : scope;
          const form = await tx.assetForm.create({
            data: {
              batchId, formCode, purpose, scope: formScope, recipientId: recipient.id, recipientName: recipient.name.trim(), recipientEmployeeCode: recipient.employeeId,
              recipientEmail: recipient.email, recipientDepartment: recipient.department?.name ?? null, recipientDesignation: recipient.designation,
              recipientManager: managers[index], sentById: actor.id, sentByName: actor.name,
            },
            include: { items: true },
          });
          const picked = mine.length ? await this.holdAssets(tx, form, mine) : [];
          picked.push(...await this.addReturning(tx, form, returning.get(recipient.id) ?? []));
          picked.push(...await this.addCustom(tx, form, custom, actor, picked.length));
          await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: form.id, action: 'SENT', after: { formCode, purpose, scope: formScope, recipientId: recipient.id, batchId, ...(picked.length && { picked }) } } });
          rows.push(form);
        }
        return rows;
      }, { timeout: 60_000 });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('One of these assets was just put on another form. Refresh and try again.');
      throw error;
    }
    for (const form of created) await this.deliver(form);
    const forms = await this.prisma.assetForm.findMany({ where: { batchId }, include: { items: { orderBy: { position: 'asc' } } }, orderBy: { sentAt: 'asc' } });
    return { batchId, forms };
  }

  /**
   * Give to a colleague: the handover form to the person giving and the issuance form to the person getting it,
   * both for the same item. Sends only what is missing, so a cancelled one can be sent again.
   */
  async sendTransfer(user: any, body: any) {
    const actor = await this.manager(user);
    const requestId = text(body?.assetRequestId, 64);
    const request = requestId ? await this.prisma.assetRequest.findUnique({ where: { id: requestId } }) : null;
    if (!request || !this.assetTickets) throw new NotFoundException('Asset ticket not found.');
    if (KIND_OF_REQUEST_TYPE[request.requestType] !== 'TRANSFER') throw new BadRequestException('Both forms are only for a Give to a colleague request.');
    if (!['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '')) throw new BadRequestException('Approve the request before sending the forms.');
    if (request.cancelledAt) throw new ConflictException('This request was cancelled.');
    if (request.readyAt) throw new ConflictException('This request was already marked ready to collect. Press Handed over to finish it.');
    await assertNotOnHold(this.prisma, request);
    const { transfer, open } = await this.assetTickets.transferSource(request);
    const people = await this.prisma.user.findMany({
      where: { id: { in: [transfer.giverId, transfer.colleagueId] } },
      select: { id: true, name: true, email: true, employeeId: true, designation: true, reportingManager: true, isActive: true, isSystemAccount: true, department: { select: { name: true } } },
    });
    const recipients = new Map<FormPurpose, any>();
    for (const [purpose, personId, name] of [['HANDOVER', transfer.giverId, transfer.giverName], ['ASSIGN', transfer.colleagueId, transfer.colleagueName]] as const) {
      const person = people.find((row) => row.id === personId);
      if (!person?.isActive || person.isSystemAccount) throw new BadRequestException(`${name} is not an active Apex user.`);
      if (!person.email) throw new BadRequestException(`${name} has no email address in Apex.`);
      recipients.set(purpose, { ...person, manager: await this.managerName(person.reportingManager) });
    }
    const now = new Date();
    let sent: any[];
    try {
      sent = await this.prisma.$transaction(async (tx) => {
        await lockTransfer(tx, transfer, now);
        const missing = transferFormsMissing('TRANSFER', request, await tx.assetForm.findMany({ where: { assetRequestId: request.id }, select: { purpose: true, status: true } }));
        if (!missing.length) throw new ConflictException('Both forms are already sent. Refresh to see them.');
        const asset = await tx.companyAsset.findUnique({ where: { id: transfer.assetId }, include: { assetType: { select: { name: true } } } });
        const holder = await tx.assetAllocation.findFirst({ where: { assetId: transfer.assetId, returned: false }, select: { id: true } });
        if (!asset || holder?.id !== open.id) throw new ConflictException(`${transfer.assetCode} is no longer with ${transfer.giverName}. Refresh and check it.`);
        const typeName = typeKey(asset.assetType?.name);
        const created: any[] = [];
        for (const purpose of missing) {
          const person = recipients.get(purpose);
          const give = purpose === 'HANDOVER';
          const formCode = `AF-${todayUtc().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 6).toUpperCase()}`;
          const form = await tx.assetForm.create({ data: {
            assetRequestId: request.id, formCode, purpose, scope: 'SINGLE', recipientId: person.id, recipientName: person.name.trim(), recipientEmployeeCode: person.employeeId,
            recipientEmail: person.email, recipientDepartment: person.department?.name ?? null, recipientDesignation: person.designation, recipientManager: person.manager, sentById: actor.id, sentByName: actor.name,
          } });
          await tx.assetFormItem.create({ data: {
            // The colleague's line holds the item, so nothing else can be done with it meanwhile. It stays with the giver until both sign.
            formId: form.id, assetId: asset.id, position: 1, active: !give, assetTypeName: typeName, assetCode: asset.assetCode, brandModel: asset.brandModel, specification: asset.specification,
            serialNumber: asset.serialNumber, ownership: asset.ownership, entityName: entityOf(asset), chargerIncluded: /LAPTOP/.test(typeName) ? asset.chargerIncluded : null, priorAssetStatus: asset.status,
            conditionAtIssue: open.conditionAtIssue ?? 'Good', ...(give ? { allocationId: open.id } : { issueDate: todayUtc() }),
          } });
          await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: form.id, action: 'SENT', after: { formCode, purpose, scope: 'SINGLE', recipientId: person.id, picked: [asset.assetCode] } } });
          created.push(form);
        }
        return created;
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`${transfer.assetCode} was just put on another form. Refresh and check it.`);
      throw error;
    }
    for (const form of sent) await this.deliver(form);
    return { sent: sent.map((form) => ({ id: form.id, formCode: form.formCode, purpose: form.purpose, recipientName: form.recipientName })) };
  }

  async resend(user: any, id: string) {
    await this.manager(user);
    const form = await this.find(id);
    if (!RESENDABLE_FORM_STATUSES.includes(form.status)) throw new BadRequestException('Only a form that is still waiting for the employee can be sent again.');
    const emailed = await this.deliver(form);
    return { ...(await this.find(id)), emailed };
  }

  /**
   * Daily job: email employees whose form is still unfilled (rules in asset-form-reminders.ts).
   * Each reminder is claimed in the database before sending, so two servers never send the same one;
   * if the email fails the claim is undone and the next run tries again.
   */
  async sendDueReminders(now = new Date()) {
    if (!this.email.canSend) return { sent: 0, failed: 0, skipped: 'no email provider configured (RESEND_API_KEY / RESEND_FROM_EMAIL)' };
    const waiting = await this.prisma.assetForm.findMany({
      where: { status: 'SENT', reminderCount: { lt: REMINDER_LIMIT } },
      select: { id: true, formCode: true, purpose: true, status: true, recipientId: true, recipientName: true, recipientEmail: true, sentByName: true, sentAt: true, emailSentAt: true, lastReminderAt: true, reminderCount: true },
      orderBy: { sentAt: 'asc' },
    });
    const due = waiting.filter((form) => reminderDue(form, now));
    if (!due.length) return { sent: 0, failed: 0 };
    // People who have left (inactive or archived) are not chased.
    const active = new Set((await this.prisma.user.findMany({
      where: { id: { in: [...new Set(due.map((form) => form.recipientId))] }, isActive: true },
      select: { id: true },
    })).map((person) => person.id));
    let sent = 0;
    let failed = 0;
    for (const form of due) {
      if (!active.has(form.recipientId) || !form.recipientEmail) continue;
      const number = form.reminderCount + 1;
      const claimed = await this.prisma.assetForm.updateMany({
        where: { id: form.id, status: 'SENT', reminderCount: form.reminderCount },
        data: { reminderCount: number, lastReminderAt: now },
      });
      if (!claimed.count) continue;
      let emailed = false;
      try {
        emailed = await this.email.sendAssetFormReminder(form.recipientEmail, {
          recipientName: form.recipientName, formCode: form.formCode, purpose: form.purpose as 'ASSIGN' | 'HANDOVER', sentByName: form.sentByName,
          sentOn: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(form.sentAt),
          formUrl: this.formUrl(form.id), reminderNumber: number, reminderLimit: REMINDER_LIMIT,
        });
      } catch (error: any) {
        this.logger.warn(`Asset form ${form.formCode} reminder failed: ${error?.message}`);
      }
      if (!emailed) {
        await this.prisma.assetForm.updateMany({
          where: { id: form.id, reminderCount: number },
          data: { reminderCount: form.reminderCount, lastReminderAt: form.lastReminderAt },
        });
        failed += 1;
        continue;
      }
      sent += 1;
      await this.notifications.sendNotification(form.recipientId, 'assetForm', {
        title: `Reminder: fill in your asset form (${form.formCode})`,
        message: `${form.sentByName} is still waiting for this form.`,
        type: NotificationType.WARNING, link: `/asset-forms/${form.id}`, entityId: form.id, entityType: 'AssetForm',
        dedupeKey: `asset-form-reminder:${form.id}:${number}`,
      }).catch(() => undefined);
    }
    return { sent, failed };
  }

  /**
   * HR printed the form for a paper signature: SENT -> PRINTED. Marking a printed form
   * again changes nothing; any other status is a 409. Reminders stop (they only chase SENT).
   */
  async markPrinted(user: any, id: string) {
    const actor = await this.manager(user);
    const form = await this.prisma.assetForm.findUnique({ where: { id }, select: { id: true, formCode: true, status: true } });
    if (!form) throw new NotFoundException('Asset form not found.');
    if (form.status === 'PRINTED') return this.find(id);
    if (form.status !== 'SENT') throw new ConflictException(form.status === 'CANCELLED' ? 'This form was cancelled.' : 'Only a form still waiting for the employee can be marked printed.');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.assetForm.updateMany({ where: { id, status: 'SENT' }, data: { status: 'PRINTED' } });
      if (!claimed.count) throw new ConflictException('This form changed while you were marking it printed. Refresh and check it.');
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: id, action: 'PRINTED', metadata: { formCode: form.formCode } } });
    });
    return this.find(id);
  }

  async cancel(user: any, id: string, body: any) {
    const actor = await this.manager(user);
    const reason = text(body?.reason, 300);
    const result = await this.prisma.$transaction(async (tx) => {
      const form = await tx.assetForm.findUnique({ where: { id }, include: { items: true } });
      if (!form) throw new NotFoundException('Asset form not found.');
      if (!isOpenForm(form.status)) throw new BadRequestException('Only a form the employee has not submitted yet can be cancelled.');
      const claimed = await tx.assetForm.updateMany({ where: { id, status: form.status }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: actor.id, cancelledByName: actor.name, cancelReason: reason } });
      if (!claimed.count) throw new ConflictException('This form changed while you were cancelling it. Refresh and check it.');
      // Forms sent before employees filled them in could already hold reserved assets.
      for (const item of form.items) {
        await tx.assetFormItem.update({ where: { id: item.id }, data: { active: false, outcome: 'CANCELLED' } });
        // Only an item this form holds: a line on a return form never reserved its asset.
        if (item.assetId && item.active !== false) await tx.companyAsset.updateMany({ where: { id: item.assetId, status: 'RESERVED' }, data: { status: item.priorAssetStatus } });
      }
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: id, action: 'CANCELLED', metadata: { reason } } });
      await this.stillOwed(tx, form);
      return form;
    });
    await this.notifications.sendNotification(result.recipientId, 'assetForm', {
      title: `Asset form ${result.formCode} was withdrawn`, message: 'HR cancelled this form. You don\'t need to fill it in.',
      type: NotificationType.INFO, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm', dedupeKey: `asset-form-cancelled:${id}`,
    }).catch(() => undefined);
    // The ticket may have been waiting only for this form.
    await this.syncAssetTicket(result, user);
    return this.find(id);
  }

  /** One of several issuance forms on a ticket was cancelled: its assets are still to give, so the ticket does not finish without them. */
  private async stillOwed(tx: any, form: any) {
    const types = (form.items ?? []).map((item: any) => item.assetTypeName).filter(Boolean);
    if (form.purpose !== 'ASSIGN' || !form.assetRequestId || !types.length) return;
    if (!(await tx.assetForm.findFirst({ where: { assetRequestId: form.assetRequestId, purpose: 'ASSIGN', status: { not: 'CANCELLED' } }, select: { id: true } }))) return;
    const request = await tx.assetRequest.findUnique({ where: { id: form.assetRequestId }, select: { requestType: true, requestedItems: true } });
    if (!['NEW', 'REPLACE'].includes(KIND_OF_REQUEST_TYPE[request?.requestType ?? ''])) return;
    const items = markLeft((request!.requestedItems ?? []) as unknown as AssetTicketItem[], types, new Date());
    await tx.assetRequest.update({ where: { id: form.assetRequestId }, data: { requestedItems: items as any } });
  }

  // ── Lists and detail ────────────────────────────────────────────────────

  /** HR's list; `batchId` (validated by ListAssetFormsQueryDto) narrows it to one batch send. */
  async list(user: any, query: { batchId?: string } = {}) {
    await this.manager(user);
    const batchId = text(query?.batchId, 64);
    return this.prisma.assetForm.findMany({
      ...(batchId && { where: { batchId } }),
      include: { items: { orderBy: { position: 'asc' } } }, orderBy: { sentAt: 'desc' }, take: 300,
    });
  }

  async mine(user: any) {
    return this.prisma.assetForm.findMany({ where: { recipientId: user.id }, include: { items: { orderBy: { position: 'asc' } } }, orderBy: { sentAt: 'desc' } });
  }

  async detail(user: any, id: string) {
    const { actor, form } = await this.viewer(user, id);
    const isRecipient = form.recipientId === actor.id;
    // "Ask for one more asset": an issuance form from the employee's own new-asset ticket, still open.
    const ticket = isRecipient && isOpenForm(form.status) && form.purpose === 'ASSIGN' && form.assetRequestId
      ? await this.prisma.assetRequest.findUnique({ where: { id: form.assetRequestId }, select: { requestType: true, status: true, decision: true, requestedItems: true } })
      : null;
    const transfer = form.assetRequestId ? await loadTransfer(this.prisma, form.assetRequestId) : null;
    return {
      ...form,
      // Give to a colleague: who gives, who gets it, and whether it has moved.
      transfer: transfer && { giverName: transfer.giverName, colleagueName: transfer.colleagueName, moved: transfer.moved },
      otherTypes: otherTypes(ticket?.requestedItems),
      canAskMore: Boolean(ticket && KIND_OF_REQUEST_TYPE[ticket.requestType] === 'NEW' && ticket.status !== 'COMPLETED' && ['ACCEPTED', 'PARTIAL'].includes(ticket.decision ?? '')),
      acknowledgementPreview: acknowledgement(form.purpose as FormPurpose, '___', transfer),
      viewer: { isRecipient, canManage: actor.isManager },
      // Only the person filling the form needs their profile; read it fresh, not from the send-time snapshot.
      prefill: isRecipient && isOpenForm(form.status) ? await this.prefill(form.recipientId) : null,
      ...(await this.formFiles(id)),
      ...(form.purpose === 'HANDOVER' && { ...(await this.askedToReturn(form.assetRequestId)), keepChoice: isRecipient && isOpenForm(form.status) ? await loadKeepChoices(this.prisma, form.assetRequestId) : [] }),
    };
  }

  /** What the employee already said on the request this return form is for: each asset's condition or problem. */
  private async askedToReturn(assetRequestId: string | null | undefined) {
    const request = assetRequestId ? await this.prisma.assetRequest.findUnique({ where: { id: assetRequestId }, select: { requestType: true, requestedItems: true } }) : null;
    const repair = Boolean(request && KIND_OF_REQUEST_TYPE[request.requestType] === 'REPAIR');
    const rows: any[] = Array.isArray(request?.requestedItems) ? request!.requestedItems as any[] : [];
    return {
      forRepair: repair,
      asked: rows.filter((row) => row?.assetId).map((row) => ({
        assetId: String(row.assetId), condition: repair || row.condition === 'DAMAGED' ? 'Damaged' : 'Good', remark: text(row.problem, 500) ?? text(row.note, 500),
      })),
    };
  }

  /**
   * The old items on a replacement's return form with none spare: `kept` stay with the employee, `returned` go back now.
   * Only items the employee may choose about count; the choice is kept on the request. Gives the codes kept.
   */
  private async saveOldItems(tx: Prisma.TransactionClient, form: { assetRequestId?: string | null }, kept: string[], returned: string[]): Promise<string[]> {
    if (!form.assetRequestId || !(kept.length || returned.length)) return [];
    const choices = new Set(await loadKeepChoices(tx, form.assetRequestId));
    if (kept.some((assetId) => !choices.has(assetId))) throw new ConflictException('There is a new item for one you want to keep, so the old one has to come back. Refresh and check the form.');
    const request = await tx.assetRequest.findUnique({ where: { id: form.assetRequestId }, select: { requestedItems: true, updatedAt: true } });
    const items = (request?.requestedItems ?? []) as unknown as AssetTicketItem[];
    const next = items.map((item): AssetTicketItem => item.given !== true || !item.assetId || !choices.has(item.assetId) ? item
      : kept.includes(item.assetId) ? { ...item, old: 'KEPT' } : returned.includes(item.assetId) ? { ...item, old: 'GIVEN_BACK' } : item);
    if (next.every((item, index) => item === items[index])) return items.filter((item) => item.assetId && kept.includes(item.assetId)).map((item) => item.assetCode ?? 'an item');
    const saved = await tx.assetRequest.updateMany({ where: { id: form.assetRequestId, updatedAt: request!.updatedAt }, data: { requestedItems: next as any } });
    if (!saved.count) throw new ConflictException('This request just changed. Refresh and try again.');
    return items.filter((item) => item.assetId && kept.includes(item.assetId)).map((item) => item.assetCode ?? 'an item');
  }

  private keptIds(raw: unknown): string[] {
    return Array.isArray(raw) ? [...new Set(raw.map((value) => text(value, 64)).filter((value): value is string => Boolean(value)))] : [];
  }

  /** The employee keeps every old item on the return form: nothing changes hands, so there is no photo and the form is withdrawn. */
  async keepAll(user: any, id: string, body: any) {
    const kept = this.keptIds(body?.kept);
    if (!kept.length) throw new BadRequestException('Choose the items you want to keep using.');
    const { form, codes } = await this.prisma.$transaction(async (tx) => {
      const form = await tx.assetForm.findUnique({ where: { id }, include: { items: true } });
      if (!form) throw new NotFoundException('Asset form not found.');
      if (form.recipientId !== user.id) throw new ForbiddenException('Only the employee this form was sent to can answer it.');
      if (form.purpose !== 'HANDOVER' || !isOpenForm(form.status)) throw new BadRequestException('This form is no longer open.');
      if (form.items.some((item) => !item.assetId || !kept.includes(item.assetId))) throw new BadRequestException('Some items on this form have to come back. Fill in the form for those.');
      const codes = await this.saveOldItems(tx, form, kept, []);
      if (!codes.length) throw new BadRequestException('These items are not on a replacement request.');
      const claimed = await tx.assetForm.updateMany({ where: { id, status: form.status }, data: {
        status: 'CANCELLED', cancelledAt: new Date(), cancelledById: user.id, cancelledByName: form.recipientName, cancelReason: `Keeping ${codes.join(', ')}, none spare.`,
      } });
      if (!claimed.count) throw new ConflictException('This form just changed. Refresh and check it.');
      await tx.assetFormItem.updateMany({ where: { formId: id }, data: { active: false, outcome: 'CANCELLED' } });
      await tx.assetAuditEvent.create({ data: { actorId: user.id, actorName: form.recipientName, entityType: 'ASSET_FORM', entityId: id, action: 'KEPT', metadata: { kept: codes } } });
      return { form, codes };
    });
    await this.notifications.sendNotification(form.sentById, 'assetForm', {
      title: `${form.recipientName} is keeping ${codes.join(', ')} for now`, message: 'None was spare, so nothing was handed over. The request shows what is still to give.',
      type: NotificationType.INFO, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm', dedupeKey: `asset-form-kept:${id}`,
    }).catch(() => undefined);
    await this.syncAssetTicket(form, user);
    return this.find(id);
  }

  /** The repair request a return form was sent for, or null. */
  private async repairRequest(db: any, assetRequestId: string | null | undefined): Promise<{ requestedItems: any } | null> {
    if (!assetRequestId) return null;
    const request = await db.assetRequest.findUnique({ where: { id: assetRequestId }, select: { requestType: true, requestedItems: true } });
    return request && KIND_OF_REQUEST_TYPE[request.requestType] === 'REPAIR' ? request : null;
  }

  /**
   * The employee's photo (or older signature) and the signed copies on a form, for the detail
   * page and the print view. Never the storage key or the hash; the files
   * themselves are served by AssetFormFilesService after the same access check.
   */
  private async formFiles(formId: string) {
    const [signatures, documents] = await Promise.all([
      this.prisma.assetSignature.findMany({
        where: { formId, kind: 'EMPLOYEE_FORM', revokedAt: null }, orderBy: { createdAt: 'asc' },
        select: { id: true, kind: true, mimeType: true, sizeBytes: true, createdAt: true },
      }),
      this.prisma.assetFormDocument.findMany({
        where: { formId }, orderBy: { createdAt: 'asc' },
        select: { id: true, fileName: true, mimeType: true, sizeBytes: true, uploadedById: true, createdAt: true },
      }),
    ]);
    const ids = [...new Set<string>(documents.map((row: any) => row.uploadedById).filter(Boolean))];
    const names = new Map<string, string>(ids.length
      ? (await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u: any) => [u.id, String(u.name ?? '').trim()])
      : []);
    return {
      signatures: signatures.map((row: any) => ({ id: row.id, kind: row.kind, mimeType: row.mimeType, sizeBytes: row.sizeBytes, createdAt: row.createdAt })),
      documents: documents.map((row: any) => ({ id: row.id, fileName: row.fileName, mimeType: row.mimeType, sizeBytes: row.sizeBytes, uploadedBy: names.get(row.uploadedById) || null, createdAt: row.createdAt })),
    };
  }

  /**
   * What Apex already knows about the employee, to start their details with.
   * The manager is the org chart's supervisor (the hierarchy); the profile's
   * reporting manager is only a fallback for people not on the chart. A value
   * Apex doesn't know stays empty for the employee to type.
   */
  private async prefill(userId: string) {
    const person = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        name: true, employeeId: true, designation: true, reportingManager: true, department: { select: { name: true } },
        organizationReportsTo: { where: { scopeKey: 'PRIMARY' }, select: { supervisor: { select: { name: true, email: true } } } },
      },
    });
    if (!person) return null;
    const clean = (value: string | null | undefined) => value?.trim() || null;
    const chart = clean(person.organizationReportsTo[0]?.supervisor.name);
    let manager: string | null = chart ?? await this.managerName(clean(person.reportingManager));
    // A raw email never goes in the "name" box.
    if (manager?.includes('@')) manager = null;
    return {
      name: clean(person.name), employeeCode: clean(person.employeeId), department: clean(person.department?.name),
      designation: clean(person.designation), manager,
    };
  }

  // ── Employee: pick lists while filling in ───────────────────────────────

  /** Asset types for the circles (case-insensitive: the registry has "LAPTOP" and "Laptop"). */
  async types(user: any, id: string) {
    const { form } = await this.viewer(user, id);
    const types = await this.prisma.assetType.findMany({ where: { isActive: true }, select: { name: true } });
    // An approved "Other" item on this form's ticket is not an Apex type; the employee must still be able to tick it.
    const request = form.assetRequestId ? await this.prisma.assetRequest.findUnique({ where: { id: form.assetRequestId }, select: { requestedItems: true } }) : null;
    return [...new Set([...types.map((type) => typeKey(type.name)), ...otherTypes(request?.requestedItems)])].sort((a, b) => a.localeCompare(b));
  }

  /** HR: the Asset ID "Register as new asset" would give an asset of this type. */
  async nextCode(user: any, id: string, typeRaw: unknown) {
    await this.manager(user);
    await this.find(id);
    const prefix = await typePrefix(this.prisma, { name: typeof typeRaw === 'string' ? typeRaw : null }) ?? OTHER_PREFIX;
    return { prefix, assetCode: await nextAssetCode(this.prisma, prefix) };
  }

  /** The people the employee can name as "issued by" / "received by" (asset-issuers.ts). */
  async issuers(user: any, id: string) {
    await this.viewer(user, id);
    return (await assetIssuers(this.prisma)).map(({ id: personId, name }) => ({ id: personId, name }));
  }

  /**
   * Registry search by Asset ID within one type. Says whether each asset is free,
   * already the employee's, or held by someone else. Only HR sees whose.
   */
  async searchAssets(user: any, id: string, typeRaw: unknown, queryRaw: unknown) {
    const { actor, form } = await this.viewer(user, id);
    const type = typeKey(typeof typeRaw === 'string' ? typeRaw : null);
    const query = (typeof queryRaw === 'string' ? queryRaw : '').trim().slice(0, 40);
    const assets = await this.prisma.companyAsset.findMany({
      where: {
        assetType: { name: { equals: type, mode: 'insensitive' } },
        status: { notIn: [...LEFT_COMPANY_STATUSES] },
        ...(query && { OR: [{ assetCode: { contains: query, mode: 'insensitive' } }, { modelNumber: { contains: query, mode: 'insensitive' } }] }),
      },
      include: { allocations: { where: { returned: false }, take: 1 }, formItems: { where: { active: true }, select: { formId: true }, take: 1 } },
      orderBy: { assetCode: 'asc' }, take: 25,
    });
    return assets.map((asset) => {
      const open = asset.allocations[0];
      const availability = asset.formItems.length && asset.formItems[0].formId !== form.id ? 'ON_OTHER_FORM'
        : open && open.employeeId === form.recipientId ? 'HELD_BY_EMPLOYEE'
          : open ? 'HELD_BY_OTHER'
            : asset.status === 'AVAILABLE' ? 'AVAILABLE' : asset.status;
      return {
        id: asset.id, assetCode: asset.assetCode, brandModel: asset.brandModel, specification: asset.specification, serialNumber: asset.modelNumber,
        ownership: asset.ownership, entityName: entityOf(asset), chargerIncluded: asset.chargerIncluded, availability,
        heldBy: actor.isManager && open && open.employeeId !== form.recipientId ? open.employeeName : null,
      };
    });
  }

  // ── Employee: submit ─────────────────────────────────────────────────────

  async submit(user: any, id: string, body: any) {
    if (body?.acknowledged !== true) throw new BadRequestException('Tick the confirmation box before you submit the form.');
    const details = this.details(body?.details);
    const photoId = this.photoId(body?.signature);
    // Section 4's date is the day the form is filled in; each asset keeps its own issue / return date.
    const issuedDate = todayUtc();
    const issuedById = text(body?.issuedById, 64);
    const entries = Array.isArray(body?.items) ? body.items : [];
    if (entries.length > MAX_ITEMS) throw new BadRequestException(`A form can hold at most ${MAX_ITEMS} assets.`);

    let outcome: { form: any; pending: string[]; assigned: string[]; transfer?: Transfer; moved?: boolean };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        const form = await tx.assetForm.findUnique({ where: { id }, include: { items: { where: { active: true }, orderBy: { position: 'asc' } } } });
        if (!form) throw new NotFoundException('Asset form not found.');
        if (form.recipientId !== user.id) throw new ForbiddenException('Only the employee this form was sent to can submit it.');
        // Printed or with a signed copy, it can still be filled in online (the paper copy does not record the assets).
        if (!isOpenForm(form.status)) throw new BadRequestException(form.status === 'CANCELLED' ? 'HR withdrew this form.' : 'You already submitted this form.');
        const purpose = form.purpose as FormPurpose;
        const transfer = form.assetRequestId ? await loadTransfer(tx, form.assetRequestId) : null;
        if (!transfer && !issuedById) throw new BadRequestException(purpose === 'ASSIGN' ? 'Choose the admin who issued the asset.' : 'Choose the admin you handed the asset to.');
        // Between two colleagues the other person is known: nobody from HR issues it or takes it back.
        const issuer = !transfer ? (await assetIssuers(tx)).find((person) => person.id === issuedById)
          : purpose === 'ASSIGN' ? { id: transfer.giverId, name: transfer.giverName } : { id: transfer.colleagueId, name: transfer.colleagueName };
        // A return form sent before an earlier ticket took the same asset waits for that one.
        if (!transfer && purpose === 'HANDOVER' && form.assetRequestId) {
          const request = await tx.assetRequest.findUnique({ where: { id: form.assetRequestId } });
          if (request) await assertNotOnHold(tx, request);
        }
        if (!issuer) throw new BadRequestException(purpose === 'ASSIGN' ? 'Choose who issued the asset from the list.' : 'Choose who took the asset back from the list.');

        // The photo must be one this employee took on this form, and the latest one.
        const photo = await tx.assetSignature.findFirst({ where: { id: photoId, formId: id, ownerUserId: user.id, kind: 'EMPLOYEE_FORM', mimeType: { in: [...EMPLOYEE_PHOTO_TYPES] }, revokedAt: null }, select: { id: true } });
        if (!photo) throw new BadRequestException('Take your photo again: the last one was not saved.');

        const now = new Date();
        const acknowledgementText = acknowledgement(purpose, details.name, transfer);
        const finish = async (pending: string[], assigned: string[], kept: string[] = []) => {
          const claimed = await tx.assetForm.updateMany({
            where: { id, status: form.status },
            data: {
              status: pending.length ? 'SUBMITTED' : 'COMPLETED', submittedAt: now, acknowledgedAt: now, acknowledgementText,
              enteredName: details.name, enteredEmployeeCode: details.employeeCode, enteredDepartment: details.department,
              enteredDesignation: details.designation, enteredManager: details.manager,
              issuedById: issuer.id, issuedByName: issuer.name.trim(), issuedDate,
              signatureMethod: 'PHOTO', signedAt: now,
            },
          });
          if (!claimed.count) throw new ConflictException('This form changed while you were submitting it. Refresh and check it.');
          await tx.assetAuditEvent.create({ data: { actorId: user.id, actorName: form.recipientName, entityType: 'ASSET_FORM', entityId: id, action: 'SUBMITTED', metadata: { assigned, pending, ...(kept.length && { kept }), acknowledgementText, signatureMethod: 'PHOTO', photoId } } });
          return { form, pending, assigned };
        };

        if (transfer) {
          await lockTransfer(tx, transfer, now);
          const line = await tx.assetFormItem.findFirst({ where: { formId: id, assetId: transfer.assetId } });
          if (!line) throw new ConflictException('This form has no item on it. Ask HR to send it again.');
          let problem = false;
          if (purpose === 'HANDOVER') {
            const condition = text(entries[0]?.condition, 120);
            if (!condition) throw new BadRequestException(`Choose the condition of ${transfer.assetCode}.`);
            await tx.assetFormItem.update({ where: { id: line.id }, data: {
              response: 'HANDED_OVER', employeeCondition: condition, employeeRemark: text(entries[0]?.remark, 500), returnDate: issuedDate,
              ...(line.chargerIncluded !== null && typeof entries[0]?.chargerIncluded === 'boolean' && { chargerIncluded: entries[0].chargerIncluded }),
            } });
            // The colleague signs for the condition the giver wrote, when they sign after.
            await tx.assetFormItem.updateMany({ where: { assetId: transfer.assetId, active: true, response: null, form: { assetRequestId: transfer.requestId } }, data: { conditionAtIssue: condition } });
          } else {
            const answer: any = (Array.isArray(body?.confirm) ? body.confirm : []).find((entry: any) => entry?.itemId === line.id);
            if (typeof answer?.ok !== 'boolean') throw new BadRequestException(`Confirm ${transfer.assetCode}, or say what is wrong with it.`);
            problem = !answer.ok;
            const remark = problem ? text(answer.remark, 500) : null;
            if (problem && !remark) throw new BadRequestException(`Say what is wrong with ${transfer.assetCode}.`);
            await tx.assetFormItem.update({ where: { id: line.id }, data: { response: problem ? 'NOT_RECEIVED' : 'RECEIVED', employeeRemark: remark, employeeCondition: line.conditionAtIssue, outcome: problem ? 'PENDING_REVIEW' : null } });
          }
          const done = await finish(problem ? [transfer.assetCode] : [], []);
          const moved = !problem && await moveWhenBothSigned(tx, transfer, { id: user.id, name: form.recipientName }, new Date(), issuedDate);
          return { ...done, transfer, moved };
        }

        // HR already picked the assets: the employee confirms each one, or says what is wrong.
        const picked = form.items ?? [];
        if (picked.length) {
          if (entries.length) throw new BadRequestException('HR filled in the assets on this form. Use "Ask for one more asset" for anything else.');
          const answers = new Map((Array.isArray(body?.confirm) ? body.confirm : []).map((answer: any) => [answer?.itemId, answer]));
          const pending: string[] = [];
          const assigned: string[] = [];
          for (const item of picked) {
            const answer: any = answers.get(item.id);
            if (!answer || typeof answer.ok !== 'boolean') throw new BadRequestException(`Confirm ${item.assetCode}, or say what is wrong with it.`);
            if (!answer.ok) {
              const remark = text(answer.remark, 500);
              if (!remark) throw new BadRequestException(`Say what is wrong with ${item.assetCode}.`);
              // It stays held for this employee until HR decides. (NOT_RECEIVED: the word the database accepts for a problem.)
              await tx.assetFormItem.update({ where: { id: item.id }, data: { response: 'NOT_RECEIVED', employeeRemark: remark, employeeCondition: item.conditionAtIssue, outcome: 'PENDING_REVIEW' } });
              pending.push(item.assetCode ?? 'asset');
              continue;
            }
            const asset = item.assetId ? await tx.companyAsset.findUnique({ where: { id: item.assetId }, include: { allocations: { where: { returned: false }, take: 1 } } }) : null;
            const open = asset?.allocations[0] ?? null;
            if (!asset || asset.status !== 'RESERVED' || open) {
              // Something moved it since HR picked it: HR decides.
              await tx.assetFormItem.update({ where: { id: item.id }, data: { response: 'RECEIVED', employeeCondition: item.conditionAtIssue, heldByName: open && open.employeeId !== form.recipientId ? open.employeeName : null, conflictAllocationId: open?.id ?? null, outcome: 'PENDING_REVIEW' } });
              pending.push(item.assetCode ?? 'asset');
              continue;
            }
            const allocation = await tx.assetAllocation.create({ data: this.allocationData({ ...form, enteredManager: details.manager }, asset.id, {
              date: item.issueDate ?? issuedDate, condition: item.conditionAtIssue, chargerIncluded: item.chargerIncluded, remark: null,
            }, issuer.name, now) });
            await tx.companyAsset.update({ where: { id: asset.id }, data: { status: 'ALLOCATED' } });
            await tx.assetFormItem.update({ where: { id: item.id }, data: { response: 'RECEIVED', employeeCondition: item.conditionAtIssue, active: false, allocationId: allocation.id, outcome: 'ASSIGNED' } });
            assigned.push(asset.assetCode);
          }
          return finish(pending, assigned);
        }

        if (!entries.length) throw new BadRequestException('Tick at least one asset type and fill in the asset.');
        if (form.scope === 'SINGLE' && entries.length !== 1) throw new BadRequestException('This is a single-asset form: fill in exactly one asset.');
        const request = form.assetRequestId && entries.some((entry: any) => entry?.unregistered === true && !text(entry?.serialNumber))
          ? await tx.assetRequest.findUnique({ where: { id: form.assetRequestId }, select: { requestedItems: true } }) : null;
        const noSerial = [...otherTypes(request?.requestedItems), ...await this.typedOtherTypes(tx, entries)];
        const items = entries.map((entry: any, index: number) => this.item(entry, index, purpose, noSerial));
        const assetIds = items.filter((item: any) => !item.unregistered).map((item: any) => item.assetId as string);
        if (new Set(assetIds).size !== assetIds.length) throw new BadRequestException('The same asset is on the form twice.');
        const assets = await tx.companyAsset.findMany({
          where: { id: { in: assetIds } },
          include: { assetType: true, allocations: { where: { returned: false } }, formItems: { where: { active: true }, select: { id: true } } },
        });
        const byId = new Map(assets.map((asset) => [asset.id, asset]));

        const keptIds = purpose === 'HANDOVER' ? this.keptIds(body?.kept) : [];
        if (keptIds.some((assetId) => assetIds.includes(assetId))) throw new BadRequestException('An item is marked both to keep and to return.');
        const keptCodes = purpose === 'HANDOVER' ? await this.saveOldItems(tx, form, keptIds, assetIds) : [];
        // Return form: the lines HR filled in are replaced by what the employee sends back for them.
        if (purpose === 'HANDOVER') await tx.assetFormItem.deleteMany({ where: { formId: id, active: false, outcome: null } });
        const pending: string[] = [];
        const assigned: string[] = [];
        for (const [index, item] of items.entries()) {
          if (item.unregistered) {
            const label = await this.addUnregistered(tx, form, item, index);
            pending.push(label);
            continue;
          }
          const asset = byId.get(item.assetId);
          if (!asset) throw new BadRequestException(`Asset ${index + 1} is not in Inventory. Pick it from the list.`);
          if (asset.formItems.length) throw new ConflictException(`${asset.assetCode} is already on another open asset form. Ask HR about it.`);
          const open = asset.allocations[0] ?? null;
          const heldByOther = open && open.employeeId !== form.recipientId;
          const base = {
            formId: id, assetId: asset.id, position: index + 1, assetTypeName: asset.assetType?.name ?? null, assetCode: asset.assetCode,
            brandModel: item.brandModel, specification: asset.specification, serialNumber: item.serialNumber, ownership: item.ownership,
            entityName: item.entityName, chargerIncluded: /LAPTOP/i.test(asset.assetType?.name ?? '') ? item.chargerIncluded : null,
            priorAssetStatus: asset.status, employeeRemark: item.remark, heldByName: heldByOther ? open.employeeName : null,
          };

          if (purpose === 'ASSIGN') {
            const data = { ...base, issueDate: item.date, conditionAtIssue: item.condition, employeeCondition: item.condition, response: 'RECEIVED' };
            if (open && open.employeeId === form.recipientId) {
              // Already theirs in Apex: the form confirms it.
              await tx.assetFormItem.create({ data: { ...data, active: false, allocationId: open.id, outcome: 'ASSIGNED' } });
              await tx.assetAllocation.update({ where: { id: open.id }, data: { acknowledgedAt: now } });
              assigned.push(asset.assetCode);
            } else if (open || asset.status !== 'AVAILABLE') {
              await tx.assetFormItem.create({ data: { ...data, active: true, conflictAllocationId: open?.id ?? null, outcome: 'PENDING_REVIEW' } });
              pending.push(asset.assetCode);
            } else {
              const allocation = await tx.assetAllocation.create({ data: this.allocationData({ ...form, enteredManager: details.manager }, asset.id, item, issuer.name, now) });
              await tx.companyAsset.update({ where: { id: asset.id }, data: { status: 'ALLOCATED', ...(base.chargerIncluded !== null && { chargerIncluded: base.chargerIncluded }) } });
              await tx.assetFormItem.create({ data: { ...data, active: false, allocationId: allocation.id, outcome: 'ASSIGNED' } });
              assigned.push(asset.assetCode);
            }
          } else {
            if (open?.fromDate && item.date < open.fromDate) throw new BadRequestException(`The return date for ${asset.assetCode} is before it was issued.`);
            await tx.assetFormItem.create({ data: {
              ...base, active: true, issueDate: open?.fromDate ?? null, conditionAtIssue: open?.conditionAtIssue ?? null, returnDate: item.date,
              employeeCondition: item.condition, response: 'HANDED_OVER', allocationId: open?.id ?? null, outcome: 'PENDING_REVIEW',
            } });
            await tx.companyAsset.update({ where: { id: asset.id }, data: { status: 'RETURN_PENDING' } });
            if (open) await tx.assetAllocation.update({ where: { id: open.id }, data: { returnRequestedAt: now, workflowStatus: 'RETURN_PENDING' } });
            pending.push(asset.assetCode);
          }
        }

        return finish(pending, assigned, keptCodes);
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('One of these assets was just put on another form. Refresh and try again.');
      throw error;
    }

    const { form, pending, assigned } = outcome;
    if (outcome.transfer) {
      const { transfer, moved } = outcome;
      const gave = form.purpose === 'HANDOVER';
      await this.notifications.sendNotification(form.sentById, 'assetForm', {
        title: pending.length ? `${form.recipientName} reported a problem with ${transfer.assetCode}` : gave ? `${form.recipientName} handed over ${transfer.assetCode}` : `${form.recipientName} signed for ${transfer.assetCode}`,
        message: pending.length ? 'Check it and decide on the form.' : moved ? `It is now with ${transfer.colleagueName}.` : `Waiting for ${gave ? transfer.colleagueName : transfer.giverName} to fill in their form.`,
        type: pending.length ? NotificationType.WARNING : NotificationType.SUCCESS, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm', dedupeKey: `asset-form-submitted:${id}`,
      }).catch(() => undefined);
      if (moved && gave) await this.tellColleague(transfer);
      await this.syncAssetTicket(form, user);
      return this.find(id);
    }
    const isAssign = form.purpose === 'ASSIGN';
    await this.notifications.sendNotification(form.sentById, 'assetForm', {
      title: isAssign ? `${form.recipientName} submitted ${form.formCode}` : `${form.recipientName} handed over assets (${form.formCode})`,
      message: isAssign
        ? [assigned.length ? `Assigned: ${assigned.join(', ')}.` : '', pending.length ? `Needs your review: ${pending.join(', ')}.` : ''].filter(Boolean).join(' ')
        : 'Check the returned assets in to finish the handover.',
      type: pending.length ? NotificationType.WARNING : NotificationType.SUCCESS, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm',
      dedupeKey: `asset-form-submitted:${id}`,
    }).catch(() => undefined);
    if (!isAssign) await this.handoverToHr(form, id);
    else if (!pending.length) await this.mail?.formCompleted(id).catch(() => undefined);
    await this.syncAssetTicket(form, user);
    return this.find(id);
  }

  // ── HR: review flagged assets on an assign form ──────────────────────────

  async review(user: any, id: string, body: any) {
    const actor = await this.manager(user);
    const decisions = Array.isArray(body?.items) ? body.items : [];
    const result = await this.prisma.$transaction(async (tx) => {
      const form = await tx.assetForm.findUnique({ where: { id }, include: { items: { orderBy: { position: 'asc' } } } });
      if (!form) throw new NotFoundException('Asset form not found.');
      if (form.purpose !== 'ASSIGN' || form.status !== 'SUBMITTED') throw new BadRequestException('Only a submitted assign form with flagged assets can be reviewed.');
      const pending = form.items.filter((item) => item.outcome === 'PENDING_REVIEW');
      const byItem = new Map(decisions.map((decision: any) => [decision?.itemId, decision]));
      const missing = pending.find((item) => !(item.unregistered && !item.assetId ? ['LINK', 'REGISTER', 'REJECT'] : ['ASSIGN', 'REJECT']).includes((byItem.get(item.id) as any)?.decision));
      if (missing) {
        throw new BadRequestException(missing.unregistered && !missing.assetId
          ? `Choose whether to link, register or reject ${this.itemLabel(missing)}.`
          : `Choose whether to assign or reject ${missing.assetCode}.`);
      }
      const claimed = await tx.assetForm.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: 'COMPLETED', verifiedAt: new Date(), verifiedById: actor.id, verifiedByName: actor.name, adminRemark: text(body?.adminRemark, 500) } });
      if (!claimed.count) throw new ConflictException('Someone else just reviewed this form. Refresh to see it.');
      const outcomes: string[] = [];
      const transfer = form.assetRequestId ? await loadTransfer(tx, form.assetRequestId) : null;
      if (transfer) {
        const now = new Date();
        await lockTransfer(tx, transfer, now);
        const [item] = pending;
        const decision: any = byItem.get(item?.id);
        const refused = decision?.decision === 'REJECT';
        if (item) await tx.assetFormItem.update({ where: { id: item.id }, data: refused ? { active: false, outcome: 'REJECTED', verifiedCondition: text(decision.note, 200) } : { outcome: null } });
        await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: id, action: 'REVIEWED', metadata: { outcomes: [refused ? `${transfer.assetCode} not given` : `${transfer.assetCode} accepted`] } } });
        if (refused) await cancelTransferForms(tx, transfer.requestId, actor, now, `${form.recipientName}: ${item.employeeRemark ?? 'problem reported'}`);
        const moved = !refused && await moveWhenBothSigned(tx, transfer, actor, new Date(), todayUtc());
        outcomes.push(refused ? `${transfer.assetCode} stays with ${transfer.giverName}` : moved ? `${transfer.assetCode} is now yours` : `${transfer.assetCode} accepted, waiting for ${transfer.giverName} to sign`);
        return { form, outcomes, refused: refused ? transfer : null };
      }
      for (const item of pending) {
        const decision: any = byItem.get(item.id);
        if (decision.decision === 'REJECT') {
          await tx.assetFormItem.update({ where: { id: item.id }, data: { active: false, outcome: 'REJECTED', verifiedCondition: text(decision.note, 200) } });
          // An asset HR picked and held for this form goes back to stock.
          if (item.assetId) await tx.companyAsset.updateMany({ where: { id: item.assetId, status: 'RESERVED' }, data: { status: item.priorAssetStatus === 'RESERVED' ? 'AVAILABLE' : item.priorAssetStatus } });
          outcomes.push(`${this.itemLabel(item)} ${item.response === 'NOT_RECEIVED' ? 'taken back to stock' : 'rejected'}`);
          continue;
        }
        // An asset the employee could not find: HR links it to Apex or registers it first.
        const asset = item.assetId
          ? { id: item.assetId, assetCode: item.assetCode as string }
          : await this.resolveAsset(tx, form, item, decision, actor, 'ALLOCATED');
        const open = await tx.assetAllocation.findFirst({ where: { assetId: asset.id, returned: false } });
        if (open && open.employeeId === form.recipientId) {
          // Linked to an asset Apex already shows as theirs: the form confirms it.
          await tx.assetAllocation.update({ where: { id: open.id }, data: { acknowledgedAt: form.acknowledgedAt ?? new Date() } });
          await tx.assetFormItem.update({ where: { id: item.id }, data: { assetId: asset.id, assetCode: asset.assetCode, active: false, allocationId: open.id, outcome: 'ASSIGNED' } });
          outcomes.push(`${asset.assetCode} assigned`);
          continue;
        }
        if (open) {
          await tx.assetAllocation.update({ where: { id: open.id }, data: {
            returned: true, toDate: item.issueDate ?? todayUtc(), workflowStatus: 'CLOSED',
            remarks: [open.remarks, `Moved to ${form.recipientName} by ${actor.name} via form ${form.formCode}`].filter(Boolean).join(' · '),
          } });
        }
        const allocation = await tx.assetAllocation.create({ data: this.allocationData(form, asset.id, {
          date: item.issueDate ?? todayUtc(), condition: item.employeeCondition, chargerIncluded: item.chargerIncluded, remark: item.employeeRemark,
        }, form.issuedByName, form.acknowledgedAt ?? new Date()) });
        await tx.companyAsset.update({ where: { id: asset.id }, data: { status: 'ALLOCATED' } });
        await tx.assetFormItem.update({ where: { id: item.id }, data: { assetId: asset.id, assetCode: asset.assetCode, active: false, allocationId: allocation.id, outcome: 'ASSIGNED' } });
        outcomes.push(`${asset.assetCode} ${item.unregistered ? (decision.decision === 'REGISTER' ? 'registered and assigned' : 'linked and assigned') : 'assigned'}`);
      }
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: id, action: 'REVIEWED', metadata: { outcomes } } });
      return { form, outcomes, refused: null as Transfer | null };
    });
    await this.notifications.sendNotification(result.form.recipientId, 'assetForm', {
      title: `HR reviewed ${result.form.formCode}`, message: result.outcomes.join(', '),
      type: NotificationType.INFO, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm', dedupeKey: `asset-form-reviewed:${id}`,
    }).catch(() => undefined);
    if (result.refused) {
      await this.notifications.sendNotification(result.refused.giverId, 'assetForm', {
        title: `${result.refused.assetCode} stays with you for now`, message: `${result.form.recipientName} reported a problem with it. HR will tell you what happens next.`,
        type: NotificationType.INFO, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm', dedupeKey: `asset-form-transfer-refused:${id}`,
      }).catch(() => undefined);
    }
    await this.mail?.formCompleted(id).catch(() => undefined);
    await this.syncAssetTicket(result.form, user);
    return this.find(id);
  }

  // ── HR: check a handover in ──────────────────────────────────────────────

  async verify(user: any, id: string, body: any) {
    const actor = await this.manager(user);
    const checks = Array.isArray(body?.items) ? body.items : [];
    const adminRemark = text(body?.adminRemark, 500);
    let given: Transfer | null = null;
    const form = await this.prisma.$transaction(async (tx) => {
      const current = await tx.assetForm.findUnique({ where: { id }, include: { items: { orderBy: { position: 'asc' } } } });
      if (!current) throw new NotFoundException('Asset form not found.');
      if (current.status === 'SIGNED_COPY_RECEIVED') {
        const transfer = current.assetRequestId ? await loadTransfer(tx, current.assetRequestId) : null;
        if (transfer) await lockTransfer(tx, transfer, new Date());
        const done = await this.completeFromSignedCopy(tx, current, actor, adminRemark);
        // The giver signed on paper: that counts, and the item moves when the colleague has signed too.
        if (transfer && await moveWhenBothSigned(tx, transfer, actor, new Date(), todayUtc())) given = transfer;
        return done;
      }
      if (current.purpose !== 'HANDOVER' || current.status !== 'SUBMITTED') throw new BadRequestException('Only a submitted handover form can be checked in.');
      const claimed = await tx.assetForm.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: 'COMPLETED', verifiedAt: new Date(), verifiedById: actor.id, verifiedByName: actor.name, adminRemark } });
      if (!claimed.count) throw new ConflictException('Someone else just checked this form in. Refresh to see it.');
      const byItem = new Map(checks.map((check: any) => [check?.itemId, check]));
      // Sent for a repair request, or received damaged: the asset goes to Repairs unless HR unticks it.
      const repair = await this.repairRequest(tx, current.assetRequestId);
      const problems = new Map<string, string>((Array.isArray(repair?.requestedItems) ? repair!.requestedItems : []).filter((row: any) => row?.assetId && row?.problem).map((row: any) => [row.assetId, String(row.problem)]));
      for (const item of current.items) {
        const check: any = byItem.get(item.id) ?? {};
        const condition = text(check.condition, 120) ?? item.employeeCondition;
        const needsRepair = typeof check.needsRepair === 'boolean' ? check.needsRepair : Boolean(repair) || condition?.trim().toLowerCase() === 'damaged';
        const backInStock = needsRepair ? 'IN_REPAIR' : 'AVAILABLE';
        // An asset the employee could not find: HR links it, registers it, or rejects it.
        if (!item.assetId && check.decision === 'REJECT') {
          await tx.assetFormItem.update({ where: { id: item.id }, data: { active: false, outcome: 'REJECTED', verifiedCondition: text(check.note, 200) ?? condition } });
          continue;
        }
        const asset = item.assetId
          ? { id: item.assetId, assetCode: item.assetCode as string }
          : await this.resolveAsset(tx, current, item, check, actor, backInStock);
        // Close whichever assignment is open now (it may be an old, unlinked one).
        const open = await tx.assetAllocation.findFirst({ where: { assetId: asset.id, returned: false } });
        if (open) {
          await tx.assetAllocation.update({ where: { id: open.id }, data: { returned: true, toDate: item.returnDate ?? todayUtc(), conditionAtReturn: condition, workflowStatus: 'CLOSED' } });
        }
        await tx.companyAsset.update({ where: { id: asset.id }, data: { status: backInStock } });
        if (needsRepair) {
          await tx.assetRepair.create({ data: {
            assetId: asset.id, brand: item.brandModel, specification: item.specification,
            issues: problems.get(asset.id) ?? item.employeeRemark ?? condition ?? 'Returned asset needs inspection.', reportedDate: item.returnDate ?? todayUtc(), status: 'REPORTED',
            remarks: `Returned on form ${current.formCode}`,
          } });
        }
        await tx.assetFormItem.update({ where: { id: item.id }, data: { assetId: asset.id, assetCode: asset.assetCode, active: false, allocationId: open?.id ?? item.allocationId, verifiedCondition: condition, outcome: needsRepair ? 'SENT_TO_REPAIR' : 'RETURNED' } });
      }
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: id, action: 'VERIFIED', metadata: { adminRemark } } });
      return current;
    });
    if (given) await this.tellColleague(given);
    const fromPaper = form.status === 'SIGNED_COPY_RECEIVED';
    await this.notifications.sendNotification(form.recipientId, 'assetForm', {
      title: fromPaper ? `Asset form ${form.formCode} is complete` : `Handover ${form.formCode} is complete`,
      message: fromPaper ? `${actor.name} checked your signed copy.` : `${actor.name} checked in the assets you returned.`,
      type: NotificationType.SUCCESS, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm', dedupeKey: `asset-form-verified:${id}`,
    }).catch(() => undefined);
    await this.mail?.formCompleted(id).catch(() => undefined);
    await this.syncAssetTicket(form, user);
    await this.assetTickets?.syncKeptItems?.(form.recipientId, user).catch((error: any) => this.logger.warn(`Kept items update failed: ${error?.message}`));
    return this.find(id);
  }

  /**
   * HR checked the signed paper copy: SIGNED_COPY_RECEIVED -> COMPLETED, on either purpose.
   * The paper is the record, so nothing moves in the registry here. A form with assets HR
   * picked and holds for it (still active) cannot be closed this way: the employee confirms
   * them online (submit stays open) or HR cancels the form, which frees them.
   * acknowledgedAt (required by asset_forms_acknowledged_check) is when it was signed:
   * signedAt when the employee uploaded the copy, otherwise when the first copy arrived.
   */
  private async completeFromSignedCopy(tx: Prisma.TransactionClient, current: any, actor: Actor, adminRemark: string | null) {
    const waiting = (current.items ?? []).filter((item: any) => item.active);
    if (waiting.length) {
      throw new ConflictException(`Assets on this form are still held for ${current.recipientName} (${waiting.map((item: any) => item.assetCode ?? 'asset').join(', ')}). Ask them to confirm them online, or cancel the form.`);
    }
    const firstCopy = await tx.assetFormDocument.findFirst({ where: { formId: current.id }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
    if (!firstCopy) throw new ConflictException('There is no signed copy on this form. Upload it first.');
    const claimed = await tx.assetForm.updateMany({
      where: { id: current.id, status: 'SIGNED_COPY_RECEIVED' },
      data: { status: 'COMPLETED', acknowledgedAt: current.signedAt ?? firstCopy.createdAt, verifiedAt: new Date(), verifiedById: actor.id, verifiedByName: actor.name, adminRemark },
    });
    if (!claimed.count) throw new ConflictException('Someone else just completed this form. Refresh to see it.');
    await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: current.id, action: 'VERIFIED', metadata: { adminRemark, signedCopy: true } } });
    return current;
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  /**
   * HR's picks for an issuance form sent from a ticket: each must be free now and of a type
   * the ticket still needs. Each becomes a form item (waiting for the employee) and the
   * asset is Reserved; cancelling the form, or HR taking a flagged one back, frees it again.
   */
  private async holdPicked(tx: Prisma.TransactionClient, form: { id: string }, requestId: string, assetIds: string[]) {
    const request = await tx.assetRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new NotFoundException('Asset ticket not found.');
    const needs = await loadIssueNeeds(tx, request);
    const free = await loadFreeAssets(tx, [], assetIds);
    const freeById = new Map(free.map((asset) => [asset.id, asset]));
    const gone = assetIds.filter((assetId) => !freeById.has(assetId));
    if (gone.length) {
      const codes = (await tx.companyAsset.findMany({ where: { id: { in: gone } }, select: { assetCode: true } })).map((asset) => asset.assetCode);
      throw new ConflictException(`${codes.join(', ') || 'An asset you picked'} ${codes.length > 1 ? 'are' : 'is'} no longer free. Refresh and pick again.`);
    }
    const counts = new Map<string, number>();
    for (const asset of free) counts.set(asset.typeKey, (counts.get(asset.typeKey) ?? 0) + 1);
    for (const [key, count] of counts) {
      const need = needs.find((entry) => entry.key === key);
      if (!need) throw new BadRequestException(`This ticket has no approved ${key.toLowerCase()} to issue.`);
      if (count > need.remaining) throw new BadRequestException(`Pick at most ${need.remaining} ${need.label.toLowerCase()} for this ticket.`);
    }
    return this.holdAssets(tx, form, assetIds.map((assetId) => freeById.get(assetId)!));
  }

  /** Free assets onto an issuance form: each is Reserved and becomes a filled-in item for the employee to confirm. */
  private async holdAssets(tx: Prisma.TransactionClient, form: { id: string }, assets: FreeAsset[], after = 0) {
    const issueDate = todayUtc();
    for (const [index, asset] of assets.entries()) {
      const held = await tx.companyAsset.updateMany({ where: { id: asset.id, status: 'AVAILABLE' }, data: { status: 'RESERVED' } });
      if (!held.count) throw new ConflictException(`${asset.assetCode} is no longer free. Refresh and pick again.`);
      await tx.assetFormItem.create({ data: {
        formId: form.id, assetId: asset.id, position: after + index + 1, active: true, assetTypeName: asset.typeKey, assetCode: asset.assetCode,
        brandModel: asset.brandModel, specification: asset.specification, serialNumber: asset.serialNumber, ownership: asset.ownership,
        entityName: asset.entityName, chargerIncluded: /LAPTOP/.test(asset.typeKey) ? asset.chargerIncluded : null,
        priorAssetStatus: 'AVAILABLE', issueDate, conditionAtIssue: 'Good',
      } });
    }
    return assets.map((asset) => asset.assetCode);
  }

  /** Custom items as HR typed them: what it is, and its serial number when it has one. */
  private customItems(raw: unknown): CustomItem[] {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) throw new BadRequestException('Custom items must be a list.');
    const seen = new Set<string>();
    return raw.map((entry: any) => {
      const name = text(entry?.name, 200)?.replace(/\s+/g, ' ');
      if (!name) throw new BadRequestException('Type the asset type of every custom item.');
      if (name.length > CUSTOM_NAME_MAX) throw new BadRequestException(`A custom asset type can be at most ${CUSTOM_NAME_MAX} characters.`);
      const serialNumber = text(entry?.serialNumber, 120);
      const key = serialNumber?.toUpperCase();
      if (key && seen.has(key)) throw new BadRequestException(`Serial number ${serialNumber} is typed twice.`);
      if (key) seen.add(key);
      return { name, serialNumber };
    });
  }

  /** The builder's custom items per person ({ personId: [{ name, serialNumber }] }). */
  private batchCustom(raw: unknown, recipientIds: string[]) {
    const customs = new Map<string, CustomItem[]>();
    if (raw === undefined || raw === null) return customs;
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Custom items must be listed per person.');
    for (const [personId, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!recipientIds.includes(personId)) throw new BadRequestException('Custom items were added for someone not on this batch.');
      customs.set(personId, this.customItems(value));
    }
    // One serial number is one item, whoever it is for.
    this.customItems([...customs.values()].flat());
    return customs;
  }

  /**
   * HR's custom items onto a form. Issue: each is registered in Apex and held for the person
   * like any picked asset, so confirming, cancelling and returning it work the same way.
   * Return: it is not in Apex, so it waits (not active) for the employee's return details.
   */
  private async addCustom(tx: Prisma.TransactionClient, form: { id: string; formCode: string; purpose: string }, custom: CustomItem[], actor: Actor, after: number): Promise<string[]> {
    if (!custom.length) return [];
    if (form.purpose === 'HANDOVER') {
      for (const [index, item] of custom.entries()) {
        await tx.assetFormItem.create({ data: {
          formId: form.id, assetId: null, unregistered: true, position: after + index + 1, active: false, assetTypeName: typeKey(item.name), assetCode: null,
          brandModel: item.name, serialNumber: item.serialNumber, ownership: 'OWNED', entityName: 'Company', priorAssetStatus: 'NOT_REGISTERED',
        } });
      }
      return custom.map((item) => item.name);
    }
    const assets: FreeAsset[] = [];
    for (const item of custom) {
      if (item.serialNumber) {
        const same = { equals: item.serialNumber, mode: 'insensitive' as const };
        const known = await tx.companyAsset.findFirst({ where: { OR: [{ serialNumber: same }, { modelNumber: same }] }, select: { assetCode: true } });
        if (known) throw new ConflictException(`Serial number ${item.serialNumber} is already in Apex as ${known.assetCode}. Pick that asset instead.`);
      }
      const typeId = await this.typeIdFor(tx, item.name, actor);
      const assetCode = await nextAssetCode(tx, await typePrefix(tx, { name: item.name }) ?? OTHER_PREFIX);
      const asset = await tx.companyAsset.create({ data: {
        assetCode, assetTypeId: typeId, brandModel: item.name, modelNumber: item.serialNumber, serialNumber: item.serialNumber,
        ownership: 'OWNED', status: 'AVAILABLE', notes: `Registered by ${actor.name} from asset form ${form.formCode}`,
      }, select: { id: true, assetCode: true } });
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET', entityId: asset.id, action: 'REGISTERED_FROM_FORM', after: { assetCode: asset.assetCode, formCode: form.formCode, status: 'AVAILABLE' } } });
      assets.push({
        id: asset.id, assetCode: asset.assetCode, typeKey: typeKey(item.name), brandModel: item.name, specification: null, serialNumber: item.serialNumber,
        ownership: 'OWNED', entityName: 'Company', chargerIncluded: false,
      });
    }
    return this.holdAssets(tx, form, assets, after);
  }

  /** What HR ticked on a return form ({ personId: [assetId] }): each must be with that person now. */
  private async returningAssets(raw: unknown, recipientIds: string[], purpose: FormPurpose): Promise<Map<string, FreeAsset[]>> {
    const out = new Map<string, FreeAsset[]>();
    if (raw === undefined || raw === null) return out;
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Returned assets must be listed per person.');
    const lists = Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]) && entry[1].length > 0);
    if (!lists.length) return out;
    if (purpose !== 'HANDOVER') throw new BadRequestException('Assets to return can be ticked only on return forms.');
    const held = await loadHeld(this.prisma);
    for (const [personId, assetIds] of lists) {
      if (!recipientIds.includes(personId)) throw new BadRequestException('Assets were ticked for someone not on this form.');
      const mine = new Map(held.filter((asset) => asset.holderId === personId).map((asset) => [asset.id, asset]));
      out.set(personId, [...new Set(assetIds)].map((assetId) => {
        const asset = mine.get(String(assetId));
        if (!asset) throw new ConflictException('An asset you ticked is no longer with that person. Refresh and try again.');
        return asset;
      }));
    }
    return out;
  }

  /** Those assets onto the return form, for the employee to check. Nothing moves until they submit it. */
  private async addReturning(tx: Prisma.TransactionClient, form: { id: string }, assets: FreeAsset[]): Promise<string[]> {
    for (const [index, asset] of assets.entries()) {
      await tx.assetFormItem.create({ data: {
        formId: form.id, assetId: asset.id, position: index + 1, active: false, assetTypeName: asset.typeKey, assetCode: asset.assetCode,
        brandModel: asset.brandModel, specification: asset.specification, serialNumber: asset.serialNumber, ownership: asset.ownership,
        entityName: asset.entityName, priorAssetStatus: 'ALLOCATED',
      } });
    }
    return assets.map((asset) => asset.assetCode);
  }

  /** The asset type of this name (any capitals), switched back on or added when Apex does not have it. */
  private async typeIdFor(tx: Prisma.TransactionClient, name: string, actor: Actor): Promise<string> {
    const known = await tx.assetType.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, orderBy: { isActive: 'desc' }, select: { id: true, isActive: true } });
    if (known) {
      if (known.isActive === false) await tx.assetType.update({ where: { id: known.id }, data: { isActive: true } });
      return known.id;
    }
    const type = await tx.assetType.create({ data: { name: typeKey(name), isActive: true }, select: { id: true } });
    await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_TYPE', entityId: type.id, action: 'CREATED', after: { name: typeKey(name) } } });
    return type.id;
  }

  /** "Other" items the employee typed: no serial number needed, unless the name is an asset type Apex has. */
  private async typedOtherTypes(tx: Prisma.TransactionClient, entries: any[]): Promise<string[]> {
    const typed = entries.filter((entry) => entry?.unregistered === true && entry?.custom === true && !text(entry?.serialNumber)).map((entry) => typeKey(text(entry?.assetType, 60)));
    if (!typed.length) return [];
    const known = new Set((await tx.assetType.findMany({ where: { isActive: true }, select: { name: true } })).map((type) => typeKey(type.name)));
    return typed.filter((type) => !known.has(type));
  }

  /** The builder's per-person picks: issuance forms only, people in this batch only, no asset twice. */
  private batchPicks(raw: unknown, recipientIds: string[], purpose: FormPurpose) {
    const picks = new Map<string, string[]>();
    if (raw === undefined || raw === null) return picks;
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Picked assets must be listed per person.');
    const entries = Object.entries(raw as Record<string, unknown>).filter(([, value]) => Array.isArray(value) && value.length);
    if (entries.length && purpose !== 'ASSIGN') throw new BadRequestException('Assets can be filled in only on issuance forms.');
    const seen = new Set<string>();
    for (const [personId, value] of entries) {
      if (!recipientIds.includes(personId)) throw new BadRequestException('Assets were picked for someone not on this batch.');
      const assetIds = (value as unknown[]).map((item) => text(item, 64)).filter((item): item is string => Boolean(item));
      if (assetIds.length > MAX_ITEMS) throw new BadRequestException(`A form can hold at most ${MAX_ITEMS} assets.`);
      for (const assetId of assetIds) {
        if (seen.has(assetId)) throw new BadRequestException('The same asset is picked twice.');
        seen.add(assetId);
      }
      picks.set(personId, assetIds);
    }
    return picks;
  }

  /** A form sent from an asset ticket moves the ticket's stages; the last one completes the ticket. */
  private async syncAssetTicket(form: { assetRequestId?: string | null }, user: any) {
    if (!form?.assetRequestId || !this.assetTickets) return;
    await this.assetTickets.syncStage(form.assetRequestId, user).catch((error: any) => this.logger.warn(`Asset ticket stage update failed: ${error?.message}`));
  }

  /** A form sent from an asset ticket must go to the person who raised it, for the right purpose, after HR accepted it. */
  private async assetTicketFor(requestId: string, recipientId: string, purpose: FormPurpose) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new NotFoundException('Asset ticket not found.');
    if (request.cancelledAt) throw new ConflictException('This request was cancelled.');
    if (!['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '')) throw new BadRequestException('Accept the asset ticket before sending a form for it.');
    if (request.employeeId !== recipientId) throw new BadRequestException('Send the form to the person who raised the asset ticket.');
    if (!formPurposesFor(KIND_OF_REQUEST_TYPE[request.requestType]).includes(purpose)) throw new BadRequestException('That form does not fit this asset ticket.');
    await assertNotOnHold(this.prisma, request);
    return request.id;
  }

  /** Give to a colleague: the giver signed last, so the colleague hears it is theirs now. */
  private async tellColleague(transfer: Transfer) {
    const form = await this.prisma.assetForm.findFirst({ where: { assetRequestId: transfer.requestId, purpose: 'ASSIGN', status: 'COMPLETED' }, orderBy: { sentAt: 'desc' }, select: { id: true } });
    if (!form) return;
    await this.notifications.sendNotification(transfer.colleagueId, 'assetForm', {
      title: `${transfer.assetCode} is now with you`, message: `${transfer.giverName} handed it over to you.`,
      type: NotificationType.SUCCESS, link: `/asset-forms/${form.id}`, entityId: form.id, entityType: 'AssetForm', dedupeKey: `asset-transfer-done:${transfer.requestId}`,
    }).catch(() => undefined);
  }

  /** Every handover reaches HR: an Apex notification to each asset ticket handler and one summary email. */
  private async handoverToHr(form: any, id: string) {
    if (!this.mail) return;
    const handlers = await this.mail.handlers().catch(() => []);
    for (const handler of handlers.filter((person) => person.id !== form.sentById)) {
      await this.notifications.sendNotification(handler.id, 'assetForm', {
        title: `${form.recipientName} handed over assets (${form.formCode})`, message: 'Check the returned assets in to finish the handover.',
        type: NotificationType.INFO, link: `/asset-forms/${id}`, entityId: id, entityType: 'AssetForm', dedupeKey: `asset-form-handover-hr:${id}:${handler.id}`,
      }).catch(() => undefined);
    }
    await this.mail.handoverSubmitted(id).catch(() => undefined);
  }

  private purpose(value: unknown): FormPurpose {
    const purpose = String(value ?? '').toUpperCase();
    if (purpose !== 'ASSIGN' && purpose !== 'HANDOVER') throw new BadRequestException('Choose Assign or Handover.');
    return purpose;
  }

  private scope(value: unknown): FormScope {
    const scope = String(value ?? '').toUpperCase();
    if (scope !== 'SINGLE' && scope !== 'MULTIPLE') throw new BadRequestException('Choose a single-asset or multiple-asset form.');
    return scope;
  }

  /**
   * How the employee signs: a camera photo of them, already saved on this form
   * (AssetFormFilesService.addPhoto). The confirmation tick box is still required.
   */
  private photoId(raw: unknown): string {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Take your photo before you submit the form.');
    const errors = validateSync(plainToInstance(AssetFormSignatureDto, raw), { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length) throw new BadRequestException(errors[0].constraints ? Object.values(errors[0].constraints)[0] : 'Take your photo before you submit the form.');
    return (raw as AssetFormSignatureDto).photoId;
  }

  /** Sections 1-2 exactly as the employee typed them. */
  private details(raw: any) {
    const details = {
      name: text(raw?.name, 120), employeeCode: text(raw?.employeeCode, 40), department: text(raw?.department, 120),
      designation: text(raw?.designation, 120), manager: text(raw?.manager, 120),
    };
    const labels: Record<keyof typeof details, string> = { name: 'your name', employeeCode: 'your employee ID', department: 'your department', designation: 'your designation', manager: 'your reporting manager' };
    const missing = (Object.keys(labels) as Array<keyof typeof details>).find((key) => !details[key]);
    if (missing) throw new BadRequestException(`Enter ${labels[missing]}.`);
    return details as { [K in keyof typeof details]: string };
  }

  /** One asset block as the employee filled it in. */
  private item(entry: any, index: number, purpose: FormPurpose, noSerial: string[]) {
    const label = `asset ${index + 1}`;
    // "My asset isn't in this list": typed details instead of a registry pick.
    const unregistered = entry?.unregistered === true;
    const assetId = unregistered ? null : text(entry?.assetId, 64);
    if (!unregistered && !assetId) throw new BadRequestException(`Pick the Asset ID for ${label}.`);
    const assetType = unregistered ? text(entry?.assetType, 60) : null;
    const enteredAssetCode = unregistered ? text(entry?.enteredAssetCode, 40) : null;
    const serial = text(entry?.serialNumber, 120);
    if (unregistered && !assetType) throw new BadRequestException(`Tick the type of ${label}.`);
    // The serial number is how HR finds or registers it; the sticker may be missing. An approved "Other" item may have none.
    if (unregistered && !serial && !noSerial.includes(typeKey(assetType))) throw new BadRequestException(`Enter the serial number of ${label}. It's on the label underneath, so HR can find it.`);
    const brandModel = text(entry?.brandModel, 120);
    if (!brandModel) throw new BadRequestException(`Enter the brand / model for ${label}.`);
    const ownership = String(entry?.ownership ?? '').toUpperCase();
    if (ownership !== 'OWNED' && ownership !== 'RENTED') throw new BadRequestException(`Choose Company or Rental for ${label}.`);
    const entityName = readEntityName(entry?.entityName) ?? (ownership === 'OWNED' ? 'Company' : null);
    if (entityName && entityName.length > ENTITY_MAX) throw new BadRequestException(`The rental company for ${label} can be at most ${ENTITY_MAX} characters.`);
    if (!entityName) throw new BadRequestException(`Choose the company / entity for ${label}.`);
    const condition = text(entry?.condition, 120);
    if (!condition) throw new BadRequestException(`Enter the condition of ${label}.`);
    const date = isoDate(entry?.date, purpose === 'ASSIGN' ? `Issue date for ${label}` : `Return date for ${label}`);
    if (!date) throw new BadRequestException(purpose === 'ASSIGN' ? `Enter the issue date for ${label}.` : `Enter the return date for ${label}.`);
    return {
      unregistered, assetId, assetType, enteredAssetCode, brandModel, ownership, entityName, condition, date, serialNumber: serial,
      chargerIncluded: entry?.chargerIncluded === true ? true : entry?.chargerIncluded === false ? false : null, remark: text(entry?.remark, 500),
    };
  }

  /** How an item is named in messages: its Asset ID, else what the employee typed. */
  private itemLabel(item: { assetCode: string | null; enteredAssetCode?: string | null; assetTypeName?: string | null }) {
    return item.assetCode ?? item.enteredAssetCode ?? `${(item.assetTypeName ?? 'asset').toLowerCase()} not in Apex`;
  }

  /**
   * An asset the employee could not find in the list. It waits for HR, with a
   * likely match when its serial number is already in the registry.
   */
  private async addUnregistered(tx: Prisma.TransactionClient, form: any, item: ReturnType<AssetFormsService['item']>, index: number) {
    if (item.enteredAssetCode) {
      const known = await tx.companyAsset.findFirst({ where: { assetCode: { equals: item.enteredAssetCode, mode: 'insensitive' } }, select: { assetCode: true } });
      if (known) throw new BadRequestException(`${known.assetCode} is in Apex. Search for it in the list instead of typing it in.`);
    }
    const match = item.serialNumber
      ? await tx.companyAsset.findFirst({ where: { modelNumber: { equals: item.serialNumber, mode: 'insensitive' } }, select: { id: true, assetCode: true } })
      : null;
    const isAssign = form.purpose === 'ASSIGN';
    const type = typeKey(item.assetType);
    await tx.assetFormItem.create({ data: {
      formId: form.id, assetId: null, unregistered: true, position: index + 1, active: true, assetTypeName: type, assetCode: null,
      enteredAssetCode: item.enteredAssetCode, suggestedAssetId: match?.id ?? null, suggestedAssetCode: match?.assetCode ?? null,
      brandModel: item.brandModel, serialNumber: item.serialNumber, ownership: item.ownership, entityName: item.entityName,
      chargerIncluded: /LAPTOP/.test(type) ? item.chargerIncluded : null, priorAssetStatus: 'NOT_REGISTERED', employeeRemark: item.remark,
      employeeCondition: item.condition, outcome: 'PENDING_REVIEW',
      ...(isAssign
        ? { issueDate: item.date, conditionAtIssue: item.condition, response: 'RECEIVED' }
        : { returnDate: item.date, response: 'HANDED_OVER' }),
    } });
    return item.enteredAssetCode ?? `${type.toLowerCase()} not in Apex`;
  }

  /**
   * HR's answer for an unregistered item: link it to an asset already in Apex,
   * or register it as a new asset (with `newStatus`). Returns the asset.
   */
  private async resolveAsset(tx: Prisma.TransactionClient, form: any, item: any, decision: any, actor: Actor, newStatus: string) {
    const label = this.itemLabel(item);
    if (decision?.decision === 'LINK') {
      const assetId = text(decision.assetId, 64);
      if (!assetId) throw new BadRequestException(`Pick the Apex asset to link ${label} to.`);
      const asset = await tx.companyAsset.findUnique({
        where: { id: assetId },
        select: { id: true, assetCode: true, status: true, formItems: { where: { active: true, id: { not: item.id } }, select: { id: true }, take: 1 } },
      });
      if (!asset) throw new BadRequestException(`The asset you linked ${label} to is no longer in Apex.`);
      if (hasLeftCompany(asset.status)) throw new BadRequestException(leftCompanyMessage(asset.assetCode));
      if (asset.formItems.length) throw new ConflictException(`${asset.assetCode} is on another open asset form.`);
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET', entityId: asset.id, action: 'LINKED_FROM_FORM', metadata: { formCode: form.formCode, entered: { assetCode: item.enteredAssetCode, serialNumber: item.serialNumber, brandModel: item.brandModel } } } });
      return asset;
    }
    if (decision?.decision === 'REGISTER') {
      // HR's ID, else the next one for the type (L-58 …). The sticker code is only a hint shown to HR.
      const typed = text(decision.assetCode, 40)?.toUpperCase() ?? null;
      const assetCode = typed ?? await nextAssetCode(tx, await typePrefix(tx, { name: item.assetTypeName }) ?? OTHER_PREFIX);
      const taken = await tx.companyAsset.findFirst({ where: { assetCode: { equals: assetCode, mode: 'insensitive' } }, select: { id: true } });
      if (taken) throw new ConflictException(`${assetCode} is already in Apex. Link to it instead, or use another Asset ID.`);
      // An item typed as "Other" keeps its name: its type is added to Apex with it.
      const typeId = item.assetTypeName ? await this.typeIdFor(tx, item.assetTypeName, actor) : null;
      const asset = await tx.companyAsset.create({ data: {
        assetCode, assetTypeId: typeId, brandModel: item.brandModel, specification: item.specification, modelNumber: item.serialNumber,
        ownership: item.ownership, entityName: item.entityName,
        // A rental company typed by hand is its own vendor name.
        vendorName: item.ownership === 'RENTED' && item.entityName !== 'Company' ? VENDOR_CODES[item.entityName as string] ?? item.entityName : null, status: newStatus,
        chargerIncluded: item.chargerIncluded ?? false, notes: `Registered by ${actor.name} from asset form ${form.formCode}`,
      }, select: { id: true, assetCode: true } });
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET', entityId: asset.id, action: 'REGISTERED_FROM_FORM', after: { assetCode, formCode: form.formCode, status: newStatus } } });
      return asset;
    }
    throw new BadRequestException(`Choose whether to link, register or reject ${label}.`);
  }

  private allocationData(form: any, assetId: string, item: { date: Date; condition: string | null; chargerIncluded: boolean | null; remark: string | null }, issuedBy: string | null, acknowledgedAt: Date) {
    return {
      assetId, employeeId: form.recipientId, employeeName: form.recipientName, branch: form.recipientDepartment,
      fromDate: item.date, conditionAtIssue: item.condition, hodManagerName: form.enteredManager ?? form.recipientManager,
      accessories: item.chargerIncluded === null ? undefined : { charger: item.chargerIncluded }, workflowStatus: 'ACTIVE_ASSIGNMENT',
      acknowledgedAt, remarks: [`Form ${form.formCode}`, issuedBy ? `issued by ${issuedBy}` : null, item.remark].filter(Boolean).join(' · '),
    };
  }

  /** Profiles store the reporting manager as a name or as their email; the form shows a name. */
  private async managerName(value: string | null) {
    const raw = value?.trim();
    if (!raw || !raw.includes('@')) return raw || null;
    const manager = await this.prisma.user.findFirst({ where: { email: { equals: raw, mode: 'insensitive' } }, select: { name: true } });
    return manager?.name.trim() ?? raw;
  }

  private async find(id: string) {
    const form = await this.prisma.assetForm.findUnique({ where: { id }, include: { items: { orderBy: { position: 'asc' } } } });
    if (!form) throw new NotFoundException('Asset form not found.');
    return form;
  }

  private formUrl(id: string) {
    return `${this.config.get<string>('FRONTEND_URL', 'http://localhost:3000').replace(/\/$/, '')}/asset-forms/${id}`;
  }

  /** Email + in-app notification. Delivery failures never undo the form; HR can resend. */
  private async deliver(form: any) {
    let emailed = false;
    const transfer = form.assetRequestId ? await loadTransfer(this.prisma, form.assetRequestId).catch(() => null) : null;
    const about = !transfer ? null : form.purpose === 'ASSIGN' ? `${transfer.giverName} is giving you ${transfer.assetCode}.` : `You are giving ${transfer.assetCode} to ${transfer.colleagueName}.`;
    try {
      emailed = await this.email.sendAssetForm(form.recipientEmail, {
        recipientName: form.recipientName, formCode: form.formCode, purpose: form.purpose, scope: form.scope, sentByName: form.sentByName, formUrl: this.formUrl(form.id), ...(about && { about }),
      });
    } catch (error: any) {
      this.logger.warn(`Asset form ${form.formCode} email failed: ${error?.message}`);
    }
    if (emailed) await this.prisma.assetForm.update({ where: { id: form.id }, data: { emailSentAt: new Date() } });
    await this.notifications.sendNotification(form.recipientId, 'assetForm', {
      title: form.purpose === 'ASSIGN' ? `Fill in your asset issuance form (${form.formCode})` : `Fill in your asset handover form (${form.formCode})`,
      message: about ?? `${form.sentByName} sent you a ${form.scope === 'SINGLE' ? 'single-asset' : 'multiple-asset'} form to fill in.`,
      type: NotificationType.INFO, link: `/asset-forms/${form.id}`, entityId: form.id, entityType: 'AssetForm',
    }).catch(() => undefined);
    return emailed;
  }
}
