'use client';

import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getConsoleAccess, type ConsoleAccess } from './console-api';
import s from './analytics/analytics.module.css';

/**
 * Temporary failures (a 502 while the backend restarts, a timeout) are retried
 * twice before the reader sees an error. Shared by every use of the check.
 */
export const CONSOLE_ACCESS_RETRY = {
  retry: 2,
  retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 4000),
} as const;

/** The console access check, cached for five minutes, retried on temporary failure. */
export function useConsoleAccess() {
  return useQuery({
    queryKey: ['console-access'],
    queryFn: getConsoleAccess,
    staleTime: 5 * 60_000,
    ...CONSOLE_ACCESS_RETRY,
  });
}

/**
 * Shows the console only to a reader with a team. A failed check is an error
 * with Retry, never "no team": that message appears only when the server
 * answers that the reader has no team.
 */
export function ConsoleAccessGate({
  noTeam,
  loading = null,
  children,
}: {
  noTeam: ReactNode;
  loading?: ReactNode;
  children: (access: ConsoleAccess) => ReactNode;
}) {
  const access = useConsoleAccess();
  if (access.data) return <>{access.data.hasTeam ? children(access.data) : noTeam}</>;
  if (access.isError) {
    return (
      <div className={s.error} role="alert">
        <div>
          <strong>Access could not be checked</strong>
          The server did not answer. Nothing is wrong with your access.{' '}
          <button type="button" className={s.linkButton} onClick={() => access.refetch()} disabled={access.isFetching}>
            Retry
          </button>
        </div>
      </div>
    );
  }
  return <>{loading}</>;
}
