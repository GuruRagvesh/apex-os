'use client';

// The Assets tab's dialogs. Each one calls an existing Inventory endpoint
// through assetsApi with the body the Inventory page sends; the server keeps
// its own checks (HR or admin to register and edit, admins for /assets/*).
// Resolve is Inventory's own dialog, reused unchanged.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { httpMessage } from '../http-error';
import { assetsApi, assetsKeys, type AssetFields } from './assets-api';
import type { AssetRequestRow, AssetsRegisterData, RegisterAssetRow } from './assets-types';
import { CONDITION_LABEL, DASH, Dialog, ENTITIES, Field, Foot, StatePill, cx, day, inr, specsLine, todayIso } from './assets-ui';

const err = (e: unknown, fallback = 'Could not save. Try again.') => httpMessage(e) ?? fallback;
const NEW_TYPE = '__new__';

/** Add asset (empty) or Edit (pre-filled from a register row). New type: name and ID prefix, as Inventory. */
type Specs = { cpu: string; ramGb: string; storageGb: string; other: string };
const NO_SPECS: Specs = { cpu: '', ramGb: '', storageGb: '', other: '' };
const specsOf = (row?: RegisterAssetRow): Specs => ({
  cpu: row?.specs?.cpu ?? '',
  ramGb: row?.specs?.ramGb != null ? String(row.specs.ramGb) : '',
  storageGb: row?.specs?.storageGb != null ? String(row.specs.storageGb) : '',
  other: row?.specs?.other ?? '',
});
const specsBody = (x: Specs) => (Object.values(x).some((v) => v.trim()) ? x : null);

