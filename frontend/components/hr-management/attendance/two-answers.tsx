'use client';

// Import attendance sheet: days Apex and the sheet both have data for, and they
// differ. The pop-up itself is the shared ChooseSide; this says what each side
// of a day holds.
import type { ImportRow } from '../../attendance/import-api';
import { displayStatus } from '../../attendance/import-presentation';
import type { DataChoice } from './attendance-sheet-api';
import { fullDate, hm } from './attendance-ui';
import { ChooseSide } from './choose-side';

export type TwoAnswerRow = ImportRow & { twoAnswers?: 'STATUS' | 'TIMES' | null; chosenBefore?: DataChoice | null };

const AWAY = ['ABSENT', 'LEAVE', 'LWP'];
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }) : null);

/** What one side says: a status, and its punch times with the hours between them. */
function answer(status: string | null, punchIn: string | null, punchOut: string | null) {
  // A day can have punches and no result yet, and an earlier import can leave Apex's punches on a day it marked absent: in both, Apex's own data is the punches.
  const title = punchIn || punchOut ? (!status || AWAY.includes(status) || status === 'MISSING_PUNCH' ? 'Punched' : displayStatus(status)) : displayStatus(status);
  if (!punchIn && !punchOut) return { title, note: 'No punch times' };
  const minutes = punchIn && punchOut ? Math.round((new Date(punchOut).getTime() - new Date(punchIn).getTime()) / 60_000) : null;
  const nextDay = punchIn && punchOut && new Date(punchIn).toDateString() !== new Date(punchOut).toDateString();
  return { title, note: `${time(punchIn) ?? 'No punch in'} to ${punchOut ? `${time(punchOut)}${nextDay ? ' next day' : ''}` : 'no punch out'}${minutes !== null && minutes > 0 ? ` · ${hm(minutes)}` : ''}` };
}

export function TwoAnswers({ rows, busy, error, onApply, onBack }: { rows: TwoAnswerRow[]; busy: boolean; error?: string; onApply: (choices: Record<string, DataChoice>) => void; onBack: () => void }) {
  // The sheet has the whole day, and the side chosen has no punch out: it will read as a missing punch.
  const warning = (choices: Record<string, DataChoice>) => {
    const open = rows.filter((r) => choices[r.id] === 'SYSTEM' && !r.currentPunchOut && r.proposedPunchOut).length;
    return open > 0 && <><b>{open === 1 ? '1 day' : `${open} days`} you gave the system data {open === 1 ? 'has' : 'have'} no punch out there.</b> The sheet has one. With the system data {open === 1 ? 'it' : 'they'} will show as Missing punch.</>;
  };
  return (
    <ChooseSide
      title={`${rows.length === 1 ? '1 day has' : `${rows.length} days have`} different data in the system and the sheet`}
      hint={`Click the correct one for each day. The other one is not used.${rows.some((r) => r.chosenBefore) ? ' Days you chose before are already selected; you can change them.' : ''}`}
      allChosen="Every day is chosen"
      groups={[{ key: 'STATUS', label: 'Status differs' }, { key: 'TIMES', label: 'Only times differ' }]}
      rows={rows.map((r) => ({
        id: r.id,
        name: r.rawName || r.rawEmployeeId || '',
        detail: r.businessDate ? fullDate(r.businessDate.slice(0, 10)) : '',
        system: answer(r.currentStatus, r.currentPunchIn, r.currentPunchOut),
        sheet: answer(r.proposedStatus, r.proposedPunchIn, r.proposedPunchOut),
        group: r.twoAnswers ?? undefined,
        chosenBefore: r.chosenBefore,
      }))}
      warning={warning}
      busy={busy}
      error={error}
      onApply={onApply}
      onBack={onBack}
    />
  );
}
