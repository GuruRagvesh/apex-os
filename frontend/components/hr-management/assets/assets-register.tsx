'use client';

// Asset register: every item (By asset) or every holder (By person), with a
// "Needs attention" switch and the CSV of the rows shown. Each row's actions
// open the existing Inventory action through the Assets dialogs. Actions the
// viewer's role would be refused are greyed out with the reason, never hidden.
import { useState } from 'react';
import { ResolveRecordDialog } from '@/app/(dashboard)/(operations)/assets/record-dialogs';
import type { AssetsRegisterData, RegisterAssetRow } from './assets-types';
import { AssetFormDialog, BackFromRepairDialog, IssueDialog, RepairDialog, ReturnDialog, StoryPanel } from './assets-dialogs';
import { DASH, Locked, ROW_ACTS, ROW_BTN, StatePill, cx, day, inr } from './assets-ui';
import { Empty } from '../attendance/attendance-ui';

export const ADMIN_ONLY = 'Admins only until you approve HR access (proposal question 7)';
const REGISTER_ONLY = 'HR or admins only';

type Act = { kind: 'edit' | 'issue' | 'return' | 'repair' | 'back' | 'resolve' | 'story'; row: RegisterAssetRow };

/** The actions one row offers, in the order shown. Exported for the tests. */
export function rowActions(row: RegisterAssetRow, can: AssetsRegisterData['can']): Array<{ kind: Act['kind']; label: string; locked?: string }> {
  const out: Array<{ kind: Act['kind']; label: string; locked?: string }> = [{ kind: 'story', label: 'Story' }];
  if (row.state === 'LEFT') return out;
  out.push({ kind: 'edit', label: 'Edit', locked: can.register ? undefined : REGISTER_ONLY });
  if (row.unclear && row.allocationId) out.push({ kind: 'resolve', label: 'Resolve', locked: can.register ? undefined : REGISTER_ONLY });
  if (row.state === 'SPARE') out.push({ kind: 'issue', label: 'Issue', locked: can.adminActions ? undefined : ADMIN_ONLY });
  if ((row.state === 'IN_USE' || row.state === 'WITH_LEAVER') && row.allocationId && !row.unclear) out.push({ kind: 'return', label: 'Return', locked: can.adminActions ? undefined : ADMIN_ONLY });
  if (row.state === 'SPARE' || row.state === 'IN_USE') out.push({ kind: 'repair', label: 'Repair', locked: can.adminActions ? undefined : ADMIN_ONLY });
  if (row.state === 'IN_REPAIR' && row.openRepairId) out.push({ kind: 'back', label: 'Back from repair', locked: can.adminActions ? undefined : ADMIN_ONLY });
  return out;
}

function Toggle<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className={cx('tg')} role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" className={cx(value === k && 'on')} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

