import { BadRequestException } from '@nestjs/common';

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
 *              existing ASSET_REPAIR request type. HR's approval completes the request; HR then
 *              logs the repair itself in Repairs (approving never moves stock).
 * New item and Replacement may carry "Needed by" (asset_requests.requiredByDate).
 */
export const ASSET_TICKET_KINDS = ['NEW', 'RETURN', 'REPLACE', 'TRANSFER', 'LOST', 'REPAIR'] as const;
export type AssetTicketKind = typeof ASSET_TICKET_KINDS[number];

/** The asset_requests.requestType each kind is stored as. */
export const REQUEST_TYPE_OF: Record<AssetTicketKind, string> = {
  NEW: 'ASSET_REQUEST', RETURN: 'ASSET_RETURN', REPLACE: 'ASSET_REPLACEMENT', TRANSFER: 'GIVE_TO_COLLEAGUE', LOST: 'LOST_OR_STOLEN', REPAIR: 'ASSET_REPAIR',
};
export const KIND_OF_REQUEST_TYPE: Record<string, AssetTicketKind> = {
  ASSET_REQUEST: 'NEW', ASSET_RETURN: 'RETURN', ASSET_REPLACEMENT: 'REPLACE', GIVE_TO_COLLEAGUE: 'TRANSFER', LOST_OR_STOLEN: 'LOST', ASSET_REPAIR: 'REPAIR',
};

/**
 * The manager step (owner's rule, Block 7 item 8): New item, Replacement and Give to a
 * colleague go to the requester's manager first, then HR. Return, Repair and Lost or stolen
 * go to HR only. A request with no usable manager skips the step and says so
 * (managerRemark = NO_MANAGER_REMARK). Requests raised before the step existed have neither
 * a managerId nor that remark: they stay HR only.
 */
export const MANAGER_STEP_KINDS: readonly AssetTicketKind[] = ['NEW', 'REPLACE', 'TRANSFER'];
export const hasManagerStep = (kind: AssetTicketKind | undefined) => Boolean(kind && MANAGER_STEP_KINDS.includes(kind));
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
export const handsOver = (kind: AssetTicketKind | undefined) => kind === 'NEW' || kind === 'REPLACE' || kind === 'TRANSFER';

/** Cancel reason, lost place: at most this many characters. */
export const ASSET_TICKET_TEXT_MAX = 500;

export const RETURN_REASONS = ['LEAVING', 'VENDOR', 'NOT_NEEDED'] as const;
export const ASSET_CONDITIONS = ['GOOD', 'DAMAGED'] as const;
export const DECISIONS = ['ACCEPTED', 'PARTIAL', 'REJECTED'] as const;
export type AssetTicketDecision = typeof DECISIONS[number];

export const KIND_LABEL: Record<AssetTicketKind, string> = { NEW: 'New asset', RETURN: 'Return', REPLACE: 'Replace', TRANSFER: 'Give to a colleague', LOST: 'Lost or stolen', REPAIR: 'Repair or damage' };
export const RETURN_REASON_LABEL: Record<string, string> = { LEAVING: 'Leaving the company', VENDOR: 'Vendor wants it back', NOT_NEEDED: 'Not needed any more' };
export const CONDITION_LABEL: Record<string, string> = { GOOD: 'Good', DAMAGED: 'Damaged' };

const MAX_ITEMS = 20;
const MAX_QUANTITY = 10;

export interface HeldAsset { id: string; assetCode: string; assetType: string | null; brandModel: string | null }
export interface AssetTicketItem {
  assetType: string | null;
  quantity?: number;
  note?: string | null;
  assetId?: string;
  assetCode?: string;
  brandModel?: string | null;
  condition?: string;
  problem?: string;
  /** HR's per-item decision; absent until decided. */
  given?: boolean;
  /** Asked for later, from the asset form ("Ask for one more asset"); HR decides it on its own. */
  extra?: boolean;
  requestedAt?: string;
  decidedAt?: string;
  decisionNote?: string | null;
}

