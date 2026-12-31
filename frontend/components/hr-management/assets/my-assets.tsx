'use client';

// Self-service -> Request to HR (called My assets, then HR requests, until 29 Dec 2026): the owner's employee design (my-assets-employee.html),
// with its own scoped styles (my-assets.module.css). Only the signed-in person's
// own records, through existing self-service endpoints:
//   What I have     GET  /assets/users/:me/allocations  (refuses anyone else's id)
//   My requests     GET  /assets/requests/mine
//   Raise a request GET  /asset-tickets/options, POST /asset-tickets
//                   (New, Replacement, Repair or damage, Return, Give to a colleague, Lost or stolen;
//                   New and Replacement may carry "Needed by")
//   Choose a colleague GET /asset-tickets/colleagues (id, name, department only)
//   Cancel          POST /asset-tickets/:id/cancel {reason} (own request, while waiting)
//   Photos          POST /asset-tickets/:requestId/attachments, after the ticket is created
//                   (optional; images only, up to 5, 5 MB each; a failed photo never loses the ticket)
//   Forms           GET  /asset-forms/mine: the form HR sent for a request (by assetRequestId)
//   Download form   opens /asset-forms/:id?print=1 (the printable form on letterhead)
//   Upload signed   POST /asset-forms/:id/documents (PDF or image, 10 MB; own form only)
//   Manager step    Off since 29 Dec 2026 (owner): every request goes to HR; the team lead and manager are only told.
//                   The server switches it (MANAGER_STEP in asset-ticket-rules.ts); while off, nothing waits here.
//                   Waiting for you: GET /asset-tickets/manager-pending (managerId = me), then
//                   POST /asset-tickets/:id/manager-decision {decision: APPROVED|REJECTED, note?}
// Still greyed out, with a short note: signing the request itself (no place to store a
// request signature; the employee signs the form HR sends), and Report problem / Replace /
// Return on an item already in repair. Download / Upload need a form HR has sent.
import { rememberAssetFormOrigin } from '@/lib/asset-form-back';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import { SearchableSelect } from '@apex/shared-ui';
import { httpMessage } from '../http-error';
import { DAMAGED, PHOTO_MAX_COUNT, PHOTO_TYPES, photoProblem, photoSize, uploadPhotos } from './assets-api';
import { formTitle, isAwaitingEmployee, itemLabel, liveItems, type AssetForm } from '@/app/(dashboard)/(operations)/assets/asset-form-shared';
import { SIGNED_COPY_ACCEPT, uploadSignedCopy } from '@/app/(dashboard)/(operations)/assets/asset-form-signature';
import { Armchair, Coffee, Disc, Droplets, Highlighter, Layers, Milk, NotebookText, Pen, SprayCan, StickyNote, Utensils, type LucideIcon } from 'lucide-react';
import s from './my-assets.module.css';

const c = (...n: Array<string | false | null | undefined>) => n.filter(Boolean).map((k) => s[k as string] ?? k).join(' ');
/** The request itself has nowhere to keep a signature (asset_signatures holds form signatures only). */
export const SIGN_NOTE = 'Signing the request itself needs a schema change. You sign the form HR sends for it.';
export const NO_FORM_NOTE = 'HR has not sent a form for this request yet';
export const IN_REPAIR_NOTE = 'This item is already in repair';
export const MISSING_NOTE = 'This item is marked missing. If you found it, tell HR.';
export const onFormNote = (code: string) => `This item is on open form ${code}`;
export const NOT_REGISTERED_NOTE = 'This item is not linked to the register yet. Ask HR.';

interface MyAllocation { id: string; fromDate: string; asset?: { id?: string; assetCode?: string; brandModel?: string | null; specification?: string | null; status?: string; missingSince?: string | null; assetType?: { name?: string } | null } | null }
interface MyRequestRow {
  id: string; requestCode: string; requestType: string; requestedAssetType: string | null; requestedItems: unknown; reason: string; status: string; priority: string; adminRemark: string | null; createdAt: string;
  // Asset tickets only (Block 7 item 3a); absent on older rows.
  ticketId?: string | null; decision?: string | null; readyAt?: string | null; handedOverAt?: string | null; cancelledAt?: string | null; cancelledById?: string | null; employeeId?: string | null; cancelReason?: string | null;
  transferToUserId?: string | null; lostOn?: string | null; lostPlace?: string | null;
  /** "Needed by" (New item / Replacement). */
  requiredByDate?: string | null;
  /** Manager step (Block 7 item 8). */
  managerId?: string | null; managerName?: string | null; managerDecision?: string | null; managerDecidedAt?: string | null; managerNote?: string | null; managerRemark?: string | null;
}
/** A request waiting for my decision as the manager (GET /asset-tickets/manager-pending). */
export interface ManagerPending {
  id: string; ticketId: string | null; code: string; kindLabel: string; requester: string | null; department: string | null;
  items: string[]; reason: string | null; createdAt: string; neededBy: string | null; transferToName: string | null;
}
interface TicketOptions { types: string[]; held: Array<{ id: string; assetCode: string; assetType: string | null; brandModel: string | null; onForm?: string | null }>; handlerName: string | null }
export interface Colleague { id: string; name: string; department: string | null }

export const myAssetsApi = {
  allocations: (userId: string) => r<MyAllocation[]>(api.get(`/assets/users/${encodeURIComponent(userId)}/allocations`)),
  requests: () => r<MyRequestRow[]>(api.get('/assets/requests/mine')),
  forms: () => r<AssetForm[]>(api.get('/asset-forms/mine')),
  options: () => r<TicketOptions>(api.get('/asset-tickets/options')),
  colleagues: () => r<Colleague[]>(api.get('/asset-tickets/colleagues')),
  raise: (body: Record<string, unknown>) => r<{ ticketId: string; ticketCode: string; requestId?: string; nextStep?: 'MANAGER' | 'HR' }>(api.post('/asset-tickets', body)),
  notReceived: (requestId: string) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/not-received`, {})),
  collected: (requestId: string) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/collected`, {})),
  cancel: (requestId: string, reason: string) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/cancel`, { reason })),
  managerPending: () => r<ManagerPending[]>(api.get('/asset-tickets/manager-pending')),
  managerDecide: (requestId: string, decision: 'APPROVED' | 'REJECTED', note?: string) =>
    r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/manager-decision`, note ? { decision, note } : { decision })),
};
/** The stored request types a manager could decide before 29 Dec 2026 (the server's MANAGER_STEP_KINDS). */
const MANAGER_TYPES: readonly string[] = ['ASSET_REQUEST', 'ASSET_REPLACEMENT', 'GIVE_TO_COLLEAGUE'];
export const NO_MANAGER = 'No manager, sent to HR';

/* ── what the page shows (the live page and the dev fixture fill the same shapes) ── */
export interface MeInfo { name: string; designation: string | null; department: string | null; employeeCode: string | null; manager: string | null }
export interface MyItem { assetId: string | null; tag: string; type: string; brandModel: string; spec: string | null; since: string | null; inRepair: boolean; missing?: boolean; /** The open form it is on (being returned, repaired or given away). */ onForm?: string | null }
/** state: p waiting, a approved, y ready to collect, d done, r not approved, c cancelled. */
export interface MyReq {
  id: string; kind: string; items: string[]; daysAgo: number; urgent: boolean; state: 'p' | 'r' | 'a' | 'y' | 'd' | 'c'; reason: string; hrNote: string | null;
  /** The stored row's id (for Cancel); the code above is what people read. */
  rowId?: string; canCancel?: boolean;
  /** HR handed it over but the form is not finished yet, so it is not Done. */
  handedOver?: boolean;
  /** Office supplies HR marked ready: I may say I have received it. After HR's Handed over I may also say I have not. */
  canCollect?: boolean;
  /** Office supplies I have received: the ticket, where I can report damage. */
  damageAt?: string;
  /** Give to a colleague: who it goes to ("Not recorded" when gone). */
  to?: string | null;
  /** Lost date and place, or the cancel reason. */
  detail?: string | null;
  /** The form HR sent for this request (latest, not cancelled), and whether it is signed. */
  formId?: string | null;
  signed?: 'online' | 'copy' | null;
  /** "Needed by", as a date to read; null when not given. */
  neededBy?: string | null;
  /** Manager step; absent for HR-only kinds and requests raised before it existed. */
  manager?: { state: 'waiting' | 'approved' | 'rejected' | 'skipped'; name: string | null; at: string | null; note: string | null } | null;
}
export interface MyAssetsData { me: MeInfo; items: MyItem[]; types: string[]; handler: string | null; requests: MyReq[]; colleagues?: Colleague[]; pendingForMe?: ManagerPending[]; formsToSign?: FormToSign[] }
/** A form HR sent me that is still to sign and that none of my requests shows. */
export interface FormToSign { id: string; code: string; title: string; items: string; sentAt: string | null; sentBy: string | null }
type Kind = 'new' | 'replace' | 'repair' | 'return' | 'transfer' | 'lost' | 'supply';

