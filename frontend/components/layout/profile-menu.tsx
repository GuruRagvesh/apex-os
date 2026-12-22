'use client';

// The pop-up behind the profile button at the bottom of the sidebar (owner, sidebar v3, 14 Dec 2026):
// Profile · General settings · Team settings (team lead and up) · Organization settings (admins) · Sign out:
// one button each. A button opens the group's first setting; the settings page lists the rest of the group.
// Which settings sit in each group comes from profile-menu-groups.ts; a group with no links is not shown.
//
// - The button carries aria-haspopup / aria-expanded; the pop-up is a labelled region of links.
// - Escape or a click outside closes it and returns focus to the button.
// - It opens upwards from the sidebar footer and never wider than the viewport.
// - Colours follow the chosen theme, as the sidebar does (owner, 14 Dec 2026): Green (default) is black,
//   white and green; Blue keeps its navy. The page you are on is marked, as in the sidebar.
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Building2, CircleUserRound, Handshake, LogOut, Settings, Users, type LucideIcon } from 'lucide-react';
import { cn } from '@apex/shared-utilities';
import type { ProfileMenuGroup } from './profile-menu-groups';

// One icon per button, like Sign out (owner, 15 Dec 2026).
const GROUP_ICONS: Record<ProfileMenuGroup['id'], LucideIcon> = { profile: CircleUserRound, general: Settings, team: Users, crm: Handshake, organization: Building2 };

export function ProfileMenu({ groups, onSignOut, buttonLabel, buttonClassName, children, placement = 'above' }: {
  groups: ProfileMenuGroup[];
  onSignOut: () => void;
  /** Accessible name of the trigger button. */
  buttonLabel: string;
  buttonClassName?: string;
  /** The trigger's visible content (avatar, name, role). */
  children: ReactNode;
  /** 'above' for the open sidebar; 'right' for the tucked icon rail. */
  placement?: 'above' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (returnFocus: boolean) => {
      setOpen(false);
      if (returnFocus) buttonRef.current?.focus();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(true); };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open]);

  const shown = groups.filter((group) => group.items.length > 0);
  // The settings page open now (read when the pop-up opens), to mark its link.
  const [here, setHere] = useState('');
  useEffect(() => {
    if (open) setHere(window.location.pathname + window.location.search); // eslint-disable-line react-hooks/set-state-in-effect
  }, [open]);

  return (
    <div className="relative min-w-0 flex-1">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={buttonLabel}
        title={buttonLabel}
        onClick={() => setOpen((value) => !value)}
        className={buttonClassName}
      >
        {children}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="region"
          aria-label="Profile and settings"
          className={cn(
            'absolute z-50 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-[var(--apex-sidebar,#0A1B42)] p-1.5 text-white shadow-2xl',
            placement === 'above' ? 'bottom-full left-0 mb-2' : 'bottom-0 left-full ml-3',
          )}
        >
          {/* One button per group (owner, 14 Dec 2026); its settings page lists the group's own settings in a side box. */}
          {shown.map((group, index) => (
            <div key={group.id} className={cn(index > 0 && 'mt-1 border-t border-white/10 pt-1')}>
              <MenuLink href={group.items[0].href} icon={GROUP_ICONS[group.id]} label={group.label} hint={group.hint} current={group.items.some((item) => item.href === here)} onPick={() => setOpen(false)} />
            </div>
          ))}
          <div className={cn(shown.length > 0 && 'mt-1 border-t border-white/10 pt-1')}>
            <button
              type="button"
              onClick={() => { setOpen(false); onSignOut(); }}
              className="flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[14px] font-medium text-white/85 hover:bg-[var(--apex-nav-hover-bg,rgba(255,255,255,0.1))] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <LogOut size={16} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuLink({ href, icon: Icon, label, hint, onPick, current = false }: { href: string; icon: LucideIcon; label: string; hint?: string; onPick: () => void; current?: boolean }) {
  return (
    <Link
      href={href}
      onClick={onPick}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'flex items-start gap-2.5 rounded-[10px] px-3 py-2 text-[14px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-white',
        current ? 'bg-[var(--apex-nav-active-bg,#FFFFFF)] font-bold text-[var(--apex-nav-active-text,#0A1B42)]' : 'text-white/85 hover:bg-[var(--apex-nav-hover-bg,rgba(255,255,255,0.1))] hover:text-white',
      )}
    >
      <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-[12px] font-normal text-white/55">{hint}</span>}
      </span>
    </Link>
  );
}
