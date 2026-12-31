import type { HrAccess } from '@/components/hr-management/hr-api';
import { HR_BASE } from '@/components/hr-management/hr-nav';

/**
 * Where the old /asset-forms address goes. HR (the isHR flag), Admin and Super Admin: the record
 * of every form, on HR Management › Assets.
 * Everyone else: their own requests on Request to HR, or Tickets while that page is switched off.
 */
export function assetFormsTarget(role: string, isHR: boolean, access: HrAccess | null | undefined): string {
  if (isHR || role === 'ADMIN' || role === 'SUPER_ADMIN') {
    if (access?.tabs?.assets === true) return `${HR_BASE}/assets#requests`;
  }
  return access?.selfService?.myAssets === true ? '/my-assets?tab=requests' : '/tickets';
}