export function AssetFormDialog({ row, types, onClose, onDone }: { row?: RegisterAssetRow; types: AssetsRegisterData['types']; onClose: () => void; onDone: (msg: string) => void }) {
  const edit = !!row;
  // Items registered before brand and model existed keep their Brand / model text until a brand is filled.
  const legacy = edit && !row!.brand;
  const start = {
    assetTypeId: row?.typeId ?? '',
    brand: row?.brand ?? '',
    model: row?.model ?? '',
    serialNumber: row?.serial ?? '',
    ownership: (row?.ownership?.toUpperCase() === 'RENTED' ? 'RENTED' : 'OWNED') as AssetFields['ownership'],
    entityName: row?.entity ?? (edit ? '' : 'Company'),
    specification: row?.specification ?? '',
    vendorName: row?.vendor ?? '',
    acquisitionDate: row?.acquiredOn ?? '',
    purchaseCost: row?.cost != null ? String(row.cost) : '',
    monthlyRent: row?.rent != null ? String(row.rent) : '',
    warrantyEndsOn: row?.warrantyEndsOn ?? '',
    condition: (row?.condition ?? '') as NonNullable<AssetFields['condition']>,
    chargerIncluded: (row?.chargerIncluded ? 'true' : 'false') as 'true' | 'false',
    notes: row?.notes ?? '',
  };
  const [f, setF] = useState({ ...start, assetCode: '' });
  const [specs, setSpecs] = useState<Specs>(edit ? specsOf(row) : NO_SPECS);
  const [typeName, setTypeName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const isNew = f.assetTypeId === NEW_TYPE;
  const hasSpecs = !isNew && !!types.find((t) => t.id === f.assetTypeId)?.specs;
  const next = useQuery({ queryKey: ['asset-next-code', f.assetTypeId], queryFn: () => assetsApi.nextCode(f.assetTypeId!), enabled: !edit && !!f.assetTypeId && !isNew, retry: false, meta: { persist: false } });
  const set = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });
  const setSpec = (k: keyof Specs) => (ev: { target: { value: string } }) => setSpecs({ ...specs, [k]: ev.target.value });

  const go = async () => {
    if (!legacy && !f.brand.trim()) return setE('Add the brand.');
    if (!edit && !f.assetTypeId) return setE('Choose the type.');
    if (isNew && !typeName.trim()) return setE('Name the new type.');
    if (isNew && prefix && !/^[A-Za-z]{1,6}$/.test(prefix)) return setE('The ID prefix is 1 to 6 letters, like L or TAB.');
    for (const [k, label, max] of [['ramGb', 'RAM', 1024], ['storageGb', 'Storage', 100000]] as const) {
      const v = specs[k].trim();
      if (hasSpecs && v && !(/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= max)) return setE(`${label} is a whole number of GB, 1 to ${max}.`);
    }
    if (f.warrantyEndsOn && f.acquisitionDate && f.warrantyEndsOn < f.acquisitionDate) return setE('The warranty can’t end before the item was bought.');
    setBusy(true);
    setE('');
    try {
      if (edit) {
        const changed: Record<string, unknown> = Object.fromEntries(
          (Object.keys(start) as Array<keyof typeof start>)
            .filter((k) => k !== 'specification' || !hasSpecs)
            .filter((k) => String(f[k] ?? '') !== String(start[k] ?? ''))
            .map((k) => [k, f[k] === '' ? null : f[k]]),
        );
        if (hasSpecs && JSON.stringify(specsBody(specs)) !== JSON.stringify(specsBody(specsOf(row)))) changed.specs = specsBody(specs);
        if (!Object.keys(changed).length) return onClose();
        await assetsApi.editAsset(row!.id, changed);
        onDone(`${row!.code} saved.`);
      } else {
        const { specification, ...rest } = f;
        const body: AssetFields = {
          ...rest,
          ...(hasSpecs ? { specs: specsBody(specs) } : { specification }),
          ...(isNew ? { assetTypeId: undefined, assetTypeName: typeName.trim(), codePrefix: prefix.trim() || undefined } : {}),
        };
        const out = await assetsApi.addAsset(body);
        onDone(out?.assetCode ? `Registered ${out.assetCode}. Write it on the sticker.` : 'Registered.');
      }
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  const rented = f.ownership === 'RENTED';
  return (
    <Dialog title={edit ? `Edit ${row!.code}` : 'Add asset'} id="as-form-title" busy={busy} onClose={onClose} wide foot={<Foot err={e} busy={busy} onClose={onClose} label={edit ? 'Save' : 'Add'} onGo={go} />}>
      <div className={cx('g2')} style={{ gap: 12 }}>
        <div>
          <Field label="Type" required>
            <select value={f.assetTypeId} onChange={set('assetTypeId')}>
              <option value="">Choose a type</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.label}{t.codePrefix ? ` (${t.codePrefix}-)` : ''}</option>)}
              {!edit && <option value={NEW_TYPE}>+ New type</option>}
            </select>
          </Field>
          {isNew && (
            <>
              <Field label="New type name" required><input value={typeName} maxLength={60} onChange={(x) => setTypeName(x.target.value)} placeholder="e.g. Tablet" /></Field>
              <Field label="ID prefix" hint="New items of this type get IDs like TAB-01, TAB-02."><input value={prefix} maxLength={6} onChange={(x) => setPrefix(x.target.value.toUpperCase())} placeholder="TAB" /></Field>
            </>
          )}
          {!edit && (
            <Field label="Asset ID" hint={next.data?.assetCode ? `Leave empty to use ${next.data.assetCode}.` : 'Leave empty to give the next ID for the type.'}>
              <input value={f.assetCode} maxLength={40} onChange={set('assetCode')} placeholder={next.data?.assetCode ?? 'Given automatically'} />
            </Field>
          )}
          <Field label="Brand" required={!legacy} hint={legacy ? `Saved as “${row!.brandModel}”. Fill Brand and Model to replace it.` : undefined}>
            <input value={f.brand} maxLength={60} onChange={set('brand')} placeholder="e.g. Lenovo" />
          </Field>
          <Field label="Model"><input value={f.model} maxLength={120} onChange={set('model')} placeholder="e.g. ThinkPad E14" /></Field>
          <Field label="Serial no."><input value={f.serialNumber} maxLength={120} onChange={set('serialNumber')} /></Field>
          {hasSpecs ? (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Specs</legend>
              <div className={cx('g2')} style={{ gap: 8 }}>
                <Field label="Processor"><input value={specs.cpu} maxLength={60} onChange={setSpec('cpu')} placeholder="e.g. i5-1335U" /></Field>
                <Field label="RAM (GB)"><input inputMode="numeric" value={specs.ramGb} maxLength={4} onChange={setSpec('ramGb')} /></Field>
                <Field label="Storage (GB)"><input inputMode="numeric" value={specs.storageGb} maxLength={6} onChange={setSpec('storageGb')} /></Field>
                <Field label="Other"><input value={specs.other} maxLength={200} onChange={setSpec('other')} placeholder="OS, screen" /></Field>
              </div>
            </fieldset>
          ) : (
            <Field label="Specification"><input value={f.specification} maxLength={300} onChange={set('specification')} /></Field>
          )}
        </div>
        <div>
          <Field label="Owned or rented" required>
            <select value={f.ownership} onChange={set('ownership')}><option value="OWNED">Owned</option><option value="RENTED">Rented</option></select>
          </Field>
          <Field label="Company">
            <select value={f.entityName} onChange={set('entityName')}>
              {!f.entityName && <option value="">Not recorded</option>}
              {ENTITIES.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
          <Field label="Vendor"><input value={f.vendorName} maxLength={120} onChange={set('vendorName')} /></Field>
          <Field label={rented ? 'Date rented' : 'Date bought'}><input type="date" value={f.acquisitionDate} max={todayIso()} onChange={set('acquisitionDate')} /></Field>
          {rented ? (
            <Field label="Rent (₹ a month)"><input type="number" min={0} step="0.01" value={f.monthlyRent} onChange={set('monthlyRent')} /></Field>
          ) : (
            <Field label="Price (₹)"><input type="number" min={0} step="0.01" value={f.purchaseCost} onChange={set('purchaseCost')} /></Field>
          )}
          <Field label="Warranty ends"><input type="date" value={f.warrantyEndsOn} onChange={set('warrantyEndsOn')} /></Field>
          <Field label="Condition">
            <select value={f.condition} onChange={set('condition')}>
              <option value="">Not recorded</option><option value="WORKING">Working</option><option value="DAMAGED">Damaged</option>
            </select>
          </Field>
          <Field label="Charger included">
            <select value={f.chargerIncluded} onChange={set('chargerIncluded')}><option value="false">No</option><option value="true">Yes</option></select>
          </Field>
          <Field label="Notes"><textarea rows={2} maxLength={500} value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </div>
      {!edit && <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>Many at once and “Give to” come with the next steps.</p>}
    </Dialog>
  );
}