export function AssetsRegister({
  data, view, attention, onView, onAttention, onDownload, downloading, onDone,
}: {
  data: AssetsRegisterData;
  view: 'asset' | 'person';
  attention: boolean;
  onView: (v: 'asset' | 'person') => void;
  onAttention: (on: boolean) => void;
  onDownload: () => void;
  downloading: boolean;
  onDone: (msg: string) => void;
}) {
  const [act, setAct] = useState<Act | null>(null);
  const close = () => setAct(null);
  const done = (msg: string) => { setAct(null); onDone(msg); };
  const byId = new Map(data.assets.map((a) => [a.id, a]));

  return (
    <section className={cx('card', 'mt')} aria-label="Asset register">
      <div className={cx('ch')}>
        <h3>Asset register</h3>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Toggle label="Show" value={view} onChange={onView} options={[['asset', 'By asset'], ['person', 'By person']]} />
          <Toggle label="Needs attention" value={attention ? '1' : '0'} onChange={(v) => onAttention(v === '1')} options={[['0', 'All'], ['1', `Needs attention (${data.attentionCount})`]]} />
          <button type="button" className={cx('btn')} disabled={downloading} onClick={onDownload}>{downloading ? 'Preparing…' : 'Download CSV'}</button>
        </span>
      </div>

      {view === 'asset' ? (
        data.assets.length === 0 ? (
          <Empty text={attention ? 'Nothing needs attention' : 'No items match'} h={120} />
        ) : (
          <div className={cx('tw')}>
            <table className={cx('rTab')}>
              <thead>
                <tr>
                  <th>Asset ID</th><th>Type</th><th>Brand / model</th><th>State</th><th>With</th><th>Since</th><th>Owned / rented</th><th className={cx('stickyR')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.assets.map((r) => (
                  <tr key={r.id}>
                    <td className={cx('num')}><b>{r.code}</b></td>
                    <td>{r.type}</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 150 }}>{r.brandModel}{r.specification ? <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.specification}</div> : null}</td>
                    <td><StatePill state={r.state} unclear={r.unclear} /></td>
                    <td>{r.holder ? <span><b>{r.holder.name}</b>{r.holder.department ? <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.holder.department}</div> : null}</span> : DASH}</td>
                    <td className={cx('num')}>{day(r.since)}</td>
                    <td>{r.ownership.toUpperCase() === 'RENTED' ? `Rented · ${inr(r.rent)}/mo` : `Owned · ${inr(r.cost)}`}</td>
                    <td className={cx('stickyR')}>
                      <div className={cx('acts')} style={ROW_ACTS}>
                        {rowActions(r, data.can).map((a) => (a.locked ? <Locked key={a.kind} label={a.label} why={a.locked} /> : (
                          <button key={a.kind} type="button" className={cx('ab')} style={ROW_BTN} onClick={() => setAct({ kind: a.kind, row: r })} aria-label={`${a.label} ${r.code}`}>{a.label}</button>
                        )))}
                      </div>
                    </td>
                  </tr>
                ))}
                <tr><td colSpan={8} style={{ color: 'var(--faint)' }}>{data.assets.length} of {data.total} item{data.total === 1 ? '' : 's'} · actions use the Inventory rules and are recorded with who and when</td></tr>
              </tbody>
            </table>
          </div>
        )
      ) : data.people.length === 0 ? (
        <Empty text="Nobody holds an item that matches" h={120} />
      ) : (
        <div className={cx('tw')}>
          <table className={cx('rTab')}>
            <thead><tr><th>Person</th><th className={cx('n')}>Items</th><th>What they have</th></tr></thead>
            <tbody>
              {data.people.map((p) => (
                <tr key={p.person.id ?? p.person.name}>
                  <td><b>{p.person.name}</b><div style={{ fontSize: 11.5, color: p.left ? 'var(--alert)' : 'var(--muted)' }}>{p.left ? 'Has left · items to collect' : p.person.department ?? DASH}</div></td>
                  <td className={cx('n')}>{p.items.length}</td>
                  <td style={{ whiteSpace: 'normal' }}>
                    {p.items.map((i, n) => {
                      const row = byId.get(i.assetId);
                      return (
                        <span key={i.allocationId}>
                          {n > 0 && ' · '}
                          {row ? <button type="button" className={cx('lnk')} onClick={() => setAct({ kind: 'story', row })}>{i.code}</button> : <b>{i.code}</b>} {i.type}{i.unclear ? <span style={{ color: 'var(--alert)' }}> (unclear)</span> : null}
                          <span style={{ color: 'var(--muted)' }}> since {day(i.since)}</span>
                        </span>
                      );
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {act?.kind === 'story' && <StoryPanel id={act.row.id} onClose={close} />}
      {act?.kind === 'edit' && <AssetFormDialog row={act.row} types={data.types} onClose={close} onDone={done} />}
      {act?.kind === 'issue' && <IssueDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'return' && <ReturnDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'repair' && <RepairDialog row={act.row} onClose={close} onDone={done} />}
      {act?.kind === 'back' && <BackFromRepairDialog row={act.row} onClose={close} onDone={done} />}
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
