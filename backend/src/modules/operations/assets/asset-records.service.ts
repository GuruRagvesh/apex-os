import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CHECK_WITH_HR } from './asset-states';
import { resolveHolder } from './asset-holder-state';

/**
 * HR's tools for fixing assignment records by hand. HR, admins and super admin
 * may use them (the controller checks AssetsService.assertCanRegister).
 *
 * Resolve: a row marked "Check with HR" (the workbook contradicted itself).
 * HR finds out what really happened and records it:
 *   STILL_HELD    the person still has it; the red flag goes
 *   RETURNED      returned on a date, in a condition (needs repair -> Repairs)
 *   REASSIGN      someone else has it since a date
 *   VENDOR        it went back to the vendor on a date
 *   SCRAPPED      returned damaged and thrown away / disposed of
 * When the flagged row is an empty copy of a real row (same person, same
 * start date, made by the first import), the decision is recorded on the
 * real row and the copy is removed, so the history shows it once.
 * A note is required; it is kept on the row and in the audit trail.
 *
 * Edit: correct the details of any assignment (dates, conditions, branch,
 * HOD, remarks) with a reason. Who holds it and whether it is returned are
 * changed through Return / Resolve, not Edit.
 *
 * Both are logged as RESOLVED / EDITED by the person, so a later workbook
 * upload never undoes them (asset-workbook-merge.ts).
 */
export type Resolution = 'STILL_HELD' | 'RETURNED' | 'REASSIGN' | 'VENDOR' | 'SCRAPPED';
const RESOLUTIONS: Resolution[] = ['STILL_HELD', 'RETURNED', 'REASSIGN', 'VENDOR', 'SCRAPPED'];
const EDITABLE = ['fromDate', 'toDate', 'conditionAtIssue', 'conditionAtReturn', 'branch', 'hodManagerName', 'remarks'] as const;

const text = (value: unknown, max = 300) => {
  const v = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return v ? v.slice(0, max) : null;
};
const dateOnly = (value: unknown): Date | null => {
  if (!value) return null;
  const s = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequestException('Use a date like 2026-11-18.');
  return new Date(`${s}T00:00:00.000Z`);
};
const today = () => new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : 'no date');

@Injectable()
export class AssetRecordsService {
  constructor(private readonly prisma: PrismaService) {}

  private async openRow(id: string) {
    const row = await this.prisma.assetAllocation.findUnique({ where: { id }, include: { asset: { include: { formItems: { where: { active: true }, select: { form: { select: { formCode: true } } }, take: 1 } } } } });
    if (!row) throw new NotFoundException('That assignment is no longer in Apex. Refresh the page.');
    if (row.asset.formItems.length) throw new BadRequestException(`${row.asset.assetCode} is on open asset form ${row.asset.formItems[0].form.formCode}. Finish or cancel that form first.`);
    return row;
  }

