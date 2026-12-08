'use client';
// The employee's own resignation page: only their own records.
import { redirect } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { MyResignation } from '@/components/transitions/ExitPanel';
import { SHOW_TRANSFERS_AND_EXIT } from '@/components/transitions/feature';

export default function MyResignationPage() {
  const { user } = useAuthStore();
  // Transfers & exit is hidden for now (see components/transitions/feature.ts).
  if (!SHOW_TRANSFERS_AND_EXIT) redirect('/profile');
  if (!user) return null;
  return <MyResignation me={{ id: user.id }} />;
}
