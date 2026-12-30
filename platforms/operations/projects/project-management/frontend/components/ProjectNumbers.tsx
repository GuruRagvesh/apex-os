import type { ProjectSpace } from '../api/projects-api';
import { LABEL_CAPS } from '../screens/project-ui';

const NUMBERS: Array<[key: keyof ProjectSpace['numbers'], label: string, hint: string]> = [
  ['dueThisWeek', 'Due this week', 'Open tickets due Monday to Sunday this week that are not late.'],
  ['late', 'Late', 'Open tickets past their due date, with activity in the last 30 days.'],
  ['stale', 'Stale', 'Open tickets past their due date, with no activity for 30 days or more.'],
  ['sentBack', 'Sent back', 'Open tickets a reviewer sent back.'],
  ['waitingForDecision', 'Waiting for a decision', 'In review, or with a request to the team lead.'],
  ['accepted', 'Accepted', 'Done, and approved by someone other than the assignee.'],
  ['noDueDate', 'No due date', 'Open tickets without a due date. They are not counted as late.'],
];

/** The project's own numbers. "—" until they are known, never 0. */
export function ProjectNumbers({ numbers }: { numbers?: ProjectSpace['numbers'] }) {
  return (
    <dl className="m-0 mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {NUMBERS.map(([key, label, hint]) => (
        <div key={key} title={hint} className="flex min-w-0 flex-col justify-between rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 py-2.5">
          <dt className={LABEL_CAPS}>{label}</dt>
          <dd className="m-0 mt-0.5 text-[16px] font-bold leading-6 tabular-nums text-[var(--text-primary)]">{numbers?.[key] ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
