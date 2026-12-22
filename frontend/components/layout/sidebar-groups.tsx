'use client';

// The sidebar's menu: five sections that open and close (APEX HOME · APEX BUSINESS ·
// APEX WORKFORCE · APEX OPERATIONS · APEX INTELLIGENCE). Which items each person sees
// comes from sidebar-nav.ts.
//
// - A group with no items is not shown. One section is open at a time: opening one closes
//   the others (owner, sidebar v3, 14 Dec 2026).
// - The current page is highlighted and its group opens by itself (also for pages with no
//   link of their own, such as a CRM record or /hrms itself: see sectionForPath).
// - A heading (Admin, Pipeline, Inventory) is a label over its links, not a link. A collapsible heading (Pipeline) is a
//   button: its links stay hidden until it is clicked, and it opens by itself on one of its pages (owner, 14 Dec 2026).
// - Which section is open is remembered per user (localStorage, keyed by user id), for pages
//   that belong to no section; the current page's section always wins.
// - Group headers are buttons with aria-expanded / aria-controls.
// - The tucked icon rail shows every item without headers (groups split by a line).
// - Look (owner's pick C1, canvas page 40, 18 Dec 2026): no branch lines. Section names 14px extra bold with their icon
//   in a tile (the open one in the theme colour); pages 12px Sora, indented under the section name; Pipeline's pages
//   indented again under Pipeline, each with its icon, in a lighter Sora. See sidebar-menu.module.css.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@apex/shared-utilities';
import { announceHashChange } from '@/components/hr-management/hr-view-mode';
import look from './sidebar-menu.module.css';
import { GROUP_ICONS, activeGroupId, activeHref, allHrefs, sectionForPath, type SidebarEntry, type SidebarGroup, type SidebarGroupId, type SidebarItem } from './sidebar-nav';

export const groupsStorageKey = (userId: string) => `apex.sidebar.groups.${userId}`;

/** The saved open section, or null (none saved, storage blocked, or an older saved shape). */
function readOpen(userId: string | null | undefined): SidebarGroupId | null {
  if (!userId) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(groupsStorageKey(userId)) ?? 'null');
    return raw && typeof raw === 'object' && !Array.isArray(raw) && typeof raw.open === 'string' ? (raw.open as SidebarGroupId) : null;
  } catch {
    return null;
  }
}

/** depth 1: a page under a section; 2: a page under Pipeline (or another heading); 0: anything outside the sections. */
function NavLink({ item, active, rail, count, depth = 1 }: { item: SidebarItem; active: boolean; rail: boolean; count?: number | null; depth?: 0 | 1 | 2 }) {
  const { href, label, icon: Icon } = item;
  const badge = count && count > 0 ? (count > 99 ? '99+' : String(count)) : null;
  const badgeTitle = badge ? `${label}: ${count} waiting for your decision` : label;
  const activeLook = 'bg-[var(--apex-nav-active-bg,#FFFFFF)] text-[var(--apex-nav-active-text,#0A1B42)]';
  const badgeLook = active ? 'bg-[var(--apex-nav-active-text,#0A1B42)] text-[var(--apex-nav-active-bg,#FFFFFF)]' : 'bg-white text-[#0A1B42]';

  if (rail) {
    return (
      <Link href={href} onClick={href.includes('#') ? announceHashChange : undefined} title={badgeTitle} aria-label={label} aria-current={active ? 'page' : undefined}>
        <div className={cn('relative flex items-center justify-center py-2.5 rounded-[12px] transition-colors cursor-pointer', active ? activeLook : 'text-white/70 hover:bg-[var(--apex-nav-hover-bg,rgba(255,255,255,0.1))] hover:text-white')}>
          <Icon size={18} className="flex-shrink-0" />
          {badge && <span className={cn('absolute right-1 top-1 min-w-[16px] rounded-full px-1 text-center text-[10px] font-bold leading-4', badgeLook)} aria-hidden="true">{badge}</span>}
        </div>
      </Link>
    );
  }

  return (
    <Link href={href} onClick={href.includes('#') ? announceHashChange : undefined} aria-current={active ? 'page' : undefined}>
      <div
        data-depth={depth}
        data-active={active || undefined}
        className={cn(
          look.page,
          'flex items-center gap-2.5 rounded-[10px] pr-2.5 text-[14px] transition-colors cursor-pointer',
          depth === 2 ? 'min-h-[30px] py-1 pl-[68px]' : depth === 1 ? 'min-h-[34px] py-1.5 pl-[42px]' : 'min-h-[34px] py-1.5 pl-3',
          active ? activeLook : 'text-white/85 hover:bg-[var(--apex-nav-hover-bg,rgba(255,255,255,0.1))] hover:text-white',
        )}
      >
        <Icon size={depth === 2 ? 14 : 16} strokeWidth={1.8} className="flex-shrink-0" aria-hidden="true" />
        <span className="flex-1 leading-tight">{label}</span>
        {badge && (
          <span className={cn('ml-auto min-w-[20px] rounded-full px-1.5 text-center text-[12px] font-bold leading-5', badgeLook)} title={badgeTitle}>
            {badge}<span className="sr-only"> waiting for your decision</span>
          </span>
        )}
      </div>
    </Link>
  );
}

