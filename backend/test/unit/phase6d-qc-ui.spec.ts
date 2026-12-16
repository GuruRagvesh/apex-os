import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';

// Phase 6D QC (ApexOS QC.xlsx: Sneha 3, 5, 6, 7, 10; Shalini 2). The frontend
// has no test runner of its own, so the wiring is checked from source; the
// dialog positioning cause was reproduced in a browser (see the report).

const REPO = path.resolve(__dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(REPO, rel), 'utf8').replace(/\r\n/g, '\n');

// The menu items and who sees them live in sidebar-nav.ts; the component in sidebar.tsx.
const sidebar = read('frontend/components/layout/sidebar.tsx') + read('frontend/components/layout/sidebar-nav.ts');
const css = read('frontend/app/globals.css');
const users = read('platforms/core/users/administration/frontend/screens/UsersScreen.tsx');
// Archive, Rehire and Permanently delete live in their own module; they are Users & Roles dialogs too.
const lifecycleModals = read('platforms/core/users/administration/frontend/screens/UserLifecycleModals.tsx');
const deptList = read('platforms/core/organization/departments/frontend/screens/DepartmentsScreen.tsx');
const deptDetail = read('platforms/core/organization/departments/frontend/screens/DepartmentDetailScreen.tsx');
const deptTeams = read('platforms/workforce/teams/team-management/frontend/components/DepartmentTeams.tsx');
const teamsScreen = read('platforms/workforce/teams/team-management/frontend/screens/TeamsScreen.tsx');
const teamDetail = read('platforms/workforce/teams/team-management/frontend/screens/TeamDetailScreen.tsx');

