import { BadRequestException, ConflictException } from '@nestjs/common';

/**
 * Asset tickets (agreed with HR, 18 Nov 2026). An employee raises one under Help;
 * it goes to HR. Three kinds only:
 *   NEW      - asset types they need (several, with a quantity each);
 *   RETURN   - assets they hold, each with its condition, plus why they are returning them;
 *   REPLACE  - assets they hold that are damaged or faulty, each with what is wrong.
 * HR accepts all, accepts some (partial) or rejects; the ticket closes on that decision,
 * and HR then sends the matching asset form.
 *
 * Added with the owner's decisions of 8 Dec 2026 (Block 7 item 3a):
 *   TRANSFER - "Give to a colleague": one item they hold and the colleague. HR approves,
 *              marks it ready, then Handed over moves the item to the colleague.
 *   LOST     - "Lost or stolen": one item they hold, when it was last seen and where.
 *              HR's approval marks the item missing; nothing is retired automatically.
 *
 * Block 7 item 5:
 *   REPAIR   - "Repair or damage": items they hold, each with what is wrong. Stored as the
 *              existing ASSET_REPAIR request type. Goes like a return (owner, 28 Dec 2026): HR approves
 *              and sends a return form; checking the item in sends it to Repairs.
 *   SUPPLY   - "Office supplies" (owner, 28 Dec 2026): pantry, stationery, cleaning, furniture or
 *              anything else that is not an asset, each with a quantity. HR only, no manager step
 *              and no asset form: HR approves, marks it ready, then Handed over completes it.
 * New item and Replacement must carry "Needed by" (asset_requests.requiredByDate).
 */
export const ASSET_TICKET_KINDS = ['NEW', 'RETURN', 'REPLACE', 'TRANSFER', 'LOST', 'REPAIR', 'SUPPLY'] as const;
export type AssetTicketKind = typeof ASSET_TICKET_KINDS[number];

/** The asset_requests.requestType each kind is stored as. */
export const REQUEST_TYPE_OF: Record<AssetTicketKind, string> = {
  NEW: 'ASSET_REQUEST', RETURN: 'ASSET_RETURN', REPLACE: 'ASSET_REPLACEMENT', TRANSFER: 'GIVE_TO_COLLEAGUE', LOST: 'LOST_OR_STOLEN', REPAIR: 'ASSET_REPAIR', SUPPLY: 'OFFICE_SUPPLY',
};
export const KIND_OF_REQUEST_TYPE: Record<string, AssetTicketKind> = {
  ASSET_REQUEST: 'NEW', ASSET_RETURN: 'RETURN', ASSET_REPLACEMENT: 'REPLACE', GIVE_TO_COLLEAGUE: 'TRANSFER', LOST_OR_STOLEN: 'LOST', ASSET_REPAIR: 'REPAIR', OFFICE_SUPPLY: 'SUPPLY',
};

/**
 * The manager step (owner's rule, Block 7 item 8): New item, Replacement and Give to a
 * colleague go to the requester's manager first, then HR. Return, Repair and Lost or stolen
 * go to HR only. A request with no usable manager skips the step and says so
 * (managerRemark = NO_MANAGER_REMARK). Requests raised before the step existed have neither
 * a managerId nor that remark: they stay HR only.
 *
 * SWITCHED OFF (owner, 29 Dec 2026, "for now"): only HR approves asset requests. The team lead
 * and manager are told when a request is raised and when it is finished, with the result.
 * Requests already waiting for a manager go to HR; what a manager decided before stays shown.
 * Set MANAGER_STEP.on to true to bring the step back.
 */
export const MANAGER_STEP = { on: false };
export const MANAGER_STEP_KINDS: readonly AssetTicketKind[] = ['NEW', 'REPLACE', 'TRANSFER'];
export const hasManagerStep = (kind: AssetTicketKind | undefined) => Boolean(MANAGER_STEP.on && kind && MANAGER_STEP_KINDS.includes(kind));
export const NO_MANAGER_REMARK = 'No manager, sent to HR';
export const MANAGER_DECISIONS = ['APPROVED', 'REJECTED'] as const;
export type ManagerDecision = typeof MANAGER_DECISIONS[number];

/** The manager step's columns on asset_requests, as the stages read them. */
export interface ManagerFields {
  managerId?: string | null;
  managerName?: string | null;
  managerDecision?: string | null;
  managerDecidedAt?: Date | null;
  managerNote?: string | null;
  managerRemark?: string | null;
}

/** True while a manager-step request waits for its stored manager (HR may not decide yet). */
export function managerWaiting(kind: AssetTicketKind | undefined, request: { managerId?: string | null; managerDecision?: string | null; cancelledAt?: Date | null }): boolean {
  return hasManagerStep(kind) && Boolean(request.managerId) && !request.managerDecision && !request.cancelledAt;
}

/** The manager's decision: APPROVED or REJECTED, with an optional note (at most 1000 characters). */
export function planManagerDecision(body: any): { decision: ManagerDecision; note: string | null } {
  const decision = String(body?.decision ?? '').toUpperCase() as ManagerDecision;
  if (!MANAGER_DECISIONS.includes(decision)) throw new BadRequestException('Choose Approve or Not approve.');
  const raw = typeof body?.note === 'string' ? body.note.trim() : '';
  if (raw.length > 1000) throw new BadRequestException('The note can be at most 1000 characters.');
  return { decision, note: raw || null };
}

/** An admin deciding for the manager: the reason is required (at most this many characters). */
export const ON_BEHALF_REASON_MAX = 500;

/**
 * Admins (ADMIN, SUPER_ADMIN) may decide the manager step on the manager's behalf, with a
 * required reason (owner's default rule, 8 Dec 2026, to be confirmed). HR without an admin
 * role may not. Returns the trimmed reason; 400 when missing, blank or too long.
 */
export function planOnBehalfReason(body: any, managerName: string): string {
  const raw = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!raw) throw new BadRequestException(`Give the reason for deciding on behalf of ${managerName}.`);
  if (raw.length > ON_BEHALF_REASON_MAX) throw new BadRequestException(`The reason can be at most ${ON_BEHALF_REASON_MAX} characters.`);
  return raw;
}

/** What managerNote says when an admin decided for the manager (no schema change: the note carries it). */
export function onBehalfNote(decision: ManagerDecision, actorName: string, managerName: string, reason: string, note: string | null): string {
  const verb = decision === 'APPROVED' ? 'Approved' : 'Not approved';
  return `${verb} by ${actorName} on behalf of manager ${managerName}. Reason: ${reason}${note ? `. Note: ${note}` : ''}`;
}

