'use client';
// Thin route adapter. Imports the exact screen subpath rather than the
// component barrel, so this route does not also load ProfileScreen.
//
// Transfers and Exit are composed HERE and handed to the screen as its
// "Transfers & exit" tab: platforms/** may not import frontend/**.
// Hidden for now: without the slot the tab is not shown.
// Sales CRM access is handed over the same way: it moved here from the
// Users list's Edit pop-up when the card icons were removed (owner, 7 Dec 2026).
import UserProfileScreen from '@apex/core-users-profiles/screens/UserProfileScreen';
import { SalesCrmAccessPanel } from '@apex/core-users/screens/SalesCrmAccessPanel';
import { UserTransitionsSection } from '@/components/transitions/UserTransitionsSection';
import { SHOW_TRANSFERS_AND_EXIT } from '@/components/transitions/feature';

export default function EmployeeProfilePage() {
  return (
    <UserProfileScreen
      transitionsSlot={SHOW_TRANSFERS_AND_EXIT ? <UserTransitionsSection /> : undefined}
      crmSlot={(userId) => <SalesCrmAccessPanel userId={userId} compact />}
    />
  );
}
