import { AssetTicketItem, AssetTicketKind, assetTypeKey, NO_MANAGER_REMARK } from './asset-ticket-rules';

/**
 * The History tab of a Request to HR ticket (owner, 29 Dec 2026): everything that happened on it, with who and
 * when. Built from what is already stored (the request, its items, its forms' audit events), so requests from
 * before this page show their history too. Nothing is written here.
 */
export interface HistoryEvent { id: string; at: Date; by: string | null; text: string; note: string | null; tone?: 'good' | 'bad' }

export interface HistoryInput {
  kind: AssetTicketKind;
  request: {
    createdAt: Date; employeeId?: string | null; employeeName: string; decision: string | null; decisionNote?: string | null; decidedAt: Date | null; decidedByName?: string | null;
    managerDecision?: string | null; managerName?: string | null; managerNote?: string | null; managerDecidedAt?: Date | null; managerRemark?: string | null;
    readyAt?: Date | null; readyById?: string | null; handedOverAt?: Date | null; handedOverById?: string | null; cancelledAt?: Date | null; cancelledById?: string | null; cancelReason?: string | null;
  };
  items: AssetTicketItem[];
  forms: Array<{ id: string; formCode: string; purpose: string; /** Give to a colleague: whose form it is. */ recipientName?: string; /** The viewer may see this form (HR, or the person it was sent to). */ shown: boolean }>;
  /** asset_audit_events of the request and its forms. */
  audit: Array<{ id: string; entityId: string; action: string; actorName: string | null; createdAt: Date; before?: any; after?: any; metadata?: any }>;
  completedAt: Date | null;
  colleagueName?: string | null;
  /** Names by user id, for who marked it ready and handed it over. */
  names: Map<string, string>;
}

const sentence = (value: string) => value.charAt(0).toUpperCase() + (value === value.toUpperCase() ? value.slice(1).toLowerCase() : value.slice(1));

/** "Laptop ×2, Hard drive"; other kinds name the exact asset ("L-36 Laptop"). Lines of one type are added up. */
function nameItems(kind: AssetTicketKind, items: AssetTicketItem[]): string {
  if (kind !== 'NEW' && kind !== 'SUPPLY') return items.map((item) => [item.assetCode, item.assetType && sentence(item.assetType)].filter(Boolean).join(' ')).filter(Boolean).join(', ');
  const counts = new Map<string, { name: string; count: number }>();
  for (const item of items) {
    if (!item.assetType) continue;
    const key = assetTypeKey(item.assetType);
    const line = counts.get(key) ?? { name: sentence(item.assetType), count: 0 };
    line.count += item.quantity ?? 1;
    counts.set(key, line);
  }
  return [...counts.values()].map((line) => (line.count > 1 ? `${line.name} ×${line.count}` : line.name)).join(', ');
}

const ASKED: Record<AssetTicketKind, string> = {
  NEW: 'Requested', SUPPLY: 'Requested', RETURN: 'Asked to return', REPLACE: 'Asked to replace', REPAIR: 'Asked for a repair of', TRANSFER: 'Asked to give', LOST: 'Reported as lost:',
};