/** Kinds where HR hands something over after approving: Mark ready, then Handed over. */
export const handsOver = (kind: AssetTicketKind | undefined) => kind === 'NEW' || kind === 'REPLACE' || kind === 'TRANSFER' || kind === 'SUPPLY';
/** What messages call it: office supplies are not an asset ticket. */
export const requestNoun = (kind: AssetTicketKind | undefined) => (kind === 'SUPPLY' ? 'request' : 'asset ticket');

/** Cancel reason, lost place: at most this many characters. */
export const ASSET_TICKET_TEXT_MAX = 500;

export const RETURN_REASONS = ['LEAVING', 'VENDOR', 'NOT_NEEDED'] as const;
export const ASSET_CONDITIONS = ['GOOD', 'DAMAGED'] as const;
export const DECISIONS = ['ACCEPTED', 'PARTIAL', 'REJECTED'] as const;
export type AssetTicketDecision = typeof DECISIONS[number];

export const KIND_LABEL: Record<AssetTicketKind, string> = { NEW: 'New asset', RETURN: 'Return', REPLACE: 'Replace', TRANSFER: 'Give to a colleague', LOST: 'Lost or stolen', REPAIR: 'Repair or damage', SUPPLY: 'Office supplies' };
export const RETURN_REASON_LABEL: Record<string, string> = { LEAVING: 'Leaving the company', VENDOR: 'Vendor wants it back', NOT_NEEDED: 'Not needed any more' };
export const CONDITION_LABEL: Record<string, string> = { GOOD: 'Good', DAMAGED: 'Damaged' };

const MAX_ITEMS = 20;
const MAX_QUANTITY = 10;
/** Plates, spoons, pens: more of one thing than an asset request allows. */
const MAX_SUPPLY_QUANTITY = 100;
/** What the person typed for an item outside the list (the same limit as a type typed on an asset form). */
export const CUSTOM_ITEM_MAX = 60;

export interface HeldAsset {
  id: string; assetCode: string; assetType: string | null; brandModel: string | null;
  /** The open asset form it is on (being returned, repaired or given away): not free for another request. */
  onForm?: string | null;
  inRepair?: boolean;
}
export interface AssetTicketItem {
  assetType: string | null;
  quantity?: number;
  note?: string | null;
  assetId?: string;
  assetCode?: string;
  brandModel?: string | null;
  condition?: string;
  problem?: string;
  /** NEW only: not an Apex asset type; assetType holds what the person typed ("Other"). */
  custom?: boolean;
  /** The employee picked this asset instead of another, once per ticket: when, and which one it was. */
  changedAt?: string;
  changedFrom?: { assetCode: string | null; assetType: string | null };
  /** HR's per-item decision; absent until decided. */
  given?: boolean;
  /** Asked for later, from the asset form ("Ask for one more asset"); HR decides it on its own. */
  extra?: boolean;
  requestedAt?: string;
  decidedAt?: string;
  decisionNote?: string | null;
  /** When HR last sent the form without it, because none was spare: it is still to be given. */
  leftAt?: string;
  /** Who decided an item asked for later. */
  decidedByName?: string | null;
  /** Approved, then HR closed the request without it: when and who (decisionNote says why). */
  closedAt?: string;
  closedByName?: string | null;
  /** SUPPLY: when the employee confirmed they have it, or it finished by itself. */
  receivedAt?: string;
  /** The employee never confirmed: it finished by itself. */
  autoClosed?: boolean;
  /**
   * REPLACE, none spare: what happens to the old item, chosen by the employee on the return form (owner, 29 Dec 2026).
   * KEPT: they use it until a new one is spare. GIVEN_BACK: returned already, a new one is still owed.
   * RETURN_DUE: the new one was issued, so the kept one has to come back. SETTLED: nothing left to do.
   */
  old?: 'KEPT' | 'GIVEN_BACK' | 'RETURN_DUE' | 'SETTLED';
}

/** A kind of asset still to be issued on a ticket: how many were approved, and how many are already on forms. */
export interface IssueNeed { key: string; label: string; approved: number; picked: number; remaining: number; /** An "Other" item in the person's own words, not an asset type. */ custom?: boolean }

export const assetTypeKey = (name?: string | null) => String(name ?? '').trim().toUpperCase();

/**
 * What HR still has to issue for a new-asset or replacement ticket, per asset type.
 * `onForms` counts the assets already on this ticket's live issuance forms (by type key).
 */
export function issueNeeds(kind: AssetTicketKind, items: AssetTicketItem[], onForms: Map<string, number>): IssueNeed[] {
  if (kind !== 'NEW' && kind !== 'REPLACE') return [];
  const byKey = new Map<string, IssueNeed>();
  for (const item of items) {
    if (item.given !== true || !item.assetType) continue;
    const key = assetTypeKey(item.assetType);
    const need = byKey.get(key) ?? { key, label: item.assetType, approved: 0, picked: 0, remaining: 0, ...(item.custom && { custom: true }) };
    need.approved += kind === 'NEW' ? item.quantity ?? 1 : 1;
    byKey.set(key, need);
  }
  return [...byKey.values()].map((need) => {
    const picked = Math.min(need.approved, onForms.get(need.key) ?? 0);
    return { ...need, picked, remaining: need.approved - picked };
  });
}

/**
 * True while an extra asset the employee asked for still holds the ticket open:
 * HR hasn't decided it yet, or approved it after the last issuance form was sent.
 */
export function extraWaiting(items: AssetTicketItem[], forms: Array<Pick<StageForm, 'purpose' | 'status' | 'sentAt'>>): boolean {
  const extras = items.filter((item) => item.extra);
  if (!extras.length) return false;
  if (extras.some((item) => item.given === undefined || item.given === null)) return true;
  const lastSent = lastIssueFormAt(forms);
  return extras.some((item) => item.given === true && item.decidedAt && new Date(item.decidedAt).getTime() > lastSent);
}

const lastIssueFormAt = (forms: Array<Pick<StageForm, 'purpose' | 'status' | 'sentAt'>>) =>
  Math.max(0, ...forms.filter((form) => form.purpose === 'ASSIGN' && form.status !== 'CANCELLED').map((form) => new Date(form.sentAt).getTime()));

