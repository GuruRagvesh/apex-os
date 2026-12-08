// One page per person (board 8, 27 Nov): the old "Employee Directory" page is
// folded into the profile. Old links keep working: they land on the profile
// with the department trail kept and ?tab= mapped to the profile's tabs
// (exit / transfers → Transfers & exit).
//
// Transfers and Exit (UserTransitionsSection) are composed by the profile
// route, /users/[id]/profile/page.tsx.
import { redirect } from 'next/navigation';

// Attendance & leave left the profile (owner, 29 Nov: it is in the Attendance Console), so ?tab=leaves opens the profile's first tab.
const TAB_MAP: Record<string, string> = { exit: 'exit', transfers: 'transfers' };

export default async function UserDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const next = new URLSearchParams();
  for (const key of ['from', 'deptId', 'deptName']) {
    const value = query[key];
    if (typeof value === 'string' && value) next.set(key, value);
  }
  const tab = typeof query.tab === 'string' ? query.tab : '';
  // "exit" stays exit so the Transfers & exit tab opens on its Exit view.
  if (tab) next.set('tab', TAB_MAP[tab] ?? tab);
  const qs = next.toString();
  redirect(`/users/${encodeURIComponent(id)}/profile${qs ? `?${qs}` : ''}`);
}
