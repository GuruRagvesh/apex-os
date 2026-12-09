'use client';

import { useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import { useHrAccess } from '@/components/hr-management/use-hr-access';
import type { AssetForm } from '../assets/asset-form-shared';
import { MyAssetFormsView, assetFormsRecordHref } from './my-asset-forms';

/**
 * Asset forms HR has sent to the signed-in person: waiting to sign, signed, history.
 * Everyone keeps this list whatever the feature switches (it is self-service, not part
 * of the retired Inventory page). HR, Admin and Super Admin also get a link to every
 * form: HR Management › Assets once Inventory has retired into it, else Inventory.
 * (#287 had turned this address into a redirect; restored 8 Dec 2026 by the owner.)
 */
export default function MyAssetFormsPage() {
  const { user, hasHydrated } = useAuthStore();
  const access = useHrAccess().data;
  const query = useQuery({ queryKey: ['asset-forms', 'mine'], queryFn: () => r<AssetForm[]>(api.get('/asset-forms/mine')), enabled: hasHydrated });
  const role = (user?.role as any)?.name ?? (typeof user?.role === 'string' ? user.role : '');
  return (
    <MyAssetFormsView
      forms={query.data ?? []}
      recordHref={assetFormsRecordHref(role, Boolean((user as any)?.isHR), access)}
      loading={query.isLoading}
      error={query.isError}
      onRetry={() => query.refetch()}
    />
  );
}