/**
 * HR may close what was left off only after the employee has filled in every form sent (owner, 29 Dec 2026).
 * A replacement needs both: the new item's form and the old item's. Null when they may; otherwise what is missing.
 */
export function closeBlockedBy(kind: AssetTicketKind, forms: Array<Pick<StageForm, 'purpose' | 'status' | 'sentAt'>>, items: AssetTicketItem[] = []): string | null {
  const live = forms.filter((form) => form.status !== 'CANCELLED');
  if (live.some((form) => !['SUBMITTED', 'COMPLETED'].includes(form.status))) return 'The employee has not filled in every form yet. You can close this after they do.';
  // Only items with none spare are left, and the employee has already said what happens to the old ones.
  const owed = new Set(owedItems(items, forms));
  const given = items.filter((item) => item.given === true);
  if (kind === 'REPLACE' && given.length && given.every((item) => owed.has(item) && item.old)) return null;
  if (kind === 'REPLACE' && !live.some((form) => form.purpose === 'HANDOVER') && !(given.length && given.every((item) => item.old))) return 'Send the return form for the old item first. You can close this after the employee fills it in.';
  if ((kind === 'NEW' || kind === 'REPLACE') && !live.some((form) => form.purpose === 'ASSIGN')) return 'Send the form for the new item first. You can close this after the employee fills it in.';
  return null;
}

/** Approved items the employee is still to get: left off the last form, or none was spare when they answered about the old one. */
export function owedItems(items: AssetTicketItem[], forms: Array<Pick<StageForm, 'purpose' | 'status' | 'sentAt'>>): AssetTicketItem[] {
  const left = new Set(leftWaiting(items, forms));
  return items.filter((item) => left.has(item) || (item.given === true && (item.old === 'KEPT' || item.old === 'GIVEN_BACK')));
}

/**
 * Moves the old items on once new ones are issued: `remaining` is how many of each type are still to be issued,
 * `held` the assets the employee has now. Returns the same list when nothing changed.
 */
export function settleOldItems(items: AssetTicketItem[], needs: IssueNeed[], held: Set<string>): { items: AssetTicketItem[]; due: AssetTicketItem[] } {
  const remaining = new Map(needs.map((need) => [need.key, need.remaining]));
  const next = items.map((item): AssetTicketItem => {
    if (item.given !== true || !item.old || item.old === 'SETTLED') return item;
    const has = held.has(item.assetId ?? '');
    if (item.old === 'RETURN_DUE') return has ? item : { ...item, old: 'SETTLED' };
    return item.old === 'KEPT' && !has ? { ...item, old: 'GIVEN_BACK' } : item;
  });
  const due: AssetTicketItem[] = [];
  for (const key of new Set(next.map((item) => assetTypeKey(item.assetType)))) {
    const waiting = next.map((item, index) => ({ item, index })).filter(({ item }) => item.given === true && assetTypeKey(item.assetType) === key && (item.old === 'KEPT' || item.old === 'GIVEN_BACK'))
      // The new one goes first to whoever has nothing to use.
      .sort((a, b) => Number(a.item.old === 'KEPT') - Number(b.item.old === 'KEPT') || a.index - b.index);
    for (const { item, index } of waiting.slice(0, Math.max(0, waiting.length - (remaining.get(key) ?? 0)))) {
      next[index] = { ...item, old: item.old === 'KEPT' ? 'RETURN_DUE' : 'SETTLED' };
      if (item.old === 'KEPT') due.push(next[index]);
    }
  }
  return { items: next.every((item, index) => item === items[index]) ? items : next, due };
}

/** Approved items the last issuance form went out without (none spare), so HR still owes them. */
export function leftWaiting(items: AssetTicketItem[], forms: Array<Pick<StageForm, 'purpose' | 'status' | 'sentAt'>>): AssetTicketItem[] {
  const lastSent = lastIssueFormAt(forms);
  return items.filter((item) => item.given === true && item.leftAt && new Date(item.leftAt).getTime() > lastSent);
}

/** Marks what a form is sent without. `keys` are asset type keys; anything not approved on the request is ignored. */
export function markLeft(items: AssetTicketItem[], keys: string[], formSentAt: Date): AssetTicketItem[] {
  const left = new Set(keys.map((key) => assetTypeKey(key)));
  const leftAt = new Date(formSentAt.getTime() + 1).toISOString();
  return items.map((item) => (item.given === true && left.has(assetTypeKey(item.assetType)) ? { ...item, leftAt } : item));
}

/** HR gives up on what is still to give: how many of it are left, per type (IssueNeed.remaining), become "not given" with the reason. */
export function closeLeft(items: AssetTicketItem[], left: AssetTicketItem[], needs: IssueNeed[], note: string, at: Date, byName: string | null = null): { items: AssetTicketItem[]; closed: AssetTicketItem[] } {
  const remaining = new Map(needs.map((need) => [need.key, need.remaining]));
  const closed: AssetTicketItem[] = [];
  const split: AssetTicketItem[] = [];
  const next = items.map((item) => {
    if (!left.includes(item)) return item;
    const { leftAt: _leftAt, ...rest } = item;
    const key = assetTypeKey(item.assetType);
    const count = item.quantity ?? 1;
    const drop = Math.min(count, remaining.get(key) ?? 0);
    if (!drop) return rest;
    remaining.set(key, (remaining.get(key) ?? 0) - drop);
    const refused = { ...rest, ...(item.quantity !== undefined && { quantity: drop }), given: false, decisionNote: note, closedAt: at.toISOString(), closedByName: byName };
    closed.push(refused);
    if (drop === count) return refused;
    // Some of them were given: those keep their line, the rest gets its own at the end (lines keep their places).
    split.push(refused);
    return { ...rest, quantity: count - drop };
  });
  return { items: [...next, ...split], closed };
}

