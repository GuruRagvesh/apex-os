'use client';

// The Assets tab's dialogs. Each one calls an existing Inventory endpoint
// through assetsApi with the body the Inventory page sends; the server keeps
// its own checks (HR or admin to register and edit, admins for /assets/*).
// Resolve is Inventory's own dialog, reused unchanged.
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { httpMessage } from '../http-error';
import { assetsApi, assetsKeys, type AssetFields } from './assets-api';
import type { AssetRequestRow, AssetsRegisterData, RegisterAssetRow } from './assets-types';
import { DASH, Dialog, Field, Foot, StatePill, cx, day, inr, todayIso } from './assets-ui';

const err = (e: unknown, fallback = 'Could not save. Try again.') => httpMessage(e) ?? fallback;
const NEW_TYPE = '__new__';

/** Field for a drop-down: the same look as Field, but a <div> instead of a <label>, so picking an option in the
 *  open list cannot re-click the trigger. The drop-down carries the field name as its aria-label. */
function PickField({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <div className={cx('fl')} style={{ display: 'block', marginBottom: 10 }}>
      <span aria-hidden="true">{label}{required && <span style={{ color: 'var(--alert)' }}> *</span>}</span>
      {children}
    </div>
  );
}

/** Add asset (empty) or Edit (pre-filled from a register row). New type: name and ID prefix, as Inventory. */
export function AssetFormDialog({ row, types, onClose, onDone }: { row?: RegisterAssetRow; types: AssetsRegisterData['types']; onClose: () => void; onDone: (msg: string) => void }) {
  const edit = !!row;
  const [f, setF] = useState<AssetFields>({
    assetCode: '',
    assetTypeId: row?.typeId ?? '',
    brandModel: row?.brandModel ?? '',
    ownership: (row?.ownership?.toUpperCase() === 'RENTED' ? 'RENTED' : 'OWNED'),
    specification: row?.specification ?? '',
    modelNumber: row?.serial ?? '',
    vendorName: row?.vendor ?? '',
    acquisitionDate: row?.acquiredOn ?? '',
    purchaseCost: row?.cost != null ? String(row.cost) : '',
    monthlyRent: row?.rent != null ? String(row.rent) : '',
    chargerIncluded: row?.chargerIncluded ? 'true' : 'false',
    notes: row?.notes ?? '',
  });
  const [typeName, setTypeName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const isNew = f.assetTypeId === NEW_TYPE;
  const next = useQuery({ queryKey: ['asset-next-code', f.assetTypeId], queryFn: () => assetsApi.nextCode(f.assetTypeId!), enabled: !edit && !!f.assetTypeId && !isNew, retry: false, meta: { persist: false } });
  const set = (k: keyof AssetFields) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });

  const go = async () => {
    if (!f.brandModel.trim()) return setE('Add the brand / model.');
    if (!edit && !f.assetTypeId) return setE('Choose the type.');
    if (isNew && !typeName.trim()) return setE('Name the new type.');
    if (isNew && prefix && !/^[A-Za-z]{1,6}$/.test(prefix)) return setE('The ID prefix is 1 to 6 letters, like L or TAB.');
    setBusy(true);
    setE('');
    try {
      if (edit) {
        const before: Record<string, string> = {
          brandModel: row!.brandModel, ownership: row!.ownership.toUpperCase(), specification: row!.specification ?? '', modelNumber: row!.serial ?? '', vendorName: row!.vendor ?? '',
          acquisitionDate: row!.acquiredOn ?? '', purchaseCost: row!.cost != null ? String(row!.cost) : '', monthlyRent: row!.rent != null ? String(row!.rent) : '',
          chargerIncluded: row!.chargerIncluded ? 'true' : 'false', notes: row!.notes ?? '', assetTypeId: row!.typeId ?? '',
        };
        const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== 'assetCode' && k in before && String(v ?? '') !== before[k]).map(([k, v]) => [k, v === '' ? null : v]));
        if (!Object.keys(changed).length) return onClose();
        await assetsApi.editAsset(row!.id, changed);
        onDone(`${row!.code} saved.`);
      } else {
        const body: AssetFields = { ...f, ...(isNew ? { assetTypeId: undefined, assetTypeName: typeName.trim(), codePrefix: prefix.trim() || undefined } : {}) };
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
          <PickField label="Type" required>
            <Select aria-label="Type" value={f.assetTypeId} onChange={set('assetTypeId')}>
              <option value="">Choose a type</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.label}{t.codePrefix ? ` (${t.codePrefix}-)` : ''}</option>)}
              {!edit && <option value={NEW_TYPE}>+ New type</option>}
            </Select>
          </PickField>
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
          <Field label="Brand / model" required><input value={f.brandModel} maxLength={120} onChange={set('brandModel')} /></Field>
          <Field label="Specification" hint="Processor, RAM, storage, OS. Structured specs come with the schema change."><input value={f.specification} maxLength={300} onChange={set('specification')} /></Field>
          <Field label="Serial no."><input value={f.modelNumber} maxLength={120} onChange={set('modelNumber')} /></Field>
        </div>
        <div>
          <PickField label="Owned or rented" required>
            <Select aria-label="Owned or rented" value={f.ownership} onChange={set('ownership')}><option value="OWNED">Owned</option><option value="RENTED">Rented</option></Select>
          </PickField>
          <Field label="Vendor"><input value={f.vendorName} maxLength={120} onChange={set('vendorName')} /></Field>
          <Field label={rented ? 'Date rented' : 'Date bought'}><input type="date" value={f.acquisitionDate} max={todayIso()} onChange={set('acquisitionDate')} /></Field>
          {rented ? (
            <Field label="Rent (₹ a month)"><input type="number" min={0} step="0.01" value={f.monthlyRent} onChange={set('monthlyRent')} /></Field>
          ) : (
            <Field label="Price (₹)"><input type="number" min={0} step="0.01" value={f.purchaseCost} onChange={set('purchaseCost')} /></Field>
          )}
          <PickField label="Charger included">
            <Select aria-label="Charger included" value={f.chargerIncluded} onChange={set('chargerIncluded')}><option value="false">No</option><option value="true">Yes</option></Select>
          </PickField>
          <Field label="Notes"><textarea rows={2} maxLength={500} value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </div>
      {!edit && <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>Many at once, structured specs and “Give to” come with the next approvals.</p>}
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
      <PickField label="Give to" required>
        <SearchableSelect aria-label="Give to" value={who} onChange={(x) => setWho(x.target.value)} disabled={people.isLoading}>
          <option value="">{people.isLoading ? 'Loading…' : 'Choose a person'}</option>
          {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.departmentName ? ` · ${p.departmentName}` : ''}</option>)}
        </SearchableSelect>
      </PickField>
      <Field label="Date given" required><input type="date" value={from} max={todayIso()} onChange={(x) => setFrom(x.target.value)} /></Field>
      <PickField label="Condition"><Select aria-label="Condition" value={cond} onChange={(x) => setCond(x.target.value)}><option>Good</option><option>Fair</option><option>Damaged</option></Select></PickField>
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
      <PickField label="Condition"><Select aria-label="Condition" value={cond} onChange={(x) => setCond(x.target.value)}><option>Good</option><option>Fair</option><option>Damaged</option></Select></PickField>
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
        <PickField label="Reason" required>
          <Select aria-label="Reason" value={reason} onChange={(x) => setReason(x.target.value)}><option value="">Choose a reason</option>{REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </PickField>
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
  return (
    <Dialog title={s ? `${s.asset.code} · ${s.asset.type}` : "One item's story"} id="as-story-title" onClose={onClose} wide foot={<span style={{ marginLeft: 'auto' }}><button type="button" className={cx('btn')} onClick={onClose}>Close</button></span>}>
      {q.isLoading && <p>Loading…</p>}
      {q.isError && <p role="alert">{err(q.error, 'Could not load this item.')}</p>}
      {s && (
        <>
          <p style={{ margin: '0 0 6px' }}>{s.asset.brandModel}{s.asset.specification ? ` · ${s.asset.specification}` : ''} · <StatePill state={s.asset.state} unclear={s.asset.unclear} /></p>
          <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--muted)' }}>
            Serial {s.asset.serial ?? DASH} · {s.asset.ownership.toUpperCase() === 'RENTED' ? `Rented, ${inr(s.asset.rent)} a month` : `Owned, ${inr(s.asset.cost)}`} · {s.asset.vendor ?? 'No vendor'}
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
