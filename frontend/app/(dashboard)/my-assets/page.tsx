'use client';

// Self-service -> My assets. Shown only when the `selfService.myAssets` switch
// is on; each person sees only their own records. The page is the owner's
// employee design (components/hr-management/assets/my-assets.tsx).
import type { CSSProperties } from 'react';
import styles from '@/components/hr-management/hr-management.module.css';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { hrFont } from '@/components/hr-management/hr-font';
import { useHrAccess } from '@/components/hr-management/use-hr-access';
import { MyAssets } from '@/components/hr-management/assets/my-assets';

/** Night colours for the "not available" card (app/night.css); the value after the comma is the day colour. */
const NIGHT_CARD = {
  '--card': 'var(--nm-box, #fff)', '--text': 'var(--nm-text, #0c0f0e)', '--muted': 'var(--nm-grey, #3e4541)', '--line': 'var(--nm-line, #d3e3db)', '--h2': 'var(--nm-link, #053f30)',
} as CSSProperties;

export default function MyAssetsPage() {
  const access = useHrAccess();
  const on = access.data?.selfService?.myAssets === true;
  if (access.isLoading) return null;
  return on ? (
    <div className={`${hrFont.variable} apex-green-section`} data-hr="my-assets">
      <MyAssets />
    </div>
  ) : (
    <div className={`${styles.root} apex-green-section`} style={NIGHT_CARD} data-hr="my-assets">
      <HrNotAvailable />
    </div>
  );
}
