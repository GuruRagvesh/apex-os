'use client';

// Asset register, as the design draws it: By person (one row per holder, one
// column per asset type) or By asset (every item, with a "Needs attention" /
// "All items" switch), and the CSV of the rows shown. Each row's actions open
// the existing Inventory action through the Assets dialogs. Actions the
// viewer's role would be refused are greyed out with the reason, never hidden.
import { Fragment, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { api, unwrap } from '@apex/shared-auth';
import { ResolveRecordDialog, SetHolderDialog } from '@/app/(dashboard)/(operations)/assets/record-dialogs';
import { SendAssetFormDialog, type SendFormPreset } from '@/app/(dashboard)/(operations)/assets/send-asset-form-dialog';
import type { AssetsRegisterData, RegisterAssetRow } from './assets-types';
import { AssetFormDialog, BackFromRepairDialog, FoundDialog, IssueDialog, MissingDialog, RepairDialog, RetireDialog, ReturnDialog, StoryPanel } from './assets-dialogs';
import { ActionsMenu, DASH, Locked, StatePill, conditionLabel, cx, day, entityLabel, inr, specsLine, todayIso } from './assets-ui';

export const ADMIN_ONLY = 'Admins only';
const REGISTER_ONLY = 'HR or admins only';
const STOCK_ONLY = 'HR or admins only';
/** Why Retire is greyed out for an item someone holds (the server refuses it with 409 too). */
export const RETURN_FIRST = 'Return it first';
export const FORM_FIRST = 'On an asset form: finish or cancel it first';
export const FORMS_LATER = 'Asset forms need the approved schema change';
/** Why a register row's Form / Return cannot open: the holder written on the item matches no Apex person. */
export const NOT_MATCHED = 'Not matched to an Apex person, so a form cannot be sent';

/**
 * The form a By person row offers: Form = assign form (a current holder records what they have),
 * Return = handover form (a leaver records what they give back). The person is filled in; the
 * employee lists the items on the form (the server picks items only for forms sent from a ticket).
 */
export function personForm(p: { person: { id: string | null; name: string }; left: boolean }): { label: string; preset?: SendFormPreset; why?: string } {
  const label = p.left ? 'Return' : 'Form';
  if (!p.person.id) return { label, why: NOT_MATCHED };
  return { label, preset: { recipientId: p.person.id, recipientName: p.person.name, purposes: [p.left ? 'HANDOVER' : 'ASSIGN'], scope: 'MULTIPLE' } };
}

type Act = { kind: 'edit' | 'issue' | 'return' | 'repair' | 'back' | 'resolve' | 'confirm' | 'holder' | 'story' | 'missing' | 'found' | 'retire'; row: RegisterAssetRow };

/** The holder tag beside the name (owner, 14 Dec 2026): a name-only match is a suggestion; no match is not confirmed. */
export function holderTag(r: RegisterAssetRow): string | null {
  if (!r.allocationId) return null;
  if (r.holderState === 'NAME_SUGGESTED') return 'suggested';
  if (r.holderState === 'NOT_CONFIRMED') return 'Holder not confirmed';
  return null;
}

/** The actions one row offers, in the order shown. Exported for the tests. */
export function rowActions(row: RegisterAssetRow, can: AssetsRegisterData['can']): Array<{ kind: Act['kind']; label: string; locked?: string }> {
  const out: Array<{ kind: Act['kind']; label: string; locked?: string }> = [{ kind: 'story', label: 'Story' }];
  if (row.state === 'LEFT') return out;
  out.push({ kind: 'edit', label: 'Edit', locked: can.register ? undefined : REGISTER_ONLY });
  if (row.unclear && row.allocationId) out.push({ kind: 'resolve', label: 'Resolve', locked: can.register ? undefined : REGISTER_ONLY });
  if (row.allocationId && row.holderState === 'NAME_SUGGESTED' && row.holder?.id) out.push({ kind: 'confirm', label: 'Confirm', locked: can.register ? undefined : REGISTER_ONLY });
  if (row.allocationId && (row.holderState === 'NAME_SUGGESTED' || row.holderState === 'NOT_CONFIRMED')) out.push({ kind: 'holder', label: 'Set holder', locked: can.register ? undefined : REGISTER_ONLY });
  if (row.state === 'SPARE') out.push({ kind: 'issue', label: 'Issue', locked: can.stockActions ? undefined : STOCK_ONLY });
  if ((row.state === 'IN_USE' || row.state === 'WITH_LEAVER') && row.allocationId && !row.unclear) out.push({ kind: 'return', label: 'Return', locked: can.stockActions ? undefined : STOCK_ONLY });
  if (row.state === 'SPARE' || row.state === 'IN_USE') out.push({ kind: 'repair', label: 'Repair', locked: can.stockActions ? undefined : STOCK_ONLY });
  if (row.state === 'IN_REPAIR' && row.openRepairId) out.push({ kind: 'back', label: 'Back from repair', locked: can.stockActions ? undefined : STOCK_ONLY });
  if (row.missingSince) out.push({ kind: 'found', label: 'Found', locked: can.register ? undefined : REGISTER_ONLY });
  else out.push({ kind: 'missing', label: 'Mark missing', locked: can.register ? undefined : REGISTER_ONLY });
  const held = !!row.allocationId || row.state === 'IN_USE' || row.state === 'WITH_LEAVER';
  out.push({ kind: 'retire', label: 'Retire', locked: !can.register ? REGISTER_ONLY : held ? RETURN_FIRST : row.state === 'RESERVED' ? FORM_FIRST : undefined });
  return out;
}

/** The status tags beside an item's state: Damaged, and Missing since the date (both red). */
export function statusTags(r: RegisterAssetRow): string[] {
  const t: string[] = [];
  if (r.condition === 'DAMAGED') t.push('Damaged');
  if (r.missingSince) t.push(`Missing since ${day(r.missingSince)}`);
  return t;
}

/** Why an item needs attention, in the design's small tags (red = act soon). */
function whyTags(r: RegisterAssetRow): Array<[string, boolean]> {
  const w: Array<[string, boolean]> = [];
  if (r.missingSince) w.push([`Missing since ${day(r.missingSince)}`, true]);
  if (r.state === 'WITH_LEAVER') w.push(['With a leaver', true]);
  if (r.condition === 'DAMAGED') w.push(['Damaged', true]);
  if (r.state === 'IN_REPAIR') w.push(['In repair', false]);
  if (r.unclear) w.push(['Holder not linked', false]);
  if (r.allocationId && r.holderState === 'NOT_CONFIRMED') w.push(['Holder not confirmed', false]);
  if (!r.acquiredOn) w.push(['No purchase date', false]);
  return w;
}

export function Toggle<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className={cx('tg')} role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" className={cx(value === k && 'on')} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

const sub = (t: string | null | undefined) => <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t ?? DASH}</div>;
const COMPUTER = /laptop|desktop/i;
/** The person matrix drops the company prefix, as the design does (the full code is in the item's story). */
const short = (code: string) => (!code || code === DASH ? 'No tag' : code.replace(/^TE-/, ''));
/** A computer's chip line, as the design writes it: "Dell · i5 12G · 16GB" (null without a brand and processor). */
export function chipSpec(row: RegisterAssetRow | undefined): string | null {
  if (!row?.brand || !row.specs?.cpu) return null;
  const cpu = row.specs.cpu.replace(/\b(\d+)(st|nd|rd|th) gen\b/i, '$1G');
  const ram = row.specs.ramGb ? `${row.specs.ramGb}${/^\d+(\.\d+)?$/.test(row.specs.ramGb) ? 'GB' : ''}` : null;
  return [row.brand, cpu, ram].filter(Boolean).join(' · ');
}