/** Issue a spare item to a person (Inventory's allocation). */
export function IssueDialog({ row, onClose, onDone }: { row: RegisterAssetRow; onClose: () => void; onDone: (msg: string) => void }) {
  const people = useQuery({ queryKey: ['asset-form-recipients'], queryFn: assetsApi.people, staleTime: 60_000, meta: { persist: false } });
  const [who, setWho] = useState('');
  const [from, setFrom] = useState(todayIso());
  const [cond, setCond] = useState('Good');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    const p = people.data?.find((x) => x.id === who);
    if (!p) return setE('Choose who gets it.');
    if (!from) return setE('Add the date.');
    setBusy(true);
    setE('');
    try {
      await assetsApi.issue({ assetId: row.id, employeeId: p.id, employeeName: p.name, fromDate: from, conditionAtIssue: cond, remarks: note.trim() || undefined });
      onDone(`${row.code} given to ${p.name}.`);
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Issue ${row.code}`} id="as-issue-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label="Issue" onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.type}</b> · {row.brandModel}</p>
      <Field label="Give to" required>
        <select value={who} onChange={(x) => setWho(x.target.value)} disabled={people.isLoading}>
          <option value="">{people.isLoading ? 'Loading…' : 'Choose a person'}</option>
          {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.departmentName ? ` · ${p.departmentName}` : ''}</option>)}
        </select>
      </Field>
      <Field label="Date given" required><input type="date" value={from} max={todayIso()} onChange={(x) => setFrom(x.target.value)} /></Field>
      <Field label="Condition"><select value={cond} onChange={(x) => setCond(x.target.value)}><option>Good</option><option>Fair</option><option>Damaged</option></select></Field>
      <Field label="Note (optional)"><textarea rows={2} maxLength={500} value={note} onChange={(x) => setNote(x.target.value)} /></Field>
    </Dialog>
  );
}

/** Take an item back (Inventory's return), optionally straight to repair. */
export function ReturnDialog({ row, onClose, onDone }: { row: RegisterAssetRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [to, setTo] = useState(todayIso());
  const [cond, setCond] = useState('Good');
  const [repair, setRepair] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    if (!to) return setE('Add the return date.');
    setBusy(true);
    setE('');
    try {
      await assetsApi.returnItem(row.allocationId!, { toDate: to, conditionAtReturn: cond, needsRepair: repair, remarks: note.trim() || undefined });
      onDone(`${row.code} returned${repair ? ' and sent for repair' : ''}.`);
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Return ${row.code}`} id="as-return-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label="Record return" onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.type}</b> · {row.brandModel} · held by <b>{row.holder?.name ?? DASH}</b> since {day(row.since)}</p>
      <Field label="Return date" required><input type="date" value={to} min={row.since ?? undefined} max={todayIso()} onChange={(x) => setTo(x.target.value)} /></Field>
      <Field label="Condition"><select value={cond} onChange={(x) => setCond(x.target.value)}><option>Good</option><option>Fair</option><option>Damaged</option></select></Field>
      <label className={cx('fl')} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}><input type="checkbox" checked={repair} onChange={(x) => setRepair(x.target.checked)} /> Send for repair</label>
      <Field label="Note (optional)"><textarea rows={2} maxLength={500} value={note} onChange={(x) => setNote(x.target.value)} /></Field>
    </Dialog>
  );
}

