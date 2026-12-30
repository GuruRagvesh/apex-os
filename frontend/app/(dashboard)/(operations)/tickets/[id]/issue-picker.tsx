// The asset ticket's issue needs and free assets (picking itself moved to the New asset forms page, 19 Dec 2026).

export type IssueNeed = { key: string; label: string; approved: number; picked: number; remaining: number; /** An "Other" item in the person's own words. */ custom?: boolean };
export type FreeAsset = {
  id: string; assetCode: string; typeKey: string; brandModel: string; specification: string | null; serialNumber: string | null;
  ownership: string; entityName: string | null;
};
export type NeedWithAssets = IssueNeed & { assets: FreeAsset[] };
