'use client';

import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import { BackButton, Select } from '@apex/shared-ui';
import toast from 'react-hot-toast';
import { AlertCircle, Check, ChevronLeft, ChevronRight, Printer, Send, X } from 'lucide-react';
import { EMPTY_FILTERS, assetsApi } from '@/components/hr-management/assets/assets-api';
import { AssetFormDialog } from '@/components/hr-management/assets/assets-dialogs';
import { AS_ROOT } from '@/components/hr-management/assets/assets-ui';
import hrStyles from '@/components/hr-management/hr-management.module.css';
import type { AssetForm, AssetFormPurpose, AssetFormScope } from './asset-form-shared';
import { useCompanyInfo } from './asset-form-print';
import { AssetFormSheet, DEFAULT_COMPANY, SheetPreview, SheetPrintArea, ownershipText, titleCase as title, type SheetData } from './asset-form-sheet';

/**
 * New asset forms (Guru's forms builder, built for real, 19 Dec 2026). Left: 1 what are we
 * doing (issue or return), 2 who (filter and tap people), 3 who needs what (one row per
 * person, one column per item type). Right: one A4 form per person on the company
 * letterhead. Print prints them; Send sends each person their form in Apex and by email.
 * Issue forms can be filled from spare stock: those assets are held for the person.
 */

/** Opened from one person (an asset ticket, a register row): the person is fixed. */
export type SendFormPreset = {
  recipientId: string; recipientName: string; purposes: AssetFormPurpose[]; scope: AssetFormScope; assetRequestId?: string;
  /** From an asset ticket: the item types still to issue and how many of each (ticked when the page opens). */
  /** `custom`: an "Other" item, in the words the person used on the ticket. */
  needs?: Array<{ key: string; count: number; custom?: string }>;
  /** The exact assets the person asked to return, repair or swap (ticked on the return form). */
  returns?: Array<{ id: string; code: string }>;
};
/** Opened with people already chosen (joiners who need kit, people with returns due). */
export type SendFormPrefill = { purposes: AssetFormPurpose[]; people: Array<{ id: string; name: string }>; note?: string };

type Person = { id: string; name: string; employeeCode: string | null; hasEmail: boolean; designation: string | null; departmentId: string | null; departmentName: string | null; role: string | null; joiningDate: string | null; manager: string | null };
type Stock = { id: string; assetCode: string; typeKey: string; brandModel: string; serialNumber: string | null; ownership: string; entityName: string | null };
type Held = Stock & { holderId: string };
type BuilderData = { people: Person[]; stock: Stock[]; held: Held[] };
/** An item that is none of the asset types: HR types what it is, how many (as typed) and each piece's serial number. */
type CustomItem = { id: number; name: string; serials: string[]; count: string };
type Line = { type: string; asset: Stock | null; key?: string; custom?: CustomItem; /** Which piece of the custom item this row is, from 0. */ piece?: number; /** None spare: listed for HR, left off the form. */ short?: boolean };
type Draft = { person: Person; lines: Line[] };

const ACTIONS: Array<[AssetFormPurpose, string]> = [['ASSIGN', 'Issue'], ['HANDOVER', 'Return']];
const STATUSES = ['Current', 'Joining soon', 'All'] as const;
/** Same words as ACKNOWLEDGEMENT in the backend's asset-forms.service.ts, which records them when the form is signed. */
const ACK: Record<AssetFormPurpose, (name: string) => string> = {
  ASSIGN: (name) => `I, ${name}, acknowledge that I have received the asset(s) listed above in good condition. I agree to use them responsibly for company work and to return them on resignation, termination or when asked.`,
  HANDOVER: (name) => `I, ${name}, confirm that I have handed back the asset(s) listed above. HR / IT will check them and fill in the return details below.`,
};
let customSeq = 0;
const newCustom = (name = '', count = 1): CustomItem => ({ id: ++customSeq, name, serials: [], count: String(count) });
const serialOf = (line: Line) => line.custom?.serials[line.piece ?? 0]?.trim() || null;
/** The most items one form can hold (MAX_ITEMS in the backend's asset-forms.service.ts). */
const MAX_FORM_ITEMS = 25;
/** How many of a custom item, or null when what is typed is not a usable number. */
const howMany = (item: CustomItem) => { const n = Number(item.count); return Number.isInteger(n) && n >= 1 && n <= MAX_FORM_ITEMS ? n : null; };
const today = () => new Date().toISOString().slice(0, 10);
const dayText = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const statusOf = (person: Person) => (person.joiningDate && person.joiningDate > today() ? 'Joining soon' : 'Current');

function Chip({ on, label, count, onClick }: { on: boolean; label: string; count?: number; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold text-[var(--text-primary)] ${on ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)] hover:border-[var(--accent)]'}`}>
      {label}{count !== undefined && <b className="text-[var(--accent-text)]">{count}</b>}
    </button>
  );
}

