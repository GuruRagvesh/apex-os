'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';

/**
 * Asset forms are HR's record (owner, 2026-11-29): HR, Admin and Super Admin keep every
 * filled form under Inventory › Asset forms. Employees do not keep a list — they open
 * their form from its email / notification (/asset-forms/{id}) or from their asset ticket.
 * This old list address now sends each person to the right place.
 */
export default function AssetFormsListRedirect() {
  const router = useRouter();
  const { user, hasHydrated } = useAuthStore();
  useEffect(() => {
    if (!hasHydrated) return;
    const role = (user?.role as any)?.name ?? user?.role ?? '';
    const keepsRecords = Boolean((user as any)?.isHR) || role === 'ADMIN' || role === 'SUPER_ADMIN';
    router.replace(keepsRecords ? '/assets?tab=forms' : '/tickets');
  }, [hasHydrated, user, router]);
  return <div className="p-8 text-[var(--text-secondary)]">Loading…</div>;
}
