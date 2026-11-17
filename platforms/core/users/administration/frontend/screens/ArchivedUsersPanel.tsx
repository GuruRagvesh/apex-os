'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Search } from 'lucide-react';

/**
 * Users & Roles -> Archived users: everyone archived or inactive, as cards.
 * Former employees who never had an Apex login (added from HR's employee list)
 * show "No Apex login"; their profile still holds their ID, dates and assets.
 */
const NO_LOGIN = /@no-login\.invalid$/i;
const day = (v?: string | null) => (v ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(v)) : '—');

export function ArchivedUsersPanel({ users, isArchived, onBack }: { users: any[]; isArchived: (u: any) => boolean; onBack: () => void }) {
  const [query, setQuery] = useState('');
  const people = useMemo(() => users
    .filter((u) => !u.isSystemAccount && (isArchived(u) || u.isActive === false))
    .filter((u) => !query || `${u.name} ${u.employeeId ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => String(b.lastWorkingDate ?? b.archivedAt ?? '').localeCompare(String(a.lastWorkingDate ?? a.archivedAt ?? '')) || a.name.localeCompare(b.name)),
  [users, isArchived, query]);

  return <section className="space-y-4" aria-labelledby="archived-users-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 id="archived-users-title" className="text-base font-semibold text-[var(--text-primary)]">Archived users</h3>
        <p className="text-sm text-[var(--text-secondary)]">{people.length} people who have left or are inactive. Their records and asset history stay here.</p>
      </div>
      <button type="button" onClick={onBack} className="apex-btn apex-btn-secondary inline-flex items-center gap-2 rounded-control"><ArrowLeft size={14} /> All users</button>
    </div>
    <label className="relative block max-w-sm">
      <span className="sr-only">Search archived users</span>
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or Employee ID…" className="apex-input w-full rounded-control py-2 pr-3 text-sm" style={{ paddingLeft: '2.25rem' }} />
    </label>
    {people.length === 0 ? <p className="rounded-card border border-dashed border-[var(--border-primary)] p-8 text-center text-sm text-[var(--text-secondary)]">No archived users match.</p> : (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {people.map((u) => {
          const archived = isArchived(u);
          const noLogin = NO_LOGIN.test(u.email ?? '');
          return <article key={u.id} className="flex flex-col gap-3 rounded-card border border-[var(--border-primary)] bg-[var(--surface-card)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold text-[var(--text-primary)]">{u.name}</p>
                <p className="font-mono text-xs text-[var(--text-secondary)]">{u.employeeId ?? 'No Employee ID'}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${archived ? 'apex-badge-neutral' : 'apex-badge-warning'}`}>{archived ? 'Archived' : 'Inactive'}</span>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
              <dt className="text-[var(--text-secondary)]">Joined</dt><dd className="tabular-nums text-[var(--text-primary)]">{day(u.joiningDate)}</dd>
              <dt className="text-[var(--text-secondary)]">Left</dt><dd className="tabular-nums text-[var(--text-primary)]">{day(u.lastWorkingDate)}</dd>
              <dt className="text-[var(--text-secondary)]">Role</dt><dd className="text-[var(--text-primary)]">{String(u.role?.name ?? '—').replaceAll('_', ' ')}</dd>
              <dt className="text-[var(--text-secondary)]">Department</dt><dd className="truncate text-[var(--text-primary)]">{u.department?.name ?? '—'}</dd>
              <dt className="text-[var(--text-secondary)]">Login</dt><dd className="truncate text-[var(--text-primary)]">{noLogin ? 'No Apex login' : u.email}</dd>
            </dl>
            <Link href={`/users/${u.id}/profile`} className="mt-auto text-sm font-semibold text-[var(--accent-text)] hover:underline">Open profile and assets</Link>
          </article>;
        })}
      </div>
    )}
  </section>;
}
