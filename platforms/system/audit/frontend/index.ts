// System Audit — frontend surface.
//
// One screen, shown in Settings (owner, 2026-11-26). Read-only: it declares no mutation.

export { default as ActivityLogScreen } from './screens/ActivityLogScreen';

/** Where the Activity log lives now; the old /admin/activity route redirects here. */
export const ACTIVITY_LOG_SETTINGS_PATH = '/settings?tab=activity-log';
