'use client';

// The Assets tab's dialogs. Each one calls an existing Inventory endpoint
// through assetsApi with the body the Inventory page sends; the server keeps
// its own checks (HR or admin to register and edit, admins for /assets/*).
// Resolve is Inventory's own dialog, reused unchanged.
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { httpMessage } from '../http-error';
import { assetsApi, assetsKeys, type AssetFields, type RetireStatus } from './assets-api';
import type { AssetCondition, AssetRequestRow, AssetSpecs, AssetsRegisterData, RegisterAssetRow } from './assets-types';
import { CONDITIONS, DASH, Dialog, ENTITIES, Field, Foot, NOT_RECORDED, RETIRE_CHOICES, STATUS_TEXT_MAX, StatePill, conditionLabel, cx, day, entityLabel, inr, leftLabel, specsLine, todayIso } from './assets-ui';

const err = (e: unknown, fallback = 'Could not save. Try again.') => httpMessage(e) ?? fallback;
const NEW_TYPE = '__new__';
const OTHER_ENTITY = '__other__';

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

const SPEC_FIELDS: Array<[keyof AssetSpecs, string, string]> = [['cpu', 'Processor', 'e.g. Intel i5 12th gen'], ['ramGb', 'RAM (GB)', 'e.g. 16'], ['storageGb', 'Storage (GB)', 'e.g. 512'], ['other', 'Other', 'e.g. Windows 11']];

type FormState = Required<Pick<AssetFields, 'brand' | 'model' | 'serialNumber' | 'warrantyEndsOn' | 'entityName' | 'specification' | 'vendorName' | 'acquisitionDate' | 'purchaseCost' | 'monthlyRent' | 'notes'>> & {
  assetCode: string;
  assetTypeId: string;
  ownership: 'OWNED' | 'RENTED';
  condition: AssetCondition | '';
  chargerIncluded: 'true' | 'false';
};

/** The form as a register row fills it (empty for Add). */
function formOf(row?: RegisterAssetRow, initialTypeId = ''): FormState {
  return {
    assetCode: '',
    assetTypeId: row?.typeId ?? initialTypeId,
    brand: row?.brand ?? '',
    model: row?.model ?? '',
    serialNumber: row?.serial ?? '',
    warrantyEndsOn: row?.warrantyEndsOn ?? '',
    condition: row?.condition ?? '',
    entityName: entityLabel(row?.entityName) ?? '',
    ownership: row?.ownership?.toUpperCase() === 'RENTED' ? 'RENTED' : 'OWNED',
    specification: row?.specification ?? '',
    vendorName: row?.vendor ?? '',
    acquisitionDate: row?.acquiredOn ?? '',
    purchaseCost: row?.cost != null ? String(row.cost) : '',
    monthlyRent: row?.rent != null ? String(row.rent) : '',
    chargerIncluded: row?.chargerIncluded ? 'true' : 'false',
    notes: row?.notes ?? '',
  };
}

/** Specs with empty values dropped; null when nothing is typed. */
function specsOf(s: AssetSpecs): AssetSpecs | null {
  const out = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, (v ?? '').trim()]).filter(([, v]) => v)) as AssetSpecs;
  return Object.keys(out).length ? out : null;
}
const sameSpecs = (a: AssetSpecs | null, b: AssetSpecs | null) => JSON.stringify(specsOf(a ?? {})) === JSON.stringify(specsOf(b ?? {}));

/** Bulk add: at most this many items at once (the server's limit too). */
const BULK_MAX = 50;

/**
 * The serial numbers box for bulk add: null when empty, else one trimmed serial
 * per item (trailing blank lines ignored; a blank line in between = no serial).
 * Returns the message to show when the count is wrong or a serial repeats.
 */
function serialList(text: string, count: number): string[] | null | string {
  const lines = text.split(/\r?\n/).map((s) => s.trim());
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (!lines.length) return null;
  if (lines.length !== count) return `Type ${count} serial numbers, one per line, or leave the box empty (${lines.length} typed).`;
  const seen = new Set<string>();
  for (const s of lines) {
    if (s.length > 120) return `${s.slice(0, 20)}… is longer than 120 characters.`;
    if (s && seen.has(s.toUpperCase())) return `${s} is in the list twice.`;
    seen.add(s.toUpperCase());
  }
  return lines;
}

