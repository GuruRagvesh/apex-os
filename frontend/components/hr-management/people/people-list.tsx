'use client';

// People list: who joined, left or is leaving in the dates picked, or everyone.
// The search box in the filter row narrows it on the server. CSV: HR and admins only.
import { useState } from 'react';
import s from './people.module.css';
import type { PeopleListRow, PeopleTabData } from './people-types';
import { peopleApi, type PeopleFilters } from './people-api';
import { dayMonth } from './people-range';

const STATUS_CLASS: Partial<Record<PeopleListRow['status'], string>> = { Left: s.statusLeft, 'Serving notice': s.statusNotice };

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
    <section className={s.card} aria-labelledby="hr-people-list">
      <div className={s.cardHead}>
        <h2 id="hr-people-list" className={s.h2}>People</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <div className={s.seg} role="tablist" aria-label="Which people">
            <button type="button" role="tab" aria-selected={list === 'moving'} className={list === 'moving' ? s.segOn : ''} onClick={() => setList('moving')}>Joined, left or leaving</button>
            <button type="button" role="tab" aria-selected={list === 'everyone'} className={list === 'everyone' ? s.segOn : ''} onClick={() => setList('everyone')}>Everyone</button>
          </div>
          {data.canExportCsv && (
            <button type="button" className={s.btn} onClick={download} disabled={busy}>{busy ? 'Preparing…' : 'Download CSV'}</button>
          )}
        </div>
      </div>
      {error && <p className={s.sub} role="alert">The file could not be prepared. Try again.</p>}
      {current.rows.length === 0 ? (
        <p className={s.empty}>{filters.search ? 'No one matches that search.' : list === 'moving' ? 'No one joined or left in these dates.' : 'No one in this view.'}</p>
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Name</th><th>Department</th><th className={s.hideMid}>Type</th><th className={s.hideNarrow}>Joined</th><th className={s.hideNarrow}>Last day</th><th>Status</th><th className={s.hideMid}>Tenure</th>
              </tr>
            </thead>
            <tbody>
              {current.rows.map((r) => (
                <tr key={`${r.id}-${r.status}`}>
                  <td>{r.name}</td>
                  <td>{r.department}</td>
                  <td className={s.hideMid}>{r.type}</td>
                  <td className={s.hideNarrow}>{dayMonth(r.joined)}</td>
                  <td className={s.hideNarrow}>{dayMonth(r.lastDay)}</td>
                  <td><span className={`${s.status} ${STATUS_CLASS[r.status] ?? ''}`}>{r.status}</span></td>
                  <td className={s.hideMid} style={{ whiteSpace: 'nowrap' }}>{r.tenure}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={s.sub} style={{ marginTop: 10 }}>
        Showing {current.rows.length} of {current.total}{current.rows.length < current.total ? ' · search above to find anyone' : ''}
      </p>
    </section>
  );
}
