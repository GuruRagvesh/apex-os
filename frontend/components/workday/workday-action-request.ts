'use client';

import { useSyncExternalStore } from 'react';

/**
 * A request for WorkdayBar to run one of its own actions.
 *
 * The phone workday prompt is a larger doorway to the one workday surface,
 * not a second one: it never calls a workday API, opens PunchModal or any
 * workday modal itself. It leaves a request here and WorkdayBar, the single
 * mounted surface, runs the same handler its own button runs.
 *
 * A request expires. WorkdayBar lives only on the Home dashboard; if it does
 * not load soon after the tap, the request must not survive to run much later
 * the next time Home opens (Resume Work, for one, has no confirmation step).
 */
export type WorkdayActionRequest = 'start' | 'break' | 'resume' | 'endDay';
export type PendingWorkdayAction = { action: WorkdayActionRequest; requestedAt: number };

/** How long a request stays valid after the tap. */
export const WORKDAY_ACTION_REQUEST_TTL_MS = 30_000;

let pending: PendingWorkdayAction | null = null;
const listeners = new Set<() => void>();

export function requestWorkdayAction(action: WorkdayActionRequest) {
  pending = { action, requestedAt: Date.now() };
  listeners.forEach((fn) => fn());
}

export function clearWorkdayActionRequest() {
  pending = null;
  listeners.forEach((fn) => fn());
}

/** True when the request is older than the TTL and must be dropped unrun. */
export function isWorkdayActionRequestExpired(request: PendingWorkdayAction, now: number = Date.now()) {
  return now - request.requestedAt > WORKDAY_ACTION_REQUEST_TTL_MS;
}

export function useWorkdayActionRequest(): PendingWorkdayAction | null {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    () => pending,
    () => null,
  );
}
