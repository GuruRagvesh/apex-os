// Thin route adapter. Imports the exact screen subpath rather than the
// component barrel, so this route does not also load UserProfileScreen.
//
// The attendance summary is composed HERE rather than inside ProfileScreen:
// that screen lives in platforms/core/users/profiles, and platforms/** may not
// import frontend/** — the architecture validator rejects it. Composing at the
// route keeps the slice untouched and adds no migration debt.
import ProfileScreen from '@apex/core-users-profiles/screens/ProfileScreen';
import { AttendanceLeaveSummary } from '@/components/attendance/AttendanceLeaveSummary';
import Link from 'next/link';

// "My resignation" is left out for now (owner, 27 Nov 2026): the route
// /profile/resignation stays, but it is not linked. Flip this to show the link again.
const SHOW_MY_RESIGNATION_LINK = false;

export default function ProfilePage() {
  return (
    <>
      <ProfileScreen />
      <div className="mt-4">
        <AttendanceLeaveSummary />
      </div>
      {SHOW_MY_RESIGNATION_LINK && (
        <div className="mt-4">
          <Link href="/profile/resignation" className="text-[14px] font-semibold text-[var(--accent-text)] hover:underline">My resignation and clearance</Link>
        </div>
      )}
    </>
  );
}
