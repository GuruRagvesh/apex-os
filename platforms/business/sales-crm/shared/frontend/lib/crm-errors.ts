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
}

const KIND_TEXT: Partial<Record<CrmErrorKind, string>> = {
  session: 'Your session expired. Please sign in again.',
  forbidden: 'You do not have access to do this.',
  'not-found': "This record doesn't exist or you can't see it.",
  server: 'The server had a problem. Please try again.',
  network: "Can't reach the server. Check your connection and try again.",
};

/** A server message worth showing to a person (validation text, conflict text), or null. */
function serverMessage(error: any): string | null {
  const message = error?.message;
  if (typeof message !== 'string' || !message.trim()) return null;
  if (/^Request failed with status code \d+$/.test(message) || message === 'Network Error') return null;
  return message;
}

export function classifyCrmError(error: unknown): CrmError {
  const e = error as any;
  const status: number | null = typeof e?.status === 'number' ? e.status : typeof e?.response?.status === 'number' ? e.response.status : null;
  const code: string | null = typeof e?.code === 'string' && e.code.startsWith('SALES_CRM_') ? e.code : null;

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

/** Convenience for catch blocks. */
export function crmErrorMessage(error: unknown): string {
  return classifyCrmError(error).message;
}
