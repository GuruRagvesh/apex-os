/**
 * Feature switches for the HR Management rollout (owner decision, 4 Dec 2026).
 *
 * Stored in ONE AppSetting row (`feature_flags`) as `{ "<flag>": true }`.
 * Nothing stored, or anything but literal `true`, means OFF, so the product
 * behaves exactly as before until a Super Admin turns a switch on.
 * A tab switch only counts when `analytics.hrManagement` is on as well
 * (see HrAccessService).
 */
export const FEATURE_FLAGS = [
  'analytics.hrManagement',
  'analytics.hrManagement.people',
  'analytics.hrManagement.attendance',
  'analytics.hrManagement.assets',
  'selfService.myAssets',
] as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
export type FeatureFlagMap = Record<FeatureFlag, boolean>;

export const FEATURE_FLAG_SETTING_KEY = 'feature_flags';
export const FEATURE_FLAG_CHANGED_ACTION = 'FEATURE_FLAG_CHANGED';
export const FEATURE_FLAG_ENTITY_TYPE = 'AppSetting';

export const isFeatureFlag = (value: unknown): value is FeatureFlag =>
  typeof value === 'string' && (FEATURE_FLAGS as readonly string[]).includes(value);