/**
 * Add asset (empty) or Edit (pre-filled from a register row). Brand, model,
 * serial number, specs (types with specs only), warranty end, condition and
 * entity; the server keeps the older brandModel / modelNumber / specification
 * columns filled from them. New type: name and ID prefix, as Inventory.
 */
export function AssetFormDialog({ row, types, onClose, onDone, initialTypeId }: { row?: RegisterAssetRow; types: AssetsRegisterData['types']; onClose: () => void; onDone: (msg: string) => void; /** The type Add opens with (New asset forms, when none is spare); none on the Assets page. */ initialTypeId?: string }) {
  const edit = !!row;
  const [f, setF] = useState<FormState>(() => formOf(row, edit ? '' : initialTypeId));
  const [specs, setSpecs] = useState<AssetSpecs>(() => ({ ...(row?.specs ?? {}) }));
  const [typeName, setTypeName] = useState('');
  const [prefix, setPrefix] = useState('');
  // Another rental company, typed by hand (also how a saved one opens).
  const [otherEntity, setOtherEntity] = useState(() => !!formOf(row).entityName && !ENTITIES.some((n) => n === formOf(row).entityName));
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  // Add only: how many identical items (1–50), each with its own automatic Asset ID; serials one per line.
  const [qty, setQty] = useState('1');
  const [serialLines, setSerialLines] = useState('');
  const qtyNum = Number(qty);
  const many = !edit && Number.isInteger(qtyNum) && qtyNum > 1;
  const isNew = f.assetTypeId === NEW_TYPE;
  const hasSpecs = !isNew && !!types.find((t) => t.id === f.assetTypeId)?.hasSpecs;
  const next = useQuery({ queryKey: ['asset-next-code', f.assetTypeId], queryFn: () => assetsApi.nextCode(f.assetTypeId!), enabled: !edit && !!f.assetTypeId && !isNew, retry: false, meta: { persist: false } });
  const set = (k: keyof FormState) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });
  // An older row keeps its typed "Brand / model" until brand or model is filled in.
  const legacyName = edit && !row!.brand && !row!.model ? row!.brandModel : null;

  const go = async () => {
    if (!f.brand.trim() && !f.model.trim() && !legacyName) return setE('Add the brand or the model.');
    if (!edit && !f.assetTypeId) return setE('Choose the type.');
    if (isNew && !typeName.trim()) return setE('Name the new type.');
    if (isNew && prefix && !/^[A-Za-z]{1,6}$/.test(prefix)) return setE('The ID prefix is 1 to 6 letters, like L or TAB.');
    if (!edit && (!/^\d+$/.test(qty.trim()) || qtyNum < 1 || qtyNum > BULK_MAX)) return setE(`How many is a whole number from 1 to ${BULK_MAX}.`);
    if (many && isNew && !prefix) return setE('Add the ID prefix to add more than one.');
    if (otherEntity && !f.entityName.trim()) return setE('Type the company name.');
    const serials = many ? serialList(serialLines, qtyNum) : null;
    if (typeof serials === 'string') return setE(serials);
    setBusy(true);
    setE('');
    try {
      if (edit) {
        const before = formOf(row);
        const changed: Record<string, unknown> = Object.fromEntries(
          (Object.keys(f) as Array<keyof FormState>)
            .filter((k) => k !== 'assetCode' && String(f[k] ?? '').trim() !== String(before[k] ?? '').trim())
            .map((k) => [k, String(f[k]).trim() === '' ? null : String(f[k]).trim()]),
        );
        if (isNew) { delete changed.assetTypeId; changed.assetTypeName = typeName.trim(); if (prefix.trim()) changed.codePrefix = prefix.trim(); }
        if (hasSpecs && !sameSpecs(specs, row!.specs)) changed.specs = specsOf(specs);
        if (!Object.keys(changed).length) return onClose();
        await assetsApi.editAsset(row!.id, changed as Partial<AssetFields>);
        onDone(`${row!.code} saved.`);
      } else {
        const { assetTypeId, ...rest } = f;
        const body: AssetFields = {
          ...rest,
          ...(isNew ? { assetTypeName: typeName.trim(), codePrefix: prefix.trim() || undefined } : { assetTypeId }),
          ...(hasSpecs ? { specs: specsOf(specs) ?? undefined, specification: undefined } : {}),
        };
        if (many) {
          const { assetCode: _code, serialNumber: _serial, ...shared } = body;
          const out = await assetsApi.addAssets({ ...shared, count: qtyNum, ...(serials && { serialNumbers: serials }) });
          const codes = out?.assets ?? [];
          onDone(codes.length ? `Added ${codes.length}: ${codes[0].assetCode} to ${codes[codes.length - 1].assetCode}.` : `Added ${qtyNum}.`);
        } else {
          const out = await assetsApi.addAsset(body);
          onDone(out?.assetCode ? `Registered ${out.assetCode}. Write it on the sticker.` : 'Registered.');
        }
      }
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  const rented = f.ownership === 'RENTED';
  return (
    <Dialog title={edit ? `Edit ${row!.code}` : 'Add asset'} id="as-form-title" busy={busy} onClose={onClose} wide form foot={<Foot err={e} busy={busy} onClose={onClose} label={edit ? 'Save' : 'Add'} onGo={go} />}>
      {/* One two-column grid, filled row by row in the design's order (type and count, brand and model,
          specs, owned and vendor, price and serial); the fields the design lacks follow in pairs. */}
      <div className={cx('fg')}>
        <PickField label="Type" required>
          <Select aria-label="Type" value={f.assetTypeId} onChange={set('assetTypeId')}>
            <option value="">Choose a type</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.label}{t.codePrefix ? ` (${t.codePrefix}-)` : ''}</option>)}
            <option value={NEW_TYPE}>+ New type</option>
          </Select>
        </PickField>
        {!edit && (
          <Field label="How many" hint="Each gets its own asset ID">
            <input type="number" inputMode="numeric" min={1} max={BULK_MAX} step={1} value={qty} onChange={(x) => setQty(x.target.value)} />
          </Field>
        )}
        {isNew && (
          <>
            <Field label="New type name" required><input value={typeName} maxLength={60} onChange={(x) => setTypeName(x.target.value)} placeholder="e.g. Tablet" /></Field>
            <Field label="ID prefix" hint="New items of this type get IDs like TAB-01, TAB-02."><input value={prefix} maxLength={6} onChange={(x) => setPrefix(x.target.value.toUpperCase())} placeholder="TAB" /></Field>
          </>
        )}
        <Field label="Brand" required={!legacyName} hint={legacyName ? `Saved as “${legacyName}”. Fill in brand and model to replace it.` : undefined}>
          <input value={f.brand} maxLength={80} onChange={set('brand')} placeholder="e.g. Dell" />
        </Field>
        <Field label="Model"><input value={f.model} maxLength={120} onChange={set('model')} placeholder="e.g. Latitude 5440" /></Field>
        {hasSpecs && (
          <fieldset className={cx('specs')} aria-label="Specs">
            {SPEC_FIELDS.map(([k, label, hint]) => (
              <Field key={k} label={label}><input value={specs[k] ?? ''} maxLength={80} placeholder={hint} onChange={(x) => setSpecs({ ...specs, [k]: x.target.value })} /></Field>
            ))}
          </fieldset>
        )}
        {/* Owned, vendor, price and serial, then the fields the design lacks: five to a row from 641px, so the
            form keeps the design's height. */}
        <div className={cx('fmx')}>
        <PickField label="Owned or rented" required>
          <Select aria-label="Owned or rented" value={f.ownership} onChange={set('ownership')}><option value="OWNED">Owned</option><option value="RENTED">Rented</option></Select>
        </PickField>
        <Field label="Vendor"><input value={f.vendorName} maxLength={120} onChange={set('vendorName')} /></Field>
        {rented ? (
          <Field label="Rent (₹ a month)"><input type="number" min={0} step="0.01" value={f.monthlyRent} onChange={set('monthlyRent')} /></Field>
        ) : (
          <Field label="Price (₹)"><input type="number" min={0} step="0.01" value={f.purchaseCost} onChange={set('purchaseCost')} /></Field>
        )}
        {many ? (
          <Field label="Serial numbers, one per line" hint={`Optional. ${qtyNum} lines, in the order the IDs are given; leave empty for none.`}>
            <textarea rows={Math.min(qtyNum, 6)} value={serialLines} onChange={(x) => setSerialLines(x.target.value)} />
          </Field>
        ) : (
          <Field label="Serial no."><input value={f.serialNumber} maxLength={120} onChange={set('serialNumber')} /></Field>
        )}
        {!edit && !many && (
          <Field label="Asset ID">
            <input value={f.assetCode} maxLength={40} onChange={set('assetCode')} placeholder={next.data?.assetCode ?? 'Given automatically'} title={next.data?.assetCode ? `Leave empty to use ${next.data.assetCode}.` : 'Leave empty to give the next ID for the type.'} />
          </Field>
        )}
        <PickField label="Entity">
          <Select aria-label="Entity" title="The company that owns or rents it." value={otherEntity ? OTHER_ENTITY : f.entityName}
            onChange={(x) => { const other = x.target.value === OTHER_ENTITY; setOtherEntity(other); setF({ ...f, entityName: other ? '' : x.target.value }); }}>
            <option value="">{NOT_RECORDED}</option>
            {ENTITIES.map((n) => <option key={n} value={n}>{n}</option>)}
            <option value={OTHER_ENTITY}>Other company</option>
          </Select>
        </PickField>
        {otherEntity && <Field label="Company name" required><input value={f.entityName} maxLength={60} onChange={set('entityName')} placeholder="e.g. Rentex" /></Field>}
        <Field label={rented ? 'Date rented' : 'Date bought'}><input type="date" value={f.acquisitionDate} max={todayIso()} onChange={set('acquisitionDate')} /></Field>
        <Field label="Warranty ends"><input type="date" value={f.warrantyEndsOn} onChange={set('warrantyEndsOn')} /></Field>
        <PickField label="Condition">
          <Select aria-label="Condition" value={f.condition} onChange={set('condition')}>
            <option value="">{NOT_RECORDED}</option>
            {CONDITIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </PickField>
        <PickField label="Charger included">
          <Select aria-label="Charger included" value={f.chargerIncluded} onChange={set('chargerIncluded')}><option value="false">No</option><option value="true">Yes</option></Select>
        </PickField>
        {!hasSpecs && (
          <Field label="Specification"><input value={f.specification} maxLength={300} onChange={set('specification')} title="Size, colour, plan or anything that tells items apart." /></Field>
        )}
        <Field label="Notes"><textarea className={cx('fmxt')} rows={2} maxLength={500} value={f.notes} onChange={set('notes')} /></Field>
        {!edit && (
          <p className={cx('fmxn')}>
            {many ? `“Give to” is for one item at a time. Add the ${qtyNum} items, then give each one from its row.` : '“Give to” comes with the next approvals.'}
          </p>
        )}
        </div>
      </div>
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
      <label className={cx('chk')}><input type="checkbox" checked={repair} onChange={(x) => setRepair(x.target.checked)} />Send for repair</label>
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

/** Mark an item missing: the date it went missing (required) and where it was last seen (optional). */
export function MissingDialog({ row, onClose, onDone }: { row: RegisterAssetRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [since, setSince] = useState(todayIso());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    if (!since) return setE('Add the date it went missing.');
    if (since > todayIso()) return setE('The date can’t be in the future.');
    if (note.trim().length > STATUS_TEXT_MAX) return setE(`Keep the note under ${STATUS_TEXT_MAX} characters.`);
    setBusy(true);
    setE('');
    try {
      await assetsApi.markMissing(row.id, { missingSince: since, lastSeenNote: note.trim() || undefined });
      onDone(`${row.code} marked missing since ${day(since)}.`);
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Mark ${row.code} missing`} id="as-missing-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label="Mark missing" red onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.type}</b> · {row.brandModel}{row.holder ? <> · with <b>{row.holder.name}</b></> : null}</p>
      <Field label="Missing since" required><input type="date" value={since} max={todayIso()} onChange={(x) => setSince(x.target.value)} /></Field>
      <Field label="Last seen (optional)" hint="Where and with whom it was last seen."><textarea rows={2} maxLength={STATUS_TEXT_MAX} value={note} onChange={(x) => setNote(x.target.value)} /></Field>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>It stays in the register, flagged, until it is found or retired as lost.</p>
    </Dialog>
  );
}

/** Found again: clears the missing date and note. */
export function FoundDialog({ row, onClose, onDone }: { row: RegisterAssetRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    setBusy(true);
    setE('');
    try {
      await assetsApi.markFound(row.id, { note: note.trim() || undefined });
      onDone(`${row.code} found.`);
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`${row.code} found`} id="as-found-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label="Mark found" onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.type}</b> · {row.brandModel} · missing since <b>{day(row.missingSince)}</b></p>
      {row.lastSeenNote ? <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--muted)' }}>Last seen: {row.lastSeenNote}</p> : null}
      <Field label="Note (optional)" hint="Where it turned up. It goes into the item's story."><textarea rows={2} maxLength={STATUS_TEXT_MAX} value={note} onChange={(x) => setNote(x.target.value)} /></Field>
    </Dialog>
  );
}

/**
 * Retire an item with a reason: scrapped, sold, lost or returned to the vendor.
 * It leaves the active register; its story keeps who, when and why. The server
 * refuses an item someone still holds (return it first).
 */
export function RetireDialog({ row, onClose, onDone }: { row: RegisterAssetRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [status, setStatus] = useState<RetireStatus | ''>(row.missingSince ? 'LOST' : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const go = async () => {
    if (!status) return setE('Choose why it leaves.');
    if (!reason.trim()) return setE('Add the reason.');
    if (reason.trim().length > STATUS_TEXT_MAX) return setE(`Keep the reason under ${STATUS_TEXT_MAX} characters.`);
    setBusy(true);
    setE('');
    try {
      await assetsApi.retire(row.id, { status, reason: reason.trim() });
      onDone(`${row.code} retired: ${leftLabel(status).toLowerCase()}.`);
    } catch (x) {
      setE(err(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Retire ${row.code}`} id="as-retire-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label="Retire" red onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.type}</b> · {row.brandModel}</p>
      <PickField label="Why it leaves" required>
        <Select aria-label="Why it leaves" value={status} onChange={(x) => setStatus(x.target.value as RetireStatus | '')}>
          <option value="">Choose</option>
          {RETIRE_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </PickField>
      {status ? <p style={{ margin: '-4px 0 10px', fontSize: 12, color: 'var(--muted)' }}>{RETIRE_CHOICES.find(([k]) => k === status)?.[2]}</p> : null}
      <Field label="Reason" required hint="Kept on the item's story with your name and the date."><textarea rows={3} maxLength={STATUS_TEXT_MAX} value={reason} onChange={(x) => setReason(x.target.value)} /></Field>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>It leaves the register (turn on “Show retired” to see it). Sold and lost can’t be undone.</p>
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

/** The manager's name as a row carries it ("Not recorded" when the request has none). */
export const managerLabel = (name: string | null | undefined) => (name && name !== NOT_RECORDED ? name : 'the manager');
export const ON_BEHALF_REASON_MAX = 500;

/**
 * Admins only: decide the manager step on the manager's behalf (owner's default rule, 8 Dec 2026).
 * The reason is required; the server records "Approved by you on behalf of manager X" in the
 * manager note and the audit trail, and tells the employee and the manager.
 */
export function OnBehalfDialog({ row, action, onClose, onDone }: { row: AssetRequestRow; action: 'ok' | 'no'; onClose: () => void; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState('');
  const manager = managerLabel(row.waitingForManager);
  const verb = action === 'ok' ? 'Approve' : 'Reject';
  const go = async () => {
    if (!reason.trim()) return setE(`Give the reason for deciding on behalf of ${manager}.`);
    setBusy(true);
    setE('');
    try {
      await assetsApi.managerOnBehalf(row.id, { decision: action === 'ok' ? 'APPROVED' : 'REJECTED', reason: reason.trim(), note: note.trim() || undefined });
      onDone(action === 'ok' ? `Approved ${row.code} on behalf of ${manager}. It is with HR now.` : `Rejected ${row.code} on behalf of ${manager}. The request is closed.`);
    } catch (x) {
      setE(err(x, 'Could not save the decision. Try again.'));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`${verb} ${row.code} on behalf of ${manager}`} id="as-behalf-title" busy={busy} onClose={onClose} foot={<Foot err={e} busy={busy} onClose={onClose} label={`${verb} on behalf`} red={action === 'no'} onGo={go} />}>
      <p style={{ margin: '0 0 10px' }}><b>{row.person.name}</b> · {row.items || row.kindLabel || row.kind} · {row.reason}</p>
      <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--muted)' }}>
        This request is waiting for {manager}. It will be recorded as {action === 'ok' ? 'approved' : 'not approved'} by you on behalf of {manager}, with your reason. The employee and {manager} are told.
      </p>
      <Field label="Reason for deciding on behalf" required>
        <textarea rows={2} maxLength={ON_BEHALF_REASON_MAX} value={reason} onChange={(x) => setReason(x.target.value)} />
      </Field>
      <Field label="Note (optional)">
        <textarea rows={2} maxLength={1000} value={note} onChange={(x) => setNote(x.target.value)} />
      </Field>
    </Dialog>
  );
}

/** The register fields of one item; anything missing reads "Not recorded". */
export function ItemDetails({ row }: { row: RegisterAssetRow }) {
  const spec = specsLine(row.specs) ?? row.specification;
  const items: Array<[string, string | null]> = [
    ['Brand', row.brand],
    ['Model', row.model],
    ['Serial no.', row.serial],
    ['Specs', spec],
    ['Warranty ends', row.warrantyEndsOn ? day(row.warrantyEndsOn) : null],
    ['Condition', conditionLabel(row.condition)],
    ['Entity', entityLabel(row.entityName)],
  ];
  // Missing and Retired show only when they apply; each detail reads "Not recorded" when it was not saved.
  if (row.missingSince) items.push(['Missing since', day(row.missingSince)], ['Last seen', row.lastSeenNote ?? null]);
  if (row.state === 'LEFT') items.push(['Left as', leftLabel(row.status)], ['Retired on', row.retiredOn ? day(row.retiredOn) : null], ['Retired by', row.retiredBy ?? null], ['Why', row.retiredReason ?? null]);
  return (
    <dl aria-label="Item details" style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '3px 14px', margin: '0 0 12px', fontSize: 12.5 }}>
      {items.map(([label, value]) => (
        <div key={label} style={{ display: 'contents' }}>
          <dt style={{ color: 'var(--muted)' }}>{label}</dt>
          <dd style={{ margin: 0, color: value ? undefined : 'var(--muted)' }}>{value || NOT_RECORDED}</dd>
        </div>
      ))}
    </dl>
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
          <p style={{ margin: '0 0 6px' }}>
            {s.asset.brandModel} · <StatePill state={s.asset.state} unclear={s.asset.unclear} status={s.asset.status} />
            {s.asset.missingSince ? <> <span className={cx('why', 'r')}>Missing since {day(s.asset.missingSince)}</span></> : null}
          </p>
          <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--muted)' }}>
            {s.asset.ownership.toUpperCase() === 'RENTED' ? `Rented, ${inr(s.asset.rent)} a month` : `Owned, ${inr(s.asset.cost)}`} · {s.asset.vendor ?? 'No vendor'}
          </p>
          <ItemDetails row={s.asset} />
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, borderLeft: '2px solid var(--line)' }}>
            {s.events.map((ev, i) => (
              <li key={i} style={{ padding: '6px 0 6px 14px', position: 'relative' }}>
                <span style={{ position: 'absolute', left: -6, top: 11, width: 10, height: 10, borderRadius: 5, background: ev.kind === 'MISSING' || ev.kind === 'RETIRED' ? 'var(--alert)' : ev.kind === 'REPAIR' ? 'var(--s4)' : ev.kind === 'RETURNED' || ev.kind === 'FOUND' ? 'var(--s2)' : 'var(--s1)' }} />
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{day(ev.on)}</b> · {ev.text}{ev.by ? <span style={{ color: 'var(--muted)' }}> · {ev.by}</span> : null}
              </li>
            ))}
          </ol>
        </>
      )}
    </Dialog>
  );
}
