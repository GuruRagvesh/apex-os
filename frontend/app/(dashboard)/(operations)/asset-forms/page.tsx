'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { useHrAccess } from '@/components/hr-management/use-hr-access';
import { assetFormsTarget } from './asset-forms-target';

/**
 * The employee's own list of asset forms is gone (owner, 28 Dec 2026). This old address
 * sends people on; forms still to sign are on Request to HR › My requests. One form
 * (/asset-forms/:id) keeps its own page, linked from alerts, emails and tickets.
 */
export default function AssetFormsPage() {
  const { user, hasHydrated } = useAuthStore();
  const access = useHrAccess();
  const router = useRouter();
  const role = (user?.role as any)?.name ?? (typeof user?.role === 'string' ? user.role : '');
  const target = !hasHydrated || !user || access.isLoading ? null : assetFormsTarget(role, Boolean((user as any)?.isHR), access.data);
  useEffect(() => { if (target) router.replace(target); }, [router, target]);
  return null;
}
