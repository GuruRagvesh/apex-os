'use client';

// Self-service -> My assets. Shown only when the `selfService.myAssets` switch
// is on; each person sees only their own records. The page is the owner's
// employee design (components/hr-management/assets/my-assets.tsx).
import styles from '@/components/hr-management/hr-management.module.css';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { hrFont } from '@/components/hr-management/hr-font';
import { useHrAccess } from '@/components/hr-management/use-hr-access';
import { MyAssets } from '@/components/hr-management/assets/my-assets';

export default function MyAssetsPage() {
  const access = useHrAccess();
  const on = access.data?.selfService?.myAssets === true;
  if (access.isLoading) return null;
  return on ? (
    <div className={`${hrFont.variable} apex-green-section`} data-hr="my-assets">
      <MyAssets />
    </div>
  ) : (
    <div className={`${styles.root} apex-green-section`} data-hr="my-assets">
      <HrNotAvailable />
    </div>
  );
}
