// shared/auth — browser surface.
//
// The authenticated HTTP client and its response helper. Nothing here reads
// application state or imports a store; it is transport only.

export {
  api,
  unwrap,
  API_BASE_URL,
  SALES_CRM_FORBIDDEN_EVENT,
  shouldRetryTransientQuery,
  transientQueryRetryDelay,
  isTransientFailure,
  COMPANY_WIDE_PATHS,
  VIEW_SCOPE_HEADER,
  isCompanyWidePath,
} from './authenticated-api-client';
export {
  pollWhileHealthy,
  refetchFailedQueries,
  createReconnectCoordinator,
  onSocketReconnect,
  RECONNECT_COOLDOWN_MS,
  POLL_BACKOFF_START_MS,
  POLL_BACKOFF_MAX_MS,
  READ_QUERY_DEFAULTS,
  MUTATION_DEFAULTS,
} from './query-polling';
export type { PollableQuery } from './query-polling';