describe('Sneha 3 / Shalini 2: the Manage Teams tab is gone', () => {
  it('no sidebar entry points at /teams, in any mode', () => {
    expect(sidebar).not.toMatch(/href:\s*'\/teams'/);
    expect(sidebar).not.toContain("label: 'Manage Teams'");
  });

  it('Managers and HR reach their departments from the main nav; admins keep it in Admin only', () => {
    expect(sidebar).toMatch(/\{ href: '\/departments', label: 'Departments', icon: Building2\s*\},/);
    expect(sidebar).toContain('const showScopedDepartments = (isManager || isHR) && !isAdmin;');
    expect(sidebar).toContain(".filter((item) => item.href !== '/departments' || showScopedDepartments);");
  });

  it('the old /teams and /teams/:id screens only redirect; they render no team UI and change nothing', () => {
    expect(teamsScreen).toContain("router.replace('/departments')");
    expect(teamDetail).toContain('router.replace(`/departments/${team.departmentId}`)');
    for (const src of [teamsScreen, teamDetail]) {
      expect(src).not.toMatch(/teamsApi\.(create|update|remove|addMember|updateMember|removeMember)\(/);
      expect(src).not.toMatch(/<input|<select|<button/);
    }
  });
});

describe('Sneha 3 / 7: New Team inside Departments, teams shown per department', () => {
  it('New team sits right after New department, in the same button group', () => {
    // Departments redesign (canvas page 20, 2026-11-30): both are white buttons in the page hero's actions.
    const group = deptList.slice(deptList.indexOf('<TicketsHero'), deptList.indexOf('{isLoading ? ('));
    expect(group.indexOf('New department')).toBeGreaterThan(-1);
    expect(group.indexOf('New team')).toBeGreaterThan(group.indexOf('New department'));
    expect(group).toContain('actions={');
    expect(deptList).toContain('<NewTeamDialog');
  });

  it('the New Team pop-up is the Manage Teams one: same fields, same call, same messages', () => {
    // The exact strings the retired Manage Teams screen used (pinned here, not
    // read from git, so this keeps holding after the change is merged).
    for (const s of [
      'teamsApi.create({',
      'name: form.name.trim(),',
      'departmentId: form.departmentId,',
      'teamLeadId: form.teamLeadId || undefined,',
      "toast.success('Team created');",
      "toast.error(err?.message || 'Failed to create team')",
      'placeholder="e.g., Frontend Squad"',
      'Select a department first',
    ]) {
      expect(deptTeams).toContain(s);
    }
  });

  it('each department page has the team buttons in its header, then its people as one structure (manager, team lead, members)', () => {
    // Departments redesign (canvas page 20): no separate Teams box (owner, 2 Dec); the header's
    // "Teams" menu holds each team's buttons, then a "People" box with the hierarchy.
    const teams = deptDetail.indexOf('<DepartmentTeamActions');
    expect(deptDetail).not.toContain('<DepartmentTeamsPanel');
    const box = deptDetail.indexOf('{/* People: the department as a structure');
    const members = deptDetail.indexOf('// Members List:');
    expect(teams).toBeGreaterThan(-1);
    expect(box).toBeGreaterThan(teams);
    expect(members).toBeGreaterThan(-1);
    expect(deptDetail).not.toContain('role="tablist"');
    expect(deptDetail).not.toContain('Active Tickets');
    // Clicking a person opens the Users and Roles profile page.
    expect(deptDetail).toContain('/users/${personId}/profile?from=department');
    // Every action stays: department, manager, people, teams. "Set as Team Lead" (which changed the
    // company role) became a team-lead request, approved in Pending approvals; browser confirms became app checks.
    for (const title of ['Edit department', 'Change manager', 'Remove manager', 'Request: make team lead of', 'Remove from department', 'Add member', 'New team']) {
      expect(deptDetail).toContain(title);
    }
    expect(deptDetail).not.toContain('Set as Team Lead');
    expect(deptDetail).not.toContain('roleId: tlRole.id');
    expect(deptDetail).not.toMatch(/\bconfirm\(`/);
    expect(deptDetail).not.toContain('router.push(`/teams/');
  });

  it('the Teams container lists, creates, edits, deletes and manages members with the existing endpoints', () => {
    for (const call of ['teamsApi.getAll(department.id)', 'teamsApi.update(team.id,', 'teamsApi.remove(team.id)', 'teamsApi.getOne(team.id)', 'teamsApi.addMember(team.id,', 'teamsApi.removeMember(team.id,']) {
      expect(deptTeams).toContain(call);
    }
    expect(deptTeams).toContain("queryKey: ['teams', department.id]");
    // The Teams box is gone (owner, 2 Dec): the header's Teams menu keeps every team's buttons.
    expect(deptTeams).toContain('aria-label={`Teams in ${department.name}`}');
    // A failed load keeps the Teams button, greyed out, with "Couldn't load teams." and Retry.
    expect(deptTeams).toContain('const failed = isError && teams.length === 0;');
    expect(deptTeams).toContain("Couldn&apos;t load teams.");
    expect(deptTeams).toContain('onClick={() => refetch()}');
    for (const label of ['label={`Add a person to ${t.name}`}', 'label={`Edit ${t.name}`}', 'label={`Delete ${t.name}`} danger']) {
      expect(deptTeams).toContain(label);
    }
  });

  it('team actions are offered only to the roles the teams API accepts', () => {
    expect(deptTeams).toContain("export const TEAM_MANAGE_ROLES = ['ADMIN', 'SUPER_ADMIN', 'MANAGER'];");
    expect(deptList).toContain('const canManageTeams = TEAM_MANAGE_ROLES.includes(roleName);');
    expect(deptDetail).toContain('canManage={canManageTeams}');
  });

  it('department settings stay admin-only for Managers and HR', () => {
    expect(deptList).toContain('{isAdmin && (\n            <button type="button" onClick={() => setShowNew(true)}');
    expect(deptDetail).toContain('{isAdmin && (\n                <button type="button" onClick={() => setShowAddMember(true)}');
    expect(deptDetail).toContain('{isAdmin && (\n                <span className="flex items-center gap-1">\n                  <IconAction label="Change manager"');
  });
});

describe('Sneha 5: Users & Roles dialogs are centred on the screen', () => {
  it('the dashboard <main> keeps no transform after its entry animation', () => {
    expect(css).toContain('animation: apex-page-in 0.18s ease-out backwards;');
    expect(css).not.toContain('animation: apex-page-in 0.18s ease-out both;');
  });

  it('overlays never take a margin (the space-y stack pushed them 20px down)', () => {
    expect(css).toMatch(/\.apex-backdrop \{[^}]*margin: 0 !important;/);
  });

  it('every Users & Roles dialog uses the one people pop-up (fixed full-screen overlay, ×, Esc, click outside)', () => {
    // Users & Roles redesign (canvas page 19, 2026-11-27): Edit, Deactivate and Add user
    // in UsersScreen, and the lifecycle shell (Archive, Reactivate, Rehire, Verified archive,
    // Permanently delete) all render PeoplePopup from @apex/shared-ui.
    expect(users.match(/<PeoplePopup\b/g) ?? []).toHaveLength(2); // pick mode (canvas page 31): Edit lives on the profile
    expect(lifecycleModals.match(/<PeoplePopup\b/g) ?? []).toHaveLength(1);
    const popup = read('shared/ui/frontend/components/people-ui.tsx');
    expect(popup).toContain('fixed inset-0 z-[60] flex items-end justify-center');
    // Closing follows the shared pop-up rules (modal-policy): forms close by × / Cancel, info pop-ups also on an outside click.
    expect(popup).toContain('useModalDismissPolicy({ policy, onClose, busy })');
    expect(popup).toContain('max-h-[100dvh]');
  });

  it('no dialog logic changed: the same mutations the screen always used', () => {
    expect(users).toContain('usersApi.deactivate(t.id)');
    // Phase 2: reactivation is its own audited operation, not a field toggle.
    expect(users).not.toContain('usersApi.update(id, { isActive })');
    expect(lifecycleModals).toContain('usersApi.reactivate(user.id, {');
    // Archive and permanent deletion moved to the lifecycle endpoints.
    for (const s of ['usersApi.archive(user.id, key)', 'usersApi.permanentDelete(user.id, { idempotencyKey: key, confirmation })', 'usersApi.rehire(user.id,']) {
      expect(lifecycleModals).toContain(s);
    }
    expect(users).not.toContain('archiveAfterBackup');
  });
});

describe('Sneha 6: user cards keep a responsive directory layout (redesigned 2026-11-27)', () => {
  const rules = users.slice(users.indexOf('const rulesFor = (u: any) => {'), users.indexOf('const renderActions = '));
  const actions = users.slice(users.indexOf('const renderActions = '), users.indexOf('const renderActions = ') + 4000);

  it('uses a responsive 1 / 2 / 3-column card grid', () => {
    expect(users).toContain('grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3');
  });

  it('shows either the photo or the name initials', () => {
    // The shared UserAvatar (in ArchivedUsersPanel) is used by the list, the cards and the archived view.
    const panel = read('platforms/core/users/administration/frontend/screens/ArchivedUsersPanel.tsx');
    expect(users).toContain('<UserAvatar user={u}');
    expect(panel).toContain('{user?.photoUrl ? (');
    expect(panel).toContain('{initials}');
  });

  it('renders only the actions allowed by the server-backed activation status', () => {
    expect(rules).toContain('const isActive = u.isActive !== false;');
    // Archive is offered only after deactivation; active users cannot enter the
    // archive flow directly. Archived people instead get Rehire, Verify archive and Permanently delete.
    expect(rules).toContain('const canArchiveUser = canManageUser && !isActive;');
    expect(rules).toContain("? 'Another archive, rehire or deletion is running'");
    expect(rules).toContain("? 'Backup verification unavailable'");
    expect(actions).toContain('label="Reactivate user"');
    expect(actions).toContain('label="Archive user"');
    expect(actions.match(/label="Archive user"/g)).toHaveLength(1);
    expect(actions).toContain('{r.canArchiveUser && <IconAction label="Archive user"');
    expect(actions).toContain("label={r.lifecycleBusy ? 'Another archive, rehire or deletion is running' : 'Rehire user'}");
    expect(actions).toContain("label={r.deleteDisabledReason ?? 'Permanently delete user'}");
    // Download backup and Deactivate live in the row's More menu.
    expect(users).toContain('Download backup');
    expect(users).toContain("startPick('deactivate')"); // Deactivate picks people from the More menu
    expect(users).toContain('updateCachedUserActiveStatus(u.id, !!u.isActive);');
    // Someone scheduled to join is never offered Reactivate.
    expect(actions).toContain('{!r.scheduled && (');
    expect(users).toContain('updateCachedUserActiveStatus(t.id, false);');
  });
});

describe('boundaries', () => {
  it('Sneha 10: My Team changes only through an explicit, reviewed baseline update', () => {
    // SHA-256 of the page (line endings normalised) at main 139134f. Phase 6D
    // must not touch it; a later, deliberate My Team change updates this hash.
    // Updated since: the team-status poll now backs off while it fails
    // (pollWhileHealthy, Tickets 500 / polling repair), and the reviewed
    // availability/profile-photo enhancements made the collaboration state
    // visible without conflating it with ticket workload. The shared search
    // input class now also keeps text clear of its leading icon. The Super
    // Admin / Team Lead mode chooser is gone, so a Super Admin always gets the
    // company directory here (narrowed by their default department, if on).
    // Reviewed 2026-11-07: the directory's department filter locks to the
    // top-bar department filter while one is selected (global filter).
    // Reviewed 2026-11-19: one 'My team' page title for every view, at the shared
    // page frame's width (same title spot on every page); section headings demoted.
    // Reviewed 2026-12-11 (owner): when the viewer's scope holds one department (always
    // for team leads), the department filter is plain text, not a dropdown (DepartmentFilter).
    // Line endings are normalised so Windows checkouts (CRLF) and CI (LF) agree.
    const page = read('frontend/app/(dashboard)/(operations)/team/page.tsx').replace(/\r\n/g, '\n');
    expect(createHash('sha256').update(page).digest('hex')).toBe('380734b4f3560ce513fae4b474c64afe6f551035e278336a5c08cd7b2bede721');
  });

  it('department responses read users through the safe select, never a full-row include', () => {
    const service = read('backend/src/modules/core/departments/departments.service.ts');
    expect(service).toContain('const MEMBER_SELECT = {');
    // Before the fix the list and the detail did `include: { role: true }` on
    // users, which returns every User column. No user relation is read that way now.
    expect(service).not.toMatch(/role:\s*true/);
    for (const secret of ['password', 'ctcAnnual', 'basicSalary', 'accountNumber', 'panNumber', 'aadhaarNumber']) {
      expect(service.slice(service.indexOf('const MEMBER_SELECT'), service.indexOf('} as const;'))).not.toContain(secret);
    }
  });
});
