'use client';

// Upcoming events, as in the owner's design: always the next 30 days, whatever
// dates are picked. Probation and contract end dates are not stored, so their
// chips show "—" (Step 0 gap); there is no holiday data behind a Holidays chip yet.
import { useState } from 'react';
import s from './people.module.css';
import type { PeopleTabData, UpcomingKind } from './people-types';
import { IconChevron, Info, tipText, useTip } from './people-ui';

type ChipKey = UpcomingKind | 'probationEnds' | 'contractEnds';
const CHIPS: Array<{ key: ChipKey; label: string }> = [
  { key: 'lastWorkingDay', label: 'Last working days' },
  { key: 'probationEnds', label: 'Probation ending' },
  { key: 'contractEnds', label: 'Internships / contracts ending' },
  { key: 'joining', label: 'Joining' },
  { key: 'birthday', label: 'Birthdays' },
  { key: 'anniversary', label: 'Work anniversaries' },
];
const EVENT_LABEL: Record<UpcomingKind, string> = { lastWorkingDay: 'Last working day', joining: 'Joining', birthday: 'Birthday', anniversary: 'Work anniversary' };
const TOP = 5;

export function PeopleUpcoming({ data }: { data: PeopleTabData }) {
  const [kind, setKind] = useState<UpcomingKind | null>(null);
  const [all, setAll] = useState(false);
  const tipProps = useTip();
  const match = data.upcoming.events.filter((e) => !kind || e.kind === kind);
  const rows = all ? match : match.slice(0, TOP);
  const missing = new Map(data.upcoming.notAvailable.map((n) => [n.key, n]));
  const probation = data.assumptions.probationLengthMonths;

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
          const gap = c.key === 'probationEnds' || c.key === 'contractEnds' ? missing.get(c.key) : undefined;
          if (gap) {
            const why = c.key === 'probationEnds' ? `${gap.reason} Probation length ${probation.value} months (to confirm).` : gap.reason;
            return (
              <button key={c.key} type="button" className={s.chip} aria-disabled="true" title={why} {...tipProps(tipText(c.label, why))}>
                {c.label}<b className={s.num}>—</b>
              </button>
            );
          }
          const k = c.key as UpcomingKind;
          const on = kind === k;
          return (
            <button key={k} type="button" className={`${s.chip} ${on ? s.on : ''}`} aria-pressed={on} onClick={() => { setKind(on ? null : k); setAll(false); }}>
              {c.label}<b className={s.num}>{data.upcoming.counts[k]}</b>
            </button>
          );
        })}
      </div>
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
