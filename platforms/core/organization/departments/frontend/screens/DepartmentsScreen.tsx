'use client';

// Departments list (canvas page 20, board 1, agreed 2026-11-29/30): no back link (its own
// menu item since 8 Dec 2026), the blue page hero with New
// department / New team and four tiles, then one white box with the count, a
// search and the cards. No department colours: each card shows the
// department's profile photo (or initials) with its name and Manager beside it.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { departmentsApi } from '../api';
import { useAuthStore } from '@apex/core-identity';
import { AlertTriangle, Building2, MoreHorizontal, Pencil, Plus, RefreshCw, Search, Trash2, Users } from 'lucide-react';
import { IconAction, TicketsHero, peopleBtn, usePageCrumbs, type HeroTone } from '@apex/shared-ui';
import { NewTeamDialog, TEAM_MANAGE_ROLES } from '@apex/workforce-teams/components/DepartmentTeams';
import { DeleteDepartmentDialog, DepartmentFormDialog, DepartmentPhoto, NoAccessCard, Spinner, StateCard } from '../components/department-ui';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

const DEPARTMENT_TONES: Record<string, HeroTone> = {
  ALL: { label: 'Departments', short: 'All', text: 'var(--apex-ink, #0A1B42)', fill: '#FFFFFF', border: 'var(--apex-line, #E3E7EE)', dot: 'var(--apex-ink, #0A1B42)', hint: 'Every department you can see.' },
  ACTIVE: { label: 'Active members', short: 'Active', text: '#2E7D4F', fill: 'rgba(108,192,139,.12)', border: 'rgba(108,192,139,.5)', dot: '#6CC08B', hint: 'People who are active in these departments.' },
  INACTIVE: { label: 'Inactive members', short: 'Inactive', text: '#646C7C', fill: 'rgba(154,170,192,.14)', border: 'rgba(154,170,192,.6)', dot: '#9AAAC0', hint: 'People in these departments who are not active.' },
  NO_MANAGER: { label: 'Without a manager', short: 'No mgr', text: '#977428', fill: '#FFFCEB', border: '#F3E6B3', dot: '#E6C35C', hint: 'Departments that have no Manager yet.' },
};

const heroBtn = 'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--apex-line,#E3E7EE)] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[var(--apex-ink,#0A1B42)] transition-colors hover:bg-[var(--apex-wash,#F0F7FF)]';

