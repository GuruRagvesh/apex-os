/**
 * Feature switches for the Analytics rollout (owner decisions, 4 and 9 Dec 2026).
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
  // Analytics -> Work and Productivity and Team (owner, 9 Dec 2026). A tab
  // switch counts only while analytics.workProductivity is on (WorkAccessService).
  'analytics.workProductivity',
  'analytics.workProductivity.tickets',
  'analytics.workProductivity.workday',
  'analytics.workProductivity.productivity',
  'analytics.team',
] as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
export type FeatureFlagMap = Record<FeatureFlag, boolean>;

export const FEATURE_FLAG_SETTING_KEY = 'feature_flags';
export const FEATURE_FLAG_CHANGED_ACTION = 'FEATURE_FLAG_CHANGED';
export const FEATURE_FLAG_ENTITY_TYPE = 'AppSetting';

export const isFeatureFlag = (value: unknown): value is FeatureFlag =>
  typeof value === 'string' && (FEATURE_FLAGS as readonly string[]).includes(value);
