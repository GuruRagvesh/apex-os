'use client';

// People list, as in the owner's design: who joined, left or is leaving in the
// dates picked, or everyone. The search box in the filter row narrows it on the
// server. The CSV button is shown to HR and admins only (the server refuses everyone else).
import { useState } from 'react';
import s from './people.module.css';
import type { PeopleListRow, PeopleTabData } from './people-types';
import { peopleApi, type PeopleFilters } from './people-api';
import { dayMonth } from './people-range';
import { IconDownload } from './people-ui';

const STATUS_COLOUR: Record<PeopleListRow['status'], string> = {
  Joined: 'var(--s2)',
  Rejoined: 'var(--s2)',
  'Joining soon': 'var(--s2)',
  Left: 'var(--s4)',
  'Serving notice': 'var(--alert)',
  Active: 'var(--s3)',
};

export function PeopleList({ data, filters }: { data: PeopleTabData; filters: Partial<PeopleFilters> }) {
  const [list, setList] = useState<'moving' | 'everyone'>('moving');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const current = data.list[list];

  const download = async () => {
    setBusy(true);
    setError(false);
    try {
      const name = list === 'everyone' ? 'everyone' : 'joined-left-leaving';
      await peopleApi.downloadCsv(filters, list, `people-${name}-${data.range.fromMonth}-to-${data.range.toMonth}.csv`);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${s.card} ${s.mt}`} aria-labelledby="hr-people-list">
      <div className={s.ch}>
        <h3 id="hr-people-list">People list</h3>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className={s.tg} role="tablist" aria-label="Which people">
            <button type="button" role="tab" aria-selected={list === 'moving'} className={list === 'moving' ? s.on : ''} onClick={() => setList('moving')}>
              Joined, left or leaving <span className={s.num}>{data.list.moving.total}</span>
            </button>
            <button type="button" role="tab" aria-selected={list === 'everyone'} className={list === 'everyone' ? s.on : ''} onClick={() => setList('everyone')}>
              Everyone <span className={s.num}>{data.list.everyone.total}</span>
            </button>
          </div>
          {data.canExportCsv && (
            <button type="button" className={s.dl} onClick={download} disabled={busy} aria-label="Download the list as CSV">
              <IconDownload />
              {busy ? 'Preparing…' : 'CSV'}
            </button>
          )}
        </div>
      </div>
      {error && <p className={s.empty} role="alert">The file could not be prepared. Try again.</p>}
      <div className={s.tw}>
        <table>
          <thead>
            <tr><th>Name</th><th>Department</th><th>Type</th><th>Joined</th><th>Last day</th><th>Status</th><th className={s.n}>Tenure</th></tr>
          </thead>
          <tbody key={list}>
            {current.rows.map((r) => (
              <tr key={`${r.id}-${r.status}`} className={s.fade}>
                <td><b>{r.name}</b></td>
                <td>{r.department}</td>
                <td>{r.type}</td>
                <td>{dayMonth(r.joined)}</td>
                <td>{dayMonth(r.lastDay)}</td>
                <td><span className={s.pill} style={{ ['--c' as string]: STATUS_COLOUR[r.status] }}>{r.status}</span></td>
                <td className={s.n}>{r.tenure}</td>
              </tr>
            ))}
            {current.rows.length === 0 && (
              <tr>
                <td colSpan={7} style={{ color: 'var(--faint)' }}>
                  {filters.search ? 'No one matches that search.' : list === 'moving' ? 'No one joined or left in these dates.' : 'No one in this view.'}
                </td>
              </tr>
            )}
            {list === 'everyone' && current.rows.length > 0 && (
              <tr>
                <td colSpan={7} style={{ color: 'var(--faint)' }}>
                  Showing {current.rows.length} of {current.total}{current.rows.length < current.total ? ' · search above to find anyone' : ''}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
