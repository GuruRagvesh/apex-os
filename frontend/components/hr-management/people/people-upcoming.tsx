'use client';

// Upcoming events, as in the owner's design: always the next 30 days, whatever
// dates are picked. Probation and contract end dates are entered by HR per person
// (owner, 9 Dec 2026); people without one are "Not recorded", never given a default.
// There is no holiday data behind a Holidays chip yet.
import { useState } from 'react';
import s from './people.module.css';
import type { PeopleTabData, UpcomingKind } from './people-types';
import { IconChevron, Info, tipText, useTip } from './people-ui';

/** Chip -> the event kind it filters; the two end-date chips also map to their "not available" key from older servers. */
const CHIPS: Array<{ key: UpcomingKind; label: string; gapKey?: 'probationEnds' | 'contractEnds' }> = [
  { key: 'lastWorkingDay', label: 'Last working days' },
  { key: 'probationEnd', label: 'Probation ending', gapKey: 'probationEnds' },
  { key: 'contractEnd', label: 'Internships / contracts ending', gapKey: 'contractEnds' },
  { key: 'joining', label: 'Joining' },
  { key: 'birthday', label: 'Birthdays' },
  { key: 'anniversary', label: 'Work anniversaries' },
];
const EVENT_LABEL: Record<UpcomingKind, string> = { lastWorkingDay: 'Last working day', joining: 'Joining', probationEnd: 'Probation ending', contractEnd: 'Contract ending', birthday: 'Birthday', anniversary: 'Work anniversary' };
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const TOP = 5;

export function PeopleUpcoming({ data }: { data: PeopleTabData }) {
  const [kind, setKind] = useState<UpcomingKind | null>(null);
  const [all, setAll] = useState(false);
  const tipProps = useTip();
  const match = data.upcoming.events.filter((e) => !kind || e.kind === kind);
  const rows = all ? match : match.slice(0, TOP);
  const missing = new Map(data.upcoming.notAvailable.map((n) => [n.key, n]));
  const nr = data.upcoming.notRecorded ?? { probationEnds: 0, contractEnds: 0 };
  const notRecorded = [
    nr.probationEnds > 0 ? `probation end date for ${people(nr.probationEnds)}` : null,
    nr.contractEnds > 0 ? `contract or internship end date for ${people(nr.contractEnds)}` : null,
  ].filter(Boolean);

  return (
    <section className={`${s.card} ${s.up}`} aria-labelledby="hr-upcoming">
      <div className={s.ch}>
        <h3 id="hr-upcoming">
          Upcoming events · next 30 days <Info tip="Always the next 30 days from today, whatever dates are picked above. Birthdays show day and month only." />
        </h3>
        <span className={s.sub}>Click a count to show only those events</span>
      </div>
      <div className={s.chiprow} role="group" aria-label="Event type">
        {CHIPS.map((c) => {
          const gap = c.gapKey ? missing.get(c.gapKey) : undefined;
          if (gap) {
            const why = gap.reason;
            return (
              <button key={c.key} type="button" className={s.chip} aria-disabled="true" title={why} {...tipProps(tipText(c.label, why))}>
                {c.label}<b className={s.num}>—</b>
              </button>
            );
          }
          const k = c.key;
          const on = kind === k;
          return (
            <button key={k} type="button" className={`${s.chip} ${on ? s.on : ''}`} aria-pressed={on} onClick={() => { setKind(on ? null : k); setAll(false); }}>
              {c.label}<b className={s.num}>{data.upcoming.counts[k] ?? 0}</b>
            </button>
          );
        })}
      </div>
      {notRecorded.length > 0 && (
        <p className={s.sub} style={{ margin: '6px 16px 0' }}>
          Not recorded: {notRecorded.join(', ')}. HR enters it on each person&apos;s profile; until then they are not counted here.
        </p>
      )}
      {match.length === 0 ? (
        <p className={s.empty}>Nothing in the next 30 days.</p>
      ) : (
        <div className={s.evl}>
          <table className={s.evt}>
            <thead>
              <tr><th>Date</th><th>Event</th><th>Employee</th><th>Department</th><th>Detail</th></tr>
            </thead>
            <tbody key={`${kind}-${all}`}>
              {rows.map((e) => (
                <tr key={`${e.kind}-${e.personId}-${e.date}`} className={s.fade}>
                  <td>{e.dayLabel}</td>
                  <td><span className={`${s.et} ${e.kind === 'lastWorkingDay' ? s.lw : ''}`}>{EVENT_LABEL[e.kind]}</span></td>
                  <td>{e.name}</td>
                  <td>{e.department}</td>
                  <td>{e.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {match.length > TOP && (
        <div className={s.more}>
          <button type="button" className={all ? s.x : ''} onClick={() => setAll(!all)}>
            <span>{all ? 'Show fewer' : `Show all ${match.length} events`}</span>
            <IconChevron width={2} />
          </button>
        </div>
      )}
    </section>
  );
}