export function assetTicketHistory(input: HistoryInput): HistoryEvent[] {
  const { kind, request, items, forms, audit, names } = input;
  const out: HistoryEvent[] = [];
  const add = (id: string, at: Date | string | null | undefined, by: string | null | undefined, text: string, note?: string | null, tone?: HistoryEvent['tone']) => {
    if (at) out.push({ id, at: new Date(at), by: by?.trim() || null, text, note: note?.trim() || null, ...(tone && { tone }) });
  };
  const base = items.filter((item) => !item.extra);
  const named = (list: AssetTicketItem[], other = 'the request') => nameItems(kind, list) || other;

  // Another asset picked later (once per ticket): what was asked first, HR's answer to it, then the change.
  const change = audit.find((event) => event.action === 'ASSET_CHANGED');
  const first: AssetTicketItem[] = Array.isArray(change?.before?.items) ? change!.before.items : base;
  if (change) {
    if (change.before?.decision) add('decision-first', change.before.decidedAt, change.before.decidedByName, `Approved ${named(first.filter((item) => item.given !== false))}`, change.before.decisionNote, 'good');
    const swaps: Array<{ from: AssetTicketItem; to: AssetTicketItem }> = Array.isArray(change.after?.swaps) ? change.after.swaps : [];
    add(change.id, change.createdAt, change.actorName, `Changed the asset: ${swaps.map((swap) => `${named([swap.from])} to ${named([swap.to])}`).join(', ')}`, change.before?.decision ? 'HR approves it again' : null);
  }
  add('requested', request.createdAt, request.employeeName, `${ASKED[kind] ?? 'Requested'} ${named(first, 'an item')}${kind === 'TRANSFER' && input.colleagueName ? ` to ${input.colleagueName.trim()}` : ''}`);
  if (request.managerDecision && request.managerRemark !== NO_MANAGER_REMARK) {
    const yes = request.managerDecision === 'APPROVED';
    // Someone else may have answered for the manager: the line names who did it.
    const behalf = audit.find((event) => event.action.startsWith('MANAGER_') && event.metadata?.onBehalfOfManagerId);
    const as = behalf ? `on behalf of ${request.managerName?.trim() || 'the manager'}` : 'as the manager';
    add('manager', request.managerDecidedAt, behalf ? behalf.actorName : request.managerName, `${yes ? 'Approved' : 'Did not approve'} it ${as}`, behalf?.metadata?.reason ?? request.managerNote, yes ? 'good' : 'bad');
  }
  if (request.decision === 'REJECTED') add('decision', request.decidedAt, request.decidedByName, 'Rejected the request', request.decisionNote, 'bad');
  else if (request.decision) {
    // Closed later (none spare) was approved here.
    const yes = base.filter((item) => item.given !== false || item.closedAt);
    const no = base.filter((item) => item.given === false && !item.closedAt);
    add('decision', request.decidedAt, request.decidedByName, `Approved ${named(yes)}`, no.length ? null : request.decisionNote, 'good');
    if (no.length) add('decision-no', request.decidedAt, request.decidedByName, `Rejected ${named(no)}`, request.decisionNote, 'bad');
  }

  // Asked for later: one line per ask, even when part of it was closed afterwards.
  const asks = new Map<string, AssetTicketItem[]>();
  for (const item of items.filter((entry) => entry.extra)) {
    const key = `${item.requestedAt ?? ''}|${assetTypeKey(item.assetType)}`;
    asks.set(key, [...(asks.get(key) ?? []), item]);
  }
  for (const [key, ask] of asks) {
    const [first] = ask;
    add(`ask|${key}`, first.requestedAt, request.employeeName, `Asked for one more item: ${named(ask)}`, first.note);
    if (first.given === undefined || first.given === null) continue;
    const yes = ask.some((item) => item.given === true || item.closedAt);
    add(`answer|${key}`, first.decidedAt, first.decidedByName ?? 'HR', `${yes ? 'Approved' : 'Rejected'} ${named(ask)}`, yes ? null : first.decisionNote, yes ? 'good' : 'bad');
  }
  const closings = new Map<string, AssetTicketItem[]>();
  for (const item of items) if (item.closedAt) closings.set(item.closedAt, [...(closings.get(item.closedAt) ?? []), item]);
  for (const [at, list] of closings) add(`closed|${at}`, at, list[0].closedByName ?? 'HR', `Closed the request without ${named(list)}`, list[0].decisionNote, 'bad');

  const formOf = new Map(forms.map((form) => [form.id, form]));
  for (const event of audit) {
    const form = formOf.get(event.entityId);
    if (form) {
      const kindName = form.purpose === 'ASSIGN' ? 'issuance form' : kind === 'TRANSFER' ? 'handover form' : 'return form';
      const name = form.shown ? `${kindName} ${form.formCode}` : kindName;
      const picked: string[] = Array.isArray(event.after?.picked) ? event.after.picked.filter((code: unknown) => typeof code === 'string') : [];
      const later: string[] = Array.isArray(event.after?.later) ? event.after.later.map((type: string) => sentence(type)) : [];
      const kept: string[] = Array.isArray(event.metadata?.kept) ? event.metadata.kept : [];
      const lines: Record<string, [string, string | null, HistoryEvent['tone']?]> = {
        SENT: [`Sent the ${name}${kind === 'TRANSFER' && form.recipientName ? ` to ${form.recipientName.trim()}` : ''}`, [form.shown && picked.length ? `With ${picked.join(', ')}` : '', later.length ? `Without ${later.join(', ')} (none spare)` : ''].filter(Boolean).join('. ') || null],
        PRINTED: [`Printed the ${name}`, null],
        SIGNED_COPY_ADDED: [`Uploaded a signed copy of the ${name}`, null],
        EMPLOYEE_PHOTO_TAKEN: [`Took the photo for the ${name}`, null],
        SUBMITTED: [`Filled in the ${name}`, kept.length ? `Keeping ${kept.join(', ')} for now` : null],
        KEPT: [`Keeping ${kept.join(', ')} for now`, 'None spare'],
        REVIEWED: [`Checked the items on the ${name}`, null],
        VERIFIED: [`Checked and completed the ${name}`, null, 'good'],
        CANCELLED: [`Cancelled the ${name}`, form.shown ? event.metadata?.reason ?? null : null, 'bad'],
      };
      const line = lines[event.action];
      if (line) add(event.id, event.createdAt, event.actorName, ...line);
      continue;
    }
    if (event.action === 'PHOTO_ADDED') add(event.id, event.createdAt, event.actorName, event.metadata?.damage ? 'Reported damage, with a photo' : 'Added a photo', event.metadata?.damage, event.metadata?.damage ? 'bad' : undefined);
    if (event.action === 'DAMAGE_REPORTED') add(event.id, event.createdAt, event.actorName, 'Reported damage', event.metadata?.damage, 'bad');
    if (event.action === 'REST_ENDED' && Array.isArray(event.metadata?.kept) && event.metadata.kept.length) add(event.id, event.createdAt, event.actorName, `Closed the request without getting back ${event.metadata.kept.join(', ')}`, event.metadata.reason, 'bad');
    if (event.action === 'SUPPLY_NOT_RECEIVED') {
      add(`${event.id}-given`, event.metadata?.handedOverAt, event.metadata?.handedOverBy ?? 'HR', 'Handed it over');
      add(event.id, event.createdAt, event.actorName, 'Said they did not receive it', 'Back to Ready to collect', 'bad');
    }
    if (event.action === 'SUPPLY_RECEIVED' && request.handedOverById !== request.employeeId) add(event.id, event.createdAt, event.actorName, 'Confirmed they received it', null, 'good');
    if (event.action === 'SUPPLY_AUTO_CLOSED') add(event.id, event.createdAt, null, 'Not confirmed by the employee, closed automatically');
    if (event.action === 'PHOTO_REMOVED') add(event.id, event.createdAt, event.actorName, 'Removed a photo');
  }

  add('ready', request.readyAt, names.get(request.readyById ?? '') ?? 'HR', 'Marked it ready to collect');
  const collected = kind === 'SUPPLY' && Boolean(request.handedOverById) && request.handedOverById === request.employeeId;
  // With the two forms nobody at HR hands it over: it moves in the same moment as the last signature, so it is listed after it.
  const lastSigned = Math.max(0, ...audit.filter((event) => formOf.has(event.entityId)).map((event) => new Date(event.createdAt).getTime()));
  const movedAt = request.handedOverAt && new Date(Math.max(new Date(request.handedOverAt).getTime(), lastSigned));
  if (kind === 'TRANSFER' && !request.readyAt && forms.length) add('handed-over', movedAt, null, `${named(base, 'The item')} is now with ${input.colleagueName?.trim() || 'the colleague'}`, null, 'good');
  else add('handed-over', request.handedOverAt, collected ? request.employeeName : names.get(request.handedOverById ?? '') ?? 'HR',
    collected ? 'Collected it' : `Handed it over${kind === 'TRANSFER' && input.colleagueName ? ` to ${input.colleagueName.trim()}` : ''}`);
  const cancelledByHr = Boolean(request.cancelledById) && request.cancelledById !== request.employeeId;
  add('cancelled', request.cancelledAt, cancelledByHr ? names.get(request.cancelledById!) ?? 'HR' : request.employeeName, 'Cancelled the request', request.cancelReason, 'bad');
  add('completed', input.completedAt, null, 'Request completed', null, 'good');

  // Newest first; things saved in the same moment keep the order they happen in.
  return out.map((event, order) => ({ event, order })).sort((a, b) => b.event.at.getTime() - a.event.at.getTime() || b.order - a.order).map(({ event }) => event);
}
