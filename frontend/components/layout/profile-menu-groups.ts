// What the profile pop-up lists, by role (owner, sidebar v3, 14 Dec 2026). Pure, so it can be tested.
//
// Every link opens a Settings tab that exists today, for the same people Settings already shows it to
// (SettingsCenter's rules): nothing new is opened to anyone, and no empty group or invented page is shown.
// Activity log is in APEX WORKFORCE, so it is not repeated here. Feature switches are not listed
// (their controls are hidden in Settings: SHOW_SWITCH_CONTROLS_IN_SETTINGS).
export interface ProfileMenuLink { href: string; label: string }
export interface ProfileMenuGroup { id: 'profile' | 'general' | 'team' | 'organization'; label: string; hint?: string; items: ProfileMenuLink[] }

const tab = (id: string) => `/settings?tab=${id}`;

export function profileMenuGroups(role: string): ProfileMenuGroup[] {
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const isLead = isAdmin || role === 'MANAGER' || role === 'TEAM_LEAD';
  const groups: ProfileMenuGroup[] = [
    { id: 'profile', label: 'Profile', items: [{ href: tab('profile'), label: 'Profile' }] },
    {
      id: 'general',
      label: 'General settings',
      items: [
        { href: tab('security'), label: 'Security' },
        { href: tab('appearance'), label: 'Display & theme' },
        { href: tab('notifications'), label: 'Notifications' },
        { href: tab('my-policies'), label: 'My policies' },
      ],
    },
    { id: 'team', label: 'Team settings', items: isLead ? [{ href: tab('team'), label: 'Operations' }] : [] },
    {
      id: 'organization',
      label: 'Organization settings',
      items: isAdmin ? [
        { href: tab('company'), label: 'Company profile' },
        { href: tab('policy-admin'), label: 'Policies' },
        { href: tab('compliance'), label: 'Compliance' },
        { href: tab('hierarchy'), label: 'Hierarchy' },
        { href: tab('ticket-classification'), label: 'Ticket classification' },
      ] : [],
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}