/** Why a request cannot complete yet although its forms are done, in words for the last stage; false when nothing holds it. */
export function stillWaiting(items: AssetTicketItem[], forms: Array<Pick<StageForm, 'purpose' | 'status' | 'sentAt'>>): string | false {
  if (extraWaiting(items, forms)) return EXTRA_HINT;
  const left = [...new Set(owedItems(items, forms).map((item) => item.assetType))];
  if (left.length) return `Still to give: ${left.join(', ')}`;
  const due = items.filter((item) => item.given === true && item.old === 'RETURN_DUE').map((item) => item.assetCode);
  return due.length ? `Old item to come back: ${due.join(', ')}` : false;
}
const EXTRA_HINT = 'Extra asset request with HR';
export interface AssetTicketPlan {
  kind: AssetTicketKind;
  title: string;
  description: string | null;
  priority: string;
  items: AssetTicketItem[];
  returnReason: string | null;
  lastWorkingDay: Date | null;
  /** TRANSFER only: the colleague's account id (the service checks they are active and not the requester). */
  transferToUserId: string | null;
  /** LOST only: when it was last seen (required, not after the company date) and where (optional). */
  lostOn: Date | null;
  lostPlace: string | null;
  /** NEW / REPLACE (required) and SUPPLY (optional): the day the person needs it by (not in the past). */
  neededBy: Date | null;
}

const clean = (value: unknown, max: number) => {
  const textValue = typeof value === 'string' ? value.trim() : '';
  return textValue ? textValue.slice(0, max) : null;
};

const dayOnly = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Kinds that name an asset the employee holds, so another one can be picked. */
export const PICKS_HELD: readonly AssetTicketKind[] = ['RETURN', 'REPLACE', 'TRANSFER', 'LOST', 'REPAIR'];

/**
 * The employee may pick another asset on their ticket once (owner, 30 Dec 2026), until HR sends the forms.
 * Null when they may; otherwise why not. A second mistake needs a new ticket.
 */
export function assetChangeBlocked(
  kind: AssetTicketKind | undefined,
  request: { status: string; decision?: string | null; managerDecision?: string | null; cancelledAt?: Date | null; readyAt?: Date | null; handedOverAt?: Date | null },
  items: AssetTicketItem[], forms: Array<{ status: string }>,
): string | null {
  if (!kind || !PICKS_HELD.includes(kind)) return 'The asset cannot be changed on this request.';
  if (request.cancelledAt || request.handedOverAt || request.status === 'COMPLETED' || request.decision === 'REJECTED' || request.managerDecision === 'REJECTED') return 'This request is already closed. Raise a new one.';
  if (items.some((item) => item.changedAt)) return 'You have already changed the asset once on this ticket. Raise a new request.';
  if (request.readyAt || items.some((item) => item.old || item.closedAt) || forms.some((form) => form.status !== 'CANCELLED')) return 'HR has already sent the forms, so the asset can no longer be changed.';
  return null;
}

/** Why an asset the person holds cannot go on a request now; null when it can. A lost item may be on a form. */
export function heldAssetBusy(kind: AssetTicketKind, asset: HeldAsset): string | null {
  if (kind === 'LOST') return null;
  if (asset.onForm) return `${asset.assetCode} is on open asset form ${asset.onForm}. Pick another asset.`;
  return null;
}

/** The items after the change: `changes` maps an asset on the ticket to the one picked instead. */
export function planAssetChange(kind: AssetTicketKind, body: any, items: AssetTicketItem[], held: HeldAsset[], now: Date): AssetTicketItem[] {
  const raw: any[] = Array.isArray(body?.changes) ? body.changes : [];
  const changes = new Map<string, string>();
  for (const change of raw) {
    const [from, to] = [String(change?.from ?? ''), String(change?.to ?? '')];
    if (!items.some((item) => item.assetId === from)) throw new BadRequestException('That asset is not on this ticket.');
    if (to && to !== from) changes.set(from, to);
  }
  if (!changes.size) throw new BadRequestException('Pick another asset first.');
  const byId = new Map(held.map((asset) => [asset.id, asset]));
  const next = items.map((item): AssetTicketItem => {
    // HR decides again, so the earlier answers go.
    const { given: _given, decisionNote: _note, ...rest } = item;
    const to = changes.get(item.assetId ?? '');
    if (!to) return rest;
    const asset = byId.get(to);
    if (!asset) throw new BadRequestException('Choose only assets that are assigned to you now.');
    const busy = heldAssetBusy(kind, asset) ?? (asset.inRepair ? `${asset.assetCode} is in repair. Pick another asset.` : null);
    if (busy) throw new ConflictException(busy);
    return { ...rest, assetId: asset.id, assetCode: asset.assetCode, assetType: asset.assetType, brandModel: asset.brandModel, changedAt: now.toISOString(), changedFrom: { assetCode: item.assetCode ?? null, assetType: item.assetType } };
  });
  const ids = next.map((item) => item.assetId);
  if (new Set(ids).size !== ids.length) throw new BadRequestException('The same asset is on this ticket twice.');
  return next;
}

/**
 * Checks what the employee submitted. `typeNames` are the asset types Apex knows;
 * `held` are the assets the employee holds now (RETURN/REPLACE/TRANSFER/LOST may only pick those).
 * `companyToday` (yyyy-MM-dd, TVAService) is "today" for the lost date; defaults to today's UTC date.
 */
