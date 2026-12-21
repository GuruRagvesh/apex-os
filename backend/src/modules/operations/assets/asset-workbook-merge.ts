/**
 * Applies a workbook plan (asset-workbook-plan.ts) to Apex without making
 * copies, so HR can upload a newer workbook again and again.
 *
 *   - A sheet row is matched to the Apex row for the same asset, person and
 *     start date and UPDATED there (returned, dates, condition...). Only a row
 *     Apex doesn't have yet is created.
 *   - Work done inside Apex wins: a row made or returned by someone in Apex
 *     (manual assign/return, asset form) is never changed by the sheet; a
 *     disagreement is reported instead. Assets on an open asset form are skipped.
 *   - Nothing is ever deleted. An Apex row the sheet no longer supports is
 *     only closed when it is still open and the sheet names another holder or none.
 *   - Every row gets the person's Apex account when the name finds one
 *     (asset-holder-match.ts); names it can't place are listed for HR.
 *   - With apply=false nothing is written: the same report is the preview.
 */
import { CHECK_WITH_HR } from './asset-states';
import { holderKey, holderResolver, HolderResolver } from './asset-holder-match';
import type { AssetPlan, PlannedRow } from './asset-workbook-plan';

/**
 * One line of the report in plain words, for the import window: which asset,
 * whose, what happens. The string lists above stay as they were (Inventory).
 */
export type ReportItem = {
  kind: 'GIVEN' | 'RETURNED' | 'UPDATED' | 'STATUS' | 'CHECK' | 'KEPT' | 'SKIPPED' | 'DATES';
  code: string;
  person: string | null;
  /** What happens or what is wrong, in plain words. */
  text: string;
  /** For UPDATED / RETURNED / STATUS: each field that changes, before and after. */
  fields?: Array<{ label: string; before: string; after: string }>;
};

export type MergeReport = {
  created: number; updated: number; closed: number; unchanged: number; statusChanged: number;
  newAssets: string[];
  checkWithHr: string[];
  keptApexChanges: string[];
  skippedAssets: string[];
  namesNotInApex: Record<string, number>;
  ambiguousNames: Record<string, number>;
  /** Employee IDs in the sheet that no Apex profile has (never guessed by name). */
  employeeIdsNotInApex: Record<string, number>;
  /** Returned assignments whose dates don't fit the person's joining / leaving dates. */
  datesToCheck: string[];
  /** One line per row the import adds, closes or changes, for the preview. */
  changes: string[];
  notes: string[];
  items: ReportItem[];
};

const day = (d: Date | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-09-30 -> 30 Sep 2026. */
const nice = (d: Date | null | undefined) => {
  const iso = day(d);
  return iso ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '';
};
/** Every yyyy-mm-dd inside a sentence, written as 30 Sep 2026. */
const niceText = (t: string) => t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_m, y, mo, d) => `${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}`);
const FIELD_LABEL: Record<string, string> = {
  returned: 'Returned', toDate: 'Return date', branch: 'Branch', conditionAtIssue: 'Condition when given',
  conditionAtReturn: 'Condition when returned', hodManagerName: 'HOD / manager', repairingCost: 'Repair cost',
  repairingDate: 'Repair date', workflowStatus: 'Record', remarks: 'Note', employeeId: 'Apex account',
};
const WORKFLOW_LABEL: Record<string, string> = { ACTIVE_ASSIGNMENT: 'In use', CLOSED: 'Closed', [CHECK_WITH_HR]: 'Check with HR' };
const words = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const fieldValue = (k: string, v: any): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (v instanceof Date) return nice(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (k === 'workflowStatus') return WORKFLOW_LABEL[v] ?? words(String(v));
  if (k === 'employeeId') return 'Linked';
  if (typeof v === 'object' && typeof v.toNumber === 'function') return String(v.toNumber());
  return niceText(String(v));
};
/** Statuses only a person sets in Apex; a workbook never brings an asset back from them. */
const LEFT_FOR_GOOD = ['SCRAPPED', 'SOLD', 'LOST'];