const Divider = () => <div role="separator" className="my-2.5 mx-1.5 h-px" style={{ background: 'rgba(255,255,255,0.16)' }} />;

export function SidebarMenu({ groups, settings, pathname, search = '', hash = '', userId, rail = false, counts = {} }: {
  groups: SidebarGroup[];
  settings: SidebarItem[];
  pathname: string;
  /** The page's query string (?section=employees), for links that carry one. */
  search?: string;
  /** The page's hash (#daily): which view of an HR Management page, so which section. */
  hash?: string;
  /** Closed groups are remembered for this user; nothing is saved without one. */
  userId?: string | null;
  /** The tucked icon rail: no group headers, every item shown. */
  rail?: boolean;
  /** Badge counts by href (e.g. My assets: requests waiting for my decision). */
  counts?: Record<string, number | null | undefined>;
}) {
  const shown = groups.filter((group) => group.items.length > 0);
  const current = activeHref(pathname, allHrefs(shown, settings), search, hash);
  const sectionOfPage = sectionForPath(pathname, hash);
  const currentGroup = activeGroupId(shown, current) ?? (shown.some((group) => group.id === sectionOfPage) ? sectionOfPage : null);
  // The one open section. The server render shows the current page's section.
  const [openId, setOpenId] = useState<SidebarGroupId | null>(currentGroup);
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(undefined);

  // After mount: the current page's section, else this user's saved one (never during the server render).
  useEffect(() => {
    setOpenId(currentGroup ?? readOpen(userId)); // eslint-disable-line react-hooks/set-state-in-effect
    setLoadedFor(userId ?? null);
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Moving to a page in another section opens that section and closes the rest.
  useEffect(() => {
    if (currentGroup) setOpenId(currentGroup); // eslint-disable-line react-hooks/set-state-in-effect
  }, [currentGroup]);

  // Save after the read above, so the default never overwrites a saved choice.
  useEffect(() => {
    if (loadedFor === undefined || !userId || loadedFor !== userId) return;
    try { localStorage.setItem(groupsStorageKey(userId), JSON.stringify({ open: openId })); } catch { /* storage full or blocked: keep it for this visit */ }
  }, [openId, loadedFor, userId]);

  const toggle = (id: SidebarGroupId) => setOpenId((prev) => (prev === id ? null : id));
  // Collapsible headings opened by a click, for this visit. One holding the current page is always open.
  const [openHeadings, setOpenHeadings] = useState<Record<string, boolean>>({});

  const renderItem = (item: SidebarEntry) => item.heading ? (
    rail ? (
      <div key={item.href} role="group" aria-label={item.label} className="space-y-0.5">
        {(item.children ?? []).map((child) => <NavLink key={child.href} item={child} active={current === child.href} rail count={counts[child.href]} />)}
      </div>
    ) : item.collapsible ? (() => {
      const holdsCurrent = (item.children ?? []).some((child) => child.href === current);
      const expanded = holdsCurrent || Boolean(openHeadings[item.href]);
      const listId = `apex-sidebar-heading-${item.href.slice(1)}-list`;
      return (
        <div key={item.href}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => { if (!holdsCurrent) setOpenHeadings((prev) => ({ ...prev, [item.href]: !prev[item.href] })); }}
            data-depth={1}
            className={cn(look.page, 'flex min-h-[34px] w-full items-center gap-2.5 rounded-[10px] py-1.5 pl-[42px] pr-2.5 text-left text-[14px] text-white/85 hover:bg-[var(--apex-nav-hover-bg,rgba(255,255,255,0.1))] hover:text-white')}
          >
            <item.icon size={16} strokeWidth={1.8} className="flex-shrink-0" aria-hidden="true" />
            <span className="flex-1 leading-none">{item.label}</span>
            <ChevronDown size={14} aria-hidden="true" className={cn('transition-transform', expanded ? 'rotate-180' : '')} />
          </button>
          <div id={listId} hidden={!expanded} className="space-y-0.5">
            {(item.children ?? []).map((child) => <NavLink key={child.href} item={child} active={current === child.href} rail={false} count={counts[child.href]} depth={2} />)}
          </div>
        </div>
      );
    })() : (
      <div key={item.href} role="group" aria-labelledby={`apex-sidebar-heading-${item.href.slice(1)}`}>
        <div id={`apex-sidebar-heading-${item.href.slice(1)}`} data-depth={1} className={cn(look.page, 'flex min-h-[34px] items-center gap-2.5 py-1.5 pl-[42px] pr-2.5 text-[14px] text-white/60')}>
          <item.icon size={16} strokeWidth={1.8} className="flex-shrink-0" aria-hidden="true" />
          <span className="flex-1 leading-none">{item.label}</span>
        </div>
        <div className="space-y-0.5">
          {(item.children ?? []).map((child) => <NavLink key={child.href} item={child} active={current === child.href} rail={false} count={counts[child.href]} depth={2} />)}
        </div>
      </div>
    )
  ) : (
    <div key={item.href}>
      <NavLink item={item} active={current === item.href} rail={rail} count={counts[item.href]} />
      {!rail && item.children?.length ? (
        <div className="mt-0.5 space-y-0.5">
          {item.children.map((child) => <NavLink key={child.href} item={child} active={current === child.href} rail={false} depth={2} />)}
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      {shown.map((group, index) => {
        if (rail) {
          return (
            <div key={group.id} role="group" aria-label={group.label} className="space-y-0.5">
              {index > 0 && <Divider />}
              {group.items.map(renderItem)}
            </div>
          );
        }
        const open = openId === group.id;
        const headerId = `apex-sidebar-group-${group.id}-label`;
        const listId = `apex-sidebar-group-${group.id}`;
        return (
          <div key={group.id} className={index > 0 ? 'pt-1' : undefined}>
            <button
              type="button"
              id={headerId}
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => toggle(group.id)}
              className="flex h-10 w-full items-center justify-between rounded-[12px] px-3 text-left text-[14px] font-extrabold uppercase tracking-[0.05em] text-white/90 transition-colors hover:bg-[var(--apex-nav-hover-bg,rgba(255,255,255,0.1))] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <span className="flex items-center gap-2.5">
                {(() => { const Icon = GROUP_ICONS[group.id]; return Icon ? <span className={look.tile} data-open={open}><Icon size={16} strokeWidth={2} aria-hidden="true" /></span> : null; })()}
                {group.label}
              </span>
              <ChevronDown size={16} aria-hidden="true" className={cn('transition-transform', !open && '-rotate-90')} />
            </button>
            <div id={listId} role="group" aria-labelledby={headerId} hidden={!open} className="mt-0.5 mb-1.5 space-y-0.5">
              {group.items.map(renderItem)}
            </div>
          </div>
        );
      })}

      {/* Anything below the sections (none since the five sections: Settings sits in APEX HOME). */}
      {settings.length > 0 && <Divider />}
      {settings.map((item) => <NavLink key={item.href} item={item} active={current === item.href} rail={rail} depth={0} />)}
    </>
  );
}
