'use client';

// My Team's department filter (owner, 11 Dec 2026). When the viewer can see only
// one department (always true for team leads: access-policy.service.ts gives them
// their own department only), a dropdown could never change anything, so the page
// shows the department name as plain text. Roles that see more than one
// department keep the dropdown.
import { ChevronDown } from 'lucide-react';
import { lockedByTopBarHint } from '@apex/core-organization-departments/api';

export function DepartmentFilter({
  scopeDepartments,
  options,
  value,
  onChange,
  lockedTo,
  className = '',
}: {
  /** Every department the viewer can see, their own included. */
  scopeDepartments: Array<string | null | undefined>;
  /** The departments offered in the dropdown. */
  options: string[];
  value: string;
  onChange: (department: string) => void;
  /** The top-bar department, which locks the filter. */
  lockedTo?: { name: string } | null;
  className?: string;
}) {
  const scope = Array.from(new Set(scopeDepartments.filter((d): d is string => Boolean(d))));
  if (scope.length <= 1) {
    return (
      <div
        className="flex items-center px-3 py-2 text-sm"
        style={{ color: 'var(--text-secondary)' }}
        data-testid="department-name"
      >
        Department: <span className="ml-1 font-medium" style={{ color: 'var(--text-primary)' }}>{lockedTo?.name ?? scope[0] ?? '—'}</span>
      </div>
    );
  }
  return (
    <div className="relative">
      <select
        aria-label="Department"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={Boolean(lockedTo)}
        title={lockedTo ? lockedByTopBarHint(lockedTo.name) : undefined}
        className={`apex-select appearance-none pl-3 pr-8 py-2 ${className}`}
      >
        <option value="">All Departments</option>
        {options.map((d) => <option key={d} value={d}>{d}</option>)}
      </select>
      <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </div>
  );
}
