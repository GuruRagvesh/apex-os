'use client';

// FilterBar: the one row of five filters inside the hero, always in this order:
// Business, Department, Account, Period, Person.
//
// Business and Account are always disabled with the single option "All": the
// schema has neither (docs/insights/NOT_AVAILABLE.md). A dashboard passes the
// other three as FilterSelect values. A filter the dashboard cannot honour is
// passed with `disabled: true` (it still renders, so every hero looks the same).
//
// Department and Person send their choice to the server as GET parameters; the
// server narrows the reader's scope with them and never widens it.
import { NB, NB_TEXT } from './tokens';

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterSelect {
  value: string;
  options: FilterOption[];
  onChange?: (value: string) => void;
  disabled?: boolean;
}

export interface FilterBarProps {
  department: FilterSelect;
  period: FilterSelect;
  person: FilterSelect;
}

const ALL_ONLY: FilterSelect = { value: 'all', options: [{ value: 'all', label: 'All' }], disabled: true };

function Filter({ label, select }: { label: string; select: FilterSelect }) {
  const disabled = select.disabled || !select.onChange;
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="font-semibold uppercase tracking-wide" style={{ fontSize: NB_TEXT.min, color: NB.silver }}>
        {label}
      </span>
      <select
        className="h-9 w-full min-w-0 rounded-[10px] px-3 font-semibold outline-none focus-visible:ring-2 disabled:cursor-not-allowed"
        style={{
          fontSize: NB_TEXT.body,
          color: NB.onBrand,
          background: disabled ? NB.heroControlDisabled : NB.heroControl,
          border: `1px solid ${NB.heroControlBorder}`,
          opacity: disabled ? 0.7 : 1,
        }}
        value={select.value}
        disabled={disabled}
        onChange={(e) => select.onChange?.(e.target.value)}
      >
        {select.options.map((o) => (
          <option key={o.value} value={o.value} style={{ color: NB.text, background: NB.card }}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FilterBar({ department, period, person }: FilterBarProps) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Filters">
      <Filter label="Business" select={ALL_ONLY} />
      <Filter label="Department" select={department} />
      <Filter label="Account" select={ALL_ONLY} />
      <Filter label="Period" select={period} />
      <Filter label="Person" select={person} />
    </div>
  );
}
