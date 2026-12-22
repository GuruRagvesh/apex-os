// What the profile pop-up lists, by role (owner, sidebar v3, 14 Dec 2026). Pure, so it can be tested.
//
// Every link opens a Settings tab that exists today, for the same people Settings already shows it to
// (SettingsCenter's rules): nothing new is opened to anyone, and no empty group or invented page is shown.
// Activity log is in WORKFORCE, so it is not repeated here. Feature switches are listed
// in the Organization settings side box (Super Admin only), not in this pop-up.
export interface ProfileMenuLink { href: string; label: string }
export interface ProfileMenuGroup { id: 'profile' | 'general' | 'team' | 'crm' | 'organization'; label: string; hint?: string; items: ProfileMenuLink[] }

const tab = (id: string) => `/settings?tab=${id}`;

/**
 * CRM settings (owner, 18 Dec 2026): the Sales CRM Settings page's sections, each opened by the same Sales CRM
 * action that shows it on that page (SalesCrmSettings' TABS). Never by role: only the CRM entitlement decides.
 */
const CRM_SETTINGS_LINKS: Array<ProfileMenuLink & { action: string }> = [
  { href: '/sales-crm/settings?tab=database', label: 'Database', action: 'database.view' },
  { href: '/sales-crm/settings?tab=configuration', label: 'Advanced configuration', action: 'crm.settings.manage' },
  { href: '/sales-crm/settings?tab=templates', label: 'Communication templates', action: 'crm.settings.manage' },
];

/**
 * @param crmActions the person's Sales CRM actions when they can open the CRM workspace, else null.
 */
export function profileMenuGroups(role: string, crmActions: readonly string[] | null = null): ProfileMenuGroup[] {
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
      id: 'crm',
      label: 'CRM settings',
      items: crmActions ? CRM_SETTINGS_LINKS.filter((link) => crmActions.includes(link.action)).map(({ href, label }) => ({ href, label })) : [],
    },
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
