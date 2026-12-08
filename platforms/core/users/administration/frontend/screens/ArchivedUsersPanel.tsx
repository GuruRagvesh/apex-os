'use client';

import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, LayoutGrid, List, Search } from 'lucide-react';
import { BackButton, Pill, peopleBtn, roleWords } from '@apex/shared-ui';

/**
 * Users & Roles -> Archived users: everyone archived or inactive, as a list or cards
 * (board 2, agreed 2026-11-27). Former employees who never had an Apex login (added
 * from HR's employee list) show "No Apex login"; their profile still holds their ID,
 * dates and assets. Rehire / Verify archive / Permanently delete live here too.
 */
const NO_LOGIN = /@no-login\.invalid$/i;
const day = (v?: string | null) => (v ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(v)) : '—');

export const PAGE_SIZE = 25;
export type UsersView = 'list' | 'cards';
export type ActionVariant = 'list' | 'card' | 'archived-list' | 'archived-card';

/** List / Cards switch (segmented). */
export function ViewSwitch({ view, onChange }: { view: UsersView; onChange: (v: UsersView) => void }) {
  const item = (v: UsersView, label: string, Icon: typeof List) => (
    <button
      type="button"
      role="radio"
      aria-checked={view === v}
      onClick={() => onChange(v)}
      className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold transition-colors ${view === v ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
    >
      <Icon size={14} aria-hidden="true" />{label}
    </button>
  );
  return (
    <span role="radiogroup" aria-label="Show as" className="inline-flex shrink-0 items-center gap-0.5 rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-[3px]">
      {item('list', 'List', List)}
      {item('cards', 'Cards', LayoutGrid)}
    </span>
  );
}

/** Pages of 25 that restart on page 1 when the rows change. */
export function usePaged<T>(rows: T[]) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  useEffect(() => { setPage(1); }, [rows.length]);
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;
  return { shown: rows.slice(first, first + PAGE_SIZE), first, current, pages, setPage, total: rows.length };
}

/** "Showing a–b of n" with Previous / Next (the Inventory table footer). */
export function Pager({ first, shown, total, current, pages, setPage }: { first: number; shown: number; total: number; current: number; pages: number; setPage: (p: number) => void }) {
  const btn = `${peopleBtn.outline} ${peopleBtn.small}`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-primary)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
      <span>Showing <b className="text-[var(--text-primary)]">{total === 0 ? 0 : first + 1}–{first + shown}</b> of <b className="text-[var(--text-primary)]">{total}</b></span>
      {pages > 1 && (
        <span className="flex items-center gap-2">
          <button type="button" disabled={current === 1} onClick={() => setPage(current - 1)} className={btn}><ChevronLeft size={14} /> Previous</button>
          <b className="text-[var(--text-primary)]">Page {current} of {pages}</b>
          <button type="button" disabled={current === pages} onClick={() => setPage(current + 1)} className={btn}>Next <ChevronRight size={14} /></button>
        </span>
      )}
    </div>
  );
}

/** Row / card click opens the profile; clicks and keys on the buttons inside never do. */
export function openOnClick(open: () => void) {
  return {
    onClick: (e: MouseEvent<HTMLElement>) => {
      const hit = (e.target as HTMLElement).closest('button, a, input, select, label, [data-no-open]');
      if (hit && e.currentTarget.contains(hit)) return;
      open();
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    },
    tabIndex: 0,
  };
}

/** Light table header (`inv-thead`, theme-safe) and the shared cell styles. */
export const th = 'h-10 whitespace-nowrap border-b border-[var(--border-primary)] px-4 py-0 text-left text-xs font-bold uppercase tracking-wide';
export const td = 'border-b border-[var(--border-subtle)] px-4 py-3 align-middle text-[var(--text-primary)]';

/** Initials circle or photo. */
export function UserAvatar({ user, size = 36, dot }: { user: any; size?: number; dot?: { color: string; label: string } }) {
  const initials = String(user?.name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0)).join('').toUpperCase() || 'U';
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {user?.photoUrl ? (
        <img src={user.photoUrl} alt={`${user.name} profile photo`} loading="lazy" decoding="async" className="h-full w-full rounded-full object-cover" />
      ) : (
        <span aria-label={`${user?.name} initials`} className="flex h-full w-full items-center justify-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-subtle)] font-bold text-[var(--accent-text)]" style={{ fontSize: Math.round(size * 0.36) }}>
          {initials}
        </span>
      )}
      {dot && (
        <span
          className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[var(--surface-card)]"
          style={{ backgroundColor: dot.color }}
          title={dot.label}
          aria-label={dot.label}
        />
      )}
    </span>
  );
}

