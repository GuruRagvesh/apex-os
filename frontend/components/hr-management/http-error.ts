// Reads a failed request. The shared API client (@apex/shared-auth) rejects
// with its own Error that carries the server's fields (status, message); only a
// failure with no response body reaches the caller as an AxiosError.
import { isAxiosError } from 'axios';

type Fields = { status?: unknown; message?: unknown; code?: unknown };

function textOf(m: unknown): string | null {
  if (typeof m === 'string' && m.trim()) return m;
  if (Array.isArray(m) && typeof m[0] === 'string' && m[0].trim()) return m[0];
  if (m && typeof m === 'object' && typeof (m as { message?: unknown }).message === 'string') return textOf((m as { message: string }).message);
  return null;
}

/** The HTTP status of a failed request, or undefined. */
export function httpStatus(e: unknown): number | undefined {
  if (isAxiosError(e)) return e.response?.status;
  const s = (e as Fields | null)?.status;
  return typeof s === 'number' ? s : undefined;
}

/** The server's own message for a failed request, or null (never a technical client message). */
export function httpMessage(e: unknown): string | null {
  if (isAxiosError(e)) return textOf((e.response?.data as Fields | undefined)?.message);
  if (e instanceof Error && typeof (e as Fields).status === 'number') return textOf((e as Fields).message);
  return null;
}

/** The server's error code (e.g. ATTENDANCE_NOT_OFFICIAL), or null. */
export function httpCode(e: unknown): string | null {
  const c = isAxiosError(e) ? (e.response?.data as Fields | undefined)?.code : (e as Fields | null)?.code;
  return typeof c === 'string' && c ? c : null;
}
