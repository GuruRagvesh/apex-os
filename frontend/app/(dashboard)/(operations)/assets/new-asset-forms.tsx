'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import { BackButton, Select } from '@apex/shared-ui';
import toast from 'react-hot-toast';
import { AlertCircle, Check, ChevronLeft, ChevronRight, Printer, Send, X } from 'lucide-react';
import type { AssetForm, AssetFormPurpose, AssetFormScope } from './asset-form-shared';
import { useCompanyInfo } from './asset-form-print';
import s from './new-asset-forms.module.css';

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
  needs?: Array<{ key: string; count: number }>;
};
/** Opened with people already chosen (joiners who need kit, people with returns due). */
export type SendFormPrefill = { purposes: AssetFormPurpose[]; people: Array<{ id: string; name: string }>; note?: string };

type Person = { id: string; name: string; employeeCode: string | null; hasEmail: boolean; designation: string | null; departmentId: string | null; departmentName: string | null; role: string | null; joiningDate: string | null; manager: string | null };
type Stock = { id: string; assetCode: string; typeKey: string; brandModel: string; serialNumber: string | null; ownership: string; entityName: string | null };
type Held = Stock & { holderId: string };
type BuilderData = { people: Person[]; stock: Stock[]; held: Held[] };
type Line = { type: string; asset: Stock | null; key?: string };
type Draft = { person: Person; lines: Line[] };

const ACTIONS: Array<[AssetFormPurpose, string, string]> = [['ASSIGN', 'Issue', 'ASSET ISSUANCE FORM'], ['HANDOVER', 'Return', 'ASSET RETURN FORM']];
const STATUSES = ['Current', 'Joining soon', 'All'] as const;
const ACK: Record<AssetFormPurpose, (name: string) => string> = {
  ASSIGN: (name) => `I, ${name}, acknowledge that I have received the asset(s) listed above in good condition. I agree to use them responsibly for company work and to return them on resignation, termination or when asked.`,
  HANDOVER: (name) => `I, ${name}, confirm that I have handed back the asset(s) listed above. HR / IT will check them and fill in the return details below.`,
};
const OFFICE: Record<AssetFormPurpose, [string, string[]]> = {
  ASSIGN: ['Return details · to be filled by HR when the asset comes back', ['Return date', 'Condition at return', 'Received & verified by', 'HR remark']],
  HANDOVER: ['Received by HR · fill in when checked', ['Received on', 'Condition at return', 'Received & verified by', 'HR remark']],
};
const PAGE_PX = (210 / 25.4) * 96;

const title = (value: string) => value.toLowerCase().replace(/(^|[\s_/-])\w/g, (c) => c.toUpperCase()).replace(/_/g, ' ');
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
    <section className="overflow-hidden rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(0,11,43,0.04),0_8px_24px_rgba(0,11,43,0.05)]">
      <div className="flex min-h-[48px] flex-wrap items-center gap-3 border-b border-[var(--border-primary)] px-4 py-2">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-[var(--accent)] text-[12px] font-bold text-white">{n}</span>
        <h3 className="m-0 text-[14px] font-bold text-[var(--text-primary)]">{heading}</h3>
        {extra}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