export default function DepartmentsScreen() {
  const router = useRouter();
  const { user, hasHydrated } = useAuthStore();

  const isAdmin = ADMIN_ROLES.includes(user?.role?.name ?? '');
  const roleName = user?.role?.name ?? '';
  // Managers and HR see their own departments (the API scopes the list) and
  // manage teams there now that Manage Teams is gone. Creating, editing and
  // deleting departments stays admin-only.
  const canView = isAdmin || roleName === 'MANAGER' || Boolean((user as any)?.isHR);
  const canManageTeams = TEAM_MANAGE_ROLES.includes(roleName);
  const [showNewTeam, setShowNewTeam] = useState(false);

  const [showNew, setShowNew] = useState(false);
  const [editTarget, setEditTarget] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  // Departments is its own menu item for everyone now (owner, 7–8 Dec 2026), so no "Back to Users & Roles".
  usePageCrumbs(null);

  // Close the ⋯ menu on an outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const { data: departments, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['departments'],
    queryFn: () => departmentsApi.getAll() as Promise<any[]>,
    enabled: hasHydrated && canView,
  });
  const list: any[] = Array.isArray(departments) ? departments : [];

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((d) => String(d.name ?? '').toLowerCase().includes(q) || String(d.manager?.name ?? '').toLowerCase().includes(q));
  }, [list, query]);

  const totals = useMemo(() => ({
    active: list.reduce((n, d) => n + Number(d.activeMembers ?? d._count?.users ?? 0), 0),
    inactive: list.reduce((n, d) => n + Number(d.inactiveMembers ?? 0), 0),
    noManager: list.filter((d) => !d.manager).length,
  }), [list]);

  if (!hasHydrated) return <Spinner height="h-64" />;

  if (!canView) return <NoAccessCard title="Departments is for admins, managers and HR" roleName={roleName} />;

  const loaded = !isLoading && !isError;
  const kpis = [
    { key: 'ALL', count: loaded ? list.length : null },
    { key: 'ACTIVE', count: loaded ? totals.active : null },
    { key: 'INACTIVE', count: loaded ? totals.inactive : null },
    { key: 'NO_MANAGER', count: loaded ? totals.noManager : null },
  ];

  return (
    <div className="space-y-3">
      <TicketsHero
        title="Departments"
        kpis={kpis}
        kpiLabel="Departments at a glance"
        tones={DEPARTMENT_TONES}
        kpiColumns={4}
        actions={(isAdmin || canManageTeams) ? <>
          {isAdmin && (
            <button type="button" onClick={() => setShowNew(true)} className={`${heroBtn} apex-btn-new-ticket`}><Plus size={16} /> New department</button>
          )}
          {canManageTeams && (
            <button type="button" onClick={() => setShowNewTeam(true)} className={heroBtn}><Users size={16} /> New team</button>
          )}
        </> : undefined}
      />

      {isLoading ? (
        <Spinner height="h-40" label="Loading departments" />
      ) : isError ? (
        <StateCard
          icon={<AlertTriangle size={24} />}
          title="The departments could not load."
          action={<button type="button" className={peopleBtn.primary} onClick={() => refetch()} disabled={isFetching}><RefreshCw size={16} /> Try again</button>}
        />
      ) : list.length === 0 ? (
        <StateCard
          icon={<Building2 size={24} />}
          title="No departments yet"
          body={isAdmin ? 'Create the first one to start grouping people.' : undefined}
          action={isAdmin ? <button type="button" className={peopleBtn.primary} onClick={() => setShowNew(true)}><Plus size={16} /> New department</button> : undefined}
        />
      ) : (
        <section className="space-y-3 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[14px] text-[var(--text-secondary)]">{shown.length} department{shown.length === 1 ? '' : 's'}</span>
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">Search departments</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search departments…" className="apex-input h-10 w-full rounded-[12px] py-2 pr-3 text-sm" style={{ paddingLeft: '2.5rem' }} />
            </label>
          </div>

          {shown.length === 0 ? (
            <p className="py-8 text-center text-[14px] text-[var(--text-secondary)]">No department matches “{query.trim()}”.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((d: any) => (
                <article
                  key={d.id}
                  role="link"
                  tabIndex={0}
                  aria-label={`Open ${d.name}`}
                  onClick={() => router.push(`/departments/${d.id}`)}
                  onKeyDown={(e) => { if (e.key === 'Enter') router.push(`/departments/${d.id}`); }}
                  className="group relative grid min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)] gap-3.5 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.05)] transition-[border-color,box-shadow] hover:border-[var(--accent)] hover:shadow-[0_8px_20px_rgba(0,11,43,.12)] focus-visible:border-[var(--accent)] focus-visible:outline-none"
                >
                  <div className="flex items-center gap-3.5">
                    <DepartmentPhoto name={d.name} photoUrl={d.photoUrl} size={72} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <h3 className="line-clamp-2 break-words text-[18px] font-bold leading-6 text-[var(--text-primary)] group-hover:text-[var(--accent-text)] group-hover:underline">{d.name}</h3>
                      <span className="truncate text-[12px] text-[var(--text-secondary)]">
                        {d.manager
                          ? <>Manager: <b className="text-[var(--text-primary)]">{d.manager.name}</b></>
                          : <b className="text-[#977428] dark:text-[#E6C35C]">No manager yet</b>}
                      </span>
                    </div>
                    {isAdmin && (
                      <div className="relative self-start" ref={menuOpen === d.id ? menuRef : undefined}>
                        <IconAction label={`More actions for ${d.name}`} onClick={() => setMenuOpen(menuOpen === d.id ? null : d.id)}>
                          <MoreHorizontal size={16} />
                        </IconAction>
                        {menuOpen === d.id && (
                          <div role="menu" onClick={(e) => e.stopPropagation()} className="absolute right-0 top-10 z-20 w-56 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-1.5 shadow-[0_16px_40px_rgba(0,11,43,0.16)]">
                            <button type="button" role="menuitem" onClick={() => { setEditTarget(d); setMenuOpen(null); }}
                              className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[14px] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]">
                              <Pencil size={16} className="text-[var(--accent-text)]" /> Edit department
                            </button>
                            <div className="my-1 h-px bg-[var(--border-subtle)]" />
                            <button type="button" role="menuitem" onClick={() => { setDeleteTarget({ id: d.id, name: d.name }); setMenuOpen(null); }}
                              className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[14px] text-[#B91C1C] hover:bg-[rgba(185,28,28,0.08)] dark:text-[#FCA5A5]">
                              <Trash2 size={16} /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid min-w-0 grid-cols-[repeat(3,minmax(0,1fr))] rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
                    {[
                      { val: d.activeMembers ?? d._count?.users ?? 0, label: 'Active members' },
                      { val: d.inactiveMembers ?? 0, label: 'Inactive members' },
                      { val: d.activeProjects ?? 0, label: 'Active projects' },
                    ].map(({ val, label }, i) => (
                      <div key={label} className={`min-w-0 px-2.5 py-2 ${i ? 'border-l border-[var(--border-primary)]' : ''}`}>
                        <div className="text-[20px] font-bold leading-7 tabular-nums text-[var(--accent-text)]">{val}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">{label}</div>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {showNew && <DepartmentFormDialog onClose={() => setShowNew(false)} />}
      {editTarget && <DepartmentFormDialog department={editTarget} onClose={() => setEditTarget(null)} />}

      {/* New team, opened from Departments */}
      {showNewTeam && (
        <NewTeamDialog
          departments={list}
          onClose={() => setShowNewTeam(false)}
        />
      )}

      {deleteTarget && <DeleteDepartmentDialog department={deleteTarget} onClose={() => setDeleteTarget(null)} />}
    </div>
  );
}
