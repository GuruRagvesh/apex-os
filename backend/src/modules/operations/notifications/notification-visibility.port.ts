/**
 * WP-20 S3: read-time visibility for notification rows owned by another module.
 *
 * A module that writes notifications about records with their own access rules (Sales CRM) can register a filter.
 * `NotificationsService` asks every registered filter which of the rows it is about to return (or count) must be
 * hidden for this user, right now. Nothing registered means nothing is hidden and nothing extra is queried.
 *
 * The token resolves to one shared, initially empty array. A provider in another module injects it and pushes itself
 * in `onModuleInit`; `NotificationsService` injects it optionally. This keeps the dependency pointing from the
 * feature module to Notifications, never the other way round.
 */
export const NOTIFICATION_VISIBILITY_FILTERS = 'NOTIFICATION_VISIBILITY_FILTERS';

/** The columns a filter may look at. Never the title or message, which a filter has no need to read. */
export interface NotificationVisibilityRow {
  id: string;
  entityType: string | null;
  entityId: string | null;
  dedupeKey: string | null;
}

export interface NotificationVisibilityFilter {
  /**
   * Returns the ids (from `rows`) that must be hidden from `userId` now. A filter that cannot decide a row must
   * include it. Ids that are not in `rows` are ignored by the caller.
   */
  filter(userId: string, rows: NotificationVisibilityRow[]): Promise<Set<string>>;
}