/** Log a repair for an item (Inventory's repair record). */
export function RepairDialog({ row, onClose, onDone }: { row: RegisterAssetRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [issues, setIssues] = useState('');
  const [reported, setReported] = useState(todayIso());
  const [vendor, setVendor] = useState('');
  const [cost, setCost] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    if (issues.trim().length < 3) return setE('Say what is wrong.');
    setBusy(true);
    setE('');
    try {
      await assetsApi.repair({ assetId: row.id, brand: row.brandModel, issues: issues.trim(), specification: row.specification ?? undefined, reportedDate: reported, repairVendor: vendor.trim() || undefined, estimatedCost: cost || undefined });
      onDone(`${row.code} sent for repair.`);
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Repair ${row.code}`} id="as-repair-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label="Send for repair" onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.type}</b> · {row.brandModel}</p>
      <Field label="What is wrong" required><textarea rows={2} maxLength={500} value={issues} onChange={(x) => setIssues(x.target.value)} /></Field>
      <Field label="Reported on"><input type="date" value={reported} max={todayIso()} onChange={(x) => setReported(x.target.value)} /></Field>
      <Field label="Repair vendor"><input value={vendor} maxLength={120} onChange={(x) => setVendor(x.target.value)} /></Field>
      <Field label="Estimated cost (₹)"><input type="number" min={0} step="0.01" value={cost} onChange={(x) => setCost(x.target.value)} /></Field>
    </Dialog>
  );
}

/** Close the open repair: the item goes back to spare (Inventory sets it AVAILABLE). */
export function BackFromRepairDialog({ row, onClose, onDone }: { row: RegisterAssetRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [on, setOn] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    setBusy(true);
    setE('');
    try {
      await assetsApi.backFromRepair(row.openRepairId!, on);
      onDone(`${row.code} is back from repair and spare.`);
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Back from repair: ${row.code}`} id="as-back-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label="Back from repair" onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.type}</b> · {row.brandModel}. It becomes spare, ready to give.</p>
      <Field label="Back on"><input type="date" value={on} max={todayIso()} onChange={(x) => setOn(x.target.value)} /></Field>
    </Dialog>
  );
}

const REASONS: Array<[string, string]> = [['NOT_IN_STOCK', 'Not in stock'], ['NOT_ELIGIBLE', 'Not eligible'], ['ALREADY_HAS_ONE', 'Already has one'], ['DUPLICATE', 'Duplicate request'], ['OTHER', 'Other']];