/** A kind of asset still to be issued on a ticket: how many were approved, and how many are already on forms. */
export interface IssueNeed { key: string; label: string; approved: number; picked: number; remaining: number }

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
    const need = byKey.get(key) ?? { key, label: item.assetType, approved: 0, picked: 0, remaining: 0 };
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
  const lastSent = Math.max(0, ...forms.filter((form) => form.purpose === 'ASSIGN' && form.status !== 'CANCELLED').map((form) => new Date(form.sentAt).getTime()));
  return extras.some((item) => item.given === true && item.decidedAt && new Date(item.decidedAt).getTime() > lastSent);
}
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
  /** NEW / REPLACE only, optional: the day the person needs it by (not in the past). */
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

/**
 * Checks what the employee submitted. `typeNames` are the asset types Apex knows;
 * `held` are the assets the employee holds now (RETURN/REPLACE/TRANSFER/LOST may only pick those).
 * `companyToday` (yyyy-MM-dd, TVAService) is "today" for the lost date; defaults to today's UTC date.
 */
export function planAssetTicket(body: any, typeNames: string[], held: HeldAsset[], today: Date, companyToday?: string): AssetTicketPlan {
  const kind = String(body?.kind ?? '').toUpperCase() as AssetTicketKind;
  if (!ASSET_TICKET_KINDS.includes(kind)) throw new BadRequestException('Choose New asset, Return, Replace, Repair or damage, Give to a colleague or Lost or stolen.');
  const title = clean(body?.title, 200);
  if (!title) throw new BadRequestException('Title is required.');
  const description = clean(body?.description, 4000);
  const priority = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(String(body?.priority ?? '').toUpperCase()) ? String(body.priority).toUpperCase() : 'MEDIUM';
  const raw: any[] = Array.isArray(body?.items) ? body.items : [];
  if (!raw.length) throw new BadRequestException(kind === 'NEW' ? 'Choose at least one asset you need.' : 'Choose at least one of your assets.');
  if (raw.length > MAX_ITEMS) throw new BadRequestException(`Choose at most ${MAX_ITEMS} assets on one ticket.`);
  if ((kind === 'TRANSFER' || kind === 'LOST') && raw.length !== 1) throw new BadRequestException('Choose one item at a time for this request.');

  let items: AssetTicketItem[];
  if (kind === 'NEW') {
    const known = new Map(typeNames.map((name) => [name.trim().toUpperCase(), name]));
    const seen = new Set<string>();
    items = raw.map((item) => {
      const typeName = known.get(String(item?.assetType ?? '').trim().toUpperCase());
      if (!typeName) throw new BadRequestException('Choose each asset from the list of asset types.');
      if (seen.has(typeName)) throw new BadRequestException(`${typeName} is listed twice. Use the quantity instead.`);
      seen.add(typeName);
      const quantity = Number(item?.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw new BadRequestException(`Quantity must be a whole number from 1 to ${MAX_QUANTITY}.`);
      return { assetType: typeName, quantity, note: clean(item?.note, 200) };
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
  if ((kind === 'NEW' || kind === 'REPLACE') && body?.neededBy !== undefined && body?.neededBy !== null && body?.neededBy !== '') {
    neededBy = dayOnly(body.neededBy);
    if (!neededBy) throw new BadRequestException('Needed by must be a date.');
    const todayKey = companyToday ?? today.toISOString().slice(0, 10);
    if (neededBy.toISOString().slice(0, 10) < todayKey) throw new BadRequestException('Needed by cannot be in the past.');
  }
  return { kind, title, description, priority, items, returnReason, lastWorkingDay, transferToUserId, lostOn, lostPlace, neededBy };
}

/** Why HR rejects a ticket or leaves items out. "Other" needs a note. */
export const DECISION_REASONS: Record<string, string> = {
  NOT_IN_STOCK: 'Not in stock', NOT_ELIGIBLE: 'Not eligible', ALREADY_HAS_ONE: 'Already has one', DUPLICATE: 'Duplicate request', OTHER: 'Other',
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

export type StageState = 'done' | 'current' | 'todo' | 'rejected';
/** `by` and `note`: the manager stage only (who decided, and what they wrote). */
export interface Stage { key: string; label: string; state: StageState; at: Date | null; hint?: string; by?: string | null; note?: string | null }
export interface StageForm { purpose: 'ASSIGN' | 'HANDOVER' | string; status: string; sentAt: Date; submittedAt: Date | null; verifiedAt: Date | null }

/**
 * Where an asset ticket is, worked out from what actually happened (never set by hand):
 * the request, HR's decision and the asset forms sent from it. Cancelled forms do not count.
 *   NEW      Requested, Approved, Form sent, Form filled, Completed
 *   RETURN   Requested, Approved, Handover form sent, Handed over, Checked in
 *   REPLACE  Requested, Approved, New asset issued, Old asset handed over, Completed
 * A rejected ticket stops at "Rejected".
 */
export function assetTicketStages(
  kind: AssetTicketKind,
  request: { createdAt: Date; decision: string | null; decidedAt: Date | null; readyAt?: Date | null; handedOverAt?: Date | null; cancelledAt?: Date | null } & ManagerFields,
  forms: StageForm[],
  /** An extra asset is still with HR (see extraWaiting): the ticket cannot complete yet. */
  extraPending = false,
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
  if (kind === 'LOST' || kind === 'REPAIR') {
    // Lost: approval marks the item missing. Repair: HR logs the repair in Repairs. Nothing more here.
    rest = [];
  } else if (kind === 'TRANSFER') {
    rest = [
      { key: 'READY', label: 'Ready to collect', at: readyAt, hint: 'HR to get it ready' },
      { key: 'HANDED_OVER', label: 'Handed over', at: readyAt ? handedOverAt : null, hint: 'HR to hand it over' },
    ];
  } else if (kind === 'REPLACE') {
    const issue = group('ASSIGN');
    const handover = group('HANDOVER');
    rest = [
      { key: 'NEW_ISSUED', label: 'New asset issued', at: issue.doneAt, hint: issue.any ? 'Waiting for the issuance form' : 'HR to send the issuance form' },
      { key: 'OLD_RETURNED', label: 'Old asset handed over', at: handover.filledAt, hint: handover.any ? 'Waiting for the handover form' : 'HR to send the handover form' },
      { key: 'COMPLETED', label: 'Completed', at: issue.doneAt && handover.doneAt ? new Date(Math.max(issue.doneAt.getTime(), handover.doneAt.getTime())) : null, hint: 'HR to check the old asset in' },
    ];
  } else {
    const form = group(kind === 'NEW' ? 'ASSIGN' : 'HANDOVER');
    const isReturn = kind === 'RETURN';
    rest = [
      { key: 'FORM_SENT', label: isReturn ? 'Handover form sent' : 'Form sent', at: form.sentAt, hint: 'HR to send the form' },
      { key: 'FORM_FILLED', label: isReturn ? 'Handed over' : 'Form filled', at: form.filledAt, hint: 'Waiting for the employee' },
      { key: 'COMPLETED', label: isReturn ? 'Checked in' : 'Completed', at: form.doneAt, hint: isReturn ? 'HR to check the assets in' : 'HR to review the form' },
    ];
  }

  if (extraPending && rest.length) {
    const last = rest[rest.length - 1];
    rest[rest.length - 1] = { ...last, at: null, hint: 'Extra asset request with HR' };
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
  if (!hasManagerStep(kind)) return null;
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

/** One line per item, used in emails, notifications and the ticket description. */
export function describeItem(kind: AssetTicketKind, item: AssetTicketItem): string {
  if (kind === 'NEW') return `${item.assetType}${(item.quantity ?? 1) > 1 ? ` x${item.quantity}` : ''}${item.note ? ` (${item.note})` : ''}`;
  const name = `${item.assetCode}${item.assetType ? ` ${item.assetType}` : ''}${item.brandModel ? `, ${item.brandModel}` : ''}`;
  if (kind === 'RETURN') return `${name}: ${CONDITION_LABEL[item.condition ?? ''] ?? item.condition}${item.note ? ` (${item.note})` : ''}`;
  if (kind === 'TRANSFER' || kind === 'LOST') return name;
  return `${name}: ${item.problem}`;
}

/**
 * Which asset form purposes may be sent for a kind: NEW issues, RETURN takes back, REPLACE does both.
 * TRANSFER moves the item on Handed over, LOST only marks it missing, REPAIR goes to Repairs: no forms.
 */
export function formPurposesFor(kind: AssetTicketKind): Array<'ASSIGN' | 'HANDOVER'> {
  if (kind === 'NEW') return ['ASSIGN'];
  if (kind === 'RETURN') return ['HANDOVER'];
  if (kind === 'TRANSFER' || kind === 'LOST' || kind === 'REPAIR') return [];
  return ['ASSIGN', 'HANDOVER'];
}
