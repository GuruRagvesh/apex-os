import { Prisma, PrismaClient } from '@prisma/client';
import { assetTypeKey, AssetTicketItem, issueNeeds, IssueNeed, KIND_OF_REQUEST_TYPE, leftWaiting } from './asset-ticket-rules';

/**
 * HR picks the exact assets for an approved asset ticket from free stock; the
 * issuance form then reaches the employee with those assets already filled in.
 */

type Db = PrismaClient | Prisma.TransactionClient;

/** Form items that no longer count towards a ticket (rejected, released or cancelled). */
const DROPPED_OUTCOMES = ['REJECTED', 'RELEASED', 'CANCELLED'];

/** Who owns the asset as the form shows it: the company, or the rental vendor. */
export function entityOf(asset: { ownership: string; vendorName: string | null; entityName?: string | null }) {
  if (asset.ownership !== 'RENTED') return 'Company';
  if (asset.vendorName === 'DAD') return 'Dot & Dash';
  if (asset.vendorName === 'VRN') return 'VRN';
  return asset.entityName && asset.entityName !== 'Company' ? asset.entityName : null;
}

/** "L-2" before "L-10". */
const byCode = (a: { assetCode: string }, b: { assetCode: string }) => a.assetCode.localeCompare(b.assetCode, undefined, { numeric: true, sensitivity: 'base' });

/** What is still to be issued on an approved ticket, per asset type. */
export async function loadIssueNeeds(db: Db, request: { id: string; requestType: string; requestedItems: unknown }): Promise<IssueNeed[]> {
  const kind = KIND_OF_REQUEST_TYPE[request.requestType];
  const items = (request.requestedItems ?? []) as AssetTicketItem[];
  const onForms = new Map<string, number>();
  const forms = await db.assetForm.findMany({
    where: { assetRequestId: request.id, purpose: 'ASSIGN', status: { not: 'CANCELLED' } },
    select: { items: { where: { OR: [{ outcome: null }, { outcome: { notIn: DROPPED_OUTCOMES } }] }, select: { assetTypeName: true } } },
  });
  for (const item of forms.flatMap((form) => form.items)) {
    const key = assetTypeKey(item.assetTypeName);
    onForms.set(key, (onForms.get(key) ?? 0) + 1);
  }
  return issueNeeds(kind, items, onForms);
}

export interface FreeAsset {
  id: string; assetCode: string; typeKey: string; brandModel: string; specification: string | null; serialNumber: string | null;
  ownership: string; entityName: string | null; chargerIncluded: boolean;
}

/** Assets of these types that are free right now: in stock, not assigned, not on an open form. */
export async function loadFreeAssets(db: Db, typeKeys: string[], ids?: string[]): Promise<FreeAsset[]> {
  if (!typeKeys.length && !ids?.length) return [];
  const assets = await db.companyAsset.findMany({
    where: {
      status: 'AVAILABLE',
      allocations: { none: { returned: false } },
      formItems: { none: { active: true } },
      ...(ids ? { id: { in: ids } } : { assetType: { OR: typeKeys.map((key) => ({ name: { equals: key, mode: 'insensitive' as const } })) } }),
    },
    include: { assetType: { select: { name: true } } },
    take: 500,
  });
  return assets
    .map((asset) => ({
      id: asset.id, assetCode: asset.assetCode, typeKey: assetTypeKey(asset.assetType?.name), brandModel: asset.brandModel,
      specification: asset.specification, serialNumber: asset.modelNumber, ownership: asset.ownership, entityName: entityOf(asset),
      chargerIncluded: asset.chargerIncluded,
    }))
    .sort(byCode);
}

const toFree = (asset: any): FreeAsset => ({
  id: asset.id, assetCode: asset.assetCode, typeKey: assetTypeKey(asset.assetType?.name), brandModel: asset.brandModel,
  specification: asset.specification, serialNumber: asset.modelNumber, ownership: asset.ownership, entityName: entityOf(asset),
  chargerIncluded: asset.chargerIncluded,
});

/** New asset forms: every asset free right now, of any type (spare stock to fill issuance forms from). */
/**
 * Return form of a replacement: the old assets whose employee may keep them for now, because HR has no new one
 * (none spare, left off the form, or refused). Everything else on the form has to come back.
 */
export async function loadKeepChoices(db: Db, requestId: string | null | undefined): Promise<string[]> {
  const request = requestId ? await db.assetRequest.findUnique({ where: { id: requestId }, select: { id: true, requestType: true, requestedItems: true } }) : null;
  if (!request || KIND_OF_REQUEST_TYPE[request.requestType] !== 'REPLACE') return [];
  const items = ((request.requestedItems ?? []) as unknown as AssetTicketItem[]).filter((item) => item.assetId && (!item.old || item.old === 'KEPT'));
  const [needs, stock, forms] = await Promise.all([
    loadIssueNeeds(db, request), loadStock(db),
    db.assetForm.findMany({ where: { assetRequestId: request.id }, select: { purpose: true, status: true, sentAt: true } }),
  ]);
  const left = new Set(leftWaiting(items, forms));
  const spare = new Set(stock.map((asset) => asset.typeKey));
  const owed = new Set(needs.filter((need) => need.remaining > 0).map((need) => need.key));
  return items.filter((item) => item.given === false || left.has(item) || (owed.has(assetTypeKey(item.assetType)) && !spare.has(assetTypeKey(item.assetType)))).map((item) => item.assetId!);
}

export async function loadStock(db: Db): Promise<FreeAsset[]> {
  const assets = await db.companyAsset.findMany({
    where: { status: 'AVAILABLE', allocations: { none: { returned: false } }, formItems: { none: { active: true } } },
    include: { assetType: { select: { name: true } } },
    take: 2000,
  });
  return assets.map(toFree).sort(byCode);
}

/** New asset forms (Return): what each person holds now, from open allocations linked to their account. */
export async function loadHeld(db: Db): Promise<Array<FreeAsset & { holderId: string }>> {
  const allocations = await db.assetAllocation.findMany({
    where: { returned: false, OR: [{ userId: { not: null } }, { employeeId: { not: null } }] },
    select: { userId: true, employeeId: true, asset: { include: { assetType: { select: { name: true } } } } },
    take: 5000,
  });
  return allocations
    .filter((allocation) => allocation.asset)
    .map((allocation) => ({ ...toFree(allocation.asset), holderId: (allocation.userId ?? allocation.employeeId)! }))
    .sort(byCode);
}
