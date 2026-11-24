'use client';

import { useSyncExternalStore } from 'react';

/**
 * A request for WorkdayBar to run one of its own actions.
 *
 * The phone workday prompt is a larger doorway to the one workday surface,
 * not a second one: it never calls a workday API, opens PunchModal or any
 * workday modal itself. It leaves a request here and WorkdayBar, the single
 * mounted surface, runs the same handler its own button runs.
 */
export type WorkdayActionRequest = 'start' | 'break' | 'resume' | 'endDay';

let pending: WorkdayActionRequest | null = null;
const listeners = new Set<() => void>();

export function requestWorkdayAction(action: WorkdayActionRequest) {
  pending = action;
  listeners.forEach((fn) => fn());
}

export function clearWorkdayActionRequest() {
  pending = null;
  listeners.forEach((fn) => fn());
}

export function useWorkdayActionRequest(): WorkdayActionRequest | null {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    () => pending,
    () => null,
  );
}