  private audit(tx: any, actor: { id: string; name: string }, entityType: string, entityId: string, action: string, before: any, after: any, metadata?: any) {
    return tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType, entityId, action, before, after, metadata } });
  }

  async resolve(actor: { id: string; name: string }, id: string, body: any) {
    const decision = String(body?.decision ?? '').toUpperCase() as Resolution;
    if (!RESOLUTIONS.includes(decision)) throw new BadRequestException('Choose what really happened to the asset.');
    const note = text(body?.note, 500);
    if (!note || note.length < 5) throw new BadRequestException('Add a short note: who confirmed it, and how.');
    const flagged = await this.openRow(id);
    if (flagged.returned || flagged.workflowStatus !== CHECK_WITH_HR) throw new BadRequestException('This assignment is not waiting for HR any more. Refresh the page.');
    const code = flagged.asset.assetCode;
    const on = decision === 'STILL_HELD' ? null : dateOnly(body?.date);
    if (decision !== 'STILL_HELD') {
      if (!on) throw new BadRequestException('Add the date it happened.');
      if (on > today()) throw new BadRequestException('The date can’t be in the future.');
      if (on < flagged.fromDate) throw new BadRequestException(`The date can’t be before ${flagged.employeeName} got ${code} (${fmt(flagged.fromDate)}).`);
    }
    const stamp = `Resolved by ${actor.name} on ${fmt(today())}: ${note}`;

    return this.prisma.$transaction(async (tx) => {
      // A second row for the same person and start date is a copy (the first import made one from the
      // Asset Master): decide on the other, real row and remove the copy, so the history shows it once.
      const twin = await tx.assetAllocation.findFirst({
        where: { assetId: flagged.assetId, id: { not: id }, fromDate: flagged.fromDate, employeeName: { equals: flagged.employeeName, mode: 'insensitive' } },
      });
      const row: any = twin ?? flagged;
      if (twin) {
        const { asset: _a, ...copy } = flagged as any;
        await this.audit(tx, actor, 'ALLOCATION', flagged.id, 'DUPLICATE_REMOVED', copy, null, { keptRowId: twin.id, reason: 'Empty copy of the real row, removed while resolving' });
        await tx.assetAllocation.delete({ where: { id: flagged.id } });
      }
      const before = { returned: row.returned, toDate: row.toDate, workflowStatus: row.workflowStatus, remarks: row.remarks, conditionAtReturn: row.conditionAtReturn };

      if (decision === 'STILL_HELD') {
        const after = { returned: false, toDate: null, workflowStatus: 'ACTIVE_ASSIGNMENT', remarks: stamp };
        await tx.assetAllocation.update({ where: { id: row.id }, data: after });
        await tx.companyAsset.update({ where: { id: row.assetId }, data: { status: 'ALLOCATED' } });
        await this.audit(tx, actor, 'ALLOCATION', row.id, 'RESOLVED', before, after, { decision, note });
        return { decision, assetCode: code, message: `${code} stays with ${row.employeeName}.` };
      }

      const condition = text(body?.condition, 60) ?? (decision === 'SCRAPPED' ? 'Damaged' : null);
      const needsRepair = decision === 'RETURNED' && body?.needsRepair === true;
      const closed = { returned: true, toDate: on, workflowStatus: 'CLOSED', remarks: stamp, ...(condition && { conditionAtReturn: condition }) };
      await tx.assetAllocation.update({ where: { id: row.id }, data: closed });
      await this.audit(tx, actor, 'ALLOCATION', row.id, 'RESOLVED', before, closed, { decision, note });

      if (decision === 'RETURNED') {
        await tx.companyAsset.update({ where: { id: row.assetId }, data: { status: needsRepair ? 'IN_REPAIR' : 'AVAILABLE' } });
        if (needsRepair) await tx.assetRepair.create({ data: { assetId: row.assetId, brand: flagged.asset.brandModel, specification: flagged.asset.specification, issues: condition ?? note, reportedDate: on!, status: 'REPORTED' } });
        return { decision, assetCode: code, message: `${code} returned by ${row.employeeName} on ${fmt(on)}${needsRepair ? ' and sent to Repairs' : ''}.` };
      }
      if (decision === 'VENDOR' || decision === 'SCRAPPED') {
        const status = decision === 'VENDOR' ? 'RETURNED_TO_VENDOR' : 'SCRAPPED';
        await tx.companyAsset.update({ where: { id: row.assetId }, data: { status, ...(decision === 'VENDOR' && { vendorReturnDate: on }) } });
        await this.audit(tx, actor, 'ASSET', row.assetId, 'STATUS_RESOLVED', { status: flagged.asset.status }, { status }, { decision, note });
        return { decision, assetCode: code, message: decision === 'VENDOR' ? `${code} marked as returned to the vendor on ${fmt(on)}.` : `${code} returned by ${row.employeeName} on ${fmt(on)} and marked as scrapped.` };
      }
      // REASSIGN
      const person = await tx.user.findUnique({ where: { id: String(body?.newHolderId ?? '') }, select: { id: true, name: true, isActive: true, department: { select: { name: true } } } });
      if (!person?.isActive) throw new BadRequestException('Choose who has the asset now.');
      if (person.id === row.employeeId) throw new BadRequestException(`${person.name} already has ${code}. Choose "Still with" instead.`);
      const created = await tx.assetAllocation.create({ data: {
        assetId: row.assetId, employeeId: person.id, employeeName: person.name.trim(), branch: person.department?.name ?? null,
        fromDate: on!, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT', remarks: stamp,
      } });
      await tx.companyAsset.update({ where: { id: row.assetId }, data: { status: 'ALLOCATED' } });
      await this.audit(tx, actor, 'ALLOCATION', created.id, 'CREATED', null, created, { decision, note, replaces: row.id });
      return { decision, assetCode: code, message: `${code} now with ${person.name.trim()} from ${fmt(on)}.` };
    });
  }

  async edit(actor: { id: string; name: string }, id: string, body: any) {
    const reason = text(body?.reason, 300);
    if (!reason || reason.length < 5) throw new BadRequestException('Add the reason for the change.');
    const row = await this.openRow(id);
    const next: Record<string, any> = {};
    for (const field of EDITABLE) {
      if (!(field in (body ?? {}))) continue;
      if (field === 'fromDate') { const d = dateOnly(body.fromDate); if (!d) throw new BadRequestException('The start date is required.'); next.fromDate = d; }
      else if (field === 'toDate') next.toDate = dateOnly(body.toDate);
      else next[field] = text(body[field], field === 'remarks' ? 500 : 120);
    }
    const from = next.fromDate ?? row.fromDate;
    const to = 'toDate' in next ? next.toDate : row.toDate;
    if (from > today()) throw new BadRequestException('The start date can’t be in the future.');
    if (row.returned && !to) throw new BadRequestException('A returned assignment needs its return date.');
    if (to && to < from) throw new BadRequestException('The return date can’t be before the start date.');
    if (!row.returned && 'toDate' in next && next.toDate) throw new BadRequestException('Use Return (or Resolve) to close an assignment someone still has.');
    const changed = Object.keys(next).filter((k) => {
      const a = next[k] instanceof Date ? fmt(next[k]) : next[k] ?? null;
      const b = (row as any)[k] instanceof Date ? fmt((row as any)[k]) : (row as any)[k] ?? null;
      return a !== b;
    });
    if (!changed.length) return { changed: [], message: 'Nothing changed.' };
    const patch = Object.fromEntries(changed.map((k) => [k, next[k]]));
    const before = Object.fromEntries(changed.map((k) => [k, (row as any)[k] ?? null]));
    return this.prisma.$transaction(async (tx) => {
      await tx.assetAllocation.update({ where: { id }, data: patch });
      await this.audit(tx, actor, 'ALLOCATION', id, 'EDITED', before, patch, { reason });
      return { changed, message: `Updated ${row.asset.assetCode} for ${row.employeeName}.` };
    });
  }

  /**
   * Confirm or set who holds an open assignment (owner, 14 Dec 2026). Fills AssetAllocation.userId,
   * which makes the item CONFIRMED and so visible in that person's My assets.
   *   { userId, confirm: true }   Confirm: one click on a name suggestion. Refused unless the sheet
   *                               name still points at exactly that person.
   *   { userId, reason }          Set holder: HR picks the person, with a reason.
   * The assignment itself (dates, sheet name, employee code) is not changed. Logged as
   * HOLDER_CONFIRMED / HOLDER_SET.
   */
  async setHolder(actor: { id: string; name: string }, id: string, body: any) {
    const userId = String(body?.userId ?? '').trim();
    const confirm = body?.confirm === true;
    const reason = text(body?.reason, 300);
    if (!userId) throw new BadRequestException('Choose who holds it.');
    if (!confirm && (!reason || reason.length < 5)) throw new BadRequestException('Add the reason: who confirmed it, and how.');
    const row = await this.prisma.assetAllocation.findUnique({ where: { id }, include: { asset: { select: { assetCode: true } } } });
    if (!row) throw new NotFoundException('That assignment is no longer in Apex. Refresh the page.');
    if (row.returned) throw new BadRequestException(`${row.asset.assetCode} has been returned. Only a current holder can be confirmed.`);
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, isSystemAccount: true } });
    if (!person || person.isSystemAccount) throw new BadRequestException('Choose a person in Apex.');
    if (row.userId === person.id) return { userId: person.id, message: `${person.name.trim()} is already confirmed for ${row.asset.assetCode}.` };
    if (confirm) {
      const users = await this.prisma.user.findMany({ select: { id: true, employeeId: true, name: true } });
      const now = resolveHolder(row, users);
      if (now.state !== 'NAME_SUGGESTED' || now.userId !== person.id) {
        throw new BadRequestException('The suggestion changed. Refresh the page, or use Set holder.');
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.assetAllocation.updateMany({ where: { id, returned: false, userId: row.userId }, data: { userId: person.id } });
      if (count !== 1) throw new BadRequestException('Someone changed this assignment just now. Refresh the page.');
      await this.audit(tx, actor, 'ALLOCATION', id, confirm ? 'HOLDER_CONFIRMED' : 'HOLDER_SET',
        { userId: row.userId, employeeName: row.employeeName }, { userId: person.id, holderName: person.name.trim() },
        confirm ? { by: 'name suggestion' } : { reason });
      return { userId: person.id, message: `${row.asset.assetCode}: holder ${confirm ? 'confirmed' : 'set'} as ${person.name.trim()}.` };
    });
  }
}