/**
 * The archive line (cheap status only: the Delete pop-up runs the full, fresh preflight):
 * Operation running · Legal hold … · Verified archive vN / No verified archive · Deletion keys.
 */
export function ArchiveReadiness({ lifecycle, className = '' }: { lifecycle: any; className?: string }) {
  const parts: Array<{ text: string; tone: string }> = [
    ...(lifecycle.operationInProgress ? [{ text: 'Operation running', tone: 'text-blue-700 dark:text-blue-300' }] : []),
    ...(lifecycle.holdStatus === 'REQUESTED' ? [{ text: 'Legal hold awaiting review', tone: 'text-red-700 dark:text-red-300' }] : []),
    ...(lifecycle.holdStatus === 'ACTIVE' || lifecycle.holdStatus === 'LEGACY_ACTIVE' ? [{ text: 'Legal hold active', tone: 'text-red-700 dark:text-red-300' }] : []),
    lifecycle.verificationAvailable
      ? { text: `Verified archive v${lifecycle.snapshotVersion ?? '?'}`, tone: 'text-emerald-700 dark:text-emerald-300' }
      : { text: 'No verified archive: prepare one', tone: 'text-slate-600 dark:text-slate-300' },
    ...(lifecycle.deletionKeysConfigured === false ? [{ text: 'Deletion keys not configured', tone: 'text-amber-800 dark:text-amber-300' }] : []),
  ];
  const all = parts.map((p) => p.text).join(' · ');
  return (
    <p className={`truncate text-[12px] font-semibold leading-[16px] ${className}`} data-testid="archive-readiness" title={all} aria-label={`Archive status: ${all}`}>
      {parts.map((p, i) => (
        <span key={p.text}>
          {i > 0 && <span aria-hidden="true" style={{ color: 'var(--text-tertiary)' }}> · </span>}
          <span className={p.tone}>{p.text}</span>
        </span>
      ))}
    </p>
  );
}

function KvRow({ label, value, first }: { label: string; value: ReactNode; first?: boolean }) {
  return (
    <div className={`flex items-center gap-3 px-3 py-[7px] text-[13px] ${first ? '' : 'border-t border-[var(--border-primary)]'}`}>
      <span className="w-24 shrink-0 text-[var(--text-secondary)]">{label}</span>
      <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text-primary)]" title={typeof value === 'string' ? value : undefined}>{value}</span>
    </div>
  );
}

