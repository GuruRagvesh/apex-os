// Sales CRM — one place that turns a failed request into something a screen can
// act on. The authenticated client rejects with the server's JSON body plus
// `status` (or with the raw axios error when nothing came back), so this reads
// those shapes and nothing else.

export type CrmErrorKind =
  | 'cancelled'
  | 'session'
  | 'forbidden'
  | 'not-found'
  | 'conflict'
  | 'validation'
  | 'pending-feature'
  | 'server'
  | 'network'
  | 'unknown';

export interface CrmError {
  kind: CrmErrorKind;
  status: number | null;
  code: string | null;
  message: string;
  /** Placeholder keys the server named (WP-19): keys only, never values. */
  keys?: string[];
}

const KIND_TEXT: Partial<Record<CrmErrorKind, string>> = {
  session: 'Your session expired. Please sign in again.',
  forbidden: 'You do not have access to do this.',
  'not-found': "This record doesn't exist or you can't see it.",
  server: 'The server had a problem. Please try again.',
  network: "Can't reach the server. Check your connection and try again.",
};

/**
 * Codes added by WP-19 and what the composer says for them. Fixed text, so a server message can never put a
 * placeholder value or an address in front of the person.
 */
export const COMMUNICATION_ERROR_TEXT: Readonly<Record<string, string>> = {
  SALES_CRM_COMMUNICATION_DISABLED: 'Messaging is turned off. Nothing was recorded.',
  SALES_CRM_COMMUNICATION_CONFIRM_REQUIRED: 'Confirm the message before it is logged.',
  SALES_CRM_COMMUNICATION_DESTINATION_INVALID: 'The selected destination is not valid for this channel.',
  SALES_CRM_COMMUNICATION_PLACEHOLDER_UNRESOLVED: 'Placeholders can only be used with a template. Replace them with the actual text.',
  SALES_CRM_COMMUNICATION_PLACEHOLDER_FORBIDDEN: 'This message uses details you are not allowed to see.',
  SALES_CRM_COMMUNICATION_PLACEHOLDER_UNAVAILABLE: 'This template needs a value Apex does not have yet (meeting link).',
  SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY: 'Some details this message uses are empty on the lead. Fill them in or edit the text, then try again.',
  SALES_CRM_COMMUNICATION_IMMUTABLE: 'Logged messages cannot be changed or removed.',
  SALES_CRM_ACTIVITY_TYPE_RESERVED: 'Messages can only be logged from the message composer.',
  SALES_CRM_TEMPLATE_STALE: 'This template changed. Review the updated preview.',
  SALES_CRM_TEMPLATE_INACTIVE: 'This template is no longer active.',
  SALES_CRM_TEMPLATE_CHANNEL_MISMATCH: 'This template belongs to another channel.',
  SALES_CRM_IDEMPOTENCY_KEY_REQUIRED: 'This request could not be confirmed. Close the composer and try again.',
};
// The WP-18 codes the composer can also meet (SALES_CRM_TEMPLATE_NOT_FOUND, SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN,
// SALES_CRM_TEMPLATE_CONTENT_REJECTED) keep their existing server text, which carries no values, so the WP-18 settings
// screens read exactly as before. Their placeholder keys are still exposed through `keys`.

/** A server message worth showing to a person (validation text, conflict text), or null. */
function serverMessage(error: any): string | null {
  const message = error?.message;
  if (typeof message !== 'string' || !message.trim()) return null;
  if (/^Request failed with status code \d+$/.test(message) || message === 'Network Error') return null;
  return message;
}

function serverKeys(error: any): string[] | undefined {
  const keys = error?.keys;
  return Array.isArray(keys) && keys.every((key) => typeof key === 'string') ? [...keys] : undefined;
}

function classifyByStatus(e: any, status: number | null, code: string | null): CrmError {
  if (e?.name === 'CanceledError' || e?.name === 'AbortError' || e?.code === 'ERR_CANCELED') {
    return { kind: 'cancelled', status, code, message: '' };
  }
  if (status === null) {
    return { kind: 'network', status, code, message: KIND_TEXT.network as string };
  }
  const fromServer = serverMessage(e);
  if (status === 401) return { kind: 'session', status, code, message: KIND_TEXT.session as string };
  if (status === 403) return { kind: 'forbidden', status, code, message: fromServer ?? (KIND_TEXT.forbidden as string) };
  if (status === 404) return { kind: 'not-found', status, code, message: KIND_TEXT['not-found'] as string };
  if (status === 409) return { kind: 'conflict', status, code, message: fromServer ?? 'This record changed while you were editing. Reload and try again.' };
  if (status === 501) return { kind: 'pending-feature', status, code, message: fromServer ?? 'This is not available yet.' };
  if (status >= 500) return { kind: 'server', status, code, message: KIND_TEXT.server as string };
  if (status >= 400) return { kind: 'validation', status, code, message: fromServer ?? 'The request was not accepted.' };
  return { kind: 'unknown', status, code, message: fromServer ?? 'Something went wrong.' };
}

export function classifyCrmError(error: unknown): CrmError {
  const e = error as any;
  const status: number | null = typeof e?.status === 'number' ? e.status : typeof e?.response?.status === 'number' ? e.response.status : null;
  const code: string | null = typeof e?.code === 'string' && e.code.startsWith('SALES_CRM_') ? e.code : null;
  const result = classifyByStatus(e, status, code);
  if (['cancelled', 'network', 'session', 'server'].includes(result.kind)) return result;
  // Placeholder keys the server named (never values), for any Sales CRM code that carries them.
  const keys = code ? serverKeys(e) : undefined;
  // WP-19 communication codes: fixed text, so no server wording can reach the composer.
  const fixed = code ? COMMUNICATION_ERROR_TEXT[code] : undefined;
  if (!fixed && !keys) return result;
  return { ...result, ...(fixed ? { message: fixed } : {}), ...(keys ? { keys } : {}) };
}

/** Convenience for catch blocks. */
export function crmErrorMessage(error: unknown): string {
  return classifyCrmError(error).message;
}