/** Age in years from the date bought or rented. */
function ageOf(acquiredOn: string | null, today: string): string {
  if (!acquiredOn) return DASH;
  const y = (Date.parse(today) - Date.parse(acquiredOn)) / (365.25 * 86400000);
  return y < 0 ? DASH : `${y.toFixed(1)} y`;
}

export function AssetsRegister({
  data, view, attention, retired = false, onView, onAttention, onRetired, onDownload, downloading, onDone, toCheck,
}: {
  data: AssetsRegisterData;
  view: 'asset' | 'person';
  attention: boolean;
  /** Also show retired items (sold, lost, scrapped, returned to the vendor); only with "All items". */
  retired?: boolean;
  onView: (v: 'asset' | 'person') => void;
  onAttention: (on: boolean) => void;
  onRetired?: (on: boolean) => void;
  onDownload: () => void;
  downloading: boolean;
  onDone: (msg: string) => void;
  /** Asset IDs (upper case) with an open item on the To check list. */
  toCheck?: Set<string>;
}) {
  const [act, setAct] = useState<Act | null>(null);
  const [sending, setSending] = useState<SendFormPreset | null>(null);
  const close = () => setAct(null);
  const done = (msg: string) => { setAct(null); onDone(msg); };
  // Confirm is one click: it links the suggested person (the server re-checks the suggestion).
  const confirm = useMutation({
    mutationFn: (row: RegisterAssetRow) => unwrap<{ message: string }>(api.post(`/asset-registry/allocations/${row.allocationId}/holder`, { userId: row.holder?.id, confirm: true })),
    onSuccess: (out) => onDone(out?.message ?? 'Holder confirmed'),
    onError: (e: any) => toast.error(e?.response?.data?.message ?? e?.message ?? 'Could not confirm. Try again.'),
  });
  const byId = new Map(data.assets.map((a) => [a.id, a]));
  const [today] = useState(todayIso);
  const cols = data.types.map((t) => t.label);
  const items = data.people.reduce((s, p) => s + p.items.length, 0);
  const count = view === 'person' ? `${data.people.length} people · ${items} items` : `${data.assets.length} item${data.assets.length === 1 ? '' : 's'}`;

  return (
    <section className={cx('card', 'mt')} aria-label="Asset register">
      <div className={cx('ch')}>
        <h3>Asset register</h3>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className={cx('sub')}>{count}</span>
          <Toggle label="Show" value={view} onChange={onView} options={[['person', 'By person'], ['asset', 'By asset']]} />
          <button type="button" className={cx('dl')} disabled={downloading} onClick={onDownload}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M4 20h16" /></svg>
            {downloading ? 'Preparing…' : 'CSV'}
          </button>
        </div>
      </div>

      {view === 'person' ? (
        <div className={cx('tw')}>
          <table className={cx('whot')}>
            <thead>
              <tr><th className={cx('stk')}>Employee</th>{cols.map((c) => <th key={c}>{c}</th>)}<th className={cx('n')}>Items</th><th className={cx('n')}>Rent a month</th><th>Form</th></tr>
            </thead>
            <tbody>
              {data.people.length === 0 ? (
                <tr><td colSpan={cols.length + 4} className={cx('empty')}>Nobody holds an item that matches</td></tr>
              ) : data.people.map((p) => {
                const rent = p.items.reduce((s, i) => s + (byId.get(i.assetId)?.rent ?? 0), 0);
                return (
                  <tr key={p.person.id ?? p.person.name} className={cx(p.left && 'lvr')}>
                    <td className={cx('stk')}><b>{p.person.name}</b>{p.left ? <> <span className={cx('why', 'r')}>Left</span></> : null}{sub(`${p.person.designation ?? DASH} · ${p.person.department ?? DASH}`)}</td>
                    {cols.map((c) => {
                      const mine = p.items.filter((i) => i.type === c);
                      return (
                        <td key={c}>
                          {mine.length ? mine.map((i) => {
                            const row = byId.get(i.assetId);
                            const cls = cx('ac', row?.state === 'IN_REPAIR' ? 'rp' : row?.condition === 'DAMAGED' && 'dm');
                            const body = <>{short(i.code)}{COMPUTER.test(c) ? <small>{chipSpec(row) ?? i.brandModel}</small> : null}</>;
                            return row
                              ? <button key={i.allocationId} type="button" className={cls} onClick={() => setAct({ kind: 'story', row })} aria-label={`Story ${i.code}`}>{body}</button>
                              : <span key={i.allocationId} className={cls}>{body}</span>;
                          }) : <span className={cx('no')}>{DASH}</span>}
                        </td>
                      );
                    })}
                    <td className={cx('n')}><b>{p.items.length}</b></td>
                    <td className={cx('n')}>{rent ? inr(rent) : DASH}</td>
                    <td>{(() => {
                      const f = personForm(p);
                      return f.preset
                        ? <button type="button" className={cx('afb')} aria-label={`${f.label} form for ${p.person.name}`} title={p.left ? 'Send a handover form' : 'Send an assign form'} onClick={() => setSending(f.preset!)}>{f.label}</button>
                        : <Locked label={f.label} why={f.why!} />;
                    })()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className={cx('bar3')}>
            <Toggle label="Needs attention" value={attention ? '1' : '0'} onChange={(v) => onAttention(v === '1')} options={[['1', 'Needs attention'], ['0', 'All items']]} />
            {!attention && onRetired && (
              <label className={cx('sub')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginLeft: 10 }}>
                <input type="checkbox" checked={retired} onChange={(x) => onRetired(x.target.checked)} /> Show retired
              </label>
            )}
          </div>
          <div className={cx('tw')}>
            <table className={cx('rg')}>
              <thead>
                <tr>
                  <th>Asset tag</th><th>Type</th><th>Brand / model</th><th>Spec</th><th>Holder</th><th>Department</th><th>Since</th><th>Status</th><th>Condition</th><th>Owned or rented</th><th>Entity</th><th>From</th><th className={cx('n')}>Age</th><th>Warranty</th>{attention && <th>Why</th>}<th />
                </tr>
              </thead>
              <tbody>
                {data.assets.length === 0 ? (
                  <tr><td colSpan={attention ? 17 : 16} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>{attention ? 'Nothing needs attention' : 'No items match'}</td></tr>
                ) : data.assets.map((r) => {
                  const rented = r.ownership.toUpperCase() === 'RENTED';
                  return (
                    <tr key={r.id}>
                      <td><b>{r.code}</b>{toCheck?.has(r.code.toUpperCase()) ? <> <span className={cx('why', 'r')} title="Something from an imported sheet: see To check">To check</span></> : null}</td>
                      <td>{r.type}</td>
                      <td>{r.brandModel || DASH}{r.serial ? sub(`S/N ${r.serial}`) : null}</td>
                      <td>{specsLine(r.specs) ?? r.specification ?? DASH}</td>
                      <td>{r.holder ? <>{r.holder.name}{r.unclear ? <> <span className={cx('tc')}>unclear</span></> : null}{holderTag(r) ? <> <span className={cx('tc')}>{holderTag(r)}</span></> : null}</> : DASH}</td>
                      <td>{r.holder?.department ?? DASH}</td>
                      <td className={cx('num')}>{day(r.since)}</td>
                      <td><StatePill state={r.state} status={r.status} />{statusTags(r).map((t) => <Fragment key={t}> <span className={cx('why', 'r')}>{t}</span></Fragment>)}</td>
                      <td>{conditionLabel(r.condition) ?? DASH}</td>
                      <td>{rented ? 'Rented' : 'Owned'}{rented ? (r.rent ? sub(`${inr(r.rent)} a month`) : null) : (r.cost ? sub(inr(r.cost)) : null)}</td>
                      <td>{entityLabel(r.entityName) ?? DASH}</td>
                      <td>{r.vendor ?? DASH}</td>
                      <td className={cx('n')}>{ageOf(r.acquiredOn, today)}</td>
                      <td className={cx('num')}>{day(r.warrantyEndsOn)}{r.warrantyEndsOn && r.warrantyEndsOn < today ? sub('ended') : null}</td>
                      {attention && <td className={cx('whycell')}><div className={cx('whys')}>{whyTags(r).map(([t, red]) => <span key={t} className={cx('why', red && 'r')}>{t}</span>)}</div></td>}
                      <td className={cx('rowact')}>
                        <ActionsMenu label={`Actions for ${r.code}`} actions={rowActions(r, data.can).map((a) => ({
                          key: a.kind,
                          label: a.kind === 'confirm' ? `Confirm ${r.holder?.name ?? 'holder'}` : a.label,
                          locked: a.locked,
                          busy: a.kind === 'confirm' && confirm.isPending,
                          onPick: () => (a.kind === 'confirm' ? confirm.mutate(r) : setAct({ kind: a.kind, row: r })),
                        }))} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {act?.kind === 'story' && <StoryPanel id={act.row.id} onClose={close} />}
      {sending && <SendAssetFormDialog preset={sending} onClose={() => setSending(null)} onSent={(form) => { setSending(null); onDone(`Form ${form.formCode} sent to ${form.recipientName}`); }} />}
      {act?.kind === 'edit' && <AssetFormDialog row={act.row} types={data.types} onClose={close} onDone={done} />}
      {act?.kind === 'issue' && <IssueDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'return' && <ReturnDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'repair' && <RepairDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'back' && <BackFromRepairDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'missing' && <MissingDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'found' && <FoundDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'retire' && <RetireDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'holder' && act.row.allocationId && (
        <SetHolderDialog
          allocationId={act.row.allocationId}
          code={act.row.code}
          sheetName={act.row.holder?.name ?? null}
          suggestedId={act.row.holderState === 'NAME_SUGGESTED' ? act.row.holder?.id ?? null : null}
          onClose={close}
          onDone={done}
        />
      )}
      {act?.kind === 'resolve' && act.row.allocationId && (
        <ResolveRecordDialog
          row={{
            id: act.row.allocationId,
            employeeName: act.row.holder?.name ?? 'the holder',
            fromDate: act.row.since ?? '',
            asset: { assetCode: act.row.code, brandModel: act.row.brandModel, assetType: { name: act.row.type } },
          }}
          onClose={close}
          onDone={() => done(`${act.row.code} resolved.`)}
        />
      )}
    </section>
  );
}