export function ArchivedUsersPanel({ users, isArchived, onBack, view, onViewChange, lifecycleFor, renderActions, onOpen }: {
  users: any[];
  isArchived: (u: any) => boolean;
  onBack: () => void;
  view: UsersView;
  onViewChange: (v: UsersView) => void;
  /** The archive status for people whose archive this admin may manage; undefined otherwise. */
  lifecycleFor: (u: any) => any | undefined;
  renderActions: (u: any, variant: ActionVariant) => ReactNode;
  onOpen: (u: any) => void;
}) {
  const [query, setQuery] = useState('');
  const people = useMemo(() => users
    .filter((u) => !u.isSystemAccount && (isArchived(u) || u.isActive === false))
    .filter((u) => !query || `${u.name} ${u.employeeId ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => String(b.lastWorkingDate ?? b.archivedAt ?? '').localeCompare(String(a.lastWorkingDate ?? a.archivedAt ?? '')) || a.name.localeCompare(b.name)),
  [users, isArchived, query]);
  const paged = usePaged(people);

  const statusPill = (u: any) => (isArchived(u) ? <Pill tone="yellow">Archived</Pill> : <Pill tone="grey">Inactive</Pill>);
  const login = (u: any) => (NO_LOGIN.test(u.email ?? '') ? 'No Apex login' : u.email);
  const archiveLine = (u: any) => {
    const lifecycle = isArchived(u) ? lifecycleFor(u) : undefined;
    return lifecycle ? <ArchiveReadiness lifecycle={lifecycle} /> : null;
  };

  return (
    <div className="grid min-w-0 gap-3" aria-labelledby="archived-users-title" role="region">
      <BackButton to="all users" onClick={onBack} className="justify-self-start" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="archived-users-title" className="text-[20px] font-bold leading-7 text-[var(--text-primary)]">Archived users</h2>
          <p className="text-sm text-[var(--text-secondary)]">{people.length} people who have left or are inactive. Their records and asset history stay here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">Search archived users</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or Employee ID…" className="apex-input h-10 w-full rounded-[12px] py-2 pr-3 text-sm" style={{ paddingLeft: '2.25rem' }} />
          </label>
          <ViewSwitch view={view} onChange={onViewChange} />
        </div>
      </div>

      {people.length === 0 ? (
        <p className="rounded-[14px] border border-dashed border-[var(--border-primary)] p-8 text-center text-sm text-[var(--text-secondary)]">No archived users match.</p>
      ) : view === 'list' ? (
        <div className="overflow-hidden rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)]">
          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0 text-sm">
              <thead className="inv-thead">
                <tr>
                  <th scope="col" className={th}>Person · Login</th>
                  <th scope="col" className={th}>Status</th>
                  <th scope="col" className={th}>Joined · Left</th>
                  <th scope="col" className={th}>Role · Department</th>
                  <th scope="col" className={th}>Archive</th>
                  <th scope="col" className={th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.shown.map((u) => (
                  <tr key={u.id} {...openOnClick(() => onOpen(u))} title="Open profile and assets" className="cursor-pointer hover:bg-[var(--bg-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]">
                    <td className={`${td} max-w-[280px]`}>
                      <span className="grid min-w-0">
                        <b className="truncate">{u.name}</b>
                        <span className="truncate text-xs text-[var(--text-secondary)]"><span className="font-mono">{u.employeeId ?? 'No Employee ID'}</span> · {login(u)}</span>
                      </span>
                    </td>
                    <td className={td}>{statusPill(u)}</td>
                    <td className={`${td} whitespace-nowrap tabular-nums`}>
                      <span className="grid"><span>{day(u.joiningDate)}</span><span className="text-xs text-[var(--text-secondary)]">Left {day(u.lastWorkingDate)}</span></span>
                    </td>
                    <td className={td}>
                      <span className="grid"><span>{roleWords(u.role?.name)}</span><span className="text-xs text-[var(--text-secondary)]">{u.department?.name ?? '—'}</span></span>
                    </td>
                    <td className={`${td} max-w-[260px]`}>{archiveLine(u) ?? <span className="text-[var(--text-tertiary)]">—</span>}</td>
                    <td className={`${td} whitespace-nowrap`}>{renderActions(u, 'archived-list')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager first={paged.first} shown={paged.shown.length} total={paged.total} current={paged.current} pages={paged.pages} setPage={paged.setPage} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {people.map((u) => (
            <article
              key={u.id}
              {...openOnClick(() => onOpen(u))}
              title="Open profile and assets"
              className="group grid min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)] gap-3 rounded-[20px] border border-[var(--apex-line,#C9D6EA)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.05)] transition hover:border-[var(--accent)] hover:shadow-[0_8px_20px_rgba(0,11,43,.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] dark:border-[var(--border-primary)]"
            >
              <div className="flex items-start gap-3">
                <UserAvatar user={u} size={48} />
                <div className="grid min-w-0 flex-1 gap-1">
                  <b className="truncate text-[16px] text-[var(--text-primary)] group-hover:text-[var(--accent-text)] group-hover:underline" title={u.name}>{u.name}</b>
                  <span className="truncate font-mono text-xs text-[var(--text-secondary)]">{u.employeeId ?? 'No Employee ID'}</span>
                  <span className="flex flex-wrap gap-1.5">{statusPill(u)}</span>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1">{renderActions(u, 'archived-card')}</div>
              </div>
              {archiveLine(u)}
              <div className="grid grid-cols-[minmax(0,1fr)] rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
                <KvRow first label="Joined" value={day(u.joiningDate)} />
                <KvRow label="Left" value={day(u.lastWorkingDate)} />
                <KvRow label="Role" value={roleWords(u.role?.name)} />
                <KvRow label="Department" value={u.department?.name ?? '—'} />
                <KvRow label="Login" value={login(u)} />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
