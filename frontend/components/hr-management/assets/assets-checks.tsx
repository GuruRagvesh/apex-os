'use client';

// Inventory → To check: what HR should look at after an asset sheet import
// (notes and doubts from the sheet, and Apex's own checks). HR fixes the record
// with the usual register actions, then marks the item Done or Not needed.
// Nothing here changes an asset by itself.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { assetsApi, assetsKeys, type CheckItem, type CheckList } from './assets-api';
import { Toggle } from './assets-register';
import { DASH, cx, day } from './assets-ui';

const CLOSED_AS: Record<string, string> = { DONE: 'Done', NOT_NEEDED: 'Not needed' };

export function AssetsChecks({ data, can, onOpenAsset, onDone }: {
  data: CheckList;
  /** HR, admins and super admin may close items (the server checks again). */
  can: boolean;
  onOpenAsset: (code: string) => void;
  onDone: (msg: string) => void;
}) {
  const client = useQueryClient();
  const [show, setShow] = useState<'open' | 'closed'>('open');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const rows = show === 'open' ? data.open : data.closed;

  const set = async (item: CheckItem, status: CheckItem['status']) => {
    setBusy(item.id);
    setError('');
    try {
      await assetsApi.setCheck(item.id, status);
      await client.invalidateQueries({ queryKey: assetsKeys.checks() });
      onDone(status === 'OPEN' ? 'Back on the To check list' : `Marked ${CLOSED_AS[status].toLowerCase()}`);
    } catch {
      setError('That did not work. Try again.');
    } finally {
      setBusy('');
    }
  };

  return (
    <section className={cx('card', 'mt')} aria-label="To check">
      <div className={cx('ch')}>
        <h3>To check</h3>
        <Toggle<'open' | 'closed'> label="Show" value={show} onChange={setShow} options={[['open', `Open (${data.open.length})`], ['closed', `Closed (${data.closed.length})`]]} />
      </div>
      {error && <p className={cx('sub')} role="alert" style={{ color: 'var(--alert)', margin: '0 0 8px' }}>{error}</p>}
      <div className={cx('tw')}>
        <table className={cx('rg')}>
          <thead>
            <tr><th>Asset</th><th>Person</th><th>What to check</th><th>In the sheet</th>{show === 'closed' && <th>Closed</th>}<th /></tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={show === 'closed' ? 6 : 5} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>{show === 'open' ? 'Nothing to check' : 'Nothing closed yet'}</td></tr>
            ) : rows.map((x) => (
              <tr key={x.id}>
                <td>{x.assetCode ? <b>{x.assetCode}</b> : DASH}</td>
                <td>{x.person ?? DASH}</td>
                <td style={{ whiteSpace: 'normal', minWidth: 260 }}>{x.text}</td>
                <td>{x.sheet}{x.row ? <div style={{ fontSize: 11, color: 'var(--muted)' }}>row {x.row}</div> : null}</td>
                {show === 'closed' && (
                  <td>
                    {CLOSED_AS[x.status] ?? x.status}
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{[x.closedByName, x.closedAt ? day(x.closedAt.slice(0, 10)) : null].filter(Boolean).join(' · ') || DASH}</div>
                  </td>
                )}
                <td style={{ whiteSpace: 'nowrap' }}>
                  {x.assetCode && <><button type="button" className={cx('afb')} onClick={() => onOpenAsset(x.assetCode!)} aria-label={`Open ${x.assetCode} in the register`}>Open asset</button>{' '}</>}
                  {can && show === 'open' && (
                    <>
                      <button type="button" className={cx('afb', 'go')} disabled={busy === x.id} onClick={() => void set(x, 'DONE')} aria-label={`Done: ${x.text}`}>Done</button>{' '}
                      <button type="button" className={cx('afb')} disabled={busy === x.id} onClick={() => void set(x, 'NOT_NEEDED')} aria-label={`Not needed: ${x.text}`}>Not needed</button>
                    </>
                  )}
                  {can && show === 'closed' && <button type="button" className={cx('afb')} disabled={busy === x.id} onClick={() => void set(x, 'OPEN')} aria-label={`Reopen: ${x.text}`}>Reopen</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
