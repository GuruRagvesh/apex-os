'use client';

// Upcoming: always the next 30 days; ignores the dates picked.
import { useState } from 'react';
import s from './people.module.css';
import type { PeopleTabData, UpcomingKind } from './people-types';

const KINDS: Array<{ key: UpcomingKind; label: string }> = [
  { key: 'lastWorkingDay', label: 'Last working days' },
  { key: 'joining', label: 'Joining' },
  { key: 'birthday', label: 'Birthdays' },
  { key: 'anniversary', label: 'Work anniversaries' },
];
const EVENT_LABEL: Record<UpcomingKind, string> = { lastWorkingDay: 'Last working day', joining: 'Joining', birthday: 'Birthday', anniversary: 'Work anniversary' };

export function PeopleUpcoming({ data }: { data: PeopleTabData }) {
  const [kind, setKind] = useState<UpcomingKind | null>(null);
  const [more, setMore] = useState(false);
  const events = data.upcoming.events.filter((e) => !kind || e.kind === kind);
  const rows = more ? events : events.slice(0, 5);

  return (
    <section className={s.card} aria-labelledby="hr-upcoming">
      <div className={s.cardHead}>
        <h2 id="hr-upcoming" className={s.h2}>Upcoming</h2>
        <span className={s.sub}>Always the next 30 days</span>
      </div>
      <div className={s.picks} role="group" aria-label="Event type">
        {KINDS.map((k) => (
          <button key={k.key} type="button" className={`${s.chip} ${kind === k.key ? s.chipOn : ''}`} aria-pressed={kind === k.key} onClick={() => { setKind(kind === k.key ? null : k.key); setMore(false); }}>
            {k.label} <span className={s.chipCount}>{data.upcoming.counts[k.key]}</span>
          </button>
        ))}
        {data.upcoming.notAvailable.map((n) => (
          <span key={n.key} className={s.chip} title={n.reason} aria-disabled="true" style={{ cursor: 'default' }}>
            {n.label} <span className={s.chipCount}>—</span>
          </span>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className={s.empty}>Nothing in the next 30 days.</p>
      ) : (
        <div className={s.tableWrap} style={{ marginTop: 12 }}>
          <table className={s.table}>
            <thead>
              <tr><th>Date</th><th>Event</th><th>Employee</th><th className={s.hideNarrow}>Department</th><th className={s.hideNarrow}>Detail</th></tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={`${e.kind}-${e.personId}-${e.date}`}>
                  <td style={{ whiteSpace: 'nowrap' }}>{e.dayLabel}</td>
                  <td>{EVENT_LABEL[e.kind]}</td>
                  <td>{e.name}</td>
                  <td className={s.hideNarrow}>{e.department}</td>
                  <td className={s.hideNarrow}>{e.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {events.length > 5 && (
        <button type="button" className={s.btn} style={{ marginTop: 10 }} onClick={() => setMore(!more)}>
          {more ? 'Show fewer' : `Show ${events.length - 5} more`}
        </button>
      )}
    </section>
  );
}