function Step({ n, heading, extra, children }: { n: number; heading: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(0,11,43,0.04),0_8px_24px_rgba(0,11,43,0.05)]">
      <div className="flex min-h-[48px] flex-wrap items-center gap-3 border-b border-[var(--border-primary)] px-4 py-2">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-[var(--accent)] text-[12px] font-bold text-white">{n}</span>
        <h3 className="m-0 text-[14px] font-bold text-[var(--text-primary)]">{heading}</h3>
        {extra}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

/** One person's draft as the company form shows it. */
function draftSheet({ person, lines }: Draft, index: number, total: number, { purpose, company, preparedBy, date }: { purpose: AssetFormPurpose; company: string; preparedBy: string; date: string }): SheetData {
  const joins = person.joiningDate && person.joiningDate > today() ? person.joiningDate : null;
  return {
    purpose, number: `Form ${index + 1} of ${total}`, company, date: dayText(date), preparedBy,
    name: person.name, employeeCode: person.employeeCode ?? (joins ? 'Given on joining' : null), department: person.departmentName, designation: person.designation, manager: person.manager,
    joiningDate: joins ? dayText(joins) : null,
    rows: lines.map((line) => ({ ...line, serial: serialOf(line) })).map(({ type, asset, custom, serial }) => custom ? {
      type: custom.name.trim() || 'Custom', assetCode: null, brandModel: custom.name.trim() || null, serialNumber: serial,
      ownership: ownershipText('OWNED', null), condition: purpose === 'ASSIGN' ? 'Good' : null,
    } : ({
      type, assetCode: asset?.assetCode ?? null, brandModel: asset?.brandModel ?? null, serialNumber: asset?.serialNumber ?? null,
      ownership: ownershipText(asset?.ownership, asset?.entityName), condition: purpose === 'ASSIGN' && asset ? 'Good' : null,
    })),
    acknowledgement: ACK[purpose](person.name), admin: { name: purpose === 'ASSIGN' ? preparedBy : null },
  };
}

/** Where the builder page lives, and how a button hands it a person or a list of people. */
export const NEW_ASSET_FORMS_PATH = '/analytics/hr/assets/forms/new';
const HANDOFF_KEY = 'apex:new-asset-forms';
export type NewAssetFormsHandoff = { preset?: SendFormPreset; prefill?: SendFormPrefill; back?: { href: string; label: string } };

/** Opens the New asset forms page. People go through session storage, never the address bar. */
export function openNewAssetForms(router: { push: (href: string) => void }, handoff: Omit<NewAssetFormsHandoff, 'back'> & { backLabel?: string } = {}) {
  const { backLabel, ...rest } = handoff;
  const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ ...rest, back: { href: here, label: backLabel ?? 'Assets' } }));
  router.push(NEW_ASSET_FORMS_PATH);
}

/** What the page was opened with (read once, on the page). */
export function readNewAssetFormsHandoff(): NewAssetFormsHandoff {
  try { return JSON.parse(window.sessionStorage.getItem(HANDOFF_KEY) ?? '{}') ?? {}; } catch { return {}; }
}
export function clearNewAssetFormsHandoff() { window.sessionStorage.removeItem(HANDOFF_KEY); }