export function planAssetTicket(body: any, typeNames: string[], held: HeldAsset[], today: Date, companyToday?: string): AssetTicketPlan {
  const kind = String(body?.kind ?? '').toUpperCase() as AssetTicketKind;
  if (!ASSET_TICKET_KINDS.includes(kind)) throw new BadRequestException('Choose New asset, Return, Replace, Repair or damage, Give to a colleague, Lost or stolen or Office supplies.');
  const title = clean(body?.title, 200);
  if (!title) throw new BadRequestException('Title is required.');
  const description = clean(body?.description, 4000);
  const priority = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(String(body?.priority ?? '').toUpperCase()) ? String(body.priority).toUpperCase() : 'MEDIUM';
  const raw: any[] = Array.isArray(body?.items) ? body.items : [];
  if (!raw.length) throw new BadRequestException(kind === 'NEW' ? 'Choose at least one asset you need.' : kind === 'SUPPLY' ? 'Choose at least one thing you need.' : 'Choose at least one of your assets.');
  if (raw.length > MAX_ITEMS) throw new BadRequestException(`Choose at most ${MAX_ITEMS} items on one request.`);
  if ((kind === 'TRANSFER' || kind === 'LOST') && raw.length !== 1) throw new BadRequestException('Choose one item at a time for this request.');

  let items: AssetTicketItem[];
  if (kind === 'NEW') {
    const known = new Map(typeNames.map((name) => [name.trim().toUpperCase(), name]));
    const seen = new Set<string>();
    items = raw.map((item) => {
      const typed = String(item?.assetType ?? '').trim().replace(/\s+/g, ' ');
      const listed = known.get(typed.toUpperCase());
      // "Other": the person's own words. A name Apex already has is that type.
      const custom = !listed && item?.custom === true;
      if (custom && !typed) throw new BadRequestException('Say what item you need.');
      if (custom && typed.length > CUSTOM_ITEM_MAX) throw new BadRequestException(`The item name can be at most ${CUSTOM_ITEM_MAX} characters.`);
      const typeName = listed ?? (custom ? typed : null);
      if (!typeName) throw new BadRequestException('Choose each asset from the list of asset types.');
      const key = assetTypeKey(typeName);
      if (seen.has(key)) throw new BadRequestException(`${typeName} is listed twice. Use the quantity instead.`);
      seen.add(key);
      const quantity = Number(item?.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw new BadRequestException(`Quantity must be a whole number from 1 to ${MAX_QUANTITY}.`);
      return { assetType: typeName, quantity, note: clean(item?.note, 200), ...(custom && { custom: true }) };
    });
  } else if (kind === 'SUPPLY') {
    const seen = new Set<string>();
    items = raw.map((item) => {
      const name = String(item?.assetType ?? '').trim().replace(/\s+/g, ' ');
      if (!name) throw new BadRequestException('Say what you need.');
      if (name.length > CUSTOM_ITEM_MAX) throw new BadRequestException(`The item name can be at most ${CUSTOM_ITEM_MAX} characters.`);
      const key = assetTypeKey(name);
      if (seen.has(key)) throw new BadRequestException(`${name} is listed twice. Use the quantity instead.`);
      seen.add(key);
      const quantity = Number(item?.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_SUPPLY_QUANTITY) throw new BadRequestException(`Quantity must be a whole number from 1 to ${MAX_SUPPLY_QUANTITY}.`);
      return { assetType: name, quantity };
    });
  } else {
    const byId = new Map(held.map((asset) => [asset.id, asset]));
    const seen = new Set<string>();
    items = raw.map((item) => {
      const asset = byId.get(String(item?.assetId ?? ''));
      if (!asset) throw new BadRequestException('Choose only assets that are assigned to you now.');
      if (seen.has(asset.id)) throw new BadRequestException(`${asset.assetCode} is listed twice.`);
      seen.add(asset.id);
      const base = { assetId: asset.id, assetCode: asset.assetCode, assetType: asset.assetType, brandModel: asset.brandModel };
      if (kind === 'RETURN') {
        const condition = String(item?.condition ?? '').toUpperCase();
        if (!(ASSET_CONDITIONS as readonly string[]).includes(condition)) throw new BadRequestException(`Say whether ${asset.assetCode} is in good condition or damaged.`);
        return { ...base, condition, note: clean(item?.note, 300) };
      }
      if (kind === 'TRANSFER' || kind === 'LOST') return base;
      const problem = clean(item?.problem, 300);
      if (!problem) throw new BadRequestException(`Say what is wrong with ${asset.assetCode}.`);
      return { ...base, problem };
    });
  }

  let returnReason: string | null = null;
  let lastWorkingDay: Date | null = null;
  if (kind === 'RETURN') {
    returnReason = String(body?.returnReason ?? '').toUpperCase();
    if (!(RETURN_REASONS as readonly string[]).includes(returnReason)) throw new BadRequestException('Choose why you are returning the assets.');
    if (returnReason === 'LEAVING') {
      lastWorkingDay = dayOnly(body?.lastWorkingDay);
      if (!lastWorkingDay) throw new BadRequestException('Give your last working day.');
      const todayStart = new Date(`${today.toISOString().slice(0, 10)}T00:00:00.000Z`);
      if (lastWorkingDay < todayStart) throw new BadRequestException('Your last working day cannot be in the past.');
    }
  }

  let transferToUserId: string | null = null;
  if (kind === 'TRANSFER') {
    transferToUserId = clean(body?.transferToUserId, 64);
    if (!transferToUserId) throw new BadRequestException('Choose the colleague to give it to.');
  }

  let lostOn: Date | null = null;
  let lostPlace: string | null = null;
  if (kind === 'LOST') {
    lostOn = dayOnly(body?.lostOn);
    if (!lostOn) throw new BadRequestException('When did you last see it? Give a date.');
    const todayKey = companyToday ?? today.toISOString().slice(0, 10);
    if (lostOn.toISOString().slice(0, 10) > todayKey) throw new BadRequestException('The date you last saw it cannot be in the future.');
    const place = typeof body?.lostPlace === 'string' ? body.lostPlace.trim() : '';
    if (place.length > ASSET_TICKET_TEXT_MAX) throw new BadRequestException(`Where can be at most ${ASSET_TICKET_TEXT_MAX} characters.`);
    lostPlace = place || null;
  }
  let neededBy: Date | null = null;
  const noDate = body?.neededBy === undefined || body?.neededBy === null || body?.neededBy === '';
  if (kind === 'NEW' || kind === 'REPLACE' || (kind === 'SUPPLY' && !noDate)) {
    if (noDate) throw new BadRequestException('Choose the date you need it by.');
    neededBy = dayOnly(body.neededBy);
    if (!neededBy) throw new BadRequestException('Needed by must be a date.');
    const todayKey = companyToday ?? today.toISOString().slice(0, 10);
    if (neededBy.toISOString().slice(0, 10) < todayKey) throw new BadRequestException('Needed by cannot be in the past.');
  }
  return { kind, title, description, priority, items, returnReason, lastWorkingDay, transferToUserId, lostOn, lostPlace, neededBy };
}

/** Why HR rejects a ticket or leaves items out. "Other" needs a note. */
export const DECISION_REASONS: Record<string, string> = {
  NOT_IN_STOCK: 'Not in stock', NOT_ELIGIBLE: 'Not eligible', ALREADY_HAS_ONE: 'Already has one', DUPLICATE: 'Duplicate request',
  NOT_WITH_EMPLOYEE: 'Asset not with the employee', NOT_NEEDED: 'No longer needed', OTHER: 'Other',
};

/**
 * HR's decision. `given` lists, item by item, whether HR is giving (or taking back) it.
 * ACCEPTED = all (Approve), PARTIAL = some (Partially approve), REJECTED = none.
 * Partial and Reject need a reason from DECISION_REASONS; the note is optional except for Other.
 * The stored note reads "Reason: note" so every screen and email shows both.
 */
export function planDecision(body: any, itemCount: number): { decision: AssetTicketDecision; given: boolean[]; note: string | null } {
  const decision = String(body?.decision ?? '').toUpperCase() as AssetTicketDecision;
  if (!DECISIONS.includes(decision)) throw new BadRequestException('Choose Approve, Partially approve or Reject.');
  if (decision === 'PARTIAL' && itemCount < 2) throw new BadRequestException('Partially approve needs at least two items. Use Approve or Reject.');
  const freeNote = clean(body?.note, 1000);
  let note: string | null = freeNote;
  if (decision !== 'ACCEPTED') {
    const reason = String(body?.reason ?? '').toUpperCase();
    if (!DECISION_REASONS[reason]) throw new BadRequestException('Choose a reason.');
    if (reason === 'OTHER' && !freeNote) throw new BadRequestException('Add a note for "Other".');
    note = reason === 'OTHER' ? freeNote : `${DECISION_REASONS[reason]}${freeNote ? `: ${freeNote}` : ''}`;
  }
  let given: boolean[];
  if (decision === 'ACCEPTED') given = Array(itemCount).fill(true);
  else if (decision === 'REJECTED') given = Array(itemCount).fill(false);
  else {
    const raw = Array.isArray(body?.given) ? body.given : [];
    if (raw.length !== itemCount) throw new BadRequestException('Tick the items you are giving.');
    given = raw.map((value: unknown) => value === true);
    if (!given.some(Boolean)) throw new BadRequestException('Nothing is ticked. Use Reject instead.');
    if (given.every(Boolean)) throw new BadRequestException('Everything is ticked. Use Approve instead.');
  }
  return { decision, given, note };
}

/**
 * Give to a colleague, approved: the forms HR still has to send (the giver's handover form, the colleague's
 * issuance form). Requests marked Ready to collect before the forms existed finish the old way.
 */
export function transferFormsMissing(
  kind: AssetTicketKind | undefined,
  request: { decision: string | null; status?: string | null; readyAt?: Date | null; handedOverAt?: Date | null; cancelledAt?: Date | null },
  forms: Array<{ purpose: string; status: string }>,
): Array<'HANDOVER' | 'ASSIGN'> {
  if (kind !== 'TRANSFER' || !['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '') || request.status === 'COMPLETED' || request.readyAt || request.handedOverAt || request.cancelledAt) return [];
  return (['HANDOVER', 'ASSIGN'] as const).filter((purpose) => !forms.some((form) => form.purpose === purpose && form.status !== 'CANCELLED'));
}

export type StageState = 'done' | 'current' | 'todo' | 'rejected';
/** `by` and `note`: the manager stage only (who decided, and what they wrote). */
export interface Stage { key: string; label: string; state: StageState; at: Date | null; hint?: string; by?: string | null; note?: string | null }
export interface StageForm { purpose: 'ASSIGN' | 'HANDOVER' | string; status: string; sentAt: Date; submittedAt: Date | null; verifiedAt: Date | null; /** Give to a colleague: whose form it is. */ recipientName?: string }

/**
 * Where an asset ticket is, worked out from what actually happened (never set by hand):
 * the request, HR's decision and the asset forms sent from it. Cancelled forms do not count.
 *   NEW      Requested, Approved, Form sent, Form filled, Completed
 *   RETURN   Requested, Approved, Handover form sent, Handed over, Checked in
 *   REPAIR   the same as RETURN
 *   REPLACE  Requested, Approved, New asset issued, Old asset handed over, Completed
 *   TRANSFER Requested, Approved, Forms sent, Handed over, Received, Completed
 * A rejected ticket stops at "Rejected".
 */
export function assetTicketStages(
  kind: AssetTicketKind,
  request: { createdAt: Date; decision: string | null; decidedAt: Date | null; readyAt?: Date | null; handedOverAt?: Date | null; cancelledAt?: Date | null; status?: string | null } & ManagerFields,
  forms: StageForm[],
  /** Something is still with HR (see stillWaiting; its words are the hint): the ticket cannot complete yet. */
  pending: boolean | string = false,
  /** REPLACE only: the items, so a request whose items were all closed or kept does not wait for forms it will never have. */
  items: AssetTicketItem[] = [],
): { stages: Stage[]; completed: boolean; completedAt: Date | null } {
  const live = forms.filter((form) => form.status !== 'CANCELLED');
  const formFilledAt = (form: StageForm) => ['SUBMITTED', 'COMPLETED'].includes(form.status) ? form.submittedAt ?? form.verifiedAt ?? form.sentAt : null;
  const formDoneAt = (form: StageForm) => form.status === 'COMPLETED' ? form.verifiedAt ?? form.submittedAt ?? form.sentAt : null;
  // A ticket can have more than one form of a kind (one per asset, or one re-sent):
  // a step is done only when every live form has reached it, at the latest of their times.
  const allAt = (list: StageForm[], at: (form: StageForm) => Date | null) => {
    if (!list.length) return null;
    const times = list.map(at);
    return times.every(Boolean) ? new Date(Math.max(...times.map((t) => t!.getTime()))) : null;
  };
  const group = (purpose: string) => {
    const list = live.filter((form) => form.purpose === purpose);
    return {
      any: list.length > 0,
      sentAt: list.length ? new Date(Math.min(...list.map((form) => form.sentAt.getTime()))) : null,
      filledAt: allAt(list, formFilledAt),
      doneAt: allAt(list, formDoneAt),
    };
  };

  const requested: Stage = { key: 'REQUESTED', label: 'Requested', state: 'done', at: request.createdAt };
  const manager = managerStage(kind, request);
  const managerDone = manager?.state === 'done' ? [manager] : [];
  // Cancelled by the employee before HR decided: it stops there.
  if (request.cancelledAt && !request.decision) {
    return { stages: [requested, ...managerDone, { key: 'CANCELLED', label: 'Cancelled', state: 'rejected', at: request.cancelledAt }], completed: true, completedAt: request.cancelledAt };
  }
  // The manager said no: the request ends there, as not approved.
  if (manager?.state === 'rejected') {
    return { stages: [requested, manager], completed: true, completedAt: manager.at };
  }
  if (request.decision === 'REJECTED') {
    return { stages: [requested, ...managerDone, { key: 'DECISION', label: 'Rejected', state: 'rejected', at: request.decidedAt }], completed: true, completedAt: request.decidedAt };
  }
  // HR approved it and ended it later: nothing was given or returned.
  if (request.cancelledAt) {
    const approvedStage: Stage = { key: 'DECISION', label: request.decision === 'PARTIAL' ? 'Partly approved' : 'Approved', state: 'done', at: request.decidedAt };
    return { stages: [requested, ...managerDone, approvedStage, { key: 'CANCELLED', label: 'Cancelled', state: 'rejected', at: request.cancelledAt }], completed: true, completedAt: request.cancelledAt };
  }
  const decided = Boolean(request.decision);
  const waitingForManager = manager?.state === 'current';
  const approvedLabel = request.decision === 'PARTIAL' ? 'Partly approved' : 'Approved';
  const approval: Stage = {
    key: 'DECISION', label: manager ? `HR ${approvedLabel.toLowerCase()}` : approvedLabel,
    state: decided ? 'done' : waitingForManager ? 'todo' : 'current', at: request.decidedAt,
    hint: decided || waitingForManager ? undefined : 'Waiting for HR',
  };

  let rest: Array<{ key: string; label: string; at: Date | null; hint: string; recordOnly?: boolean }>;
  const readyAt = request.readyAt ?? null;
  const handedOverAt = request.handedOverAt ?? null;
  if (kind === 'LOST' || (kind === 'REPAIR' && request.status === 'COMPLETED' && !live.length)) {
    // Lost: approval marks the item missing. Repairs from before the return form completed at approval too.
    rest = [];
  } else if (kind === 'TRANSFER' && !readyAt) {
    const given = group('HANDOVER');
    const taken = group('ASSIGN');
    const name = (purpose: string, other: string) => live.find((form) => form.purpose === purpose)?.recipientName?.trim() || other;
    const closed = items.length > 0 && items.every((item) => item.given === false) ? items.map((item) => item.closedAt).find(Boolean) ?? request.decidedAt : null;
    const problem = live.some((form) => form.purpose === 'ASSIGN' && form.status === 'SUBMITTED');
    rest = closed && !handedOverAt ? [{ key: 'COMPLETED', label: 'Closed without giving it', at: new Date(closed), hint: '' }] : [
      { key: 'TRANSFER_FORMS', label: 'Forms sent', at: given.sentAt && taken.sentAt ? new Date(Math.max(given.sentAt.getTime(), taken.sentAt.getTime())) : null, hint: 'HR to send the forms' },
      { key: 'TRANSFER_GIVEN', label: 'Handed over', at: given.doneAt, hint: `Waiting for ${name('HANDOVER', 'the employee')}` },
      // Either person may sign first, so this one can be done before the other.
      { key: 'TRANSFER_TAKEN', label: 'Received', at: taken.doneAt, hint: problem ? 'HR to check the problem reported' : `Waiting for ${name('ASSIGN', 'the colleague')}`, recordOnly: Boolean(taken.doneAt) },
      { key: 'COMPLETED', label: 'Completed', at: handedOverAt, hint: 'Waiting for both forms' },
    ];
  } else if (kind === 'TRANSFER' || kind === 'SUPPLY') {
    const receipt = items.find((item) => item.receivedAt);
    rest = [
      { key: 'READY', label: 'Ready to collect', at: readyAt, hint: 'HR to get it ready' },
      { key: 'HANDED_OVER', label: 'Handed over', at: readyAt ? handedOverAt : null, hint: kind === 'SUPPLY' ? 'Waiting to be collected' : 'HR to hand it over' },
      // Finished only when the employee says so, or 2 working days pass. Requests from before this step finished at the handover.
      ...(kind === 'SUPPLY' && (request.status !== 'COMPLETED' || receipt?.receivedAt) ? [{ key: 'RECEIVED', label: receipt?.autoClosed ? 'Closed automatically' : 'Received', at: receipt?.receivedAt ? new Date(receipt.receivedAt) : null, hint: 'Waiting for the employee to confirm' }] : []),
    ];
  } else if (kind === 'REPLACE') {
    const issue = group('ASSIGN');
    const handover = group('HANDOVER');
    rest = [
      { key: 'NEW_ISSUED', label: 'New asset issued', at: issue.doneAt, hint: issue.any ? 'Waiting for the issuance form' : 'HR to send the issuance form' },
      { key: 'OLD_RETURNED', label: 'Old asset handed over', at: handover.filledAt, hint: handover.any ? 'Waiting for the handover form' : 'HR to send the handover form' },
      { key: 'COMPLETED', label: 'Completed', at: issue.doneAt && handover.doneAt ? new Date(Math.max(issue.doneAt.getTime(), handover.doneAt.getTime())) : null, hint: 'HR to check the old asset in' },
    ];
    const noNew = !issue.any && items.length > 0 && items.every((item) => item.given === false);
    const noReturn = !handover.any && items.length > 0 && items.every((item) => item.given === false || item.old);
    if (noNew || noReturn) {
      const closed = items.map((item) => (item.closedAt ? new Date(item.closedAt).getTime() : 0)).filter(Boolean);
      const ends = [noNew ? (closed.length ? new Date(Math.max(...closed)) : request.decidedAt) : issue.doneAt, noReturn ? null : handover.doneAt];
      const reached = Boolean(ends[0]) && (noReturn || Boolean(ends[1]));
      rest = rest.filter((step) => !(noNew && step.key === 'NEW_ISSUED') && !(noReturn && step.key === 'OLD_RETURNED'));
      rest[rest.length - 1] = { ...rest[rest.length - 1], at: reached ? new Date(Math.max(...ends.filter((at): at is Date => Boolean(at)).map((at) => at.getTime()))) : null };
    }
  } else {
    const form = group(kind === 'NEW' ? 'ASSIGN' : 'HANDOVER');
    const isReturn = kind === 'RETURN' || kind === 'REPAIR';
    rest = [
      { key: 'FORM_SENT', label: isReturn ? 'Handover form sent' : 'Form sent', at: form.sentAt, hint: 'HR to send the form' },
      { key: 'FORM_FILLED', label: isReturn ? 'Handed over' : 'Form filled', at: form.filledAt, hint: 'Waiting for the employee' },
      { key: 'COMPLETED', label: isReturn ? 'Checked in' : 'Completed', at: form.doneAt, hint: isReturn ? 'HR to check the assets in' : 'HR to review the form' },
    ];
  }

  if (pending && rest.length) {
    const last = rest[rest.length - 1];
    rest[rest.length - 1] = { ...last, at: null, hint: typeof pending === 'string' ? pending : EXTRA_HINT };
  }

  // New and replace: HR's Ready to collect / Handed over show once recorded, but never hold up
  // completion (the asset forms still do the issue; approving never moves stock).
  if ((kind === 'NEW' || kind === 'REPLACE') && decided) {
    if (readyAt) rest.unshift({ key: 'READY', label: 'Ready to collect', at: readyAt, hint: '', recordOnly: true });
    if (handedOverAt) rest.splice(rest.length - 1, 0, { key: 'HANDED_OVER', label: 'Handed over', at: handedOverAt, hint: '', recordOnly: true });
  }

  const stages: Stage[] = [requested, ...(manager ? [manager] : []), approval];
  let reachedCurrent = !decided;
  for (const step of rest) {
    if (step.recordOnly || (!reachedCurrent && step.at)) { stages.push({ key: step.key, label: step.label, state: 'done', at: step.at }); continue; }
    stages.push({ key: step.key, label: step.label, state: reachedCurrent ? 'todo' : 'current', at: null, hint: reachedCurrent ? undefined : step.hint });
    reachedCurrent = true;
  }
  const completed = stages.every((stage) => stage.state === 'done');
  return { stages, completed, completedAt: completed ? stages[stages.length - 1].at : null };
}

/** The manager stage, or null for HR-only kinds and for requests raised before the step existed. */
function managerStage(kind: AssetTicketKind, request: ManagerFields & { createdAt: Date }): Stage | null {
  if (!hasManagerStep(kind) && !request.managerDecision) return null;
  const by = request.managerName?.trim() || null;
  if (request.managerId) {
    const at = request.managerDecidedAt ?? null;
    const note = request.managerNote ?? null;
    if (request.managerDecision === 'APPROVED') return { key: 'MANAGER', label: 'Manager approved', state: 'done', at, by, note };
    if (request.managerDecision === 'REJECTED') return { key: 'MANAGER', label: 'Not approved by manager', state: 'rejected', at, by, note };
    return { key: 'MANAGER', label: 'Manager approval', state: 'current', at: null, hint: `Waiting for ${by ?? 'the manager'}`, by };
  }
  if (request.managerRemark === NO_MANAGER_REMARK) return { key: 'MANAGER', label: NO_MANAGER_REMARK, state: 'done', at: request.createdAt };
  return null;
}

/** What a finished request came to, item by item, for the team lead and manager. */
export interface TicketOutcome {
  decision: string | null;
  note?: string | null;
  items: AssetTicketItem[];
  /** The assets on its completed forms, as text: issued to the person, and taken back from them. */
  issued?: string[];
  returned?: string[];
  colleagueName?: string | null;
}

/** The result in a few words ("Asset assigned", "Asset not assigned: Not in stock") and the lines behind it. */
export function ticketResult(kind: AssetTicketKind, outcome: TicketOutcome): { result: string; lines: string[] } {
  const to = outcome.colleagueName?.trim() || 'the colleague';
  const [done, notDone] = ({
    NEW: ['Asset assigned', 'Asset not assigned'], REPLACE: ['Asset replaced', 'Asset not replaced'], RETURN: ['Asset returned', 'Return not approved'],
    REPAIR: ['Asset handed to HR for repair', 'Repair not approved'], TRANSFER: [`Asset given to ${to}`, `Asset not given to ${to}`],
    LOST: ['Asset recorded as missing', 'Not recorded as missing'], SUPPLY: ['Handed over', 'Not given'],
  } satisfies Record<AssetTicketKind, [string, string]>)[kind];
  const reason = outcome.note?.trim();
  if (outcome.decision === 'REJECTED') return { result: `${notDone}${reason ? `: ${reason}` : ''}`, lines: outcome.items.map((item) => describeItem(kind, item)) };
  const issued = outcome.issued ?? [];
  const returned = outcome.returned ?? [];
  // A form can finish with nothing on it handed over (HR took it back to stock).
  const nothing = kind === 'TRANSFER' ? outcome.items.length > 0 && outcome.items.every((item) => item.given === false) : (kind === 'NEW' || kind === 'REPLACE') ? !issued.length : (kind === 'RETURN' || kind === 'REPAIR') ? !returned.length : false;
  const left = outcome.items.filter((item) => item.given === false);
  const lines = kind === 'REPLACE'
    ? [...issued.map((line) => `New: ${line}`), ...returned.map((line) => `Returned: ${line}`)]
    : kind === 'NEW' ? issued : kind === 'RETURN' || kind === 'REPAIR' ? returned
      : outcome.items.filter((item) => item.given !== false).map((item) => describeItem(kind, item));
  return {
    result: nothing ? notDone : `${done}${left.length ? ', but not everything' : ''}`,
    lines: [...lines, ...left.map((item) => { const why = item.decisionNote ?? (item.extra ? null : reason); return `Not given: ${describeItem(kind, item)}${why ? ` (${why})` : ''}`; })],
  };
}

/** One line per item, used in emails, notifications and the ticket description. */
export function describeItem(kind: AssetTicketKind, item: AssetTicketItem): string {
  if (kind === 'NEW' || kind === 'SUPPLY') return `${item.assetType}${(item.quantity ?? 1) > 1 ? ` x${item.quantity}` : ''}${item.note ? ` (${item.note})` : ''}`;
  const name = `${item.assetCode}${item.assetType ? ` ${item.assetType}` : ''}${item.brandModel ? `, ${item.brandModel}` : ''}`;
  if (kind === 'RETURN') return `${name}: ${CONDITION_LABEL[item.condition ?? ''] ?? item.condition}${item.note ? ` (${item.note})` : ''}`;
  if (kind === 'TRANSFER' || kind === 'LOST') return name;
  return `${name}: ${item.problem}`;
}

/**
 * Which asset form purposes may be sent for a kind: NEW issues, RETURN and REPAIR take back, REPLACE does both.
 * TRANSFER moves the item on Handed over, LOST only marks it missing: no forms.
 */
export function formPurposesFor(kind: AssetTicketKind): Array<'ASSIGN' | 'HANDOVER'> {
  if (kind === 'NEW') return ['ASSIGN'];
  if (kind === 'RETURN' || kind === 'REPAIR') return ['HANDOVER'];
  if (kind === 'TRANSFER' || kind === 'LOST' || kind === 'SUPPLY') return [];
  return ['ASSIGN', 'HANDOVER'];
}
