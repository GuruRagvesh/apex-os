'use client';

/** Return form of a replacement with none spare: the employee returns the old item now, or keeps using it (owner, 29 Dec 2026). */
export function OldItemChoice({ type, code, value, onChange }: { type: string; code: string; value: 'RETURN' | 'KEEP' | undefined; onChange: (value: 'RETURN' | 'KEEP') => void }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap items-center justify-between gap-3 border-0 p-0">
      <legend className="sr-only">{type} {code}: return it or keep using it</legend>
      <span className="min-w-0 text-sm text-[var(--text-primary)] [overflow-wrap:anywhere]"><b className="font-semibold">{code}</b> · No new {type.toLowerCase()} is spare right now</span>
      <span className="flex flex-wrap gap-2">
        {([['RETURN', 'Return it'], ['KEEP', 'Keep using it']] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
            className={`apex-btn apex-btn-sm rounded-control ${value === key ? 'apex-btn-primary' : 'apex-btn-secondary'}`}>{label}</button>
        ))}
      </span>
    </fieldset>
  );
}