/** Approve or reject a request: tickets through the ticket decision, old rows through Inventory's status. */
export function DecideDialog({ row, action, onClose, onDone }: { row: AssetRequestRow; action: 'ok' | 'no'; onClose: () => void; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    if (action === 'no' && row.via === 'ticket' && !reason) return setE('Choose a reason.');
    if (action === 'no' && (reason === 'OTHER' || row.via === 'legacy') && note.trim().length < 3) return setE('Add a note.');
    setBusy(true);
    setE('');
    try {
      if (row.via === 'ticket') await assetsApi.decideTicket(row.id, action === 'ok' ? { decision: 'ACCEPTED', note: note.trim() || undefined } : { decision: 'REJECTED', reason, note: note.trim() || undefined });
      else await assetsApi.decideLegacy(row.id, action === 'ok' ? 'APPROVED' : 'REJECTED', note.trim() || undefined);
      onDone(action === 'ok' ? `Approved ${row.code}. The employee is told.` : `Rejected ${row.code}.`);
    } catch (x) {
      setE(err(x, 'Could not save the decision. Try again.'));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`${action === 'ok' ? 'Approve' : 'Reject'} ${row.code}`} id="as-decide-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label={action === 'ok' ? 'Approve' : 'Reject'} red={action === 'no'} onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.person.name}</b> · {row.items || row.kind} · {row.reason}</p>
      {action === 'no' && row.via === 'ticket' && (
        <Field label="Reason" required>
          <select value={reason} onChange={(x) => setReason(x.target.value)}><option value="">Choose a reason</option>{REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </Field>
      )}
      <Field label={action === 'no' && (reason === 'OTHER' || row.via === 'legacy') ? 'Note' : 'Note (optional)'} required={action === 'no' && (reason === 'OTHER' || row.via === 'legacy')}>
        <textarea rows={2} maxLength={1000} value={note} onChange={(x) => setNote(x.target.value)} />
      </Field>
      {row.via === 'ticket' && <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>Partial approval stays on the ticket for now.</p>}
    </Dialog>
  );
}

/** One item's story: registered, given, returned, repairs and changes, in date order. */
export function StoryPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: assetsKeys.story(id), queryFn: () => assetsApi.story(id), retry: false, meta: { persist: false } });
  const s = q.data;
  const spec = s ? specsLine(s.asset.specs) ?? s.asset.specification : null;
  return (
    <Dialog title={s ? `${s.asset.code} · ${s.asset.type}` : "One item's story"} id="as-story-title" onClose={onClose} wide foot={<span style={{ marginLeft: 'auto' }}><button type="button" className={cx('btn')} onClick={onClose}>Close</button></span>}>
      {q.isLoading && <p>Loading…</p>}
      {q.isError && <p role="alert">{err(q.error, 'Could not load this item.')}</p>}
      {s && (
        <>
          <p style={{ margin: '0 0 6px' }}>
            {s.asset.brandModel}{spec ? ` · ${spec}` : ''} · <StatePill state={s.asset.state} unclear={s.asset.unclear} />
            {s.asset.condition === 'DAMAGED' && <> <span className={cx('why', 'r')}>Damaged</span></>}
          </p>
          <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--muted)' }}>
            Serial {s.asset.serial ?? DASH} · {s.asset.ownership.toUpperCase() === 'RENTED' ? `Rented, ${inr(s.asset.rent)} a month` : `Owned, ${inr(s.asset.cost)}`} · {s.asset.vendor ?? 'No vendor'}
            {' · '}{s.asset.entity ?? 'Company not recorded'} · Warranty {s.asset.warrantyEndsOn ? `to ${day(s.asset.warrantyEndsOn)}` : DASH}
            {' · '}Condition {s.asset.condition ? CONDITION_LABEL[s.asset.condition] ?? s.asset.condition : DASH}
          </p>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, borderLeft: '2px solid var(--line)' }}>
            {s.events.map((ev, i) => (
              <li key={i} style={{ padding: '6px 0 6px 14px', position: 'relative' }}>
                <span style={{ position: 'absolute', left: -6, top: 11, width: 10, height: 10, borderRadius: 5, background: ev.kind === 'REPAIR' ? 'var(--s4)' : ev.kind === 'RETURNED' ? 'var(--s2)' : 'var(--s1)' }} />
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{day(ev.on)}</b> · {ev.text}{ev.by ? <span style={{ color: 'var(--muted)' }}> · {ev.by}</span> : null}
              </li>
            ))}
          </ol>
        </>
      )}
    </Dialog>
  );
}