/** One person's form on the letterhead. */
function Sheet({ draft, index, total, purpose, company, preparedBy, date }: { draft: Draft; index: number; total: number; purpose: AssetFormPurpose; company: string; preparedBy: string; date: string }) {
  const { person, lines } = draft;
  const joins = person.joiningDate && person.joiningDate > today() ? person.joiningDate : null;
  const rows = lines.length ? lines : [];
  return (
    <div className={s.sheet}>
      <div className={s.in}>
        <div className={s.fno}>Form {index + 1} of {total}</div>
        <h2 className={s.title}>{ACTIONS.find(([p]) => p === purpose)![2]}</h2>
        <div className={s.sub}>Company / entity: <b>{company}</b></div>
        <div className={s.meta}><span>Date: <b>{dayText(date)}</b></span><span>Items: <b>{lines.length}</b></span><span>Prepared by: <b>{preparedBy}</b></span></div>
        <div className={s.sec}><h4>1. Employee details</h4>
          <div className={s.kv}>
            <div><span>Name:</span><b>{person.name}</b></div>
            <div><span>Employee ID:</span><b>{person.employeeCode ?? (joins ? 'Given on joining' : '—')}</b></div>
            <div><span>Department:</span><b>{person.departmentName ?? '—'}</b></div>
            <div><span>Designation:</span><b>{person.designation ?? '—'}</b></div>
            <div><span>Reporting manager:</span><b>{person.manager ?? '—'}</b></div>
            {joins ? <div><span>Joining date:</span><b>{dayText(joins)}</b></div> : <div />}
          </div>
        </div>
        <div className={s.sec}><h4>2. Asset details</h4>
          <table className={s.items}>
            <thead><tr>{['#', 'Category', 'Asset ID', 'Brand / model', 'Serial no.', 'Ownership', 'Qty', purpose === 'HANDOVER' ? 'Condition at return' : 'Condition'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((line, i) => (
                <tr key={i}>
                  <td className={s.c}>{i + 1}</td><td>{title(line.type)}</td><td>{line.asset ? <b>{line.asset.assetCode}</b> : ''}</td>
                  <td>{line.asset?.brandModel ?? ''}</td><td>{line.asset?.serialNumber ?? ''}</td>
                  <td>{line.asset ? (line.asset.ownership === 'RENTED' ? `Rental · ${line.asset.entityName ?? '—'}` : 'Company') : ''}</td>
                  <td className={s.c}>1</td><td>{purpose === 'ASSIGN' && line.asset ? 'Good' : ''}</td>
                </tr>
              ))}
              {Array.from({ length: Math.max(0, 3 - rows.length) }, (_, i) => <tr key={`b${i}`}>{Array.from({ length: 8 }, (_, c) => <td key={c} />)}</tr>)}
            </tbody>
          </table>
        </div>
        <div className={s.sec}><h4>3. Acknowledgement</h4><p className={s.ack}>{ACK[purpose](person.name)}</p></div>
        <div className={s.sec}><h4>4. Signatures</h4>
          <div className={s.sigs}>
            {[[person.name, 'Employee'], [person.manager, 'Reporting manager'], [purpose === 'ASSIGN' ? preparedBy : null, purpose === 'ASSIGN' ? 'Admin (issued by)' : 'Admin (received by)']].map(([name, role], i) => (
              <div key={i}><div className={s.line} /><b>{name || <span className={s.blank} />}</b><span>{role}</span><div><span>Date: <span className={s.blank} style={{ minWidth: '20mm' }} /></span></div></div>
            ))}
          </div>
        </div>
        <div className={s.office}><h4>{OFFICE[purpose][0]}</h4><div className={s.kv}>{OFFICE[purpose][1].map((label) => <div key={label}><span>{label}:</span></div>)}</div></div>
      </div>
    </div>
  );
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
  const [ticks, setTicks] = useState<Record<string, Record<string, boolean>>>(() => (preset?.needs?.length ? { [preset.recipientId]: Object.fromEntries(preset.needs.map((n) => [n.key, true])) } : {}));
  // HR's own pick of the exact asset on a line ("person|type|n" → asset id); other lines take spare stock in order.
  const [chosenIds, setChosenIds] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('Current');
  const [role, setRole] = useState('All');
  const [dept, setDept] = useState('All');
  const [search, setSearch] = useState('');
  const [fill, setFill] = useState(true);
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState('');
  const user = useAuthStore((state: any) => state.user);
  const company = useCompanyInfo();
  const companyName = company.data?.companyName?.trim() || 'TechnoEdge Learning Services India Pvt Ltd';
  const preparedBy = user?.name?.trim() || 'HR';
  const date = today();

  const data = useQuery({ queryKey: ['asset-forms-builder'], queryFn: () => r<BuilderData>(api.get('/asset-forms/builder')), staleTime: 0 });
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

  // Item types: every type in spare stock or held by someone, by name.
  const types = useMemo(() => [...new Set([...(data.data?.stock ?? []), ...(data.data?.held ?? [])].map((a) => a.typeKey))].sort(), [data.data]);
  const spare = useMemo(() => {
    const map = new Map<string, Stock[]>();
    for (const asset of data.data?.stock ?? []) map.set(asset.typeKey, [...(map.get(asset.typeKey) ?? []), asset]);
    return map;
  }, [data.data]);
  const heldBy = useMemo(() => {
    const map = new Map<string, Held[]>();
    for (const asset of data.data?.held ?? []) map.set(asset.holderId, [...(map.get(asset.holderId) ?? []), asset]);
    return map;
  }, [data.data]);
  const held = (personId: string, type: string) => (heldBy.get(personId) ?? []).filter((a) => a.typeKey === type);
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
  const countOf = (personId: string, type: string) => (preset && personId === preset.recipientId ? preset.needs?.find((n) => n.key === type)?.count ?? 1 : 1);
  const toggleTick = (personId: string, type: string) => setTicks((t) => ({ ...t, [personId]: { ...t[personId], [type]: !t[personId]?.[type] } }));
  const toggleColumn = (type: string) => {
    const ids = selected.filter((p) => can(p.id, type)).map((p) => p.id);
    const all = ids.every((id) => ticks[id]?.[type]);
    setTicks((t) => Object.fromEntries([...Object.entries(t), ...ids.map((id) => [id, { ...t[id], [type]: !all }])]));
  };
  const tickEverythingHeld = () => setTicks(Object.fromEntries(selected.map((p) => [p.id, Object.fromEntries(types.filter((type) => held(p.id, type).length).map((type) => [type, true]))])));

  // The forms: one per person with at least one ticked line; issue lines take spare stock in order.
  const { drafts, short } = useMemo(() => {
    const pool = new Map([...spare.entries()].map(([type, list]) => [type, [...list]]));
    const shortBy: Record<string, number> = {};
    const slots = selected.flatMap((person) => types.filter((type) => ticks[person.id]?.[type] && can(person.id, type))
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
        if (purpose === 'HANDOVER') held(person.id, slot.type).forEach((asset) => lines.push({ type: slot.type, asset }));
        else {
          const asset = fill ? picked.get(slot.key) ?? pool.get(slot.type)?.shift() ?? null : null;
          if (fill && !asset) shortBy[slot.type] = (shortBy[slot.type] ?? 0) + 1;
          lines.push({ type: slot.type, asset, key: slot.key });
        }
      }
      return { person, lines };
    }).filter((d) => d.lines.length);
    return { drafts: list, short: shortBy };
  }, [selected, ticks, types, purpose, fill, spare, heldBy, chosenIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = Math.min(current, Math.max(0, drafts.length - 1));
  const items = drafts.reduce((n, d) => n + d.lines.length, 0);
  const noEmail = selected.filter((p) => !p.hasEmail);

  const send = useMutation({
    mutationFn: async () => {
      if (preset) {
        const assetIds = drafts[0]?.lines.map((l) => l.asset?.id).filter((v): v is string => Boolean(v)) ?? [];
        const form = await r<AssetForm>(api.post('/asset-forms', { purpose, scope: (drafts[0]?.lines.length ?? 0) > 1 ? 'MULTIPLE' : 'SINGLE', recipientId: preset.recipientId, ...(preset.assetRequestId && { assetRequestId: preset.assetRequestId }), ...(assetIds.length && purpose === 'ASSIGN' && { assetIds }) }));
        return { forms: [form] };
      }
      const recipients = selected.map((p) => p.id);
      const picks = purpose === 'ASSIGN' && fill ? Object.fromEntries(drafts.map((d) => [d.person.id, d.lines.map((l) => l.asset?.id).filter((v): v is string => Boolean(v))]).filter(([, ids]) => ids.length)) : undefined;
      return r<{ batchId: string; forms: AssetForm[] }>(api.post('/asset-forms', { purpose, scope: 'MULTIPLE', recipientIds: recipients, ...(picks && Object.keys(picks).length && { picks }) }));
    },
    onSuccess: (result) => {
      const notEmailed = result.forms.filter((f) => !f.emailSentAt).length;
      toast.success(`${result.forms.length} form${result.forms.length === 1 ? '' : 's'} sent.${notEmailed ? ` ${notEmailed} could not be emailed; they are in Apex notifications.` : ''}`);
      if (result.forms[0]) onSent(result.forms[0], result.forms.length);
    },
    onError: (failure: any) => { setError(failure?.response?.data?.message ?? failure?.message ?? 'The forms could not be sent. Try again.'); data.refetch(); },
  });

  // Preview: the A4 page scaled to the column.
  const stageRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.5);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 24) / PAGE_PX));
    fit();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit); }
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const sheetProps = { purpose, company: companyName, preparedBy, date };
  const sendCount = preset ? 1 : selected.length;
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
            <Send size={16} strokeWidth={1.8} /> {send.isPending ? 'Sending…' : `Send ${sendCount || ''} form${sendCount === 1 ? '' : 's'}`.replace('  ', ' ')}
          </button>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)]">
          <div className="min-w-0 space-y-4">
            <Step n={1} heading="What are we doing" extra={
              <span className="ml-auto text-[12px] text-[var(--text-secondary)]">{dayText(date)} · Prepared by {preparedBy}</span>
            }>
              <div className="inline-flex gap-1" role="radiogroup" aria-label="Form">
                {ACTIONS.filter(([p]) => allowed.includes(p)).map(([p, label]) => (
                  <button key={p} type="button" role="radio" aria-checked={purpose === p} onClick={() => { setPurpose(p); setTicks({}); setCurrent(0); setError(''); }}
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
                    {chosen.length > 0 && <button type="button" onClick={() => { setChosen([]); setTicks({}); }} className="h-10 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-4 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Clear selection</button>}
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
                  <button type="button" onClick={() => setTicks({})} className="h-8 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Clear ticks</button>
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
                              const on = ok && Boolean(ticks[p.id]?.[type]);
                              const count = purpose === 'HANDOVER' ? held(p.id, type).length : 0;
                              return (
                                <td key={type} className="border-b border-r border-[var(--border-primary)] p-0">
                                  <button type="button" disabled={!ok} aria-pressed={on} aria-label={`${p.name} ${title(type)}`} onClick={() => toggleTick(p.id, type)}
                                    className={`grid h-11 w-full min-w-[58px] place-items-center ${ok ? 'hover:bg-[var(--accent-subtle)]' : 'cursor-not-allowed bg-[var(--bg-tertiary)]'} ${on ? 'bg-[var(--accent-subtle)]' : ''}`}>
                                    <span className={`grid h-5 w-5 place-items-center rounded-full border-[1.5px] text-white ${on ? 'border-[var(--accent)] bg-[var(--accent)]' : ok ? 'border-[var(--border-primary)]' : 'border-dashed border-[var(--border-primary)] opacity-40'}`}>{on && <Check size={12} strokeWidth={2.5} />}</span>
                                    {count > 0 && <span className="-mt-1 text-[12px] text-[var(--text-secondary)]">{count} held</span>}
                                  </button>
                                </td>
                              );
                            })}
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
                            const need = selected.reduce((n, p) => n + (ticks[p.id]?.[type] ? countOf(p.id, type) : 0), 0);
                            const have = spare.get(type)?.length ?? 0;
                            return <td key={type} className={`sticky bottom-0 bg-[var(--bg-tertiary)] py-1.5 text-center text-[12px] font-semibold ${need > have ? 'text-[var(--danger-text)]' : 'text-[var(--text-secondary)]'}`}>{need ? `${need} / ${have}` : '—'}</td>;
                          })}
                          <td className="sticky bottom-0 bg-[var(--bg-tertiary)]" />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}
              </div>

              {purpose === 'ASSIGN' && fill && items > 0 && (
                <div className="mt-3 rounded-[14px] border border-[var(--border-primary)]">
                  <div className="border-b border-[var(--border-primary)] px-3 py-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Asset IDs</div>
                  <ul className="m-0 max-h-[260px] list-none divide-y divide-[var(--border-primary)] overflow-y-auto p-0">
                    {drafts.flatMap((d) => d.lines.map((line) => {
                      const used = new Set(drafts.flatMap((x) => x.lines).filter((l) => l !== line && l.asset).map((l) => l.asset!.id));
                      const options = (spare.get(line.type) ?? []).filter((a) => !used.has(a.id));
                      return (
                        <li key={line.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                          <span className="min-w-0 flex-1 text-[14px] text-[var(--text-primary)]"><b className="font-semibold">{d.person.name}</b> <span className="text-[var(--text-secondary)]">· {title(line.type)}</span></span>
                          {options.length ? (
                            <Select value={line.asset?.id ?? ''} aria-label={`Asset for ${d.person.name} ${title(line.type)}`} align="right" className="w-[260px] max-w-full"
                              onChange={(e) => setChosenIds((c) => ({ ...c, [line.key!]: e.target.value }))}>
                              {options.map((a) => <option key={a.id} value={a.id}>{`${a.assetCode} · ${a.brandModel}${a.serialNumber ? ` · ${a.serialNumber}` : ''}`}</option>)}
                            </Select>
                          ) : <span className="text-[12px] font-semibold text-[var(--danger-text)]">None spare</span>}
                        </li>
                      );
                    }))}
                  </ul>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-3">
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
            <div ref={stageRef} className="h-[75vh] shrink-0 overflow-auto bg-[var(--bg-tertiary)] p-3 lg:h-auto lg:flex-1">
              <div style={{ width: PAGE_PX * zoom, height: 1122.5 * zoom }}>
                <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', width: PAGE_PX }}>
                  {drafts.length ? <Sheet draft={drafts[at]} index={at} total={drafts.length} {...sheetProps} /> : (
                    <div className={s.sheet}><div className={s.in}><div className={s.empty}>No forms yet</div></div></div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

      <div className={s.printRoot} aria-hidden="true">
        {drafts.map((d, i) => <Sheet key={d.person.id} draft={d} index={i} total={drafts.length} {...sheetProps} />)}
      </div>
    </div>
  );
}