export function NewAssetFormsBuilder({ back, onSent, preset, prefill }: { back: { href: string; label: string }; onSent: (form: AssetForm, count: number) => void; preset?: SendFormPreset; prefill?: SendFormPrefill }) {
  const allowed = preset?.purposes ?? prefill?.purposes ?? ACTIONS.map(([p]) => p);
  const [purpose, setPurpose] = useState<AssetFormPurpose>(allowed[0] ?? 'ASSIGN');
  const [chosen, setChosen] = useState<string[]>(() => (preset ? [preset.recipientId] : prefill?.people.map((p) => p.id) ?? []));
  const [ticks, setTicks] = useState<Record<string, Record<string, boolean>>>({});
  // Return forms tick exact assets. Until HR changes them, a ticket's person has the ones asked for on the ticket.
  const [returnPicks, setReturnPicks] = useState<Record<string, string[]>>({});
  // Custom items per person. Until HR changes them, a ticket's person has the "Other" items approved on the ticket.
  const [customs, setCustoms] = useState<Record<string, CustomItem[]>>({});
  const [asked] = useState(() => (preset?.needs ?? []).filter((n) => n.custom).map((n) => ({ key: n.key, count: n.count, item: newCustom(n.custom, n.count) })));
  // HR's own pick of the exact asset on a line ("person|type|n" → asset id); other lines take spare stock in order.
  const [chosenIds, setChosenIds] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('Current');
  const [role, setRole] = useState('All');
  const [dept, setDept] = useState('All');
  const [search, setSearch] = useState('');
  const [fill, setFill] = useState(true);
  const [current, setCurrent] = useState(0);
  /** The item type HR is adding a new asset for, because none is spare. */
  const [addingType, setAddingType] = useState<string | null>(null);
  const [error, setError] = useState('');
  const user = useAuthStore((state: any) => state.user);
  const company = useCompanyInfo();
  const companyName = company.data?.companyName?.trim() || DEFAULT_COMPANY;
  const preparedBy = user?.name?.trim() || 'HR';
  const date = today();

  const data = useQuery({ queryKey: ['asset-forms-builder'], queryFn: () => r<BuilderData>(api.get('/asset-forms/builder')), staleTime: 0 });
  // The types and their IDs, for the Add asset pop-up; read only when it opens.
  const typeList = useQuery({ queryKey: ['asset-forms-builder-types'], queryFn: async () => (await assetsApi.register(EMPTY_FILTERS, 'asset', false)).types, enabled: addingType !== null, retry: false, staleTime: 0, meta: { persist: false } });
  const addingTypeId = (typeList.data ?? []).filter((t) => t.label.trim().toUpperCase() === addingType).sort((a, b) => Number(!!b.codePrefix) - Number(!!a.codePrefix))[0]?.id;
  // People handed in (a ticket's person, joiners, leavers with returns) are kept even when the list leaves them out.
  const people = useMemo(() => {
    const list = data.data?.people ?? [];
    const known = new Set(list.map((p) => p.id));
    const handed = [...(preset ? [{ id: preset.recipientId, name: preset.recipientName }] : []), ...(prefill?.people ?? [])];
    const extra = handed.filter((p) => !known.has(p.id)).map((p): Person => ({ id: p.id, name: p.name, employeeCode: null, hasEmail: true, designation: null, departmentId: null, departmentName: null, role: null, joiningDate: null, manager: null }));
    return [...list, ...extra];
  }, [data.data, preset, prefill]);
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const locked = Boolean(preset);

  // Item types: every type in spare stock or held by someone, plus what the ticket asks for (it may be none of them), by name.
  const types = useMemo(() => [...new Set([...[...(data.data?.stock ?? []), ...(data.data?.held ?? [])].map((a) => a.typeKey), ...(preset?.needs ?? []).filter((n) => !n.custom).map((n) => n.key)])].sort(), [data.data, preset]);
  const spare = useMemo(() => {
    const map = new Map<string, Stock[]>();
    for (const asset of data.data?.stock ?? []) map.set(asset.typeKey, [...(map.get(asset.typeKey) ?? []), asset]);
    return map;
  }, [data.data]);
  /** What the ticket asks for that stock cannot give: one line per item, with its number. Empty for anyone else. */
  const askedOf = (personId: string): CustomItem[] => {
    if (!preset || personId !== preset.recipientId || purpose !== 'ASSIGN' || !data.data) return [];
    return asked.flatMap(({ key, count, item }) => {
      const left = count - (spare.get(key)?.length ?? 0);
      return left > 0 ? [{ ...item, count: String(left) }] : [];
    });
  };
  const customOf = (personId: string): CustomItem[] => customs[personId] ?? askedOf(personId);
  /** Ticking Custom brings back what the ticket asks for; a blank line only when it asks for nothing. */
  const startCustom = (personId: string) => { const back = askedOf(personId); return back.length ? back : [newCustom()]; };
  const heldBy = useMemo(() => {
    const map = new Map<string, Held[]>();
    for (const asset of data.data?.held ?? []) map.set(asset.holderId, [...(map.get(asset.holderId) ?? []), asset]);
    return map;
  }, [data.data]);
  const held = (personId: string, type: string) => (heldBy.get(personId) ?? []).filter((a) => a.typeKey === type);
  /** Assets asked back on the ticket, for its person. */
  const askedBack = (personId: string) => (preset && personId === preset.recipientId ? preset.returns ?? [] : []).map((a) => a.id);
  const backOf = (personId: string) => returnPicks[personId] ?? askedBack(personId);
  /** Ticking a type brings back what the ticket asks for of it, or everything of it they hold. */
  const setBackType = (personId: string, type: string, on: boolean) => {
    const mine = held(personId, type).map((a) => a.id);
    const asks = mine.filter((id) => askedBack(personId).includes(id));
    setReturnPicks((c) => ({ ...c, [personId]: [...(c[personId] ?? askedBack(personId)).filter((id) => !mine.includes(id)), ...(on ? (asks.length ? asks : mine) : [])] }));
  };
  const toggleBack = (personId: string, assetId: string) => setReturnPicks((c) => {
    const now = c[personId] ?? askedBack(personId);
    return { ...c, [personId]: now.includes(assetId) ? now.filter((id) => id !== assetId) : [...now, assetId] };
  });
  /** Ticked by HR, or asked for on the ticket and not unticked. An "Other" item ticks a column only when stock has it. */
  const ticked = (personId: string, type: string) => purpose === 'HANDOVER' ? held(personId, type).some((a) => backOf(personId).includes(a.id)) : ticks[personId]?.[type]
    ?? Boolean(preset && personId === preset.recipientId && purpose === 'ASSIGN' && preset.needs?.some((n) => n.key === type && (!n.custom || spare.get(type)?.length)));
  const setCustomOf = (personId: string, items: CustomItem[]) => { setError(''); setCustoms((c) => ({ ...c, [personId]: items })); };
  const clearTicks = () => {
    setTicks(preset ? { [preset.recipientId]: Object.fromEntries((preset.needs ?? []).map((n) => [n.key, false])) } : {});
    setCustoms(preset ? { [preset.recipientId]: [] } : {});
    setReturnPicks(preset ? { [preset.recipientId]: [] } : {});
  };
  const can = (personId: string, type: string) => purpose === 'ASSIGN' || held(personId, type).length > 0;

  // Who: chip filters and search, as the design draws them.
  const roles = useMemo(() => ['All', ...[...new Set(people.map((p) => p.role).filter((v): v is string => Boolean(v)))].sort()], [people]);
  const depts = useMemo(() => ['All', ...[...new Set(people.map((p) => p.departmentName ?? 'No department'))].sort()], [people]);
  const matches = (p: Person, f: { st?: string; ro?: string; de?: string }) => {
    const st = f.st ?? status, ro = f.ro ?? role, de = f.de ?? dept;
    return (st === 'All' || statusOf(p) === st) && (ro === 'All' || p.role === ro) && (de === 'All' || (p.departmentName ?? 'No department') === de);
  };
  const q = search.trim().toLowerCase();
  const shown = people.filter((p) => matches(p, {}) && (!q || `${p.name} ${p.designation ?? ''} ${p.employeeCode ?? ''} ${p.departmentName ?? ''}`.toLowerCase().includes(q)));
  const allShown = shown.length > 0 && shown.every((p) => chosen.includes(p.id));
  const selected = chosen.map((id) => byId.get(id)).filter((p): p is Person => Boolean(p));

  // A ticket can ask for two of a type; everyone else gets one of each ticked type.
  const countOf = (personId: string, type: string) => {
    const need = preset && personId === preset.recipientId ? preset.needs?.find((n) => n.key === type) : undefined;
    // An "Other" item takes only what stock has; the rest stays a custom item.
    return need?.custom ? Math.max(1, Math.min(need.count, spare.get(type)?.length ?? 0)) : need?.count ?? 1;
  };
  const toggleTick = (personId: string, type: string) => purpose === 'HANDOVER' ? setBackType(personId, type, !ticked(personId, type)) : setTicks((t) => ({ ...t, [personId]: { ...t[personId], [type]: !ticked(personId, type) } }));
  const toggleColumn = (type: string) => {
    const ids = selected.filter((p) => can(p.id, type)).map((p) => p.id);
    const all = ids.every((id) => ticked(id, type));
    if (purpose === 'HANDOVER') { ids.forEach((id) => setBackType(id, type, !all)); return; }
    setTicks((t) => Object.fromEntries([...Object.entries(t), ...ids.map((id) => [id, { ...t[id], [type]: !all }])]));
  };
  const tickEverythingHeld = () => setReturnPicks(Object.fromEntries(selected.map((p) => [p.id, (heldBy.get(p.id) ?? []).map((a) => a.id)])));
  /** Asked back on the ticket, but no longer recorded with the person. */
  const goneBack = purpose === 'HANDOVER' && data.data && preset ? (preset.returns ?? []).filter((a) => !(heldBy.get(preset.recipientId) ?? []).some((h) => h.id === a.id)) : [];

  // The forms: one per person with at least one ticked line; issue lines take spare stock in order.
  const { drafts, planned, short } = useMemo(() => {
    const pool = new Map([...spare.entries()].map(([type, list]) => [type, [...list]]));
    const shortBy: Record<string, number> = {};
    const slots = selected.flatMap((person) => types.filter((type) => ticked(person.id, type) && can(person.id, type))
      .flatMap((type) => Array.from({ length: purpose === 'ASSIGN' ? countOf(person.id, type) : 1 }, (_, n) => ({ person, type, key: `${person.id}|${type}|${n}` }))));
    // HR's own picks first, so the filling from stock never hands the same asset to someone else.
    const picked = new Map<string, Stock>();
    if (purpose === 'ASSIGN' && fill) {
      for (const slot of slots) {
        const list = pool.get(slot.type) ?? [];
        const at = list.findIndex((a) => a.id === chosenIds[slot.key]);
        if (at >= 0) picked.set(slot.key, list.splice(at, 1)[0]);
      }
    }
    const list: Draft[] = selected.map((person) => {
      const lines: Line[] = [];
      for (const slot of slots.filter((s) => s.person.id === person.id)) {
        if (purpose === 'HANDOVER') held(person.id, slot.type).filter((asset) => backOf(person.id).includes(asset.id)).forEach((asset) => lines.push({ type: slot.type, asset }));
        else {
          // Counted against stock with or without filling the IDs: nothing spare means nothing to issue.
          const free = picked.get(slot.key) ?? pool.get(slot.type)?.shift() ?? null;
          const asset = fill ? free : null;
          if (!free) shortBy[slot.type] = (shortBy[slot.type] ?? 0) + 1;
          lines.push({ type: slot.type, asset, key: slot.key, ...(!free && { short: true }) });
        }
      }
      // Each piece is its own row on the form: it gets its own asset ID.
      customOf(person.id).forEach((custom) => { for (let n = 0; n < (howMany(custom) ?? 1); n += 1) lines.push({ type: 'CUSTOM', asset: null, key: `custom-${custom.id}-${n}`, custom, piece: n }); });
      return { person, lines };
    }).filter((d) => d.lines.length);
    // The forms go out without what is not spare (owner, 29 Dec 2026); a person left with nothing gets no form.
    return { drafts: list.map((d) => ({ ...d, lines: d.lines.filter((l) => !l.short) })).filter((d) => d.lines.length), planned: list, short: shortBy };
  }, [selected, ticks, returnPicks, types, purpose, fill, spare, heldBy, chosenIds, customs]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = Math.min(current, Math.max(0, drafts.length - 1));
  const items = drafts.reduce((n, d) => n + d.lines.length, 0);
  /** Everything ticked for them has none spare. */
  const nothingLeft = new Set(planned.filter((d) => d.lines.every((l) => l.short)).map((d) => d.person.id));
  const recipients = selected.filter((p) => !nothingLeft.has(p.id));
  const noEmail = recipients.filter((p) => !p.hasEmail);

  const withCustom = drafts.filter((d) => d.lines.some((l) => l.custom));
  /** What HR still has to fix before custom items can go out, or null. */
  const customProblem = () => {
    for (const d of withCustom) {
      if (d.lines.some((l) => l.custom && !l.custom.name.trim())) return `Type the asset type of the custom item for ${d.person.name}.`;
      const wrong = d.lines.find((l) => l.custom && howMany(l.custom) === null)?.custom;
      if (wrong) return `Type how many ${wrong.name.trim()} for ${d.person.name}, from 1 to ${MAX_FORM_ITEMS}.`;
      // The employee only confirms a form HR filled in, so nothing on it may be left without an asset.
      const open = purpose === 'ASSIGN' ? d.lines.find((l) => !l.custom && !l.asset) : undefined;
      if (open) return `Pick an asset ID for ${d.person.name}'s ${title(open.type)}, or untick it. A form with a custom item must be filled in completely.`;
    }
    return null;
  };
  const customBody = (d: Draft) => d.lines.flatMap((l) => (l.custom ? [{ name: l.custom.name.trim(), ...(serialOf(l) && { serialNumber: serialOf(l) }) }] : []));

  /** Return form: the assets HR ticked, so the employee finds them filled in. */
  const returnIds = (d: Draft) => (purpose === 'HANDOVER' ? d.lines.flatMap((l) => (l.asset ? [l.asset.id] : [])) : []);
  const returning = drafts.filter((d) => returnIds(d).length);

  const send = useMutation({
    mutationFn: async () => {
      const problem = customProblem();
      if (problem) throw new Error(problem);
      // Only a ticket's form goes out on its own; one person without a ticket is a batch of one.
      if (preset?.assetRequestId) {
        const assetIds = drafts[0]?.lines.map((l) => l.asset?.id).filter((v): v is string => Boolean(v)) ?? [];
        const form = await r<AssetForm>(api.post('/asset-forms', { purpose, scope: (drafts[0]?.lines.length ?? 0) > 1 ? 'MULTIPLE' : 'SINGLE', recipientId: preset.recipientId, assetRequestId: preset.assetRequestId, ...(assetIds.length && purpose === 'ASSIGN' && { assetIds }), ...(returning.length && { returns: returnIds(returning[0]) }), ...(withCustom.length && { custom: customBody(withCustom[0]) }), ...(Object.keys(short).length && { later: Object.keys(short) }) }));
        return { forms: [form] };
      }
      const picks = purpose === 'ASSIGN' && fill ? Object.fromEntries(drafts.map((d) => [d.person.id, d.lines.map((l) => l.asset?.id).filter((v): v is string => Boolean(v))]).filter(([, ids]) => ids.length)) : undefined;
      return r<{ batchId: string; forms: AssetForm[] }>(api.post('/asset-forms', { purpose, scope: 'MULTIPLE', recipientIds: recipients.map((p) => p.id), ...(picks && Object.keys(picks).length && { picks }), ...(returning.length && { returns: Object.fromEntries(returning.map((d) => [d.person.id, returnIds(d)])) }), ...(withCustom.length && { custom: Object.fromEntries(withCustom.map((d) => [d.person.id, customBody(d)])) }) }));
    },
    onSuccess: (result) => {
      const notEmailed = result.forms.filter((f) => !f.emailSentAt).length;
      toast.success(`${result.forms.length} form${result.forms.length === 1 ? '' : 's'} sent.${notEmailed ? ` ${notEmailed} could not be emailed; they are in Apex notifications.` : ''}`);
      if (result.forms[0]) onSent(result.forms[0], result.forms.length);
    },
    onError: (failure: any) => { setError(failure?.response?.data?.message ?? failure?.message ?? 'The forms could not be sent. Try again.'); data.refetch(); },
  });

  const sheetProps = { purpose, company: companyName, preparedBy, date };
  const sendCount = recipients.length;
  const missing = Object.entries(short).map(([t, n]) => (spare.get(t)?.length ? `${title(t)} (${n} short)` : title(t)));
  const without = !missing.length ? '' : missing.length > 2 ? ` without ${missing.length} items`
    : ` without ${Object.entries(short).map(([t, n]) => (spare.get(t)?.length ? `${n} ${title(t)}` : title(t))).join(' and ')}`;
  const ready = sendCount > 0 && !noEmail.length && !send.isPending;

  return (
    <div className="space-y-4">
      {/* No banner on this page (owner, 19 Dec 2026): the way back and the two actions. */}
      <div className="flex flex-wrap items-center gap-3">
        <BackButton to={back.label} href={back.href} className="mr-auto" />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!drafts.length} onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-2 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] disabled:cursor-not-allowed disabled:opacity-50">
            <Printer size={16} strokeWidth={1.8} /> {drafts.length ? `Print ${drafts.length} form${drafts.length > 1 ? 's' : ''}` : 'Print forms'}
          </button>
          <button type="button" disabled={!ready} onClick={() => { setError(''); send.mutate(); }}
            className="inline-flex h-8 items-center gap-2 rounded-[12px] bg-[var(--accent)] px-3 text-[14px] font-semibold text-white hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50">
            <Send size={16} strokeWidth={1.8} /> {send.isPending ? 'Sending…' : !sendCount ? 'Send forms' : without && sendCount === 1 ? `Send form${without}` : `Send ${sendCount} form${sendCount === 1 ? '' : 's'}${without}`}
          </button>
        </div>
      </div>
      {data.data && missing.length > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-[12px] border border-[var(--danger-text)] bg-[var(--surface-card)] px-4 py-3 text-[14px] font-semibold text-[var(--danger-text)]">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> None spare: {missing.join(', ')}.{!sendCount ? ' Add a new asset to send the form.' : preset?.assetRequestId ? ' The request stays open for it.' : ''}
        </p>
      )}
      {addingType !== null && typeList.isError && (
        <p role="alert" className="text-[14px] text-[var(--danger-text)]">The asset types could not load. <button type="button" className="font-semibold underline" onClick={() => typeList.refetch()}>Try again</button></p>
      )}
      {addingType !== null && typeList.data && !typeList.isFetching && createPortal(
        <div className={`${hrStyles.root} ${AS_ROOT}`}>
          <AssetFormDialog types={typeList.data} initialTypeId={addingTypeId} onClose={() => setAddingType(null)}
            onDone={(message) => { setAddingType(null); setFill(true); setError(''); toast.success(message); void data.refetch(); }} />
        </div>, document.body)}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)]">
          <div className="min-w-0 space-y-4">
            <Step n={1} heading="What are we doing" extra={
              <span className="ml-auto text-[12px] text-[var(--text-secondary)]">{dayText(date)} · Prepared by {preparedBy}</span>
            }>
              <div className="inline-flex gap-1" role="radiogroup" aria-label="Form">
                {ACTIONS.filter(([p]) => allowed.includes(p)).map(([p, label]) => (
                  <button key={p} type="button" role="radio" aria-checked={purpose === p} onClick={() => { if (p === purpose) return; setPurpose(p); setTicks({}); setCustoms({}); setReturnPicks({}); setCurrent(0); setError(''); }}
                    className={`h-8 rounded-[12px] border px-4 text-[14px] font-semibold ${purpose === p ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--accent)]'}`}>{label}</button>
                ))}
              </div>
            </Step>

            <Step n={2} heading="Who" extra={<span className="text-[12px] text-[var(--text-secondary)]">{selected.length ? <><b className="text-[var(--accent-text)]">{selected.length}</b> selected</> : null}</span>}>
              {locked ? (
                <p className="m-0 text-[14px] text-[var(--text-primary)]">To <b>{preset!.recipientName}</b></p>
              ) : data.isLoading ? (
                <div className="h-28 animate-pulse rounded-[12px] bg-[var(--bg-tertiary)]" />
              ) : (
                <div className="space-y-2">
                  {([['Status', STATUSES as readonly string[], status, (v: string) => setStatus(v as any), 'st'], ['Role', roles, role, setRole, 'ro'], ['Department', depts, dept, setDept, 'de']] as const).map(([label, values, value, set, key]) => (
                    <div key={label} className="flex flex-wrap items-center gap-1.5">
                      <span className="w-24 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">{label}</span>
                      {values.map((v) => <Chip key={v} on={value === v} label={v === 'All' || key !== 'ro' ? v : title(v)} count={v === 'All' ? undefined : people.filter((p) => matches(p, { [key]: v })).length} onClick={() => set(v)} />)}
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a name, role or ID" aria-label="Search people"
                      className="apex-input h-10 min-w-[180px] flex-1 rounded-[12px] px-3 text-[14px]" />
                    <button type="button" disabled={!shown.length} onClick={() => setChosen((c) => (allShown ? c.filter((id) => !shown.some((p) => p.id === id)) : [...new Set([...c, ...shown.map((p) => p.id)])]))}
                      className="h-10 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-4 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] disabled:opacity-50">{allShown ? `Unselect these ${shown.length}` : `Select all ${shown.length} shown`}</button>
                    {chosen.length > 0 && <button type="button" onClick={() => { setChosen([]); clearTicks(); }} className="h-10 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-4 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Clear selection</button>}
                  </div>
                  {prefill?.note && <p className="m-0 text-[12px] text-[var(--text-secondary)]">{prefill.note}</p>}
                  <div className="flex max-h-[176px] flex-wrap gap-2 overflow-y-auto p-0.5">
                    {shown.length ? shown.map((p) => {
                      const on = chosen.includes(p.id);
                      return (
                        <button key={p.id} type="button" aria-pressed={on} onClick={() => setChosen((c) => (on ? c.filter((id) => id !== p.id) : [...c, p.id]))}
                          className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[14px] font-medium text-[var(--text-primary)] ${on ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)] hover:border-[var(--accent)]'} ${statusOf(p) === 'Joining soon' ? 'border-dashed' : ''}`}>
                          {on && <Check size={16} strokeWidth={1.8} className="text-[var(--accent-text)]" />}{p.name}<small className="text-[12px] font-normal text-[var(--text-secondary)]">{statusOf(p) === 'Joining soon' ? `joins ${dayText(p.joiningDate!)}` : p.designation ?? ''}</small>
                        </button>
                      );
                    }) : <span className="text-[14px] text-[var(--text-secondary)]">No one matches</span>}
                  </div>
                </div>
              )}
            </Step>

            <Step n={3} heading="Who needs what" extra={selected.length ? <span className="text-[12px] text-[var(--text-secondary)]">{items} item{items === 1 ? '' : 's'} · {drafts.length} form{drafts.length === 1 ? '' : 's'}</span> : undefined}>
              {selected.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {purpose === 'HANDOVER' && <button type="button" onClick={tickEverythingHeld} className="h-8 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Tick everything they hold</button>}
                  <button type="button" onClick={clearTicks} className="h-8 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Clear ticks</button>
                </div>
              )}
              <div className="max-h-[360px] overflow-auto rounded-[14px] border border-[var(--border-primary)]">
                {!selected.length ? (
                  <p className="m-0 p-6 text-center text-[14px] text-[var(--text-secondary)]">No one picked yet</p>
                ) : (
                  <table className="w-full border-separate border-spacing-0 text-[12px]">
                    <thead>
                      <tr>
                        <th className="sticky left-0 top-0 z-[3] min-w-[190px] border-b border-r border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 py-2 text-left font-bold text-[var(--text-secondary)]">Person</th>
                        {types.map((type) => (
                          <th key={type} className="sticky top-0 z-[2] border-b border-r border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-0">
                            <button type="button" onClick={() => toggleColumn(type)} title="Tick or untick for everyone" className="w-full px-2 py-2 text-[12px] font-bold leading-tight text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">
                              {title(type)}{purpose === 'ASSIGN' && <small className="block font-medium text-[var(--text-secondary)]">{spare.get(type)?.length ?? 0} spare</small>}
                            </button>
                          </th>
                        ))}
                        <th className="sticky top-0 z-[2] border-b border-r border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-0">
                          <button type="button" title="Add a custom item for everyone" onClick={() => { setError(''); setCustoms((c) => ({ ...c, ...Object.fromEntries(selected.filter((p) => !customOf(p.id).length).map((p) => [p.id, startCustom(p.id)])) })); }}
                            className="w-full px-2 py-2 text-[12px] font-bold leading-tight text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Custom<small className="block font-medium text-[var(--text-secondary)]">anything else</small></button>
                        </th>
                        <th className="sticky top-0 z-[2] border-b border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-2 py-2 font-bold text-[var(--text-secondary)]">Items</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.map((p) => {
                        const draft = drafts.find((d) => d.person.id === p.id);
                        return (
                          <tr key={p.id}>
                            <td className="sticky left-0 z-[1] border-b border-r border-[var(--border-primary)] bg-[var(--surface-card)] px-3 py-1.5 text-left">
                              {!locked && <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setChosen((c) => c.filter((id) => id !== p.id))} className="float-right inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"><X size={14} strokeWidth={1.8} /></button>}
                              <b className="block text-[14px] font-semibold text-[var(--text-primary)]">{p.name}</b>
                              <small className="block text-[12px] text-[var(--text-secondary)]">{[p.designation, p.departmentName].filter(Boolean).join(' · ') || '—'}</small>
                              {!p.hasEmail && <small className="block text-[12px] text-[var(--danger-text)]">No email in Apex</small>}
                            </td>
                            {types.map((type) => {
                              const ok = can(p.id, type);
                              const on = ok && ticked(p.id, type);
                              const count = purpose === 'HANDOVER' ? held(p.id, type).length : 0;
                              return (
                                <td key={type} className="border-b border-r border-[var(--border-primary)] p-0">
                                  <button type="button" disabled={!ok} aria-pressed={on} aria-label={`${p.name} ${title(type)}`} onClick={() => toggleTick(p.id, type)}
                                    className={`grid h-11 w-full min-w-[58px] place-items-center ${ok ? 'hover:bg-[var(--accent-subtle)]' : 'cursor-not-allowed bg-[var(--bg-tertiary)]'} ${on ? 'bg-[var(--accent-subtle)]' : ''}`}>
                                    <span className={`grid h-5 w-5 place-items-center rounded-full border-[1.5px] text-white ${on ? 'border-[var(--accent)] bg-[var(--accent)]' : ok ? 'border-[var(--border-primary)]' : 'border-dashed border-[var(--border-primary)] opacity-40'}`}>{on && <Check size={12} strokeWidth={2.5} />}</span>
                                    {count > 0 && <span className="-mt-1 text-[12px] text-[var(--text-secondary)]">{on ? `${held(p.id, type).filter((a) => backOf(p.id).includes(a.id)).length} of ${count}` : `${count} held`}</span>}
                                  </button>
                                </td>
                              );
                            })}
                            <td className="border-b border-r border-[var(--border-primary)] p-0">
                              <button type="button" aria-pressed={customOf(p.id).length > 0} aria-label={`${p.name} Custom`} onClick={() => setCustomOf(p.id, customOf(p.id).length ? [] : startCustom(p.id))}
                                className={`grid h-11 w-full min-w-[58px] place-items-center hover:bg-[var(--accent-subtle)] ${customOf(p.id).length ? 'bg-[var(--accent-subtle)]' : ''}`}>
                                <span className={`grid h-5 w-5 place-items-center rounded-full border-[1.5px] text-white ${customOf(p.id).length ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--border-primary)]'}`}>{customOf(p.id).length > 0 && <Check size={12} strokeWidth={2.5} />}</span>
                              </button>
                            </td>
                            <td className="border-b border-[var(--border-primary)] text-center font-bold text-[var(--accent-text)]">{draft?.lines.length || ''}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    {purpose === 'ASSIGN' && (
                      <tfoot>
                        <tr>
                          <td className="sticky bottom-0 left-0 z-[2] bg-[var(--bg-tertiary)] px-3 py-1.5 text-[12px] font-bold text-[var(--text-secondary)]">Needed / spare</td>
                          {types.map((type) => {
                            const need = selected.reduce((n, p) => n + (ticked(p.id, type) ? countOf(p.id, type) : 0), 0);
                            const have = spare.get(type)?.length ?? 0;
                            return <td key={type} className={`sticky bottom-0 bg-[var(--bg-tertiary)] py-1.5 text-center text-[12px] font-semibold ${need > have ? 'text-[var(--danger-text)]' : 'text-[var(--text-secondary)]'}`}>{need ? `${need} / ${have}` : '—'}</td>;
                          })}
                          <td className="sticky bottom-0 bg-[var(--bg-tertiary)] py-1.5 text-center text-[12px] font-semibold text-[var(--text-secondary)]">{selected.reduce((n, p) => n + customOf(p.id).reduce((sum, c) => sum + (howMany(c) ?? 1), 0), 0) || '—'}</td>
                          <td className="sticky bottom-0 bg-[var(--bg-tertiary)]" />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}
              </div>

              {withCustom.length > 0 && (
                <div className="mt-3 rounded-[14px] border border-[var(--border-primary)]">
                  <div className="border-b border-[var(--border-primary)] px-3 py-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Custom items</div>
                  <ul className="m-0 list-none divide-y divide-[var(--border-primary)] p-0">
                    {withCustom.map(({ person }) => {
                      const mine = customOf(person.id);
                      const change = (id: number, patch: Partial<CustomItem>) => setCustomOf(person.id, mine.map((c) => (c.id === id ? { ...c, ...patch } : c)));
                      return (
                        <li key={person.id} className="space-y-2 px-3 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <b className="text-[14px] font-semibold text-[var(--text-primary)]">{person.name}</b>
                            <button type="button" onClick={() => setCustomOf(person.id, [...mine, newCustom()])} className="h-8 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Add another</button>
                          </div>
                          {mine.map((c, i) => (
                            <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_72px_32px] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_72px_32px]">
                              <label className="col-span-2 grid gap-1 sm:col-span-1 text-[12px] font-semibold text-[var(--text-primary)]"><span>Asset type <span className="text-[var(--danger-text)]">*</span></span>
                                <input value={c.name} maxLength={60} placeholder="e.g. HDMI cable" aria-label={`Asset type ${i + 1} for ${person.name}`} onChange={(e) => change(c.id, { name: e.target.value })} className="apex-input h-10 min-w-0 rounded-[12px] px-3 text-[14px] font-normal" /></label>
                              <div className="grid gap-1 text-[12px] font-semibold text-[var(--text-primary)]"><span>Serial number <span className="font-normal text-[var(--text-secondary)]">(optional)</span></span>
                                {Array.from({ length: howMany(c) ?? 1 }, (_, n) => (
                                  <input key={n} value={c.serials[n] ?? ''} maxLength={120} placeholder={(howMany(c) ?? 1) > 1 ? `${n + 1} of ${howMany(c)}` : undefined} aria-label={`Serial number ${i + 1}${(howMany(c) ?? 1) > 1 ? `, piece ${n + 1},` : ''} for ${person.name}`}
                                    onChange={(e) => change(c.id, { serials: Array.from({ length: Math.max(c.serials.length, n + 1) }, (_x, at) => (at === n ? e.target.value : c.serials[at] ?? '')) })} className="apex-input h-10 min-w-0 rounded-[12px] px-3 text-[14px] font-normal" />
                                ))}</div>
                              <label className="grid gap-1 text-[12px] font-semibold text-[var(--text-primary)]"><span>Number</span>
                                <input value={c.count} inputMode="numeric" maxLength={2} aria-label={`Number ${i + 1} for ${person.name}`} aria-invalid={howMany(c) === null} onChange={(e) => change(c.id, { count: e.target.value.replace(/\D/g, '') })} className="apex-input h-10 min-w-0 rounded-[12px] px-3 text-[14px] font-normal" /></label>
                              <button type="button" aria-label={`Remove custom item ${i + 1} for ${person.name}`} onClick={() => setCustomOf(person.id, mine.filter((x) => x.id !== c.id))} className="col-start-3 row-start-1 mt-6 grid h-8 w-8 place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] sm:col-start-4"><X size={16} strokeWidth={1.8} /></button>
                            </div>
                          ))}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {purpose === 'ASSIGN' && fill && planned.some((d) => d.lines.some((l) => !l.custom)) && (
                <div className="mt-3 rounded-[14px] border border-[var(--border-primary)]">
                  <div className="border-b border-[var(--border-primary)] px-3 py-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Asset IDs</div>
                  <ul className="m-0 list-none divide-y divide-[var(--border-primary)] p-0">
                    {planned.flatMap((d) => d.lines.filter((line) => !line.custom).map((line) => {
                      const used = new Set(drafts.flatMap((x) => x.lines).filter((l) => l !== line && l.asset).map((l) => l.asset!.id));
                      const options = (spare.get(line.type) ?? []).filter((a) => !used.has(a.id));
                      return (
                        <li key={line.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                          <span className="min-w-0 flex-1 text-[14px] text-[var(--text-primary)]"><b className="font-semibold">{d.person.name}</b> <span className="text-[var(--text-secondary)]">· {title(line.type)}</span></span>
                          {options.length ? (
                            <Select value={line.asset?.id ?? ''} aria-label={`Asset for ${d.person.name} ${title(line.type)}`} align="right" className="w-[260px] max-w-full"
                              triggerClassName="h-9 rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 text-[14px] text-[var(--text-primary)] hover:border-[var(--accent)]"
                              onChange={(e) => setChosenIds((c) => ({ ...c, [line.key!]: e.target.value }))}>
                              {options.map((a) => <option key={a.id} value={a.id}>{`${a.assetCode} · ${a.brandModel}${a.serialNumber ? ` · ${a.serialNumber}` : ''}`}</option>)}
                            </Select>
                          ) : (
                            <span className="inline-flex flex-wrap items-center gap-3">
                              <span className="text-[12px] font-semibold text-[var(--danger-text)]">None spare</span>
                              <button type="button" disabled={addingType !== null && typeList.isFetching} onClick={() => setAddingType(line.type)} aria-label={`Add new asset: ${title(line.type)}`}
                                className="inline-flex h-8 items-center rounded-[10px] bg-[var(--accent)] px-3 text-[12px] font-semibold text-white hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50">Add new asset</button>
                            </span>
                          )}
                        </li>
                      );
                    }))}
                  </ul>
                </div>
              )}

              {purpose === 'HANDOVER' && drafts.some((d) => d.lines.some((l) => l.asset)) && (
                <div className="mt-3 rounded-[14px] border border-[var(--border-primary)]">
                  <div className="border-b border-[var(--border-primary)] px-3 py-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Assets to return</div>
                  <ul className="m-0 list-none divide-y divide-[var(--border-primary)] p-0">
                    {selected.flatMap((p) => (heldBy.get(p.id) ?? []).filter((a) => ticked(p.id, a.typeKey)).map((a) => (
                      <li key={a.id}>
                        <label className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 hover:bg-[var(--accent-subtle)]">
                          <input type="checkbox" checked={backOf(p.id).includes(a.id)} onChange={() => toggleBack(p.id, a.id)} aria-label={`${a.assetCode} from ${p.name}`} className="h-4 w-4 shrink-0 accent-[var(--accent)]" />
                          <span className="min-w-0 flex-1 text-[14px] text-[var(--text-primary)]"><b className="font-semibold">{a.assetCode}</b> <span className="text-[var(--text-secondary)]">· {[title(a.typeKey), a.brandModel, a.serialNumber, !locked && p.name].filter(Boolean).join(' · ')}</span></span>
                          {askedBack(p.id).includes(a.id) && <span className="rounded-full bg-[var(--accent-subtle)] px-2 py-0.5 text-[12px] font-semibold text-[var(--accent-text)]">On the request</span>}
                        </label>
                      </li>
                    )))}
                  </ul>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-3">
                {goneBack.length > 0 && <span className="text-[12px] font-semibold text-[var(--danger-text)]">No longer with {preset!.recipientName} in Apex: {goneBack.map((a) => a.code).join(', ')}</span>}
                {purpose === 'ASSIGN' && (
                  <label className="inline-flex items-center gap-2 text-[14px] text-[var(--text-primary)]">
                    <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" /> Fill asset IDs from spare stock
                  </label>
                )}
                {Object.keys(short).length > 0 && <span className="text-[12px] font-semibold text-[var(--danger-text)]">Short: {Object.entries(short).map(([t, n]) => `${n} ${title(t)}`).join(', ')}</span>}
                {noEmail.length > 0 && <span className="text-[12px] font-semibold text-[var(--danger-text)]">No email in Apex: {noEmail.map((p) => p.name).join(', ')}</span>}
              </div>
              {data.isError && <p className="mt-2 text-[14px] text-[var(--danger-text)]">People and stock could not load. <button type="button" className="font-semibold underline" onClick={() => data.refetch()}>Try again</button></p>}
              {error && <p role="alert" className="mt-2 flex items-start gap-2 text-[14px] text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
            </Step>
          </div>

          <section className="flex min-w-0 flex-col overflow-hidden rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(0,11,43,0.04),0_8px_24px_rgba(0,11,43,0.05)] lg:sticky lg:top-4 lg:h-[calc(100dvh-120px)]">
            <div className="flex min-h-[48px] flex-wrap items-center gap-2 border-b border-[var(--border-primary)] px-4 py-2">
              <h3 className="m-0 mr-auto text-[14px] font-bold text-[var(--text-primary)]">Preview</h3>
              <button type="button" aria-label="Previous form" disabled={at === 0} onClick={() => setCurrent(at - 1)} className="grid h-8 w-8 place-items-center rounded-[12px] border border-[var(--border-primary)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50"><ChevronLeft size={16} strokeWidth={1.8} /></button>
              <span className="text-[12px] font-semibold text-[var(--text-secondary)]">{drafts.length ? `Form ${at + 1} of ${drafts.length} · ${drafts[at].person.name}` : 'No forms yet'}</span>
              <button type="button" aria-label="Next form" disabled={at >= drafts.length - 1} onClick={() => setCurrent(at + 1)} className="grid h-8 w-8 place-items-center rounded-[12px] border border-[var(--border-primary)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50"><ChevronRight size={16} strokeWidth={1.8} /></button>
            </div>
            <SheetPreview data={drafts.length ? draftSheet(drafts[at], at, drafts.length, sheetProps) : null} className="h-[75vh] shrink-0 lg:h-auto lg:flex-1" />
          </section>
        </div>

      <SheetPrintArea>
        {drafts.map((d, i) => <AssetFormSheet key={d.person.id} data={draftSheet(d, i, drafts.length, sheetProps)} />)}
      </SheetPrintArea>
    </div>
  );
}