const ico = (p: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{p}</svg>;
const EK: Array<[Kind, string, string, () => ReactNode]> = [
  ['new', 'New item', 'Laptop, mouse, cable or other equipment', () => <path key="a" d="M12 5v14M5 12h14" />],
  ['replace', 'Replacement', 'Swap an item that is old, slow or worn out', () => <><path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2" /><path d="M20 4v5h-5M4 20v-5h5" /></>],
  ['repair', 'Repair or damage', 'Something is broken or not working', () => <path key="a" d="M14 6a4 4 0 0 0-5 5L4 16l4 4 5-5a4 4 0 0 0 5-5l-3 3-3-3z" />],
  ['return', 'Return', 'Hand an item back to HR', () => <><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></>],
  ['transfer', 'Give to a colleague', 'Pass an item to someone else', () => <path key="a" d="M7 7h11l-3-3M17 17H6l3 3" />],
  ['lost', 'Lost or stolen', 'Report an item you can’t find', () => <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5M11 8v4M11 15h.01" /></>],
  ['supply', 'Office supplies', 'Pantry, stationery, cleaning, furniture or anything else', () => <><path d="M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" /><path d="M17 9h2a2 2 0 0 1 0 5h-2M9 2v3M13 2v3" /></>],
];
/** Office supplies: the usual things, by group; anything else goes under Other. */
const SUPPLIES: Array<[string, string[]]> = [
  ['Pantry', ['Plates', 'Spoons', 'Cups', 'Water bottle']],
  ['Stationery', ['Notebook', 'Pen', 'Sticky notes', 'Marker']],
  ['Cleaning', ['Tissues', 'Sanitizer', 'Room freshener']],
  ['Furniture', ['Chair', 'Table']],
];
type SendKind = Kind;
const REASONS: Record<Exclude<SendKind, 'repair' | 'supply'>, string[]> = {
  new: ['New joiner setup', 'Need a second screen', 'Work needs it', 'Lost the old one'],
  replace: ['Too slow for my work', 'Old / worn out', 'Keeps breaking', 'Wrong spec for my role'],
  return: ['Leaving the company', 'No longer needed', 'Changing role', 'Got a replacement'],
  transfer: ['Changing teams', 'Colleague needs it', 'Shared item'],
  lost: ['Lost while travelling', 'Stolen', 'Can’t find it in office'],
};
/** The last reason on every list; the person types their own. */
const OTHER_WHY = 'Other';
const WHY_MAX = 120;
const whyOf = (d: { why?: string; whyOther?: string }) => (d.why === OTHER_WHY ? d.whyOther?.trim() ?? '' : d.why ?? '');
/** Repair or damage: what is wrong (one or more), as in the design. */
const PROBS = ['Not turning on', 'Slow', 'Battery', 'Screen', 'Keyboard / keys', 'Charging', 'Physical damage', 'Other'];
const SENDS: readonly string[] = ['new', 'replace', 'repair', 'return', 'transfer', 'lost', 'supply'];

/** Kinds where HR gets something ready to collect after approving (the server's handsOver). */
const HANDS_OVER_KINDS: readonly string[] = ['New', 'New item', 'Replacement', 'Give to a colleague', 'Office supplies'];
export interface TrackerStep { label: string; state: 'on' | 'x' | '' }
/** Request states where HR has approved (see MyReq.state). */
const HR_DONE = ['a', 'y', 'd'];
/**
 * The My requests tracker, from what actually happened: Submitted, the manager step
 * (only for kinds that have one: Manager approved, or "No manager, sent to HR"),
 * HR approved, then Ready to collect only for kinds HR hands over, then Done.
 * A rejected or cancelled request crosses out what it never reached.
 */
export function trackerSteps(q: Pick<MyReq, 'kind' | 'state' | 'manager' | 'handedOver'>): TrackerStep[] {
  const m = q.manager;
  const steps: Array<[string, boolean]> = [
    ['Submitted', true],
    ...(m ? [[m.state === 'skipped' ? NO_MANAGER : 'Manager approved', m.state === 'approved' || m.state === 'skipped'] as [string, boolean]] : []),
    ['HR approved', HR_DONE.includes(q.state)],
    ...(HANDS_OVER_KINDS.includes(q.kind) ? [['Ready to collect', q.state === 'y' || q.state === 'd'] as [string, boolean]] : []),
    ...(q.kind === 'Office supplies' ? [['Handed over', !!q.handedOver || q.state === 'd'] as [string, boolean]] : []),
    ['Done', q.state === 'd'],
  ];
  const stopped = q.state === 'r' || q.state === 'c';
  return steps.map(([label, done]) => ({ label, state: done ? 'on' : stopped ? 'x' : '' }));
}

/** One line on what the manager did, or who it waits for. */
function managerLine(m: NonNullable<MyReq['manager']>): string {
  const who = m.name ?? 'your manager';
  if (m.state === 'skipped') return NO_MANAGER;
  if (m.state === 'waiting') return `Waiting for ${who}`;
  const when = m.at ? ` · ${m.at}` : '';
  if (m.state === 'approved') return `Manager approved by ${who}${when}${m.note ? `: ${m.note}` : ''}`;
  return `Not approved by ${who}${when}${m.note ? `: ${m.note}` : ''}`;
}
/** One item at a time for these kinds (the server refuses more). */
const ONE_ITEM: readonly string[] = ['transfer', 'lost'];
/** Today in the browser, yyyy-MM-dd: the latest date "last seen" can be (the server checks the company date). */
const todayKey = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
const TICO: Record<string, () => ReactNode> = {
  laptop: () => <><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /></>,
  'desktop pc': () => <><rect x="7" y="3" width="10" height="18" rx="1.5" /><circle cx="12" cy="16" r="1" /></>,
  monitor: () => <><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M9 20h6M12 16v4" /></>,
  keyboard: () => <><rect x="2" y="7" width="20" height="10" rx="2" /><path d="M6 11h.01M10 11h.01M14 11h.01M18 11h.01M7 14h10" /></>,
  mouse: () => <><rect x="7" y="3" width="10" height="18" rx="5" /><path d="M12 7v4" /></>,
  headset: () => <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="14" width="4" height="6" rx="1" /><rect x="17" y="14" width="4" height="6" rx="1" /></>,
  cables: () => <path d="M7 4v6a5 5 0 0 0 10 0V4M5 4h4M15 4h4M12 15v5" />,
  charger: () => <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  mobile: () => <><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M11 18h2" /></>,
  phone: () => <><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M11 18h2" /></>,
  other: () => <><circle cx="12" cy="12" r="9" /><path d="M8 12h.01M12 12h.01M16 12h.01" /></>,
  table: () => <path d="M3 8h18M5 8v11M19 8v11" />,
  sim: () => <><path d="M7 2h7l5 5v15H7z" /><rect x="10" y="11" width="6" height="7" rx="1" /></>,
};
const SUPPLY_ICO: Record<string, LucideIcon> = {
  Plates: Disc, Spoons: Utensils, Cups: Coffee, 'Water bottle': Milk, Notebook: NotebookText, Pen, 'Sticky notes': StickyNote, Marker: Highlighter,
  Tissues: Layers, Sanitizer: Droplets, 'Room freshener': SprayCan, Chair: Armchair,
};
const tIco = (t: string) => ico(TICO[t.toLowerCase()]?.() ?? <rect x="4" y="4" width="16" height="16" rx="3" />);
/** The last tile on Which items?: an item that is not in the list; its name is typed on Details. */
const OTHER_ITEM = '__OTHER__';
const OTHER_LABEL = 'Other';
/** The most of one item, and the longest typed name, the server accepts (asset-ticket-rules.ts). */
const MAX_QTY = 10;
const OTHER_MAX = 60;
/** Plates, spoons, pens: more of one thing than equipment. */
const MAX_SUPPLY_QTY = 100;
/** The most different items on one request. */
const MAX_LINES = 20;
/** "LAPTOP" -> "Laptop", "DESKTOP PC" -> "Desktop PC", "SIM" stays. */
export function typeName(t: string | null | undefined): string {
  const v = (t ?? '').trim();
  if (!v) return 'Item';
  if (v !== v.toUpperCase()) return v;
  return v.split(/\s+/).map((w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase())).join(' ');
}

/** to: colleague id (Give to a colleague); when / where: last seen (Lost or stolen). */
/** others: what "Other" is, each with how many (New item, Office supplies); back: give back by, yyyy-MM-dd (Office supplies). */
/** prob: what is wrong (Repair or damage); by: needed by, yyyy-MM-dd (New item / Replacement). */
interface Draft { why?: string; whyOther?: string; txt?: string; urg?: 'Normal' | 'Urgent'; cond?: Record<string, 'GOOD' | 'DAMAGED'>; lwd?: string; to?: string; when?: string; where?: string; prob?: string[]; by?: string; back?: string; others?: OtherLine[]; /** Office supplies: replaces something damaged, and what. */ dmg?: boolean; dmgWhat?: string }
interface OtherLine { name: string; qty: number }
const namedOthers = (d: Draft) => (d.others ?? []).map((o) => ({ name: o.name.trim().replace(/\s+/g, ' '), qty: o.qty })).filter((o) => o.name);
const KIND_TITLE: Record<SendKind, string> = { new: 'New asset request', replace: 'Asset replacement', repair: 'Repair or damage', return: 'Asset return', transfer: 'Give to a colleague', lost: 'Lost or stolen', supply: 'Office supplies' };

/** The request body for POST /asset-tickets (the existing Help ticket asset part). Exported for the tests. */
export function ticketBody(kind: SendKind, sel: string[], qty: Record<string, number>, d: Draft) {
  const note = d.txt?.trim();
  const why = kind === 'repair' ? (d.prob ?? []).join(', ') : whyOf(d);
  const description = [why && `${kind === 'repair' ? 'Problem' : 'Why'}: ${why}`, note].filter(Boolean).join('. ') || undefined;
  const lines = sel.flatMap((t) => (t === OTHER_ITEM ? namedOthers(d).map((o) => ({ assetType: o.name, quantity: o.qty, custom: true })) : [{ assetType: t, quantity: qty[t] ?? 1 }]));
  if (kind === 'supply') {
    const back = d.back ? `Give back by ${fd(d.back)}` : '';
    return {
      title: KIND_TITLE.supply, description: [d.dmg && d.dmgWhat?.trim() ? `${DAMAGED}${d.dmgWhat.trim()}` : '', back, note].filter(Boolean).join('. ') || undefined, priority: d.urg === 'Urgent' ? 'URGENT' : 'MEDIUM', kind: 'SUPPLY',
      items: lines.map(({ assetType, quantity }) => ({ assetType, quantity })), ...(d.by && { neededBy: d.by }),
    };
  }
  const base = { title: KIND_TITLE[kind], description, priority: d.urg === 'Urgent' ? 'URGENT' : 'MEDIUM' };
  const neededBy = d.by ? { neededBy: d.by } : {};
  if (kind === 'new') return { ...base, kind: 'NEW', items: lines, ...neededBy };
  if (kind === 'replace') return { ...base, kind: 'REPLACE', items: sel.map((id) => ({ assetId: id, problem: [why, note].filter(Boolean).join(' — ') })), ...neededBy };
  if (kind === 'repair') return { ...base, kind: 'REPAIR', items: sel.map((id) => ({ assetId: id, problem: [why, note].filter(Boolean).join(' — ') })) };
  if (kind === 'transfer') return { ...base, kind: 'TRANSFER', items: sel.map((id) => ({ assetId: id })), transferToUserId: d.to };
  if (kind === 'lost') return { ...base, kind: 'LOST', items: sel.map((id) => ({ assetId: id })), lostOn: d.when, lostPlace: d.where?.trim() || undefined };
  const leaving = d.why === 'Leaving the company';
  return {
    ...base, kind: 'RETURN', items: sel.map((id) => ({ assetId: id, condition: d.cond?.[id] ?? 'GOOD' })),
    returnReason: leaving ? 'LEAVING' : 'NOT_NEEDED', lastWorkingDay: leaving ? d.lwd : undefined,
  };
}

/** How many: − and +, or type the number. */
function Count({ name, value, max, onChange }: { name: string; value: number; max: number; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const set = (n: number) => { setTyped(null); onChange(Math.min(max, n)); };
  // Empty or 0 is kept as 0, so the page can say it needs a number (see noQty). − leaves a 0 alone; only + or typing moves it (owner, 29 Dec 2026).
  return (
    <div className={c('eq')} onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label={`One less ${name}`} onClick={() => set(value < 1 ? 0 : Math.max(1, value - 1))}>−</button>
      <input inputMode="numeric" aria-label={`How many ${name}`} aria-invalid={value < 1} value={typed ?? String(value)} onBlur={() => setTyped(null)}
        onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 3); const n = Math.min(max, Number(t)); setTyped(t && String(n)); onChange(n); }} />
      <button type="button" aria-label={`One more ${name}`} onClick={() => set(value + 1)}>+</button>
    </div>
  );
}

/** "Other": one line per item, each with its own number. */
function OtherLines({ value, max, room, onChange }: { value: OtherLine[]; max: number; room: number; onChange: (next: OtherLine[]) => void }) {
  const set = (i: number, patch: Partial<OtherLine>) => onChange(value.map((o, k) => (k === i ? { ...o, ...patch } : o)));
  return (
    <div className={c('eothers')} role="group" aria-label="Other items">
      <div className={c('eoh')}><span>What else do you need?</span><span>How many</span></div>
      {value.map((o, i) => (
        <div key={i} className={c('eor')}>
          <input aria-label={`Other item ${i + 1}`} placeholder="e.g. HDMI cable" maxLength={OTHER_MAX} value={o.name} onChange={(e) => set(i, { name: e.target.value })} />
          <Count name={o.name.trim() || `other item ${i + 1}`} value={o.qty} max={max} onChange={(qty) => set(i, { qty })} />
          <button type="button" className={c('eox')} aria-label={`Remove other item ${i + 1}`} disabled={value.length === 1} onClick={() => onChange(value.filter((_, k) => k !== i))}>×</button>
        </div>
      ))}
      <button type="button" className={c('eoa')} disabled={value.length >= room} title={value.length >= room ? `At most ${MAX_LINES} items on one request` : undefined} onClick={() => onChange([...value, { name: '', qty: 1 }])}>+ Add another item</button>
    </div>
  );
}

/** A control that cannot work here; `note` says why (tooltip). */
function Locked({ children, className, note }: { children: ReactNode; className?: string; note: string }) {
  return <button type="button" className={c(className, 'off')} disabled title={note} aria-disabled="true">{children}</button>;
}

/** `?tab=waiting` (the manager's notification link) opens Waiting for you, `?tab=requests` My requests; anything else Raise a request. */
export function initialMyAssetsTab(): 'raise' | 'mgr' | 'reqs' {
  if (typeof window === 'undefined') return 'raise';
  const tab = new URLSearchParams(window.location.search).get('tab');
  return tab === 'waiting' ? 'mgr' : tab === 'requests' ? 'reqs' : 'raise';
}

/** The page itself. `top` (dev fixture only) adds the design's own top bar, for the pixel check. */
export function MyAssetsView({ data, onSend, onCancel, onCollected, onNotReceived, onPhotos, onOpenForm, onUploadSigned, onManagerDecide, top }: {
  data: MyAssetsData;
  onSend: (body: Record<string, unknown>) => Promise<{ ticketCode: string; requestId?: string; nextStep?: 'MANAGER' | 'HR' }>;
  /** As the manager: approve or not approve a request waiting for me (Waiting for you). Throws the server's message. */
  onManagerDecide?: (requestId: string, decision: 'APPROVED' | 'REJECTED', note: string) => Promise<unknown>;
  /** Upload photos to the new request (after it is created); returns one line per photo that failed. No picker without it. */
  onPhotos?: (requestId: string, files: File[]) => Promise<string[]>;
  /** Cancel one of my waiting requests (the stored row id) with a reason. */
  onCancel?: (rowId: string, reason: string) => Promise<unknown>;
  /** Office supplies: say I have received them, or that I have not. Throws the server's message. */
  onCollected?: (rowId: string) => Promise<unknown>;
  onNotReceived?: (rowId: string) => Promise<unknown>;
  /** Open the printable form HR sent for a request (Download form). */
  onOpenForm?: (formId: string) => void;
  /** Upload a signed copy of my own form (PDF or image, 10 MB). Throws the server's message. */
  onUploadSigned?: (formId: string, file: File) => Promise<unknown>;
  top?: boolean;
}) {
  const [tab, setTab] = useState<'raise' | 'mine' | 'reqs' | 'mgr'>(initialMyAssetsTab);
  const [mgrNotes, setMgrNotes] = useState<Record<string, string>>({});
  const [mgrBusy, setMgrBusy] = useState('');
  const pendingForMe = data.pendingForMe ?? [];
  const managerDecide = async (p: ManagerPending, decision: 'APPROVED' | 'REJECTED') => {
    if (!onManagerDecide) return;
    setMgrBusy(p.id);
    try {
      await onManagerDecide(p.id, decision, (mgrNotes[p.id] ?? '').trim());
      setToast(decision === 'APPROVED' ? `${p.code} approved. It is with HR now.` : `${p.code} not approved`);
    } catch (e) {
      fail(httpMessage(e) || (e instanceof Error && e.message) || 'Could not save your decision. Try again.');
    } finally {
      setMgrBusy('');
    }
  };
  const [cancelling, setCancelling] = useState<{ rowId: string; reason: string; busy: boolean; err: string } | null>(null);
  const [kind, setKind] = useState<Kind | ''>('');
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [qty, setQty] = useState<Record<string, number>>({});
  const [d, setD] = useState<Draft>({});
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  // A message about something that failed shows in a red box.
  const [failText, setFailText] = useState('');
  const fail = (text: string) => { setFailText(text); setToast(text); };
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoErrs, setPhotoErrs] = useState<string[]>([]);
  const [photoNotice, setPhotoNotice] = useState<{ code: string; lines: string[] } | null>(null);
  const [uploading, setUploading] = useState('');
  const uploadSigned = async (formId: string, file?: File) => {
    if (!file || !onUploadSigned) return;
    setUploading(formId);
    try {
      await onUploadSigned(formId, file);
      setToast('Signed form uploaded');
    } catch (e) {
      fail(httpMessage(e) || (e instanceof Error && e.message) || 'The signed form could not be uploaded. Try again.');
    } finally {
      setUploading('');
    }
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const { me, items, types, handler, requests } = data;
  const colleagues = data.colleagues ?? [];
  const held = items.filter((i) => i.assetId && !i.inRepair && !i.missing && (kind === 'lost' || !i.onForm));
  const picked = Object.keys(sel).filter((k) => sel[k]);
  const reset = () => { setKind(''); setSel({}); setQty({}); setD({}); setStep(0); setErr(''); setPhotos([]); setPhotoErrs([]); };
  const byName = kind === 'new' || kind === 'supply';
  const maxQty = kind === 'supply' ? MAX_SUPPLY_QTY : MAX_QTY;
  const wantsOther = byName && !!sel[OTHER_ITEM];
  const others = wantsOther ? namedOthers(d) : [];
  // The same thing twice (typed twice, or also ticked): one line with its number instead.
  const twice = others.find((o, i) => others.findIndex((x) => x.name.toUpperCase() === o.name.toUpperCase()) !== i || picked.some((t) => t !== OTHER_ITEM && t.toUpperCase() === o.name.toUpperCase()))?.name ?? null;
  // An item whose number is 0 or empty: Next waits for a real number.
  const noTile = byName ? picked.find((t) => t !== OTHER_ITEM && qty[t] === 0) : undefined;
  const noQty = noTile ? typeName(noTile) : others.find((o) => o.qty < 1)?.name ?? null;
  const needsDate = kind === 'new' || kind === 'replace';
  const damageOk = !d.dmg || !!d.dmgWhat?.trim();
  const detailsOk = !noQty && damageOk && (!needsDate || !!d.by) && (!wantsOther || (others.length > 0 && !twice)) && (kind === 'supply' || (kind === 'repair' ? (d.prob ?? []).length > 0 : !!whyOf(d)))
    && (!d.back || d.back >= (d.by || todayKey()))
    && (!d.by || d.by >= todayKey())
    && (d.why !== 'Leaving the company' || kind !== 'return' || !!d.lwd)
    && (kind !== 'transfer' || !!d.to)
    && (kind !== 'lost' || (!!d.when && d.when <= todayKey()));
  const valid = step === 0 ? !!kind : step === 1 ? picked.length > 0 && !noTile : step === 2 ? detailsOk : true;
  // A disabled Next says what is missing (owner rule, 8 Dec 2026).
  const nextWhy = step === 0 ? 'Pick what you need first'
    : noQty && picked.length ? 'Enter a number more than 0 first'
    : step === 1 ? (byName ? 'Pick at least one item first' : 'Pick at least one of your items first')
    : wantsOther && !others.length ? 'Say what item you need first'
    : !damageOk ? 'Say what is damaged first'
    : kind === 'repair' && !(d.prob ?? []).length ? 'Pick what is wrong first'
    : 'Fill in the required details first: reason, dates and, if asked, the colleague';
  const times = (n: number, name: string) => `${n > 1 ? `${n} × ` : ''}${name}`;
  const label = (k: string) => (byName ? (k === OTHER_ITEM ? others.map((o) => times(o.qty, o.name)).join(', ') : times(qty[k] ?? 1, typeName(k))) : (() => { const i = items.find((x) => x.assetId === k); return i ? `${typeName(i.type)} ${i.tag}` : k; })());
  const colleagueLabel = (p: Colleague) => `${p.name}${p.department ? ` · ${p.department}` : ''}`;

  const [collecting, setCollecting] = useState('');
  const answerReceipt = async (rowId: string, save: ((rowId: string) => Promise<unknown>) | undefined, done: string) => {
    if (!save || collecting) return;
    setCollecting(rowId);
    try { await save(rowId); setToast(done); }
    catch (e) { fail(httpMessage(e) ?? 'Could not save that. Try again.'); }
    finally { setCollecting(''); }
  };
  const confirmCancel = async () => {
    if (!cancelling || !onCancel || !cancelling.reason.trim()) return;
    setCancelling({ ...cancelling, busy: true, err: '' });
    try {
      await onCancel(cancelling.rowId, cancelling.reason.trim());
      setCancelling(null);
      setToast('Request cancelled');
    } catch (e) {
      setCancelling({ ...cancelling, busy: false, err: httpMessage(e) ?? 'Could not cancel the request. Try again.' });
    }
  };

  /** Adds picked photos that pass the same checks as the server; one line for each that does not. */
  const pickPhotos = (files: File[]) => {
    const next = [...photos];
    const problems: string[] = [];
    for (const file of files) {
      const problem = photoProblem(file) ?? (next.length >= PHOTO_MAX_COUNT ? `At most ${PHOTO_MAX_COUNT} photos per request.` : null);
      if (problem) problems.push(`${file.name}: ${problem}`);
      else next.push(file);
    }
    setPhotos(next);
    setPhotoErrs(problems);
  };

  const send = async () => {
    if (!SENDS.includes(kind)) return;
    setBusy(true);
    setErr('');
    setPhotoNotice(null);
    try {
      const out = await onSend(ticketBody(kind as SendKind, picked, qty, d));
      // The ticket exists now; photos go one by one, and a failed one is reported, never undoing the ticket.
      const failed = photos.length && onPhotos && out.requestId
        ? await onPhotos(out.requestId, photos).catch(() => photos.map((p) => `${p.name}: Could not upload this photo. Try again from the ticket.`))
        : [];
      if (failed.length) setPhotoNotice({ code: out.ticketCode, lines: failed });
      reset();
      setTab('reqs');
      setToast(`Request ${out.ticketCode} sent to ${out.nextStep === 'MANAGER' ? 'your manager' : 'HR'}`);
    } catch (e) {
      setErr(httpMessage(e) ?? 'Could not send the request. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const quick = (k: 'replace' | 'return' | 'repair', id: string) => { reset(); setTab('raise'); setKind(k); setSel({ [id]: true }); setStep(2); };
  const formsToSign = data.formsToSign ?? [];
  const pending = requests.filter((q) => q.state === 'p').length + formsToSign.length;
  const meLine = [me.designation, me.department, me.employeeCode].filter(Boolean).join(' · ') || '—';

  const raise = () => {
    const st = ['What do you need?', 'Which items?', 'Details', 'Check and send'];
    let body: ReactNode;
    if (step === 0) {
      body = (
        <>
          <div className={c('ekinds')}>
            {EK.map(([k, n, dsc, p]) => (
              <button key={k} type="button" className={c('ek', kind === k && 'on')} onClick={() => { setKind(k); setSel({}); setQty({}); setD({}); }}><i>{ico(p())}</i><b>{n}</b><span>{dsc}</span></button>
            ))}
          </div>
        </>
      );
    } else if (step === 1) {
      if (byName) {
        const groups: Array<[string, string[]]> = kind === 'supply' ? [...SUPPLIES, ['Anything else', [OTHER_ITEM]]] : [['', [...types, OTHER_ITEM]]];
        body = (
          <>
            <p className={c('ehint')}>Tap everything you need. Use + for more than one.</p>
            {groups.map(([group, list]) => (
            <div key={group}>
            {group && <h3 className={c('egh')}>{group}</h3>}
            <div className={c('etypes')}>
              {list.map((t) => {
                const on = !!sel[t];
                const name = t === OTHER_ITEM ? OTHER_LABEL : typeName(t);
                const Supply = kind === 'supply' ? SUPPLY_ICO[t] : undefined;
                return (
                  <div key={t} role="button" tabIndex={0} aria-pressed={on} className={c('etyp', on && 'on')} onClick={() => { const n = { ...sel, [t]: !on }; if (on) { const q = { ...qty }; delete q[t]; setQty(q); } if (t === OTHER_ITEM && !on && !d.others?.length) setD({ ...d, others: [{ name: '', qty: 1 }] }); setSel(n); }}>
                    <i>{Supply ? <Supply aria-hidden="true" /> : tIco(name)}</i><b>{name}</b>
                    {!on ? <small>Tap to add</small> : t === OTHER_ITEM ? <small>Name it in the next step</small>
                      : <Count name={name} value={qty[t] ?? 1} max={maxQty} onChange={(n) => setQty({ ...qty, [t]: n })} />}
                  </div>
                );
              })}
            </div>
            </div>
            ))}
          </>
        );
      } else {
        body = held.length ? (
          <>
            <p className={c('ehint')}>{ONE_ITEM.includes(kind) ? 'Choose the item this is about (one at a time).' : 'Tick the items this is about.'}</p>
            <div className={c('egrid')}>
              {held.map((a) => (
                <div key={a.assetId} role="checkbox" tabIndex={0} aria-checked={!!sel[a.assetId!]} className={c('eitem', 'pick', sel[a.assetId!] && 'on')} onClick={() => setSel(ONE_ITEM.includes(kind) ? (sel[a.assetId!] ? {} : { [a.assetId!]: true }) : { ...sel, [a.assetId!]: !sel[a.assetId!] })}>
                  <span className={c('ck')}>{sel[a.assetId!] ? '✓' : ''}</span><i>{tIco(typeName(a.type))}</i>
                  <div className={c('eb')}><b>{typeName(a.type)}</b><span>{a.brandModel}</span><small>{a.tag}{a.spec ? ` · ${a.spec}` : ''}</small></div>
                </div>
              ))}
            </div>
          </>
        ) : <div className={c('eempty')}>You don’t hold any items, so there is nothing to choose here. Go back and pick “New item”.</div>;
      }
    } else if (step === 2) {
      const R = kind && kind !== 'repair' && kind !== 'supply' ? REASONS[kind] : [];
      const probs = d.prob ?? [];
      body = (
        <>
          {kind === 'repair' ? (
            <>
              <label className={c('el')}>What’s wrong?</label>
              <div className={c('echips')}>{PROBS.map((x) => <button key={x} type="button" aria-pressed={probs.includes(x)} className={c('ec', probs.includes(x) && 'on')} onClick={() => setD({ ...d, prob: probs.includes(x) ? probs.filter((p) => p !== x) : [...probs, x] })}>{x}</button>)}</div>
              <label className={c('el')}>Tell us more (optional)<textarea placeholder="e.g. The laptop shuts down when the charger is removed" maxLength={1000} value={d.txt ?? ''} onChange={(e) => setD({ ...d, txt: e.target.value })} /></label>
            </>
          ) : (
            <>
              {wantsOther && <OtherLines value={d.others ?? []} max={maxQty} room={MAX_LINES - picked.length + 1} onChange={(next) => setD({ ...d, others: next })} />}
              {kind !== 'supply' && <>
              <label className={c('el')}>Why?</label>
              <div className={c('echips')}>{[...R, OTHER_WHY].map((x) => <button key={x} type="button" className={c('ec', d.why === x && 'on')} onClick={() => setD({ ...d, why: x })}>{x}</button>)}</div>
              {d.why === OTHER_WHY && <label className={c('el')}>Your reason<input required maxLength={WHY_MAX} value={d.whyOther ?? ''} onChange={(e) => setD({ ...d, whyOther: e.target.value })} /></label>}
              </>}
              <label className={c('el')}>Anything else (optional)<textarea placeholder="Add a note for HR" maxLength={1000} value={d.txt ?? ''} onChange={(e) => setD({ ...d, txt: e.target.value })} /></label>
            </>
          )}
          {kind === 'supply' && (
            <>
              <div className={c('el')} role="group" aria-label="Is this to replace something damaged?">Is this to replace something damaged?
                <div className={c('eseg')}>
                  <button type="button" aria-pressed={!d.dmg} className={c(!d.dmg && 'on')} onClick={() => { setD({ ...d, dmg: false }); setPhotos([]); setPhotoErrs([]); }}>No</button>
                  <button type="button" aria-pressed={!!d.dmg} className={c(d.dmg && 'on')} onClick={() => setD({ ...d, dmg: true })}>Yes</button>
                </div>
              </div>
              {d.dmg && <label className={c('el')}>What is damaged?<input placeholder="e.g. One chair leg is broken" maxLength={300} value={d.dmgWhat ?? ''} onChange={(e) => setD({ ...d, dmgWhat: e.target.value })} /></label>}
            </>
          )}
          {onPhotos && (kind !== 'supply' || d.dmg) && (
            <>
              <label className={c('el')}>{kind === 'supply' ? 'Photo of the damage (optional)' : 'Photo (optional)'}<input type="file" accept={PHOTO_TYPES.join(',')} multiple onChange={(e) => { pickPhotos(Array.from(e.target.files ?? [])); e.target.value = ''; }} /></label>
              <p className={c('ehint')}>JPEG, PNG or WebP, up to {PHOTO_MAX_COUNT} photos, 5 MB each. Only you and HR can see them.</p>
              {photos.length > 0 && (
                <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0' }}>
                  {photos.map((p, k) => (
                    <li key={`${p.name}-${k}`} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                      <span>{p.name}</span><small>{photoSize(p.size)}</small>
                      <button type="button" className={c('eb2')} aria-label={`Remove ${p.name}`} onClick={() => setPhotos(photos.filter((_, i) => i !== k))}>Remove</button>
                    </li>
                  ))}
                </ul>
              )}
              {photoErrs.map((line) => <p key={line} className={c('enote', 'ewarn')}>{line}</p>)}
            </>
          )}
          {kind === 'return' && (
            <>
              {picked.length > 0 && <div className={c('econd')}>
              <span className={c('econdh')}>Condition of each item</span>
              {picked.map((id) => (
                <div key={id} role="group" aria-label={`Condition of ${label(id)}`} className={c('econdr')}>
                  <span>{label(id)}</span>
                  <div className={c('eseg')}>
                    {(['GOOD', 'DAMAGED'] as const).map((v) => <button key={v} type="button" aria-pressed={(d.cond?.[id] ?? 'GOOD') === v} className={c((d.cond?.[id] ?? 'GOOD') === v && 'on')} onClick={() => setD({ ...d, cond: { ...d.cond, [id]: v } })}>{v === 'GOOD' ? 'Good' : 'Damaged'}</button>)}
                  </div>
                </div>
              ))}
              </div>}
              {d.why === 'Leaving the company' && <div className={c('e2')}><label className={c('el')}>Last working day<input type="date" value={d.lwd ?? ''} onChange={(e) => setD({ ...d, lwd: e.target.value })} /></label></div>}
            </>
          )}
          {kind === 'transfer' && (
            <div className={c('el')}>Give to
              <SearchableSelect aria-label="Give to" searchPlaceholder="Type a name…" value={d.to ?? ''} onChange={(e) => setD({ ...d, to: e.target.value || undefined })}>
                <option value="">Choose a colleague</option>
                {colleagues.map((p) => <option key={p.id} value={p.id}>{colleagueLabel(p)}</option>)}
              </SearchableSelect>
            </div>
          )}
          {kind === 'lost' && (
            <div className={c('e2')}>
              <label className={c('el')}>When did you last see it?<input type="date" max={todayKey()} value={d.when ?? ''} onChange={(e) => setD({ ...d, when: e.target.value || undefined })} /></label>
              <label className={c('el')}>Where?<input aria-label="Where?" maxLength={500} placeholder="e.g. Client office" value={d.where ?? ''} onChange={(e) => setD({ ...d, where: e.target.value })} /></label>
            </div>
          )}
          {(kind === 'new' || kind === 'replace' || kind === 'supply') && (
            <>
              <div className={c('e2')}>
                <label className={c('el')}>Needed by{kind === 'supply' && ' (optional)'}<input type="date" aria-label="Needed by" required={needsDate} min={todayKey()} value={d.by ?? ''} onChange={(e) => setD({ ...d, by: e.target.value || undefined })} /></label>
                <div className={c('el')} role="group" aria-label="How urgent?">How urgent?
                  <div className={c('eseg')}>
                    <button type="button" className={c(d.urg !== 'Urgent' && 'on')} onClick={() => setD({ ...d, urg: 'Normal' })}>Normal</button>
                    <button type="button" className={c(d.urg === 'Urgent' && 'on')} onClick={() => setD({ ...d, urg: 'Urgent' })}>Urgent</button>
                  </div>
                </div>
                {kind === 'supply' && <label className={c('el')}>Only for a short time? Give back by (optional)<input type="date" aria-label="Give back by" min={d.by || todayKey()} value={d.back ?? ''} onChange={(e) => setD({ ...d, back: e.target.value || undefined })} /></label>}
              </div>
            </>
          )}
        </>
      );
    } else {
      const kindName = EK.find((x) => x[0] === kind)?.[1] ?? '';
      body = (
        <>
          <div className={c('erev')}>
            <div className={c('ers')}>
              <div><small>Request</small><b>{kindName}</b></div>
              <div><small>Items</small><b>{picked.map(label).join(', ')}</b></div>
              {kind === 'repair'
                ? <div><small>Problem</small><b>{(d.prob ?? []).join(', ') || '—'}</b></div>
                : kind !== 'supply' && <div><small>Reason</small><b>{whyOf(d) || '—'}</b></div>}
              {kind === 'transfer' && <div><small>Give to</small><b>{(() => { const p = colleagues.find((x) => x.id === d.to); return p ? colleagueLabel(p) : '—'; })()}</b></div>}
              {kind === 'lost' && <div><small>Last seen</small><b>{`${fd(d.when) ?? '—'}${d.where?.trim() ? ` · ${d.where.trim()}` : ''}`}</b></div>}
              {kind === 'supply' && d.dmg && <div><small>Damaged</small><b>{d.dmgWhat?.trim()}</b></div>}
              {kind === 'supply' && d.back && <div><small>Give back by</small><b>{fd(d.back)}</b></div>}
              {(needsDate || kind === 'supply') && <div><small>When</small><b>{`${d.urg === 'Urgent' ? 'Urgent' : 'Normal'}${d.by ? ` · by ${fd(d.by)}` : ''}`}</b></div>}
              {photos.length > 0 && <div><small>Photos</small><b>{photos.length === 1 ? '1 photo' : `${photos.length} photos`}</b></div>}
              {d.txt?.trim() && <div className={c('w')}><small>Note</small><b style={{ fontWeight: 500 }}>{d.txt.trim()}</b></div>}
              <div className={c('w')}><small>Goes to</small><b>{`HR${handler ? ` (${handler})` : ''}`}</b></div>
            </div>
            {kind !== 'supply' && <div className={c('esig')}>
              <label className={c('el')}>Your signature</label>
              <div className={c('eseg')}><Locked className="on" note={SIGN_NOTE}>Draw</Locked><Locked note={SIGN_NOTE}>Upload</Locked><Locked note={SIGN_NOTE}>Sign on paper later</Locked></div>
              <div><canvas width={520} height={140} className={c('off')} aria-label="Signature (not available on the request)" /><div className={c('ecv')}><span>{SIGN_NOTE}</span></div></div>
            </div>}
          </div>
          <p className={c('ehint')}>HR gets this in HR approvals and decides it there; you see each step under My requests.</p>
        </>
      );
    }
    const navNote = step === 1 && noTile ? `Enter a number more than 0 for ${typeName(noTile)}, or tap it to remove it.` : step === 2 && noQty ? `Enter a number more than 0 for ${noQty}.` : step === 2 && d.by && d.by < todayKey() ? '“Needed by” cannot be in the past.' : step === 2 && twice ? `“${twice}” is there twice. Use its number instead.` : step === 2 && !damageOk ? 'Say what is damaged.' : step === 2 && d.back && d.back < (d.by || todayKey()) ? '“Give back by” cannot be before you get it.' : step === 2 && kind !== 'repair' && d.why === OTHER_WHY && !whyOf(d) ? 'Type your reason.' : step === 2 && needsDate && d.why && !d.by ? 'Choose the date you need it by.' : '';
    return (
      <section className={c('ecard')}>
        <div className={c('esteps')}>{st.map((x, k) => <div key={x} className={c('es', k === step && 'on', k < step && 'done')}><i>{k < step ? '✓' : k + 1}</i><span>{x}</span></div>)}</div>
        <div>{body}</div>
        {err && <p role="alert" className={c('enote', 'ewarn')} style={{ fontWeight: 600 }}>{err}</p>}
        <div className={c('enav')}>
          {navNote && <span role="status" className={c('enote', 'ewarn')} style={{ margin: '0 auto 0 0', alignSelf: 'center' }}>{navNote}</span>}
          {step > 0 && <button type="button" className={c('eb2')} onClick={() => setStep(step - 1)}>Back</button>}
          <button type="button" className={c('eb1')} disabled={!valid || busy} title={!valid ? nextWhy : undefined} onClick={() => (step === 3 ? send() : setStep(step + 1))}>{step === 3 ? (busy ? 'Sending…' : 'Send request') : 'Next'}</button>
        </div>
      </section>
    );
  };

  return (
    <div className={c('emp')}>
      {top && (
        <header className={c('etop')}>
          <div className={c('ebr')}><i><svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2"><path d="M5 20V10M12 20V4M19 20v-7" /></svg></i><b>Apex OS</b><span>Request to HR</span></div>
        </header>
      )}
      <div className={c('emain')}>
        <section className={c('ehero')}>
          <div className={c('eid')}><b>{me.name}</b><span>{meLine}</span><span>Manager: {me.manager || '—'}</span></div>
          <nav className={c('etabs')} aria-label="Request to HR">
            <button type="button" className={c(tab === 'raise' && 'on')} aria-pressed={tab === 'raise'} onClick={() => setTab('raise')}>Raise a request</button>
            <button type="button" className={c(tab === 'mine' && 'on')} aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>What I have</button>
            <button type="button" className={c(tab === 'reqs' && 'on')} aria-pressed={tab === 'reqs'} onClick={() => setTab('reqs')}>My requests <span className={c('enum')}>{pending || ''}</span></button>
            {(pendingForMe.length > 0 || tab === 'mgr') && (
              <button type="button" className={c(tab === 'mgr' && 'on')} aria-pressed={tab === 'mgr'} onClick={() => setTab('mgr')}>Waiting for you <span className={c('enum')}>{pendingForMe.length}</span></button>
            )}
          </nav>
        </section>

        {tab === 'raise' && raise()}

        {tab === 'mgr' && pendingForMe.length === 0 && (
          <section className={c('ecard')} aria-label="Waiting for you">
            <div className={c('eh')}><h2>Waiting for you</h2></div>
            <div className={c('eempty')}>Nothing is waiting for your decision.</div>
          </section>
        )}

        {tab === 'mgr' && pendingForMe.length > 0 && (
          <section className={c('ecard')} aria-label="Waiting for you">
            <div className={c('eh')}><h2>Waiting for you</h2><span>As their manager, you decide first; HR decides after you approve.</span></div>
            {pendingForMe.map((p) => (
              <div key={p.id} className={c('ereq')}>
                <div className={c('erh')}>
                  <div>
                    <b>{p.requester ?? 'Not recorded'}</b> · {p.kindLabel}{p.department ? ` · ${p.department}` : ''}
                    <small>{p.code} · {fd(p.createdAt) ?? '—'}{p.neededBy ? ` · needed by ${fd(p.neededBy)}` : ''}</small>
                  </div>
                </div>
                <div className={c('erm')}>
                  {p.items.join('; ') || '—'}
                  {p.transferToName ? <><br />{`To ${p.transferToName}`}</> : null}
                  {p.reason ? <><br />{p.reason}</> : null}
                </div>
                <label className={c('el')}>Note (optional)
                  <textarea aria-label={`Note for ${p.code}`} maxLength={1000} value={mgrNotes[p.id] ?? ''} onChange={(e) => setMgrNotes({ ...mgrNotes, [p.id]: e.target.value })} />
                </label>
                <div className={c('era')}>
                  <button type="button" className={c('eb1')} disabled={!onManagerDecide || mgrBusy === p.id} aria-label={`Approve ${p.code}`} onClick={() => void managerDecide(p, 'APPROVED')}>Approve</button>
                  <button type="button" className={c('eno')} disabled={!onManagerDecide || mgrBusy === p.id} aria-label={`Not approve ${p.code}`} onClick={() => void managerDecide(p, 'REJECTED')}>Not approve</button>
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === 'mine' && (
          <section className={c('ecard')}>
            <div className={c('eh')}><h2>What I have</h2><span>{items.length} item{items.length === 1 ? '' : 's'} with you today</span></div>
            {items.length ? (
              <div className={c('egrid')}>
                {items.map((a) => (
                  <div key={a.tag} className={c('eitem', a.inRepair && 'rp')}>
                    <i>{tIco(typeName(a.type))}</i>
                    <div className={c('eb')}>
                      <b>{typeName(a.type)}</b><span>{a.brandModel}</span><small>{a.tag}{a.spec ? ` · ${a.spec}` : ''}</small>
                      <small>With you since {a.since ?? '—'}{a.inRepair ? <> · <b>in repair</b></> : null}{a.missing ? <> · <b>missing</b></> : null}</small>
                    </div>
                    <div className={c('ea')}>
                      {([['repair', 'Report problem'], ['replace', 'Replace'], ['return', 'Return']] as const).map(([k, text]) => (a.assetId && !a.inRepair && !a.missing && !a.onForm
                        ? <button key={k} type="button" onClick={() => quick(k, a.assetId!)}>{text}</button>
                        : <Locked key={k} note={a.missing ? MISSING_NOTE : a.inRepair ? IN_REPAIR_NOTE : a.onForm ? onFormNote(a.onForm) : NOT_REGISTERED_NOTE}>{text}</Locked>))}
                    </div>
                  </div>
                ))}
              </div>
            ) : <div className={c('eempty')}>Nothing with you yet. Use “Raise a request” to ask for what you need.</div>}
          </section>
        )}

        {tab === 'reqs' && formsToSign.length > 0 && (
          <section className={c('ecard')} aria-label="Forms to sign">
            <div className={c('eh')}><h2>Forms to sign</h2></div>
            {formsToSign.map((f) => (
              <div key={f.id} className={c('ereq')}>
                <div className={c('erh')}>
                  <div>
                    <b>{f.title}</b>{f.items ? ` · ${f.items}` : ''}
                    <small>{f.code}{f.sentAt ? ` · sent ${f.sentAt}` : ''}{f.sentBy ? ` by ${f.sentBy}` : ''}</small>
                  </div>
                </div>
                <div className={c('era')}><a className={c('eup', 'efill')} href={`/asset-forms/${encodeURIComponent(f.id)}`} onClick={() => rememberAssetFormOrigin(f.id)} aria-label={`Fill in form ${f.code}`}>Fill in form</a></div>
              </div>
            ))}
          </section>
        )}

        {tab === 'reqs' && (
          <section className={c('ecard')}>
            <div className={c('eh')}><h2>My requests</h2><span>{requests.length} request{requests.length === 1 ? '' : 's'}</span></div>
            {requests.length ? (
              <>
                {requests.map((q) => {
                  const rej = q.state === 'r';
                  const cancelled = q.state === 'c';
                  const stopped = rej || cancelled;
                  const steps = trackerSteps(q);
                  const reached = steps.filter((x) => x.state === 'on');
                  const open = cancelling && cancelling.rowId === q.rowId ? cancelling : null;
                  return (
                    <div key={q.id} className={c('ereq')}>
                      <div className={c('erh')}>
                        <div>
                          <b>{q.kind}</b> · {q.items.join(', ')}
                          {q.to ? <small>{`to ${q.to}`}</small> : null}
                          <small>{q.id} · {q.daysAgo ? `${q.daysAgo} day${q.daysAgo === 1 ? '' : 's'} ago` : 'today'}{q.urgent ? <> · <b style={{ color: 'var(--alert)' }}>Urgent</b></> : null}</small>
                        </div>
                        <span className={c('est', stopped ? 'r' : (q.state === 'y' || q.state === 'd') && 'd')}>{rej ? 'Not approved' : cancelled ? 'Cancelled' : q.manager?.state === 'waiting' ? 'Waiting for manager' : q.handedOver ? 'Handed over' : reached[reached.length - 1]?.label ?? 'Submitted'}</span>
                      </div>
                      <div className={c('etl')}>
                        {steps.map((x) => <div key={x.label} className={c(x.state)}><i /><span>{x.label}</span></div>)}
                      </div>
                      {(q.reason || q.detail || q.neededBy || q.manager) && (
                        <div className={c('erm')}>
                          {q.reason}
                          {q.detail ? <>{q.reason ? <br /> : null}{q.detail}</> : null}
                          {q.neededBy ? <>{q.reason || q.detail ? <br /> : null}{`Needed by ${q.neededBy}`}</> : null}
                          {q.manager ? <>{q.reason || q.detail || q.neededBy ? <br /> : null}<span>{managerLine(q.manager)}</span></> : null}
                          {rej && q.hrNote ? <><br /><b>HR:</b> {q.hrNote}</> : null}
                        </div>
                      )}
                      {open && (
                        <div className={c('erm')} role="group" aria-label={`Cancel ${q.id}`}>
                          <label className={c('el')}>Why are you cancelling?
                            <textarea aria-label="Why are you cancelling?" maxLength={500} value={open.reason} onChange={(e) => setCancelling({ ...open, reason: e.target.value, err: '' })} />
                          </label>
                          {open.err && <p role="alert" className={c('enote', 'ewarn')} style={{ fontWeight: 600 }}>{open.err}</p>}
                          <div className={c('era')}>
                            <button type="button" className={c('eb2')} onClick={() => setCancelling(null)} disabled={open.busy}>Keep it</button>
                            <button type="button" className={c('ecx')} disabled={open.busy || !open.reason.trim()} onClick={() => void confirmCancel()}>{open.busy ? 'Cancelling…' : 'Cancel request'}</button>
                          </div>
                        </div>
                      )}
                      <div className={c('era')}>
                        {q.formId && onOpenForm
                          ? <button type="button" onClick={() => onOpenForm(q.formId!)}>Download form</button>
                          : q.kind !== 'Office supplies' && <button type="button" className={c('off')} disabled title={NO_FORM_NOTE} aria-disabled="true">Download form</button>}
                        {q.formId && onUploadSigned && !q.signed && !stopped && (
                          <label className={c('eup')} aria-busy={uploading === q.formId}>
                            {uploading === q.formId ? 'Uploading…' : 'Upload signed form'}
                            <input type="file" accept={SIGNED_COPY_ACCEPT} hidden disabled={uploading === q.formId} onChange={(e) => { void uploadSigned(q.formId!, e.target.files?.[0]); e.target.value = ''; }} />
                          </label>
                        )}
                        {q.signed === 'copy' && <span className={c('eok')}>Signed form uploaded</span>}
                        {q.signed === 'online' && <span className={c('eok')}>Signed in Apex</span>}
                        {q.damageAt && <a className={c('eup')} href={q.damageAt}>Report damage</a>}
                        {q.canCollect && onCollected && q.rowId && (
                          <button type="button" className={c('ecol')} disabled={collecting === q.rowId} aria-label={`I have received ${q.id}`} onClick={() => { void answerReceipt(q.rowId!, onCollected, 'Marked as received'); }}>{collecting === q.rowId ? 'Saving…' : 'I have received it'}</button>
                        )}
                        {q.canCollect && q.handedOver && onNotReceived && q.rowId && (
                          <button type="button" disabled={collecting === q.rowId} aria-label={`Not received ${q.id}`} onClick={() => { void answerReceipt(q.rowId!, onNotReceived, 'HR has been told'); }}>Not received</button>
                        )}
                        {q.state === 'p' && q.canCancel && onCancel && q.rowId && !open && (
                          <button type="button" className={c('ecx')} aria-label={`Cancel ${q.id}`} onClick={() => setCancelling({ rowId: q.rowId!, reason: '', busy: false, err: '' })}>Cancel</button>
                        )}
                      </div>
                    </div>
                  );
                })}
                <p className={c('enote')}>Download form and Upload signed form appear once HR sends the form for a request. You can cancel a request until HR decides it.</p>
              </>
            ) : <div className={c('eempty')}>No requests yet.</div>}
          </section>
        )}

      </div>
      {photoNotice && (
        <div role="alert" className={c('eToast', 'on', 'ebad')} style={{ bottom: 72, pointerEvents: 'auto', maxWidth: 520 }}>
          Request {photoNotice.code} was sent, but some photos were not added. You can add them from the ticket.
          {photoNotice.lines.map((line) => <div key={line}>{line}</div>)}
          <button type="button" className={c('eb2')} onClick={() => setPhotoNotice(null)}>Dismiss</button>
        </div>
      )}
      <div className={c('eToast', !!toast && 'on', !!toast && toast === failText && 'ebad')} role="status">{toast}</div>
    </div>
  );
}

/* ── live data ── */
const fd = (v?: string | null) => (v ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(v)) : null);
const KIND_LABEL: Record<string, string> = {
  ASSET_REQUEST: 'New', ASSET_REPLACEMENT: 'Replacement', ASSET_RETURN: 'Return', ASSET_REPAIR: 'Repair or damage', REPAIR: 'Repair or damage', GIVE_TO_COLLEAGUE: 'Give to a colleague', LOST_OR_STOLEN: 'Lost or stolen', OFFICE_SUPPLY: 'Office supplies',
};

/** Maps the stored request rows to what the page shows. `colleagues` names who a transfer goes to. Exported for the tests. */
export function toMyReqs(rows: MyRequestRow[], now = Date.now(), colleagues: Colleague[] = [], forms: AssetForm[] = []): MyReq[] {
  return rows.map((q) => {
    // The newest form HR sent for this request that is still live (forms come newest first).
    const form = forms.find((f) => f.assetRequestId === q.id && f.status !== 'CANCELLED') ?? null;
    const list = Array.isArray(q.requestedItems) ? (q.requestedItems as Array<{ assetType?: string; quantity?: number; assetCode?: string; given?: boolean }>) : [];
    const items = list.length
      ? list.map((i) => (i.assetType ? `${(i.quantity ?? 1) > 1 ? `${i.quantity} × ` : ''}${typeName(i.assetType)}` : i.assetCode ?? 'Item'))
      : [q.requestedAssetType ? typeName(q.requestedAssetType) : 'Item'];
    const st = q.status.toUpperCase();
    const cancelled = st === 'CANCELLED' || !!q.cancelledAt;
    // A new item or a replacement also needs its signed form: the server completes it then, not at handover.
    // Office supplies wait for me to confirm I have them.
    const waitsAfter = ['ASSET_REQUEST', 'ASSET_REPLACEMENT', 'OFFICE_SUPPLY'].includes(q.requestType);
    const done = ['FULFILLED', 'CLOSED', 'COMPLETED', 'DONE'].includes(st) || (!!q.handedOverAt && !waitsAfter);
    const approved = ['APPROVED', 'ACCEPTED', 'PARTIAL', 'PARTIALLY_ACCEPTED'].includes(st);
    // Give to a colleague that HR closed after approving: the item stayed here.
    const notGiven = q.requestType === 'GIVE_TO_COLLEAGUE' && list.length > 0 && list.every((i) => i.given === false);
    const state: MyReq['state'] = cancelled ? 'c' : st === 'REJECTED' || notGiven ? 'r' : done ? 'd' : approved && q.readyAt ? 'y' : approved ? 'a' : 'p';
    const transfer = q.requestType === 'GIVE_TO_COLLEAGUE';
    const detail = cancelled && q.cancelReason
      ? `${q.cancelledById && q.employeeId && q.cancelledById !== q.employeeId ? 'HR' : 'You'} cancelled: ${q.cancelReason}`
      : q.lostOn ? `Last seen ${fd(q.lostOn)}${q.lostPlace ? ` · ${q.lostPlace}` : ''}` : null;
    return {
      id: q.requestCode, rowId: q.id, kind: KIND_LABEL[q.requestType] ?? typeName(q.requestType), items,
      daysAgo: Math.max(0, Math.floor((now - new Date(q.createdAt).getTime()) / 86_400_000)),
      urgent: ['URGENT', 'HIGH'].includes((q.priority ?? '').toUpperCase()), state, reason: q.requestType === 'OFFICE_SUPPLY' && q.reason === KIND_LABEL.OFFICE_SUPPLY ? '' : q.reason, hrNote: q.adminRemark,
      // Only asset tickets raised here, still waiting for HR (the server checks again).
      canCancel: state === 'p' && !!q.ticketId && !q.decision && q.managerDecision !== 'REJECTED',
      ...(state === 'y' && q.handedOverAt && { handedOver: true }),
      canCollect: state === 'y' && !!q.ticketId && q.requestType === 'OFFICE_SUPPLY',
      ...(state === 'd' && q.ticketId && q.requestType === 'OFFICE_SUPPLY' && { damageAt: `/tickets/${q.ticketId}` }),
      to: transfer && q.transferToUserId ? colleagues.find((p) => p.id === q.transferToUserId)?.name ?? 'Not recorded' : null,
      detail,
      formId: form?.id ?? null,
      signed: !form?.signedAt ? null : form.signatureMethod === 'UPLOADED_COPY' ? 'copy' : 'online',
      neededBy: fd(q.requiredByDate),
      // Only what a manager really decided: HR alone approves now, so nothing waits for one.
      manager: MANAGER_TYPES.includes(q.requestType) && q.managerId && q.managerDecision
        ? {
          state: q.managerDecision === 'APPROVED' ? 'approved' : 'rejected',
          name: q.managerName?.trim() || null, at: fd(q.managerDecidedAt), note: q.managerNote?.trim() || null,
        }
        : null,
    };
  });
}

/** Forms HR sent me that still need my signature and that no request of mine shows (HR can send one without a request). */
export function toFormsToSign(forms: AssetForm[], requests: MyReq[]): FormToSign[] {
  const shown = new Set(requests.map((q) => q.formId).filter(Boolean));
  return forms.filter((f) => isAwaitingEmployee(f.status) && !shown.has(f.id)).map((f) => ({
    id: f.id, code: f.formCode, title: formTitle(f.purpose, f.scope), items: liveItems(f).map(itemLabel).join(', '), sentAt: fd(f.sentAt), sentBy: f.sentByName || null,
  }));
}

export function MyAssets() {
  const client = useQueryClient();
  const { user, hasHydrated } = useAuthStore();
  const u = (user ?? {}) as { id?: string; name?: string; designation?: string | null; employeeId?: string | null; reportingManager?: string | null; department?: { name?: string } | null };
  const me = u.id ?? '';
  const base = { retry: false, staleTime: 30_000, meta: { persist: false } } as const;
  const alloc = useQuery({ ...base, queryKey: ['my-assets', 'items', me], queryFn: () => myAssetsApi.allocations(me), enabled: hasHydrated && !!me });
  const reqs = useQuery({ ...base, queryKey: ['my-assets', 'requests'], queryFn: myAssetsApi.requests, enabled: hasHydrated });
  const opts = useQuery({ ...base, queryKey: ['my-assets', 'options'], queryFn: myAssetsApi.options, enabled: hasHydrated });
  // Who an item can be given to; the page still works without it (the list is just empty).
  const mates = useQuery({ ...base, staleTime: 300_000, queryKey: ['my-assets', 'colleagues'], queryFn: myAssetsApi.colleagues, enabled: hasHydrated });
  // The forms HR sent me (Download form / Upload signed form); the page still works without them.
  const myForms = useQuery({ ...base, queryKey: ['my-assets', 'forms'], queryFn: myAssetsApi.forms, enabled: hasHydrated });
  // Requests waiting for my decision as someone's manager; the page still works without them.
  const forMe = useQuery({ ...base, queryKey: ['my-assets', 'manager-pending'], queryFn: myAssetsApi.managerPending, enabled: hasHydrated });

  if (alloc.isLoading || reqs.isLoading || opts.isLoading || !hasHydrated) return <div className={c('emp')}><div className={c('emain')}><p className={c('ehint')}>Loading…</p></div></div>;
  if (alloc.isError || reqs.isError) return <div className={c('emp')}><div className={c('emain')}><div role="alert" className={c('eempty', 'ewarn')}>This page could not load. Try again later.</div></div></div>;

  const requests = toMyReqs(reqs.data ?? [], Date.now(), mates.data ?? [], myForms.data ?? []);
  const data: MyAssetsData = {
    me: { name: u.name ?? '—', designation: u.designation ?? null, department: u.department?.name ?? null, employeeCode: u.employeeId ?? null, manager: u.reportingManager ?? null },
    items: (alloc.data ?? []).map((a) => ({
      assetId: a.asset?.id ?? null, tag: a.asset?.assetCode ?? '—', type: a.asset?.assetType?.name ?? 'Item', brandModel: a.asset?.brandModel ?? '—',
      spec: a.asset?.specification ?? null, since: fd(a.fromDate), inRepair: a.asset?.status === 'IN_REPAIR', missing: !!a.asset?.missingSince,
      onForm: opts.data?.held.find((h) => h.id === a.asset?.id)?.onForm ?? null,
    })),
    types: opts.data?.types ?? [],
    handler: opts.data?.handlerName ?? null,
    requests,
    formsToSign: toFormsToSign(myForms.data ?? [], requests),
    colleagues: mates.data ?? [],
    pendingForMe: forMe.data ?? [],
  };
  return (
    <MyAssetsView
      data={data}
      onSend={async (body) => {
        const out = await myAssetsApi.raise(body);
        await client.invalidateQueries({ queryKey: ['my-assets'] });
        return out;
      }}
      onPhotos={async (requestId, files) => {
        const failed = await uploadPhotos(requestId, files);
        await client.invalidateQueries({ queryKey: ['my-assets'] });
        return failed;
      }}
      onCancel={async (rowId, reason) => {
        await myAssetsApi.cancel(rowId, reason);
        await client.invalidateQueries({ queryKey: ['my-assets'] });
      }}
      onCollected={async (rowId) => {
        await myAssetsApi.collected(rowId);
        await client.invalidateQueries({ queryKey: ['my-assets'] });
      }}
      onNotReceived={async (rowId) => {
        await myAssetsApi.notReceived(rowId);
        await client.invalidateQueries({ queryKey: ['my-assets'] });
      }}
      onOpenForm={(formId) => { window.open(`/asset-forms/${encodeURIComponent(formId)}?print=1`, '_blank', 'noopener'); }}
      onUploadSigned={async (formId, file) => {
        await uploadSignedCopy(formId, file);
        await client.invalidateQueries({ queryKey: ['my-assets'] });
      }}
      onManagerDecide={async (requestId, decision, note) => {
        await myAssetsApi.managerDecide(requestId, decision, note || undefined);
        await client.invalidateQueries({ queryKey: ['my-assets'] });
      }}
    />
  );
}