export async function mergeWorkbookPlans(db: any, plans: AssetPlan[], opts: { apply: boolean; actor: { id: string; name: string } }): Promise<MergeReport> {
  const report: MergeReport = { created: 0, updated: 0, closed: 0, unchanged: 0, statusChanged: 0, newAssets: [], checkWithHr: [], keptApexChanges: [], skippedAssets: [], namesNotInApex: {}, ambiguousNames: {}, employeeIdsNotInApex: {}, datesToCheck: [], changes: [], notes: [], items: [] };
  const people = await db.user.findMany({ select: { id: true, name: true, legalName: true, employeeId: true, joiningDate: true, lastWorkingDate: true, role: { select: { name: true } } } });
  const byEmployeeId = new Map<string, any>(people.filter((p: any) => p.employeeId).map((p: any) => [String(p.employeeId).toUpperCase(), p]));
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  // Sheet names already tied to a person in Apex: by the import (employeeId) or by HR's
  // Set holder / Confirm (userId), so "Aniket Phapley" stays with the account HR chose.
  const linkedRows = await db.assetAllocation.findMany({ where: { OR: [{ employeeId: { not: null } }, { userId: { not: null } }] }, select: { employeeName: true, employeeId: true, userId: true } });
  const linked = linkedRows.map((r: any) => ({ employeeName: r.employeeName, employeeId: r.userId ?? r.employeeId }));
  const resolve: HolderResolver = holderResolver(people, linked);
  // Rows a person handled inside Apex (manual assign / return, asset forms): the sheet never overrides them.
  const apexEvents = await db.assetAuditEvent.findMany({ where: { entityType: 'ALLOCATION', action: { in: ['CREATED', 'RETURNED', 'RESOLVED', 'EDITED'] }, actorId: { not: 'system' } }, select: { entityId: true } });
  const formRows = await db.assetFormItem.findMany({ where: { allocationId: { not: null } }, select: { allocationId: true } });
  const madeInApex = new Set<string>([...apexEvents.map((e: any) => e.entityId), ...formRows.map((f: any) => f.allocationId)]);

  const audit = async (entityType: string, entityId: string, action: string, before: any, after: any) => {
    if (opts.apply) await db.assetAuditEvent.create({ data: { actorId: opts.actor.id, actorName: opts.actor.name, entityType, entityId, action, before, after, metadata: { source: 'Workbook import' } } });
  };
  /** The Employee ID decides when the sheet has one; an unknown ID is reported, never guessed by name. */
  const link = (name: string, employeeCode?: string | null) => {
    const code = String(employeeCode ?? '').trim().toUpperCase();
    if (code) {
      const person = byEmployeeId.get(code);
      if (!person) report.employeeIdsNotInApex[code] = (report.employeeIdsNotInApex[code] ?? 0) + 1;
      return person?.id ?? null;
    }
    const hit = resolve(name);
    if (!hit.userId) {
      const bucket = hit.how === 'ambiguous' ? report.ambiguousNames : report.namesNotInApex;
      bucket[name.trim()] = (bucket[name.trim()] ?? 0) + 1;
    }
    return hit.userId;
  };
  /**
   * Joining and leaving dates from the person's profile. Someone shown still
   * holding an asset after their last working day, or holding one from before
   * they joined, is flagged for HR; the same on a returned row is listed.
   */
  const checkDates = (code: string, p: PlannedRow, person: any) => {
    if (!person) return;
    const left: Date | null = person.lastWorkingDate ? new Date(person.lastWorkingDate) : null;
    const joined: Date | null = person.joiningDate ? new Date(person.joiningDate) : null;
    const problems: string[] = [];
    if (!p.returned && left && left < today) problems.push(`${p.person} left on ${day(left)}, but the sheet shows them still holding ${code}.`);
    if (joined && p.from < joined) problems.push(`${p.person} got ${code} on ${day(p.from)}, before joining on ${day(joined)}.`);
    if (p.returned && left && p.to && (p.to.getTime() - left.getTime()) > 30 * 86_400_000) problems.push(`${p.person} returned ${code} on ${day(p.to)}, more than a month after leaving on ${day(left)}.`);
    if (!problems.length) return;
    if (!p.returned) p.checkWithHr = [p.checkWithHr, ...problems].filter(Boolean).join(' ');
    else {
      report.datesToCheck.push(`${code} · ${problems.join(' ')}`);
      report.items.push({ kind: 'DATES', code, person: p.person, text: niceText(problems.join(' ')) });
    }
  };
  const rowData = (p: PlannedRow, existing?: any) => ({
    returned: p.returned,
    // A "Not returned" row can still carry a To Date in the sheet; it is kept as written.
    toDate: p.to ?? (p.returned ? existing?.toDate ?? null : null),
    ...(p.branch && { branch: p.branch }),
    ...(p.conditionAtIssue && { conditionAtIssue: p.conditionAtIssue }),
    ...(p.conditionAtReturn && { conditionAtReturn: p.conditionAtReturn }),
    ...(p.hod && { hodManagerName: p.hod }),
    ...(p.repairingCost !== null && { repairingCost: p.repairingCost }),
    ...(p.repairingDate && { repairingDate: p.repairingDate }),
    workflowStatus: p.checkWithHr ? CHECK_WITH_HR : p.returned ? 'CLOSED'
      : existing && ![CHECK_WITH_HR, 'CLOSED'].includes(existing.workflowStatus) ? existing.workflowStatus : 'ACTIVE_ASSIGNMENT',
    ...(p.checkWithHr && { remarks: `Unclear record: ${p.checkWithHr} Check with HR.` }),
  });

  for (const plan of plans) {
    const asset = await db.companyAsset.findFirst({
      where: { assetCode: { equals: plan.code, mode: 'insensitive' } },
      include: { allocations: true, formItems: { where: { active: true }, select: { id: true } } },
    });
    // Flags are listed per row below, only when the sheet actually gets to set them.
    const flag = (p: PlannedRow) => {
      if (!p.checkWithHr) return;
      report.checkWithHr.push(`${plan.code} · ${p.person}: ${p.checkWithHr}`);
      report.items.push({ kind: 'CHECK', code: plan.code, person: p.person, text: niceText(p.checkWithHr) });
    };
    let decidedInApex = false;
    report.notes.push(...plan.notes.map((n) => `${plan.code}: ${n}`));
    if (!asset) {
      // Preview only: the asset itself is new, so every row will be new.
      report.newAssets.push(plan.code);
      for (const p of plan.rows) {
        checkDates(plan.code, p, people.find((x: any) => x.id === link(p.person, p.employeeCode)));
        report.created++;
        flag(p);
        report.items.push({ kind: p.returned ? 'RETURNED' : 'GIVEN', code: plan.code, person: p.person, text: `New asset. Given on ${nice(p.from)}${p.returned ? `, returned ${nice(p.to)}` : ''}` });
      }
      continue;
    }
    // Held by an open asset form (or a return in progress). Reserved by a sheet, with no form, the sheet may change.
    if (asset.formItems.length || asset.status === 'RETURN_PENDING') {
      report.skippedAssets.push(`${plan.code}: on an open asset form`);
      report.items.push({ kind: 'SKIPPED', code: plan.code, person: null, text: 'On an open asset form, so the sheet does not change it.' });
      continue;
    }

    const used = new Set<string>();
    // The same person: the same linked account (found by Employee ID or name), or the same name.
    const isHolder = (a: any, p: PlannedRow, userId: string | null) => (userId && a.employeeId === userId) || holderKey(a.employeeName) === holderKey(p.person);
    const pick = (p: PlannedRow, userId: string | null) => {
      const mine = asset.allocations.filter((a: any) => !used.has(a.id) && isHolder(a, p, userId));
      return mine.find((a: any) => day(a.fromDate) === day(p.from) && a.returned === p.returned)
        ?? mine.find((a: any) => day(a.fromDate) === day(p.from))
        ?? (!p.returned ? mine.find((a: any) => !a.returned) : undefined);
    };

    // New open assignments wait here; ids of assignments this import closes.
    const pendingOpen: { p: PlannedRow; employeeName: string; data: Record<string, any> }[] = [];
    const closedNow = new Set<string>();

    for (const p of plan.rows) {
      const userId = link(p.person, p.employeeCode);
      checkDates(plan.code, p, people.find((x: any) => x.id === userId));
      const existing = pick(p, userId);
      if (!existing) {
        // HR already decided this assignment in Apex (Resolve removed the sheet's copy): don't bring it back.
        const decided = asset.allocations.find((a: any) => madeInApex.has(a.id) && isHolder(a, p, userId) && day(a.fromDate) === day(p.from));
        if (decided) { decidedInApex = true; report.unchanged++; continue; }
        flag(p);
        const employeeId = userId;
        // Linked rows carry the account's name; unlinked ones the sheet name, tidied.
        const employeeName = people.find((x: any) => x.id === employeeId)?.name?.trim() ?? p.person.replace(/\s+/g, ' ').trim();
        const data = { assetId: asset.id, employeeName, employeeId, fromDate: p.from, ...rowData(p) };
        // A new current holder waits until the old holder's assignment is closed below:
        // an asset may have only one open assignment (asset_allocations_one_active_per_asset).
        if (!data.returned) { pendingOpen.push({ p, employeeName, data }); continue; }
        report.created++;
        report.changes.push(`${plan.code} · ${employeeName}: new assignment from ${day(p.from)}${p.returned ? `, returned ${day(p.to)}` : ''}`);
        report.items.push(p.returned
          ? { kind: 'RETURNED', code: plan.code, person: employeeName, text: `Past record added: given ${nice(p.from)}, returned ${nice(p.to)}` }
          : { kind: 'GIVEN', code: plan.code, person: employeeName, text: `Given on ${nice(p.from)}` });
        if (opts.apply) { const row = await db.assetAllocation.create({ data }); await audit('ALLOCATION', row.id, 'IMPORTED', null, data); }
        continue;
      }
      used.add(existing.id);
      const data: Record<string, any> = rowData(p, existing);
      if (!existing.employeeId && userId) data.employeeId = userId;
      // "Office" and "OFFICE" are the same text: only real differences count.
      const same = (v: any) => (v instanceof Date ? day(v) : v && typeof v === 'object' && typeof v.toNumber === 'function' ? v.toNumber()
        : typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : v ?? null);
      let changed = Object.keys(data).filter((k) => JSON.stringify(same(data[k])) !== JSON.stringify(same(existing[k])));
      if (madeInApex.has(existing.id)) {
        // Decided or edited in Apex (assign, return, Resolve, Edit): the sheet may only fill blanks.
        const conflict = changed.some((k) => ['returned', 'toDate'].includes(k));
        changed = changed.filter((k) => !['returned', 'toDate', 'workflowStatus', 'remarks'].includes(k) && (existing[k] === null || existing[k] === undefined || existing[k] === ''));
        decidedInApex = true;
        if (conflict) {
          report.keptApexChanges.push(`${plan.code} · ${p.person}: Apex says ${existing.returned ? `returned ${day(existing.toDate)}` : 'still held'}, the sheet says ${p.returned ? `returned ${day(p.to)}` : 'still held'}; kept Apex`);
          report.items.push({ kind: 'KEPT', code: plan.code, person: p.person, text: `Apex says ${existing.returned ? `returned ${nice(existing.toDate)}` : 'still held'}, the sheet says ${p.returned ? `returned ${nice(p.to)}` : 'still held'}. Kept what Apex has.` });
        }
      }
      if (!madeInApex.has(existing.id)) flag(p);
      if (!changed.length) { report.unchanged++; continue; }
      const patch = Object.fromEntries(changed.map((k) => [k, data[k]]));
      const returning = patch.returned === true && !existing.returned;
      if (returning) { report.closed++; closedNow.add(existing.id); } else report.updated++;
      const fields = changed
        .filter((k) => !(returning && ['returned', 'workflowStatus', 'toDate'].includes(k)))
        .map((k) => ({ label: FIELD_LABEL[k] ?? words(k), before: fieldValue(k, existing[k]), after: fieldValue(k, data[k]) }));
      report.items.push(returning
        ? { kind: 'RETURNED', code: plan.code, person: existing.employeeName, text: `Returned${data.toDate ? ` on ${nice(data.toDate)}` : ''}`, fields }
        : { kind: 'UPDATED', code: plan.code, person: existing.employeeName, text: fields.map((f) => f.label).join(', '), fields });
      report.changes.push(`${plan.code} · ${existing.employeeName}: ${changed.map((k) => `${k} ${JSON.stringify(existing[k] instanceof Date ? day(existing[k]) : existing[k] ?? null)} → ${JSON.stringify(data[k] instanceof Date ? day(data[k]) : data[k] ?? null)}`).join(', ')}`);
      if (opts.apply) {
        await db.assetAllocation.update({ where: { id: existing.id }, data: patch });
        await audit('ALLOCATION', existing.id, 'IMPORT_UPDATED', Object.fromEntries(changed.map((k) => [k, existing[k] ?? null])), patch);
      }
    }

    // Apex rows still open that the sheet doesn't support any more.
    const planHolder = plan.rows.find((r) => !r.returned);
    for (const a of asset.allocations.filter((x: any) => !used.has(x.id) && !x.returned)) {
      if (madeInApex.has(a.id)) {
        report.keptApexChanges.push(`${plan.code} · ${a.employeeName}: assigned in Apex, not in the sheet; kept`);
        report.items.push({ kind: 'KEPT', code: plan.code, person: a.employeeName, text: 'Assigned in Apex but not in the sheet. Kept.' });
        continue;
      }
      const at = planHolder?.from ?? plan.vendorReturnDate ?? null;
      const patch = { returned: true, toDate: at, workflowStatus: 'CLOSED' };
      report.closed++;
      closedNow.add(a.id);
      report.changes.push(`${plan.code} · ${a.employeeName}: closed${at ? ` on ${day(at)}` : ''}; the sheet no longer shows them holding it`);
      report.items.push({ kind: 'RETURNED', code: plan.code, person: a.employeeName, text: `Marked returned${at ? ` on ${nice(at)}` : ''}: the sheet no longer shows them holding it` });
      if (opts.apply) { await db.assetAllocation.update({ where: { id: a.id }, data: patch }); await audit('ALLOCATION', a.id, 'IMPORT_CLOSED', { returned: false }, patch); }
    }

    // Now the old holders are closed, add the sheet's new current holder. If someone still holds
    // the asset (kept from Apex, or the sheet lists two current holders), flag it for HR instead
    // of failing the whole import.
    let holder = asset.allocations.find((x: any) => !x.returned && !closedNow.has(x.id))?.employeeName ?? null;
    for (const { p, employeeName, data } of pendingOpen) {
      if (holder) {
        const text = `The sheet says ${employeeName} holds it, but ${holder} still holds it. Not added; check with HR.`;
        report.checkWithHr.push(`${plan.code} · ${employeeName}: ${text}`);
        report.items.push({ kind: 'CHECK', code: plan.code, person: employeeName, text });
        continue;
      }
      report.created++;
      report.changes.push(`${plan.code} · ${employeeName}: new assignment from ${day(p.from)}`);
      report.items.push({ kind: 'GIVEN', code: plan.code, person: employeeName, text: `Given on ${nice(p.from)}` });
      if (opts.apply) { const row = await db.assetAllocation.create({ data: data as any }); await audit('ALLOCATION', row.id, 'IMPORTED', null, data); }
      holder = employeeName;
    }

    const keptOpen = asset.allocations.some((x: any) => !used.has(x.id) && !x.returned && madeInApex.has(x.id));
    // Decided in Apex (Resolve: scrapped, returned to vendor, still held...): the sheet doesn't change the asset's status.
    let status: string = decidedInApex || LEFT_FOR_GOOD.includes(asset.status) ? asset.status : keptOpen ? 'ALLOCATED' : plan.status;
    // A repair set in Apex stays, unless the sheet says Available in words.
    if (status === 'AVAILABLE' && asset.status === 'IN_REPAIR' && !plan.explicit) status = 'IN_REPAIR';
    // Vendor Return is only for assets that went back to the vendor; the Master's 'Date Of Return' on other rows is a person's return.
    const vendorReturnDate = status === asset.status && (decidedInApex || LEFT_FOR_GOOD.includes(asset.status)) ? asset.vendorReturnDate
      : plan.status === 'RETURNED_TO_VENDOR' ? plan.vendorReturnDate ?? asset.vendorReturnDate : null;
    if (status !== asset.status || day(vendorReturnDate) !== day(asset.vendorReturnDate)) {
      report.statusChanged++;
      report.changes.push(`${plan.code}: status ${asset.status} → ${status}`);
      report.items.push({ kind: 'STATUS', code: plan.code, person: null, text: 'Asset status', fields: [{ label: 'Status', before: words(asset.status), after: words(status) }] });
      if (opts.apply) {
        await db.companyAsset.update({ where: { id: asset.id }, data: { status, vendorReturnDate } });
        await audit('ASSET', asset.id, 'IMPORT_STATUS', { status: asset.status }, { status, vendorReturnDate });
      }
    }
  }
  return report;
}
