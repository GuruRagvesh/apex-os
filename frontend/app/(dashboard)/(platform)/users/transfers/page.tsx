'use client';
// Company transfer review (Admin / HR). The server enforces who may act.
import { redirect } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { TransferReviewList } from '@/components/transitions/TransferHistory';
import { SHOW_TRANSFERS_AND_EXIT } from '@/components/transitions/feature';

export default function TransferReviewPage() {
  const { user } = useAuthStore();
  // Transfers & exit is hidden for now (see components/transitions/feature.ts).
  if (!SHOW_TRANSFERS_AND_EXIT) redirect('/users');
  const role = (user?.role as any)?.name ?? user?.role ?? '';
  if (!user) return null;
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  if (!isAdmin && !(user as any).isHR) {
    return <p role="alert" className="rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 text-[14px] text-[var(--text-primary)]">You do not have access to this page.</p>;
  }
  return <TransferReviewList isAdmin={isAdmin} />;
}
