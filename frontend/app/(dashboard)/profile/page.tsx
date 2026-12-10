import { redirect } from 'next/navigation';

// The old profile page (approved details, change requests, recent activity) is
// taken out of the app (owner, 10 Dec 2026). Settings › Profile is the one
// profile page; old links and bookmarks land there. The screen's code is kept
// in platforms/core/users/profiles, only no longer routed.
export default function ProfilePage() {
  redirect('/settings?tab=profile');
}
